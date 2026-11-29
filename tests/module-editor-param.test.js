import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';
import { PARAM_TYPES, coerceParam, normalizeParamDefinitions } from '../src/libraries/minijoomla/application/declared-params.js';
import { parseJoomlaManifest } from '../src/libraries/minijoomla/application/joomla-manifest.js';
import { planExtensionMigration } from '../src/libraries/minijoomla/application/extension-migration-plan.js';
import { renderParamField, createExtensionPages } from '../src/administrator/components/com_minijoomla/extension-pages.js';
import { sanitizeHtml, sanitizeEditorHtml } from '../src/libraries/minijoomla/security/sanitize.js';
import { createApplication } from '../src/index.js';

/*
 * Parâmetro `editor` (type="editor" do Joomla) — 0.17.28.
 *
 * O módulo CAMAP V3 — Missão usa o mesmo editor de texto dos artigos
 * (TinyMCE) e o site mostra fielmente a formatação (tamanho, fonte,
 * alinhamento, negrito, itálico, cor e imagem). O host fornece: o tipo de
 * parâmetro, o `<textarea data-admin-richtext>` no painel, o sync antes de
 * gravar e `context.sanitizeEditorHtml` para a exibição pública.
 */

function documentDouble() {
  return { body: { innerHTML: '' }, documentElement: {}, head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, addEventListener() {} }), baseURI: 'https://site.invalid/' };
}

function pagedAdapter() {
  return {
    listMenus: async () => [],
    listTags: async () => [],
    listCategories: async () => [],
    listArchive: async () => [],
    getCategory: async () => null,
    getArticle: async () => null,
    listArticles: async () => ({ items: [], total: 0, page: 1, pageSize: 50, pages: 1 })
  };
}

