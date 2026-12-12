import assert from 'node:assert/strict';
import { createModuleRegistry } from '../src/libraries/minijoomla/modules/registry.js';
import { resolveModuleEntries, moduleBoxStyle } from '../src/libraries/minijoomla/modules/dynamic-modules.js';
import { MODULE_ADVANCED_PARAMS, moduleTypeCatalog } from '../src/libraries/minijoomla/application/module-catalog.js';
import { normalizeParamValues } from '../src/libraries/minijoomla/application/declared-params.js';
import { createApplication } from '../src/index.js';

/*
 * Posicionamento de qualquer módulo (0.20.0) — margens (px), alinhamento e
 * largura (%) dentro da posição, por instância, em TODOS os módulos (a
 * leitura é do settings avançado comum a módulos nativos e extensões).
 * Contrato (docs/CONTRATOS.md, "Posicionamento do módulo (0.20.0)"):
 * - vazio em tudo ⇒ HTML idêntico ao anterior (nenhum div novo, nenhum style);
 * - só com valores válidos em px/% e alinhamento da enumeração o invólucro
 *   `<div class="mj-module-box" style="…">` envolve o módulo (título incluído);
 * - largura sempre em % com max-width:100% e box-sizing:border-box;
 * - alinhamento por margem lateral `auto` (center = ambos, right = esquerda);
 * - margens em px sempre aplicadas; centralizado ignora margens laterais px.
 */

function documentDouble() {
  return { body: { innerHTML: '' }, documentElement: {}, head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, addEventListener() {} }), baseURI: 'https://site.invalid/' };
}

const ADAPTER = {
  listMenus: async () => [],
  listTags: async () => [],
  listArticles: async () => ({ items: [] }),
  listCategories: async () => []
};

function probeRegistry() {
  return createModuleRegistry().register('probe', {
    settings: {},
    render: ({ moduleTitle, showTitle }) => `<section class="module" data-mj-module="probe">${showTitle === false ? '' : `<h2>${moduleTitle ?? 'Sonda'}</h2>`}<p>Corpo</p></section>`
  });
}