export async function runModuleEditorParamTests() {
  /* 1. Tipo `editor` em PARAM_TYPES: normalização e coerção como texto. */
  assert.ok(PARAM_TYPES.includes('editor'), 'editor deve ser um tipo declarado');
  const [definition] = normalizeParamDefinitions([{ name: 'quote', type: 'editor', label: 'Texto', maxLength: 500, default: '<p>Olá</p>' }]);
  assert.equal(definition.type, 'editor');
  assert.equal(definition.maxLength, 500);
  assert.equal(coerceParam(definition, '<p style="text-align: center">Contribuir</p>'), '<p style="text-align: center">Contribuir</p>');
  assert.equal(coerceParam(definition, '<p>Contribuir</p>'), '<p>Contribuir</p>');
  assert.equal(coerceParam({ name: 'quote', type: 'editor' }, 'x'.repeat(20000)), 'x'.repeat(20000), 'editor sem maxLength usa o limite de texto padrão');
  assert.throws(() => coerceParam({ ...definition, maxLength: 5 }, 'x'.repeat(6)), ValidationError);
  assert.throws(() => normalizeParamDefinitions([{ name: 'quote', type: 'editor', maxLength: 0 }]), ValidationError);
  assert.equal(coerceParam({ name: 'quote', type: 'editor' }, 42), '42', 'valor número degrada como texto, mesma regra do textarea');

  /* 2. XML com type="editor": o parser repassa o tipo e recusa filter. */
  const xml = (fields) => `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" client="site" method="upgrade">
  <name>Missao</name><version>0.3.0</version>
  <files><filename module="mod_missao">mod_missao.js</filename></files>
  <config><fields name="params"><fieldset name="basic">${fields}</fieldset></fields></config>
</extension>`;
  const descriptor = parseJoomlaManifest(xml('<field name="quote" type="editor" label="Texto" default="" maxlength="500" />'), { baseUrl: '/x', manifestPath: 'modules/mod_missao/mod_missao.xml' });
  assert.equal(descriptor.params[0].type, 'editor', 'XML type="editor" vira o tipo editor');
  assert.equal(descriptor.params[0].maxLength, 500);
  assert.equal(descriptor.params[0].default, '');
  assert.equal(descriptor.version, '0.3.0');
  assert.throws(() => parseJoomlaManifest(xml('<field name="quote" type="editor" filter="raw" />'), { baseUrl: '/x', manifestPath: 'modules/mod_missao/mod_missao.xml' }), /nao suportado/i, 'filter continua recusado com editor');

  /* 3. renderParamField: data-admin-richtext + maxlength declarado + rows=12. */
  const field = renderParamField('missao', descriptor.params[0], '<p>Salvo</p>');
  assert.match(field, /<textarea[^>]*data-ext-param="editor"/);
  assert.match(field, /data-admin-richtext/);
  assert.match(field, /maxlength="500"/);
  assert.match(field, /rows="12"/);
  assert.match(field, /&lt;p&gt;Salvo&lt;\/p&gt;/, 'valor salvo chega escapado no textarea');
  const plainEditor = renderParamField('missao', normalizeParamDefinitions([{ name: 'note', type: 'editor' }])[0], '');
  assert.doesNotMatch(plainEditor, /maxlength=/, 'sem maxLength declarado não emite o atributo');

  /* 4. bindSubmit chama syncEditors ANTES de ler os campos (teste de ordem). */
  {
    const order = [];
    const settings = { quote: '<p>antigo</p>' };
    // A prova de ordem: o textarea do editor só recebe o valor formatado
    // DENTRO do sync(); o submit precisa ler os campos DEPOIS disso.
    const host = {
      innerHTML: '',
      querySelector: (selector) => (selector === '[data-ext-form="module"]' ? form : selector === '[data-ext-status]' ? status : null),
      querySelectorAll: () => []
    };
    let form = null;
    const status = { textContent: '' };
    const fields = {
      'extensionKey': { value: 'missao.editor' },
      'title': { value: 'Missão' },
      'position': { value: 'bottom-a' },
      'ordering': { value: '0' },
      'showTitle': { checked: true },
      'state': { value: 'published' },
      'note': { value: '' },
      'assignment': { value: 'all' },
      'publishUp': { value: '' },
      'publishDown': { value: '' }
    };
    const listeners = new Map();
    form = {
      addEventListener: (name, handler) => listeners.set(name, handler),
      querySelector: (selector) => {
        const field = fields[selector.match(/name="([^"]+)"/)?.[1] ?? ''] ?? null;
        if (selector === '[name="param:quote"]') order.push('read');
        return field;
      },
      querySelectorAll: () => []
    };
    let saved = null;
    const service = {
      moduleInstances: {
        catalog: async () => [{ key: 'missao.editor', title: 'Missão', params: [{ name: 'quote', type: 'editor', maxLength: 500, label: 'Texto', default: '' }] }],
        positions: async () => ({ positions: ['bottom-a'], all: ['bottom-a', 'sidebar-right'], template: 'camap-v3' }),
        batch: async () => [],
        get: async () => ({ id: 19, extensionKey: 'missao.editor', title: 'Missão', position: 'bottom-a', ordering: 0, showTitle: true, enabled: true, settingsJson: JSON.stringify(settings) }),
        update: async (id, input) => { saved = input; return { ...input, id }; }
      },
      menu: { available: false },
      categories: { available: false }
    };
    const pages = createExtensionPages({
      adminService: service,
      documentRef: { body: host },
      router: { link: (path) => `#${path}`, navigate: async () => {} },
      shell: ({ bodyHtml }) => bodyHtml,
      syncEditors: async () => {
        order.push('sync');
        // O sync do TinyMCE replica o conteúdo do editor no textarea: aqui o
        // campo só pode ser lido DEPOIS, quando ele já contém o valor novo.
        fields['param:quote'] = { value: '<p style="text-align: center">formatado</p>' };
      }
    });
    const page = await pages.render({ path: '/moduleInstances/19', params: {} });
    assert.ok(page?.bind, 'a rota de edição de módulo retorna bind');
    host.innerHTML = page.html;
    page.bind();
    const submit = listeners.get('submit');
    assert.ok(submit, 'formulário de módulo liga o submit');
    // Pré-condição: antes de salvar, o textarea ainda não tem o valor novo.
    assert.equal(order.filter((step) => step === 'read').length, 0, 'nenhuma leitura do campo antes do submit');
    assert.equal(fields['param:quote'], undefined, 'o campo do editor só passa a existir após o sync');
    await submit({ preventDefault() {} });
    assert.ok(order.indexOf('sync') !== -1 && order.indexOf('read') > order.indexOf('sync'), 'o campo do editor é lido somente DEPOIS do sync: ' + order.join(','));
    assert.ok(saved, 'o módulo foi gravado');
    assert.equal(saved.settings.quote, '<p style="text-align: center">formatado</p>', 'o valor sincronizado do editor é o que chega ao servidor');
  }

  /* 5. Sem syncEditors configurado o submit continua funcionando (compat). */
  {
    const host = { innerHTML: '', querySelector: (selector) => (selector === '[data-ext-form="batch"]' ? form : null), querySelectorAll: () => [] };
    const listeners = new Map();
    const form = { addEventListener: (name, handler) => listeners.set(name, handler), querySelector: () => ({ value: 'publish' }) };
    const pages = createExtensionPages({
      adminService: { moduleInstances: { list: async () => [], catalog: async () => [], positions: async () => ({ positions: [], all: [], template: 'x' }), batch: async () => [], menu: { available: false }, categories: { available: false } } },
      documentRef: { body: host },
      router: { link: (path) => `#${path}`, navigate: async () => {} },
      shell: ({ bodyHtml }) => bodyHtml
    });
    const page = await pages.render({ path: '/moduleInstances', params: {} });
    host.innerHTML = page.html;
    page.bind();
    let ran = false;
    await listeners.get('submit')?.({ preventDefault() {} });
    ran = true;
    assert.ok(ran, 'bindSubmit sem syncEditors não lança');
  }

  /* 6. sanitizeEditorHtml: saídas reais do TinyMCE sobrevivem. */
  assert.equal(sanitizeEditorHtml('<p style="text-align: center;">x</p>'), '<p style="text-align: center">x</p>');
  assert.equal(sanitizeEditorHtml('<span style="font-size: 24pt;">x</span>'), '<span style="font-size: 24pt">x</span>');
  assert.equal(sanitizeEditorHtml(`<span style="font-family: 'times new roman', times, serif;">x</span>`), '<span style="font-family: &#39;times new roman&#39;, times, serif">x</span>');
  assert.equal(sanitizeEditorHtml('<span style="color: rgb(224, 62, 45);">x</span>'), '<span style="color: rgb(224, 62, 45)">x</span>');
  assert.equal(sanitizeEditorHtml('<span style="color: #e03e2d;">x</span>'), '<span style="color: #e03e2d">x</span>');
  assert.equal(sanitizeEditorHtml('<span style="background-color: rgb(251, 238, 184);">x</span>'), '<span style="background-color: rgb(251, 238, 184)">x</span>');
  assert.equal(sanitizeEditorHtml('<span style="text-decoration: underline;">x</span>'), '<span style="text-decoration: underline">x</span>');
  assert.equal(sanitizeEditorHtml('<p style="line-height: 1.5;">x</p>'), '<p style="line-height: 1.5">x</p>');
  assert.equal(sanitizeEditorHtml('<p style="padding-left: 40px;">x</p>'), '<p style="padding-left: 40px">x</p>');
  assert.equal(sanitizeEditorHtml('<span style="font-family: &quot;times new roman&quot;, serif;">x</span>'), '<span style="font-family: &#39;times new roman&#39;, serif">x</span>', '&quot; do HTML é decodificado antes de validar');

  /* 7. Multideclaração: cada uma é validada sozinha, saída normalizada. */
  // `text-align` NO EDITOR vale em qualquer tag permitida exceto img — o
  // contrato do sanitizeHtml (ALIGNABLE_TAGS só) não se aplica aqui.
  assert.equal(sanitizeEditorHtml('<span style="color: red; font-size: 18px; text-align: justify">x</span>'), '<span style="color: red; font-size: 18px; text-align: justify">x</span>');
  assert.equal(sanitizeEditorHtml('<td style="vertical-align: top; color: red">x</td>'), '<td style="color: red">x</td>', 'propriedade fora da lista cai sozinha');
  assert.equal(sanitizeEditorHtml('<p style="font-size: 18px; font-size: 20px">x</p>'), '<p style="font-size: 18px">x</p>', 'declaração repetida mantém a primeira');
  // Revisão MISSAO-02, achado 1: unidade CSS válida, mas não permitida para a propriedade, lançava exceção.
  assert.equal(sanitizeEditorHtml('<p style="line-height:1rem;color:red">x</p>'), '<p style="color: red">x</p>', 'line-height em rem cai sozinho');
  assert.equal(sanitizeEditorHtml('<p style="padding-left:1em;color:red">x</p>'), '<p style="color: red">x</p>', 'padding-left em em cai sozinho');
  assert.equal(sanitizeEditorHtml('<p style="margin-left:1pt;color:red">x</p>'), '<p style="color: red">x</p>', 'margin-left em pt cai sozinho');
  assert.equal(sanitizeEditorHtml('<p style="padding-left:5%;font-size:2rem">x</p>'), '<p style="font-size: 2rem">x</p>', 'padding-left em % cai sozinho');
  // Achado 2: quebra de linha dentro do valor não derruba a declaração válida.
  assert.equal(sanitizeEditorHtml('<span style="color:rgb(1,\n2,3);font-size:24pt">x</span>'), '<span style="color: rgb(1, 2, 3); font-size: 24pt">x</span>', 'rgb em várias linhas');

  /* 8. img mantém o contrato atual de float/width/margens. */
  const image = '<img src="/a.png" alt="A" style="float: left; margin: 10px;" width="10">';
  assert.equal(sanitizeEditorHtml(image), sanitizeHtml(image), 'img passa idêntico pelos dois sanitizadores');
  assert.equal(sanitizeEditorHtml('<img src="/a.png" style="color: red; font-size: 20px">'), '<img src="/a.png">', 'img não aceita as propriedades de editor');

  /* 9. Ataques: cada vetor reprovado, sem conversa. */
  assert.equal(sanitizeEditorHtml('<span style="color: url(javascript:alert(1))">x</span>'), '<span>x</span>');
  assert.equal(sanitizeEditorHtml('<span style="color: expression(alert(1))">x</span>'), '<span>x</span>');
  assert.equal(sanitizeEditorHtml('<span style="behavior: url(#default#time2)">x</span>'), '<span>x</span>');
  assert.equal(sanitizeEditorHtml('<span style="color:red;background-image:url(x)">x</span>'), '<span style="color: red">x</span>', 'mantém só color');
  assert.equal(sanitizeEditorHtml('<span style="font-family: x\\3b">x</span>'), '<span>x</span>');
  assert.equal(sanitizeEditorHtml('<span style="/**/ color: red">x</span>'), '<span>x</span>');
  assert.equal(sanitizeEditorHtml('<span style="position: fixed">x</span>'), '<span>x</span>');
  assert.equal(sanitizeEditorHtml('<span style="color: red !important">x</span>'), '<span>x</span>', '!important é rejeitado');
  assert.equal(sanitizeEditorHtml('<p onclick="alert(1)">x</p>'), '<p>x</p>');
  assert.equal(sanitizeEditorHtml('<script>alert(1)</script>'), '', 'script é removido');
  assert.equal(sanitizeEditorHtml('<div class="a&quot; onclick=&quot;alert(1)">x</div>'), '<div>x</div>', 'aspas não fecham o atributo');
  for (const attack of ['<<x>img src=x onerror=alert(1)>', '<img src=x onerror=alert(1)>', '<a href="javascript:alert(1)">x</a>', '<scr<x>ipt>alert(1)</scr<x>ipt>']) {
    const output = sanitizeEditorHtml(attack);
    // Tags que restam na saída, lidas como um navegador leria (`<` + letra).
    const tags = [...output.matchAll(/<\/?([a-z][^\s/>]*)([^>]*)>/gi)];
    for (const [, name, attributes] of tags) {
      assert.doesNotMatch(name, /^(?:script|svg|math|iframe|form|input|style|base|meta|link|object|embed)$/i, `${attack} -> ${output}`);
      assert.doesNotMatch(attributes, /\son[a-z]+\s*=/i, `${attack} -> ${output}`);
      assert.doesNotMatch(attributes, /javascript:|data:|url\(/i, `${attack} -> ${output}`);
    }
  }

  /* 10. sanitizeHtml NÃO mudou: mesmas entradas, saída idêntica à atual. */
  assert.equal(sanitizeHtml('<p style="text-align: center">x</p>'), '<p style="text-align: center">x</p>');
  assert.equal(sanitizeHtml('<p style="color: red; text-align: right">x</p>'), '<p style="text-align: right">x</p>', 'cor continue sendo descartada no sanitizeHtml');
  assert.equal(sanitizeHtml('<span style="font-size: 24pt">x</span>'), '<span>x</span>', 'font-size fora do contrato do sanitizeHtml');
  assert.equal(sanitizeHtml('<span style="color: red">x</span>'), '<span>x</span>');
  assert.equal(sanitizeHtml('<p style="position: fixed">x</p>'), '<p>x</p>');
  assert.equal(sanitizeHtml('1 < 2 &amp; 3 > 2'), '1 &lt; 2 &amp; 3 &gt; 2');

  /* 11. Contexto dos módulos expõe sanitizeEditorHtml como função. */
  {
    const seen = [];
    const documentRef = documentDouble();
    const app = createApplication({
      adapter: pagedAdapter(), documentRef, autoStart: false, config: { homeShowComponent: false },
      getModuleInstances: async () => [{ extensionKey: 'context-probe', position: 'bottom-a', enabled: true, settingsJson: '{}' }],
      getExtensions: async () => [{ key: 'context-probe', type: 'Module', enabled: true, entryPointUrl: '/fixtures/context-probe.js' }],
      importModule: async () => ({ default: { settings: {}, render: (context) => {
        seen.push(typeof context.sanitizeEditorHtml);
        return `<div class="mission">${context.sanitizeEditorHtml('<p style="text-align: center; color: red">Contribuir com a segurança energética.</p>')}</div>`;
      } } })
    });
    app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
    await app.router.navigate('#/');
    app.stop();
    assert.equal(seen[0], 'function', 'moduleContext expõe sanitizeEditorHtml');
    assert.match(documentRef.body.innerHTML, /<p style="text-align: center; color: red">Contribuir com a segurança energética\.<\/p>/, 'o HTML da missão sai formatado e sanitizado no site');
  }

  /* 12. Migração assistida XML→XML do caso real da Missão (0.2.0 → 0.3.0). */
  {
    const manifestJson020 = JSON.stringify({
      version: '0.2.0',
      miniJoomla: { profile: 'joomla-xml-v1', key: 'mod_camap_missao', identity: 'module:site::mod_camap_missao', element: 'mod_camap_missao', client: 'site', group: '', manifestPath: 'modules/mod_camap_missao/mod_camap_missao.xml', baseUrl: '/x' },
      params: [
        { name: 'label', type: 'text', label: 'Rótulo', default: '' },
        { name: 'quote', type: 'textarea', label: 'Quote', default: '' }
      ]
    });
    const xml030 = `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" client="site" method="upgrade">
  <name>CAMAP V3 — Missão</name><version>0.3.0</version>
  <files><filename module="mod_camap_missao">mod_camap_missao.js</filename></files>
  <config><fields name="params"><fieldset name="basic">
    <field name="label" type="text" label="Rótulo" default="" />
    <field name="labelAlign" type="select" label="Alinhamento" default="left">
      <option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option>
    </field>
    <field name="quote" type="editor" label="Quote" default="" />
    <field name="marginTop" type="number" label="Topo" min="0" max="600" default="72" />
    <field name="marginRight" type="number" label="Direita" min="0" max="600" default="72" />
    <field name="marginBottom" type="number" label="Base" min="0" max="600" default="0" />
    <field name="marginLeft" type="number" label="Esquerda" min="0" max="600" default="72" />
  </fieldset></fields></config>
</extension>`;
    const plan = planExtensionMigration({
      extension: { id: 5, etag: '"e5"', key: 'mod_camap_missao', type: 'Module', enabled: true,
        entryPointUrl: '/x/modules/mod_camap_missao/mod_camap_missao.js', manifestJson: manifestJson020 },
      instances: [{ id: 19, etag: '"i19"', extensionKey: 'mod_camap_missao', enabled: true,
        settingsJson: JSON.stringify({ label: 'Nossa missão', quote: 'Contribuir com a segurança energética…' }) }],
      completeInstances: true,
      targetXml: xml030,
      target: { baseUrl: '/x', manifestPath: 'modules/mod_camap_missao/mod_camap_missao.xml' }
    });
    assert.equal(plan.sourceKind, 'joomla-xml', 'origem joomla-xml aceita');
    assert.equal(plan.ready, true, 'plano pronto');
    assert.equal(plan.convertible, true, 'plano convertível');
    assert.equal(plan.reason, null);
    const after = plan.changes.instances[0].after;
    assert.equal(after.label, 'Nossa missão', 'label preservado');
    assert.equal(after.quote, 'Contribuir com a segurança energética…', 'quote preservado');
    assert.equal(after.labelAlign, 'left');
    assert.equal(after.marginTop, 72);
    assert.equal(after.marginRight, 72);
    assert.equal(after.marginBottom, 0);
    assert.equal(after.marginLeft, 72);
    assert.ok(plan.changes.instances[0].changes.some((change) => change.kind === 'default-added' && change.name === 'labelAlign'), 'novos parâmetros chegam como default-adicionado');
    // O mesmo plano SEM o tipo editor no parseJoomlaManifest seria impossível:
    // quote type=editor precisa ser aceito pelo parser para o alvo existir.
    assert.equal(parseJoomlaManifest(xml030, { baseUrl: '/x', manifestPath: 'modules/mod_camap_missao/mod_camap_missao.xml' }).params.find((param) => param.name === 'quote').type, 'editor');
  }

  console.log('ok - parâmetro editor: tipo, XML, render/richtext, sync antes de gravar, sanitizeEditorHtml, sanitizeHtml intacto, contexto e migração XML→XML');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runModuleEditorParamTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