export async function runModulePositioningTests() {
  // 1. MODULE_ADVANCED_PARAMS declara os sete campos novos com rótulos pt-BR.
  const byName = Object.fromEntries(MODULE_ADVANCED_PARAMS.map((definition) => [definition.name, definition]));
  for (const [name, label] of [
    ['moduleMarginTop', 'Margem superior (px)'], ['moduleMarginRight', 'Margem direita (px)'], ['moduleMarginBottom', 'Margem inferior (px)'], ['moduleMarginLeft', 'Margem esquerda (px)'],
    ['moduleAlign', 'Alinhamento na posição'], ['moduleWidth', 'Largura na posição (%)']
  ]) {
    assert.ok(byName[name], `param ${name} existe`);
    assert.equal(byName[name].label, label, `rótulo pt-BR de ${name}`);
  }
  for (const name of ['moduleMarginTop', 'moduleMarginRight', 'moduleMarginBottom', 'moduleMarginLeft']) {
    assert.equal(byName[name].type, 'number');
    assert.equal(byName[name].min, 0);
    assert.equal(byName[name].max, 400);
    assert.equal(byName[name].default, undefined, `${name}: sem default — vazio é ausência, nunca stamp de null na migração`);
  }
  assert.deepEqual(byName.moduleAlign.options.map((option) => [option.value, option.label]), [['', 'Padrão'], ['left', 'Esquerda'], ['center', 'Centralizado'], ['right', 'Direita']]);
  assert.equal(byName.moduleWidth.min, 10);
  assert.equal(byName.moduleWidth.max, 100);
  assert.equal(byName.moduleWidth.default, undefined);
  console.log('ok - catálogo declara margens/alinhamento/largura com rótulos pt-BR e limites');

  // 2. moduleBoxStyle: vazio em tudo ⇒ string vazia (nenhum invólucro).
  assert.equal(moduleBoxStyle({}), '');
  assert.equal(moduleBoxStyle({ moduleMarginTop: null, moduleMarginRight: null, moduleMarginBottom: null, moduleMarginLeft: null, moduleAlign: '', moduleWidth: null }), '');
  assert.equal(moduleBoxStyle({ moduleMarginTop: 0, moduleWidth: null, moduleAlign: '' }), 'margin-top:0px', 'margem 0 é valor explícito e conta');
  console.log('ok - moduleBoxStyle: vazio em tudo ⇒ sem estilo (HTML idêntico ao anterior)');

  // 3. Cada parâmetro isolado gera a declaração esperada; ordem determinística.
  assert.equal(moduleBoxStyle({ moduleMarginTop: 40 }), 'margin-top:40px');
  assert.equal(moduleBoxStyle({ moduleMarginBottom: 15 }), 'margin-bottom:15px');
  assert.equal(moduleBoxStyle({ moduleMarginLeft: 8 }), 'margin-left:8px');
  assert.equal(moduleBoxStyle({ moduleMarginRight: 24 }), 'margin-right:24px');
  assert.equal(moduleBoxStyle({ moduleAlign: 'left' }), '');
  assert.equal(moduleBoxStyle({ moduleAlign: 'center' }), 'margin-left:auto;margin-right:auto');
  assert.equal(moduleBoxStyle({ moduleAlign: 'right' }), 'margin-left:auto');
  assert.equal(
    moduleBoxStyle({ moduleWidth: 60 }),
    'width:60%;max-width:100%;box-sizing:border-box;display:inline-block;vertical-align:top',
    'largura sempre acompanha max-width:100% e box-sizing (e, sem alinhamento, inline-block — 0.20.1)'
  );
  console.log('ok - moduleBoxStyle: cada parâmetro isolado gera a declaração esperada');

  // 4. Combinações: 90% + centralizado; 50% + direita com margem direita; quatro margens.
  assert.equal(
    moduleBoxStyle({ moduleWidth: 90, moduleAlign: 'center', moduleMarginLeft: 30, moduleMarginRight: 40 }),
    'width:90%;max-width:100%;box-sizing:border-box;margin-left:auto;margin-right:auto',
    'centralizado ignora margens laterais em px (regra documentada)'
  );
  assert.equal(
    moduleBoxStyle({ moduleWidth: 50, moduleAlign: 'right', moduleMarginRight: 12 }),
    'width:50%;max-width:100%;box-sizing:border-box;margin-left:auto;margin-right:12px',
    'direita = margin-left:auto com margem direita em px somada'
  );
  assert.equal(
    moduleBoxStyle({ moduleMarginTop: 10, moduleMarginRight: 20, moduleMarginBottom: 30, moduleMarginLeft: 40 }),
    'margin-top:10px;margin-bottom:30px;margin-right:20px;margin-left:40px'
  );
  assert.equal(
    moduleBoxStyle({ moduleMarginTop: 10, moduleMarginBottom: 30, moduleAlign: 'center' }),
    'margin-top:10px;margin-bottom:30px;margin-left:auto;margin-right:auto',
    'margens verticais somam ao centralizado'
  );
  console.log('ok - moduleBoxStyle: combinações (90%+centro, 50%+direita, margens) respeitam a regra');

  // 5. Valores inválidos são recusados pelo estilo: nada de texto livre no style.
  assert.equal(moduleBoxStyle({ moduleMarginTop: -5 }), '', 'margem negativa ignorada no runtime');
  assert.equal(moduleBoxStyle({ moduleMarginTop: 500 }), '', 'margem acima de 400 ignorada no runtime');
  assert.equal(moduleBoxStyle({ moduleWidth: 5 }), '', 'largura abaixo de 10 ignorada');
  assert.equal(moduleBoxStyle({ moduleWidth: 150 }), '', 'largura acima de 100 ignorada');
  assert.equal(moduleBoxStyle({ moduleAlign: 'diagonal' }), '', 'alinhamento fora da enumeração ignorado');
  assert.equal(moduleBoxStyle({ moduleMarginTop: '20px' }), '', 'texto com unidade nunca entra no style');
  assert.equal(moduleBoxStyle({ moduleWidth: '90%; background:red' }), '', 'injeção via largura não passa');
  assert.equal(moduleBoxStyle({ moduleMarginTop: {} }), '', 'objeto não vira style');
  // Persistência legada em string numérica continua funcionando no runtime (inline-block: 0.20.1).
  assert.equal(moduleBoxStyle({ moduleMarginTop: '15', moduleWidth: '80' }), 'width:80%;max-width:100%;box-sizing:border-box;display:inline-block;vertical-align:top;margin-top:15px');
  console.log('ok - moduleBoxStyle: valores inválidos não geram style; strings numéricas legadas seguem válidas');

  // 6. resolveModuleEntries extrai o posicionamento de settingsJson e tira
  //    as seis chaves de `settings` (elas são chrome, não parâmetro do tipo).
  const positioned = resolveModuleEntries([
    { extensionKey: 'probe', position: 'footer', enabled: true, settingsJson: JSON.stringify({ limit: 3, moduleMarginTop: 5, moduleAlign: 'center', moduleWidth: 70 }) }
  ]);
  assert.equal(positioned.footer[0].moduleBoxStyle, 'width:70%;max-width:100%;box-sizing:border-box;margin-top:5px;margin-left:auto;margin-right:auto');
  assert.deepEqual(positioned.footer[0].settings, { limit: 3 }, 'chaves de posicionamento não vazam para settings do tipo');
  const emptyChrome = resolveModuleEntries([
    { extensionKey: 'probe', position: 'footer', enabled: true, settingsJson: JSON.stringify({ moduleMarginTop: null, moduleMarginRight: null, moduleMarginBottom: null, moduleMarginLeft: null, moduleAlign: '', moduleWidth: null }) }
  ]);
  assert.equal(emptyChrome.footer[0].moduleBoxStyle, undefined, 'tudo vazio ⇒ campo de estilo ausente no entry');
  assert.equal(emptyChrome.footer[0].settings, undefined, 'chaves vazias também saem de settings (contrato de settings extraídos)');
  const noChrome = resolveModuleEntries([{ extensionKey: 'probe', position: 'footer', enabled: true }]);
  assert.equal(Object.hasOwn(noChrome.footer[0], 'moduleBoxStyle'), false, 'a chave nem existe quando não há posicionamento');
  console.log('ok - resolveModuleEntries: posicionamento vira moduleBoxStyle e sai de settings');

  // 7. renderPosition: vazio ⇒ HTML idêntico; com estilo ⇒ invólucro envolve
  //    título e corpo; moduleClass permanece dentro do invólucro.
  const registry = probeRegistry();
  const entry = (settingsJson) => resolveModuleEntries([{ extensionKey: 'probe', position: 'sidebar', enabled: true, settingsJson }]).sidebar[0];
  const plainBefore = registry.renderPosition('sidebar', [{ name: 'probe', position: 'sidebar', order: 0 }], {});
  assert.equal(plainBefore, '<section class="module" data-mj-module="probe"><h2>Sonda</h2><p>Corpo</p></section>', 'sem posicionamento: HTML idêntico (nenhum wrapper)');
  const allEmpty = registry.renderPosition('sidebar', [entry(JSON.stringify({}))], {});
  assert.equal(allEmpty, plainBefore, 'entries com settings vazios também não ganham wrapper');
  const centered = registry.renderPosition('sidebar', [entry(JSON.stringify({ moduleWidth: 90, moduleAlign: 'center' }))], {});
  assert.equal(
    centered,
    '<div class="mj-module-box" style="width:90%;max-width:100%;box-sizing:border-box;margin-left:auto;margin-right:auto"><section class="module" data-mj-module="probe"><h2>Sonda</h2><p>Corpo</p></section></div>',
    'invólucro envolve o módulo inteiro, título incluído'
  );
  const withClass = registry.renderPosition('sidebar', [entry(JSON.stringify({ moduleClass: 'destaque', moduleMarginTop: 10 }))], {});
  assert.equal(
    withClass,
    '<div class="mj-module-box" style="margin-top:10px"><div class="module destaque"><section class="module" data-mj-module="probe"><h2>Sonda</h2><p>Corpo</p></section></div></div>',
    'moduleClass continua gerando o chrome .module DENTRO do invólucro'
  );
  console.log('ok - renderPosition: invólucro mj-module-box envolve chrome completo; vazio não muda o HTML');

  // 8. Painel→runtime round-trip: o save do painel chama
  //    normalizeParamValues(MODULE_ADVANCED_PARAMS, readParamInputs(...)) —
  //    campos vazios persistem null (número) e '' (select/texto); o runtime
  //    trata os dois como "sem posicionamento". 0.22.0: o grupo "Botões"
  //    segue a mesma regra (vazio = ausência, nunca stamp de cor fixa).
  const emptyFormRead = Object.fromEntries(MODULE_ADVANCED_PARAMS.map((definition) => [definition.name, '']));
  const emptySaved = normalizeParamValues(MODULE_ADVANCED_PARAMS, emptyFormRead);
  assert.deepEqual(emptySaved, {
    moduleClass: '',
    headerTag: 'h2',
    headerClass: '',
    moduleMarginTop: null,
    moduleMarginRight: null,
    moduleMarginBottom: null,
    moduleMarginLeft: null,
    moduleAlign: '',
    moduleWidth: null,
    moduleButtonBackground: '',
    moduleButtonText: '',
    moduleButtonHoverBackground: '',
    moduleButtonHoverText: '',
    moduleButtonActiveBackground: '',
    moduleButtonActiveText: '',
    moduleButtonBorderColor: '',
    moduleButtonRadius: null,
    moduleButtonFontSize: null,
    moduleButtonFontWeight: '',
    moduleButtonTextTransform: ''
  }, 'save com tudo vazio persiste nulls/nada');
  assert.equal(moduleBoxStyle({ moduleMarginTop: emptySaved.moduleMarginTop, moduleAlign: emptySaved.moduleAlign, moduleWidth: emptySaved.moduleWidth }), '', 'save com campos vazios não gera posicionamento');
  console.log('ok - valores persistidos vazios (null/Padrão) continuam sem posicionamento');

  // 9. Escopos híbridos: header e footer aplicam o mesmo invólucro.
  const SCOPE_ADAPTER = ADAPTER;
  const footerInstance = { extensionKey: 'probe', title: 'Rodapé', position: 'footer', ordering: 1, enabled: true, settingsJson: JSON.stringify({ moduleWidth: 80, moduleAlign: 'center' }) };
  {
    const previousLocation = globalThis.location;
    globalThis.location = { hash: '#/article/untouched' };
    const documentRef = documentDouble();
    const app = createApplication({
      documentRef, autoStart: false, scope: 'footer', homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time', webUrl: '/sites/local',
      adapter: SCOPE_ADAPTER, config: { siteName: 'Fixture' },
      getModuleInstances: async () => [footerInstance],
      getExtensions: async () => [{ key: 'probe', type: 'Module', enabled: true, entryPointUrl: '/fixtures/probe.js' }],
      importModule: async () => ({ default: { settings: {}, render: ({ moduleTitle }) => `<div data-mj-module="probe">${moduleTitle ?? 'Probe'}</div>` } })
    });
    await app.start();
    assert.match(documentRef.body.innerHTML, /<div class="mj-module-box" style="width:80%;max-width:100%;box-sizing:border-box;margin-left:auto;margin-right:auto">/, 'escopo footer aplica o invólucro');
    app.stop();
    globalThis.location = previousLocation;
  }
  {
    const previousLocation = globalThis.location;
    globalThis.location = { hash: '#/article/untouched' };
    const headerInstance = { ...footerInstance, position: 'topbar', title: 'Topo' };
    const documentRef = documentDouble();
    const app = createApplication({
      documentRef, autoStart: false, scope: 'header', homeUrl: '/sites/local/SitePages/Default.aspx', activeRoute: '/article/nosso-time', webUrl: '/sites/local',
      adapter: SCOPE_ADAPTER, config: { siteName: 'Fixture' },
      template: 'cassiopeia',
      getModuleInstances: async () => [headerInstance],
      getExtensions: async () => [{ key: 'probe', type: 'Module', enabled: true, entryPointUrl: '/fixtures/probe.js' }],
      importModule: async () => ({ default: { settings: {}, render: ({ moduleTitle }) => `<div data-mj-module="probe">${moduleTitle ?? 'Probe'}</div>` } })
    });
    await app.start();
    assert.match(documentRef.body.innerHTML, /<div class="mj-module-box" style="width:80%;max-width:100%;box-sizing:border-box;margin-left:auto;margin-right:auto">/, 'escopo header aplica o invólucro');
    assert.match(documentRef.body.innerHTML, /Topo/, 'módulo do cabeçalho renderizado dentro do invólucro');
    app.stop();
    globalThis.location = previousLocation;
  }
  console.log('ok - escopos header e footer das páginas híbridas aplicam o mesmo invólucro');

  // 10. bind: o root continua sendo o body do documento (o módulo localiza as
  //     próprias raízes com querySelectorAll); o invólucro não remove a raiz.
  {
    const previousLocation = globalThis.location;
    globalThis.location = { hash: '#/article/untouched' };
    const documentRef = documentDouble();
    const bindCalls = [];
    const app = createApplication({
      documentRef, autoStart: false, scope: 'footer', homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time', webUrl: '/sites/local',
      adapter: SCOPE_ADAPTER, config: { siteName: 'Fixture' },
      getModuleInstances: async () => [footerInstance],
      getExtensions: async () => [{ key: 'probe', type: 'Module', enabled: true, entryPointUrl: '/fixtures/probe.js' }],
      importModule: async () => ({ default: {
        settings: {},
        render: () => '<div data-mj-module="probe" id="probe-root">Probe</div>',
        bind: (root, context) => { bindCalls.push({ root, context, html: documentRef.body.innerHTML }); return () => {}; }
      } })
    });
    await app.start();
    assert.equal(bindCalls.length, 1, 'bind chamado uma vez no escopo footer');
    assert.equal(bindCalls[0].root, documentRef.body, 'bind recebe o body, não o invólucro');
    assert.ok(bindCalls[0].html.includes('id="probe-root"'), 'a raiz do módulo continua no DOM dentro do invólucro');
    assert.ok(bindCalls[0].html.includes('mj-module-box'), 'o invólucro está presente quando o bind roda');
    app.stop();
    globalThis.location = previousLocation;
  }
  console.log('ok - bind continua recebendo o root do documento; raiz do módulo preservada no invólucro');

  // 11. Site completo (full) com módulo posicionado: o invólucro aparece na
  //     posição renderizada e não afeta módulos sem posicionamento.
  {
    const documentRef = documentDouble();
    const app = createApplication({
      documentRef, autoStart: false, adapter: SCOPE_ADAPTER, config: { homeShowComponent: false },
      getModuleInstances: async () => [
        { extensionKey: 'probe', title: 'Posicionado', position: 'top-a', enabled: true, settingsJson: JSON.stringify({ moduleWidth: 65, moduleAlign: 'right' }) },
        { extensionKey: 'probe2', title: 'Normal', position: 'top-a', enabled: true, settingsJson: '{}' }
      ],
      getExtensions: async () => [
        { key: 'probe', type: 'Module', enabled: true, entryPointUrl: '/fixtures/probe.js' },
        { key: 'probe2', type: 'Module', enabled: true, entryPointUrl: '/fixtures/probe2.js' }
      ],
      importModule: async (url) => ({
        default: { settings: {}, render: ({ moduleTitle }) => `<div data-mj-module="${url.includes('probe2') ? 'probe2' : 'probe'}">${moduleTitle ?? 'Probe'}</div>` }
      })
    });
    app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
    await app.router.navigate('#/');
    const html = documentRef.body.innerHTML;
    assert.ok(html.includes('Posicionado'), 'módulo posicionado renderizado');
    assert.ok(html.includes('Normal'), 'módulo sem posicionamento renderizado');
    assert.ok(html.includes('<div class="mj-module-box" style="width:65%;max-width:100%;box-sizing:border-box;margin-left:auto"><div data-mj-module="probe">'), 'escopo full aplica o invólucro ao módulo posicionado');
    assert.ok(!/<div class="mj-module-box"[^>]*><div data-mj-module="probe2"/.test(html), 'o módulo sem posicionamento fica fora de qualquer invólucro');
    const boxed = (html.match(/mj-module-box/g) ?? []).length;
    assert.equal(boxed, 1, 'apenas o módulo com posicionamento recebe invólucro no escopo full');
    app.stop();
  }
  console.log('ok - escopo full aplica invólucro somente ao módulo posicionado');

  // 12. catálogo registrado de extensão não colide com os nomes novos.
  const catalog = moduleTypeCatalog([{ key: 'probe', title: 'Probe', type: 'Module', enabled: true, manifestJson: JSON.stringify({ params: [] }) }]);
  assert.ok(!catalog.some((type) => type.key === 'moduleMarginTop'), 'nomes de posicionamento não viram tipos de módulo');
  // 13. 0.20.1: largura em % + alinhamento padrao/esquerda => lado a lado (inline-block), margens laterais na conta.
  assert.equal(moduleBoxStyle({ moduleWidth: 50, moduleMarginRight: 20 }), 'width:calc(50% - 20px);max-width:100%;box-sizing:border-box;display:inline-block;vertical-align:top;margin-right:20px');
  assert.equal(moduleBoxStyle({ moduleWidth: 50, moduleMarginLeft: 20, moduleAlign: 'left' }), 'width:calc(50% - 20px);max-width:100%;box-sizing:border-box;display:inline-block;vertical-align:top;margin-left:20px');
  assert.equal(moduleBoxStyle({ moduleWidth: 33 }), 'width:33%;max-width:100%;box-sizing:border-box;display:inline-block;vertical-align:top');
  assert.ok(!moduleBoxStyle({ moduleWidth: 90, moduleAlign: 'center' }).includes('inline-block'), 'centralizado fica sozinho na linha');
  assert.ok(!moduleBoxStyle({ moduleWidth: 50, moduleAlign: 'right', moduleMarginRight: 10 }).includes('inline-block'), 'a direita fica sozinho na linha');
  assert.ok(!moduleBoxStyle({ moduleMarginTop: 10 }).includes('inline-block'), 'sem largura nada muda');
  console.log('module positioning: 13 grupos de testes aprovados');
}
