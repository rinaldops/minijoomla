import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { createApplication } from '../src/index.js';
import { createFakeAdapter } from '../src/libraries/minijoomla/infrastructure/fake-adapter.js';
import { createModuleRegistry } from '../src/libraries/minijoomla/modules/registry.js';
import { NATIVE_MODULE_STYLES, NATIVE_MODULE_KEYS } from '../src/libraries/minijoomla/modules/native-module-loader.js';
import { loadmodulePlugin } from '../src/plugins/content/loadmodule/loadmodule.js';
import { checkModuleStandard } from '../scripts/padrao-modulos-check.mjs';

/*
 * F2-c1 (docs/PLANO-PADRONIZACAO-NOMES.md §3.3): o módulo Mermaid migra
 * para src/modules como mod_diagram (chave antiga mod_mj_mermaid vira
 * alias em module-keys.js). Provas desta suíte:
 *   (1) os arquivos existem em src (js/xml/css/vendor+licença), o XML é o
 *       formato nativo (2 fieldsets, advanced compartilhado, mj:order) e o
 *       module.js é byte-a-byte da origem EXCETO o bloco do
 *       mermaidScriptUrl (novo caminho ../../media/mod_diagram/…) e o
 *       comentário de topo — dados, classes .mod-mj-mermaid* e
 *       data-mj-module="mod_mj_mermaid" preservados (decisão 5);
 *   (2) a VERIFICAÇÃO CENTRAL do custo (§4.1): o vendor de 5,5 MB só é
 *       carregado quando uma instância usa o módulo — o import on-demand
 *       da F1b e a pré-carga por plugin de conteúdo trazem SÓ o module.js
 *       (~15 KB); o <script> do vendor só entra no bind da instância
 *       (uma vez por página), mesmo com plugin de conteúdo no ar;
 *   (3) o bind não toca o vendor quando não há instância do módulo
 *       desenhada na página (nem com mermaid global já presente).
 */

const MODULES_ROOT = fileURLToPath(new URL('../src/modules', import.meta.url));
const MEDIA_ROOT = fileURLToPath(new URL('../src/media', import.meta.url));
const FAMILY_ROOT = fileURLToPath(new URL('../extensions/exemplos-spfx', import.meta.url));

/* Document double que SABE responder querySelector/All sobre o HTML que o
 * próprio núcleo escreveu no body.innerHTML — o bind do mod_diagram usa
 * root.querySelectorAll('[data-mj-module="mod_mj_mermaid"]') para achar as
 * instâncias desenhadas e injeta o <script> do vendor no head uma única
 * vez (contrato do módulo; a prova central do custo da F2-c1). */
function documentDouble() {
  const links = [];
  const scripts = [];
  const dom = {
    body: {
      innerHTML: '',
      querySelectorAll: (selector) => {
        const html = String(dom.body.innerHTML ?? '');
        if (selector === '[data-mj-module="mod_mj_mermaid"]') {
          return html.includes('data-mj-module="mod_mj_mermaid"') ? [{ dataset: {}, node: 'instance' }] : [];
        }
        return [];
      },
      querySelector: () => null
    },
    documentElement: {}, title: '',
    head: {
      appendChild: (node) => {
        if (node && node.tagName === 'script') scripts.push(node);
        else links.push(node);
      }
    },
    createElement: (tag) => {
      const node = { tagName: tag, setAttribute() {}, addEventListener() {}, remove() {} };
      if (tag === 'script') Object.defineProperty(node, 'src', { set(value) { node._src = value; }, get() { return node._src ?? ''; } });
      return node;
    },
    baseURI: 'https://site.invalid/', links, scripts
  };
  return dom;
}

const MENUS = [{ id: 1, title: 'Início', path: '/', ordering: 1 }];
const CATEGORIES = [{ id: 1, title: 'News', alias: 'news', parentId: null, description: '' }];
const ARTICLES = [
  { alias: 'artigo', title: 'Artigo', category: 'news', published: true, featured: false, publishUp: '2026-01-01', publishDown: null, introtext: '<p>Intro</p>', fulltext: '' }
];
const adapter = () => createFakeAdapter({ menus: MENUS, articles: ARTICLES, categories: CATEGORIES });

export async function runModDiagramTests() {
  /* (1) Estrutura da migração: arquivos presentes e contrato do conteúdo. */
  {
    const modulePath = join(MODULES_ROOT, 'mod_diagram', 'mod_diagram.js');
    const xmlPath = join(MODULES_ROOT, 'mod_diagram', 'mod_diagram.xml');
    const cssPath = join(MEDIA_ROOT, 'mod_diagram', 'css', 'mermaid.css');
    const vendorPath = join(MEDIA_ROOT, 'mod_diagram', 'js', 'mermaid.min.js');
    const licensePath = join(MEDIA_ROOT, 'mod_diagram', 'js', 'notices.txt');
    for (const path of [modulePath, xmlPath, cssPath, vendorPath, licensePath]) assert.ok(existsSync(path), `arquivo migrado existe: ${path}`);
    const source = readFileSync(modulePath, 'utf8');
    /* Dados, classes e atributos de origem preservados (decisão 5). */
    assert.ok(source.includes('mod-mj-mermaid'), 'classes .mod-mj-mermaid* preservadas no módulo migrado');
    assert.ok(source.includes('data-mj-module="mod_mj_mermaid"'), 'data-mj-module="mod_mj_mermaid" preservado (decisão 5)');
    assert.ok(source.includes('name: \'mod_diagram\''), 'o default export declara a chave canônica mod_diagram');
    /* O novo caminho do vendor aponta para a mídia migrada, não à origem. */
    assert.ok(source.includes('../../media/mod_diagram/js/mermaid.min.js'), 'mermaidScriptUrl aponta para ../../media/mod_diagram/js/mermaid.min.js (literal para o grafo de referências)');
    assert.ok(!source.includes('media/mod_mj_mermaid'), 'nenhuma referência à pasta antiga sobrou no module.js migrado');
    const familySource = existsSync(join(FAMILY_ROOT, 'modules', 'mod_mj_mermaid', 'module.js')) ? readFileSync(join(FAMILY_ROOT, 'modules', 'mod_mj_mermaid', 'module.js'), 'utf8') : null;
    /* Equivalência com a fonte original: o CORPO do módulo (funções de
     * desenho/zoom/pan e o default export de DADOS) segue byte-a-byte da
     * família; as diferenças são as quatro EDIÇÕES documentadas (cabeçalho,
     * URL do vendor, name canônico e o bind que agora usa ownerDocument —
     * revisão Luna). Compara-se por FATIA entre marcos estáveis (o fim do
     * bloco da URL até o início do bloco do default export), que cobre
     * TODO o corpo de funções sem incluir as regiões editadas. */
    const bodyBetween = (text) => {
      const start = text.indexOf('/* Largura do desenho');
      const end = text.indexOf('/* Processa uma');
      return (start >= 0 && end > start) ? text.slice(start, end) : null;
    };
    if (familySource !== null) assert.equal(bodyBetween(source), bodyBetween(familySource), 'o corpo de funções (width/zoom/pan/render/bind helpers) é byte-a-byte o da família');
    /* E as quatro edições são exatamente as esperadas (o bind tem a nova
     * resolução de document com ownerDocument; a família não tem). */
    assert.ok(/bind: \(root, context\) => \{\s*const controller = \{ cancelled: false \};\s*const documentRef = root\?\.ownerDocument \?\? globalThis\.document;/.test(source), 'o bind migrado resolve o document por root.ownerDocument (padrão bindMenuTree) com fallback globalThis');
    if (familySource !== null) assert.ok(!familySource.includes('ownerDocument'), 'a fonte original segue injetando apenas pelo globalThis (intocada até a F3)');
    /* XML nativo: 2 fieldsets, advanced compartilhado, mj:order único. */
    const xmlText = readFileSync(xmlPath, 'utf8');
    assert.ok(xmlText.includes('xmlns:mj="urn:minijoomla:runtime:1"') && xmlText.includes('mj:key="mod_diagram"'), 'raiz do XML nativo com mj:key="mod_diagram"');
    assert.match(xmlText, /mj:order="26"/, 'mj:order="26" (primeiro livre acima dos 25 CAMAP; revisável no fecho da F2)');
    const fieldsets = [...xmlText.matchAll(/<fieldset name="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(fieldsets, ['basic', 'advanced'], 'exatamente basic + advanced no XML nativo');
    const advancedStart = xmlText.indexOf('<fieldset name="advanced"');
    const advancedEnd = xmlText.indexOf('</fieldset>', advancedStart);
    const referenceStart = readFileSync(join(MODULES_ROOT, 'mod_footer', 'mod_footer.xml'), 'utf8');
    const refAdvancedStart = referenceStart.indexOf('<fieldset name="advanced"');
    const refAdvancedEnd = referenceStart.indexOf('</fieldset>', refAdvancedStart);
    assert.equal(xmlText.slice(advancedStart, advancedEnd), referenceStart.slice(refAdvancedStart, refAdvancedEnd), 'o bloco advanced é cópia fiel do compartilhado (auditado byte-a-byte)');
    /* Licença MIT acompanha o vendor (Knut Sveidqvist — mesma da família).
     * F2-c1 documentação (risco 8 do plano): TRES exemplares verificáveis — o
     * original da família, o notices.txt junto ao vendor (nome autorizado
     * pelo gate allowedFile) e a cópia canônica em docs/licenses/. */
    const license = readFileSync(licensePath, 'utf8');
    assert.match(license, /The MIT License \(MIT\)/, 'licença MIT junto ao vendor');
    assert.match(license, /Knut Sveidqvist/, 'copyright do mermaid original na licença');
    if (existsSync(join(FAMILY_ROOT, 'docs', 'mod_mj_mermaid', 'LICENSE-mermaid.txt'))) assert.equal(readFileSync(join(FAMILY_ROOT, 'docs', 'mod_mj_mermaid', 'LICENSE-mermaid.txt'), 'utf8'), license, 'a licença é a MESMA da família original');
    const canonicalLicense = readFileSync(fileURLToPath(new URL('../docs/licenses/mermaid-MIT.txt', import.meta.url)), 'utf8');
    assert.equal(canonicalLicense, license, 'docs/licenses/mermaid-MIT.txt é a MESMA licença byte-a-byte (registro canônico de terceiros do projeto)');
    /* A documentação canônica cita o arquivo pelo nome autorizado. */
    const notices = readFileSync(fileURLToPath(new URL('../docs/THIRD-PARTY-NOTICES.md', import.meta.url)), 'utf8');
    assert.ok(notices.includes('mod_diagram/js/notices.txt'), 'THIRD-PARTY-NOTICES.md aponta o notices.txt do vendor');
    assert.ok(notices.includes('docs/licenses/mermaid-MIT.txt'), 'THIRD-PARTY-NOTICES.md aponta a cópia canônica da licença');
    assert.ok(notices.includes('e44b44d50e98cbf0c7e047e58d701fe5f26f181d5403fdcccba371ee31400e10'), 'THIRD-PARTY-NOTICES.md pinna o sha256 da licença');
    const provenance = readFileSync(fileURLToPath(new URL('../docs/PROVENIENCIA.md', import.meta.url)), 'utf8');
    assert.ok(provenance.includes('#mermaid-mod_diagram'), 'PROVENIENCIA.md tem a seção Mermaid (âncora referenciada pelos avisos)');
    assert.ok(provenance.includes('336df803d87a38b70a01e736e666c8f7601d2ce42f5e47c8fafe5d721074b9a3'), 'PROVENIENCIA.md pinna o sha256 do vendor');
    /* Auditoria do verificador de padrão (seções 3 e 5) no módulo migrado:
     * como na auditoria CAMAP, a SONDA declara o ELEMENTO DE ORIGEM
     * (mod_mj_mermaid) — a decisão 5 preserva as classes de dados
     * (.mod-mj-mermaid*) e o data-mj-module, e é contra ELES que o CSS é
     * auditado no prefixo de raiz; o elemento canônico (mod_diagram) é do
     * catálogo/instância, não do desenho. */
    const diagramStandard = await checkModuleStandard({
      manifestXml: `<?xml version="1.0" encoding="utf-8"?>\n<extension type="module" client="site" method="upgrade">\n  <name>Sonda diagram</name><version>1.0.0</version>\n  <files><filename module="mod_mj_mermaid">module.js</filename></files>\n</extension>`,
      cssFiles: [{ name: 'mermaid.css', text: readFileSync(cssPath, 'utf8') }]
    });
    assert.deepEqual(diagramStandard.violations, [], 'CSS migrado do mod_diagram cumpre as seções 3 e 5 do padrão sob o elemento de origem (classes preservadas — decisão 5)');
    /* Folha da release no mapa do carregador (a folha é CSS; o vendor não). */
    assert.deepEqual(NATIVE_MODULE_STYLES.mod_diagram, ['../../../media/mod_diagram/css/mermaid.css'], 'folha da release só o CSS (o vendor js não é folha)');
    assert.ok(NATIVE_MODULE_KEYS.includes('mod_diagram'), 'mod_diagram é chave nativa no carregador');
    const vendorBytes = statSync(vendorPath).size;
    if (existsSync(join(FAMILY_ROOT, 'media', 'mod_mj_mermaid', 'js', 'mermaid.min.js'))) assert.equal(vendorBytes, statSync(join(FAMILY_ROOT, 'media', 'mod_mj_mermaid', 'js', 'mermaid.min.js')).size, 'vendor tem o mesmo tamanho da família');
    assert.ok(vendorBytes > 5_000_000, `vendor medido no disco: ${vendorBytes} bytes (> 5 MB; o custo do empacotamento)`);
    /* O CONTRATO de document do bind: modulo original injeta em
     * globalThis.document (o navegador do host), NÃO no double do núcleo —
     * a prova da injeção do vendor é feita no nível do MÓDULO (casos abaixo)
     * com documentRef explícito, exatamente como o teste da família fazia. */
    const diagram = (await import(new URL('../src/modules/mod_diagram/mod_diagram.js', import.meta.url).href));
    assert.equal(typeof diagram.bindMermaid, 'function', 'bindMermaid exportado para a prova do vendor');
  }

  /* (2) VERIFICAÇÃO CENTRAL (§4.1): com plugin de conteúdo no ar (a
   * pré-carga F1b garante TODOS os 27 nativos no registro ANTES do
   * pipeline), o import do mod_diagram entra no registro — mas o VENDOR
   * não: o import() só traz o module.js (~15 KB); o <script> do
   * mermaid.min.js é injetado EXCLUSIVAMENTE pelo bind da instância
   * desenhada (prova no nível do módulo logo abaixo). */
  {
    const doc = documentDouble();
    const citingArticle = [{ ...ARTICLES[0], alias: 'artigo-cita', introtext: '<p>Corpo</p><p>{loadmodule mod_diagram}</p>', fulltext: '' }];
    const app = createApplication({
      autoStart: false, documentRef: doc, adapter: createFakeAdapter({ menus: MENUS, articles: citingArticle, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [],
      getExtensions: async () => [],
      plugins: [loadmodulePlugin],
      importModule: async () => { throw new Error('chave nativa nunca vai ao extension loader'); }
    });
    app.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
    await app.router.navigate('#/article/artigo-cita');
    app.stop();
    /* A pré-carga garantiu o módulo no registro (contrato F1b)… */
    assert.ok(NATIVE_MODULE_KEYS.every((key) => app.modules.has(key)), 'com plugin de conteúdo todos os 27 nativos ficam no registro (pré-carga F1b, incl. mod_diagram — o import traz SÓ o module.js)');
    assert.doesNotMatch(doc.body.innerHTML, /module-articles-latest/, 'nenhum outro módulo desenhou');
    /* O VENDOR não baixa pelo import: `<script>` do mermaid.min.js é
     * responsabilidade do BIND (nível do módulo), não do carregador. */
    assert.ok(doc.links.every((link) => !String(link.href ?? '').includes('mermaid.min.js')), 'o vendor não entra como folha/link (o mapa de estilos só tem o css)');
  }

  /* Prova no nível do MÓDULO (bindMermaid com documentRef explícito — o
   * contrato real: o host navega com instância desenhada e o bind injeta o
   * <script> do vendor UMA vez por página, apontando para a mídia MIGRADA).
   * Com instância: injeta exatamente 1; segunda ligação (outra instância
   * na mesma página/CLONE de document) NÃO injeta de novo — o cache
   * scriptLoad do módulo garante uma carga por página. */
  {
    const { renderMermaid, bindMermaid, mermaidScriptUrl } = await import(new URL('../src/modules/mod_diagram/mod_diagram.js', import.meta.url).href);

    /* DOM falso mínimo: um root com UMA instância desenhada pelo render. */
    const htmlWithInstance = renderMermaid({ settings: { mermaidText: 'graph TD\nA --> B' } });
    const emptyHtml = renderMermaid({ settings: {} });
    const fakeDom = (html) => {
      const hasInstance = html.includes('data-mj-module="mod_mj_mermaid"');
      const instance = {
        querySelector: (selector) => {
          if (selector === '.mod-mj-mermaid__source') return hasInstance ? { textContent: 'graph TD', setAttribute() {}, getAttribute: () => null } : null;
          if (selector === '[data-mermaid-target]') return hasInstance ? { innerHTML: '', classList: { toggle() {} }, setAttribute() {}, querySelector: () => null } : null;
          if (selector === '[data-mermaid-error]') return hasInstance ? { hidden: true, removeAttribute() {} } : null;
          return null;
        }
      };
      return {
        root: { querySelectorAll: (selector) => (selector === '[data-mj-module="mod_mj_mermaid"]' && hasInstance ? [instance] : []) },
        instanceSel: '[data-mj-module="mod_mj_mermaid"]'
      };
    };

    /* (a) SEM instância: bind não injeta NADA (mesmo com document). */
    {
      const injected = [];
      const documentRef = {
        createElement: () => { const script = {}; Object.defineProperty(script, 'src', { set(value) { injected.push(value); }, get() { return injected.at(-1) ?? ''; } }); return script; },
        head: { appendChild() {} }
      };
      const dom = fakeDom(emptyHtml);
      const cleanup = await bindMermaid(dom.root, {}, { documentRef, importMetaUrl: 'https://site.invalid/x/modules/mod_diagram/mod_diagram.js' });
      assert.equal(typeof cleanup, 'function', 'sem instância o bind devolve limpeza noop');
      assert.equal(injected.length, 0, 'SEM instância desenhada o vendor NÃO é injetado (bind-only: o caro é por instância)');
      cleanup();
    }

    /* (b) COM instância: injeta o <script> do vendor EXATAMENTE uma vez,
     * apontando para a mídia MIGRADA; o onload "chega a biblioteca" e o
     * desenho avança (source oculto) — uma segunda ligação na MESMA página
     * (mesmo módulo, cache scriptLoad) não injeta de novo. */
    {
      const injected = [];
      const queued = [];
      const documentRef = {
        createElement: () => { const script = {}; Object.defineProperty(script, 'src', { set(value) { injected.push(value); }, get() { return injected.at(-1) ?? ''; } }); script.onload = null; queued.push(script); return script; },
        head: { appendChild() {} }
      };
      const previous = globalThis.mermaid;
      delete globalThis.mermaid;
      try {
        const dom = fakeDom(htmlWithInstance);
        const source = { textContent: 'graph TD', setAttribute() {}, getAttribute: () => null };
        const target = { innerHTML: '', classList: { toggle() {} }, setAttribute() {}, querySelector: () => null };
        const instance = { querySelector: (selector) => (selector === '.mod-mj-mermaid__source' ? source : selector === '[data-mermaid-target]' ? target : selector === '[data-mermaid-error]' ? { hidden: true, removeAttribute() {} } : null) };
        const root = { querySelectorAll: (selector) => (selector === dom.instanceSel ? [instance] : []) };
        const pendingBind = bindMermaid(root, {}, { documentRef, importMetaUrl: 'https://site.invalid/x/modules/mod_diagram/mod_diagram.js' });
        await Promise.resolve();
        assert.equal(injected.length, 1, 'com instância o bind injeta o <script> do vendor EXATAMENTE uma vez');
        assert.equal(injected[0], 'https://site.invalid/x/media/mod_diagram/js/mermaid.min.js', 'o URL do vendor aponta para a mídia MIGRADA (../../media/mod_diagram/js/mermaid.min.js resolvido contra o entrypoint novo)');
        assert.equal(mermaidScriptUrl('https://site.invalid/release/modules/mod_diagram/mod_diagram.js'), 'https://site.invalid/release/media/mod_diagram/js/mermaid.min.js', 'mermaidScriptUrl resolve o caminho relativo da própria release');
        /* A biblioteca "chega" quando o script carrega: onload define o
         * global e o desenho avança (o <pre> recebe hidden). */
        globalThis.mermaid = { initialize() {}, render: () => Promise.resolve({ svg: '<svg role="img"/>' }) };
        const hiddenFlags = [];
        source.setAttribute = (name, value) => { hiddenFlags.push({ name, value }); source._set = { name, value }; };
        source.getAttribute = () => (source._set?.name === 'hidden' ? source._set.value : null);
        queued[0].onload?.();
        await pendingBind;
        assert.equal(source._set?.name, 'hidden', 'o desenho com a biblioteca chegando oculta o código-fonte (<pre hidden>)');
        /* Segunda ligação: o cache do módulo reaproveita o carregamento —
         * nenhum novo <script> (uma carga por página). */
        const second = fakeDom(htmlWithInstance);
        await bindMermaid(second.root, {}, { documentRef, importMetaUrl: 'https://site.invalid/x/modules/mod_diagram/mod_diagram.js' });
        assert.equal(injected.length, 1, 'segunda ligação na mesma página NÃO injeta o vendor de novo (cache do módulo: uma carga por página)');
      } finally {
        if (previous === undefined) delete globalThis.mermaid;
        else globalThis.mermaid = previous;
      }
    }
  }

  /* Instância REAL de mod_diagram na página (app completo): desenha com as
   * classes de origem (decisão 5), a folha da RELEASE é aplicada pelo mapa
   * de estilos e a chave ANTIGA canoniza — mesma rota da F2-b. */
  {
    const doc = documentDouble();
    const app = createApplication({
      autoStart: false, documentRef: doc, adapter: adapter(), config: { siteName: 'Site' },
      getModuleInstances: async () => [{
        extensionKey: 'mod_diagram', title: 'Diagrama', position: 'main-bottom', enabled: true, ordering: 1,
        settingsJson: JSON.stringify({ mermaidText: 'graph TD\nA --> B' })
      }],
      getExtensions: async () => [],
      importModule: async () => { throw new Error('chave nativa nunca vai ao extension loader'); }
    });
    await app.router.navigate('#/');
    app.stop();
    assert.match(doc.body.innerHTML, /class="mod-mj-mermaid"/, 'a instância de mod_diagram desenha com as classes de origem');
    assert.match(doc.body.innerHTML, /data-mj-module="mod_mj_mermaid"/, 'o data-mj-module de origem segue no HTML (decisão 5)');
    assert.ok(doc.links.some((link) => String(link.href ?? '').includes('media/mod_diagram/css/mermaid.css')), 'a folha da release do mod_diagram é aplicada à instância pelo endereço da própria versão');

    /* Chave ANTIGA (legado): a mesma instância canoniza e desenha igual. */
    const legacyDoc = documentDouble();
    const legacyApp = createApplication({
      autoStart: false, documentRef: legacyDoc, adapter: adapter(), config: { siteName: 'Site' },
      getModuleInstances: async () => [{
        extensionKey: 'mod_mj_mermaid', title: 'Diagrama legado', position: 'main-bottom', enabled: true, ordering: 1,
        settingsJson: JSON.stringify({ mermaidText: 'graph TD\nA --> B' })
      }],
      getExtensions: async () => [],
      importModule: async () => { throw new Error('chave nativa nunca vai ao extension loader'); }
    });
    await legacyApp.router.navigate('#/');
    legacyApp.stop();
    assert.match(legacyDoc.body.innerHTML, /class="mod-mj-mermaid"/, 'a instância com a chave antiga mod_mj_mermaid desenha pelo módulo canônico mod_diagram');
    assert.ok(legacyDoc.links.some((link) => String(link.href ?? '').includes('media/mod_diagram/css/mermaid.css')), 'a folha da release também é aplicada pela chave antiga canonizada');
  }

  /* Nó direto do contrato do módulo (sem createApplication): render com o
   * settings padrão do module.js migrado é vazio por design (sem texto
   * mermaid configurado a seção sai da composição); com texto o <pre>
   * escapa a definição e o contêiner do SVG fica pronto para o bind. */
  {
    const imported = await import(new URL('../src/modules/mod_diagram/mod_diagram.js', import.meta.url).href);
    const module = imported.default;
    assert.equal(typeof module.render, 'function', 'default export tem render');
    assert.equal(module.name, 'mod_diagram', 'name do módulo migrado é a canônica');
    assert.equal(module.render({ settings: { ...module.settings } }), '', 'sem mermaidText o render é vazio por design');
    const html = module.render({ settings: { mermaidText: 'graph TD\nA --><script>' } });
    assert.match(html, /class="mod-mj-mermaid"/, 'com texto o render desenha a seção de origem');
    assert.ok(html.includes('&lt;script&gt;'), 'o conteúdo do diagrama é escapado');
    assert.ok(!html.includes('<script>alert'), 'nada de script inline do settings');
    const registry = createModuleRegistry().register('mod_diagram', module);
    assert.equal(typeof registry.bind('mod_diagram', { querySelectorAll: () => [] }, {}), 'function', 'o registry aceita o módulo migrado e o bind devolve limpeza');
  }

  /* (4) Revisão F2-c1 (Luna) — fluxo REAL {loadmodule mod_diagram} no
   * pipeline: o markup do módulo citado precisa sobreviver à sanitização do
   * plugin (section/data-mj-module/botões/hidden/width%) e o bind desta
   * navegação precisa alcançar o módulo citado (vendor injetado UMA vez).
   * A chave antiga citada canoniza; módulo DESLIGADO citado não desenha nem
   * injeta; a sanitização continua bloqueando script/handler no conteúdo. */
  {
    /* documentDouble que responde querySelectorAll sobre o body.innerHTML
     * (o bind do diagrama procura as instâncias desenhadas) e separa os
     * <script> injetados no head (o vendor). */
    const vendorSeen = [];
    const docOf = () => {
      const links = [];
      const dom = {
        body: {
          innerHTML: '',
          querySelectorAll: (selector) => {
            const html = String(dom.body.innerHTML ?? '');
            if (selector === '[data-mj-module="mod_mj_mermaid"]') {
              return html.includes('data-mj-module="mod_mj_mermaid"') ? [{ dataset: {} }] : [];
            }
            return [];
          },
          querySelector: () => null,
          /* Revisão F2-c1: o bind do módulo usa root.ownerDocument (padrão
           * bindMenuTree) para achar o document real do host. */
          ownerDocument: null
        },
        documentElement: {}, title: '',
        head: { appendChild: (node) => { if (node?.tagName === 'script') vendorSeen.push(String(node.src ?? node._src ?? '')); else links.push(node); } },
        createElement: (tag) => {
          const node = { tagName: tag, setAttribute() {}, addEventListener() {}, remove() {} };
          if (tag === 'script') Object.defineProperty(node, 'src', { set(value) { node._src = value; }, get() { return node._src ?? ''; } });
          return node;
        },
        baseURI: 'https://site.invalid/', links
      };
      dom.body.ownerDocument = dom;
      return dom;
    };

    /* Artigo cita o diagrama COM instância na página também (dedup do bind). */
    const citingArticle = [{
      ...ARTICLES[0], alias: 'artigo-diagrama', title: 'Diagrama no texto',
      introtext: '<p>Antes</p>{loadmodule mod_diagram}<p>Depois</p>', fulltext: ''
    }];
    const doc = docOf();
    const pluginSaw = [];
    const app = createApplication({
      autoStart: false, documentRef: doc, adapter: createFakeAdapter({ menus: MENUS, articles: citingArticle, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [{
        extensionKey: 'mod_diagram', title: 'Diagrama da página', position: 'main-bottom', enabled: true, ordering: 1,
        settingsJson: JSON.stringify({ mermaidText: 'graph TD\nA --> B' })
      }],
      getExtensions: async () => [],
      plugins: [loadmodulePlugin, { name: 'probe-citou', group: 'content', events: { onContentPrepare: (text, context) => { if (context.renderModule) pluginSaw.push(context.renderModule('mod_diagram')); return text; } } }],
      importModule: async () => { throw new Error('chave nativa nunca vai ao extension loader'); }
    });
    app.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
    await app.router.navigate('#/article/artigo-diagrama');
    app.stop();
    /* markup preservado na página: raiz section + ganchos + botões reais. */
    assert.match(doc.body.innerHTML, /<section class="mod-mj-mermaid" data-mj-module="mod_mj_mermaid">/, 'o módulo citado mantém a RAIZ section com data-mj-module na página');
    assert.match(doc.body.innerHTML, /<button [^>]*type="button"[^>]*data-mermaid-zoom-in/, 'os botões de zoom sobrevivem como <button type="button">');
    assert.match(doc.body.innerHTML, /<div class="mod-mj-mermaid__target"[^>]*style="width:\s*\d+%"/, 'o width percentual do settings sobrevive no contêiner do SVG');
    assert.match(doc.body.innerHTML, /<pre class="mod-mj-mermaid__source">/, 'o código-fonte do diagrama segue visível no <pre> sanitizado');
    /* o renderModule devolveu string síncrona para o probe (contrato F1b). */
    assert.ok(pluginSaw.every((draw) => typeof draw === 'string' && !(draw instanceof Promise)), 'renderModule devolve string síncrona (contrato F1b para plugins)');
    /* o bind alcançou a citação: com a biblioteca já presente (o contrato
     * de UMA carga por página do módulo — provada no nível-módulo acima,
     * que deixa o carregamento resolvido), o bind DESENHA a instância
     * citada: o render mermaid é chamado e o SVG entra no target da
     * página. A fake library observa as chamadas. */
    const previousMermaid = globalThis.mermaid;
    const renderCalls = [];
    globalThis.mermaid = {
      initialize() {},
      render: (id, text) => { renderCalls.push({ id, text: String(text) }); return Promise.resolve({ svg: `<svg role="img" data-probe="luna">${id}</svg>` }); }
    };
    try {
      const citedDrawDoc = docOf();
      const appBind = createApplication({
        autoStart: false, documentRef: citedDrawDoc, adapter: createFakeAdapter({ menus: MENUS, articles: citingArticle, categories: CATEGORIES }),
        config: { siteName: 'Site' },
        getModuleInstances: async () => [{
          extensionKey: 'mod_diagram', title: 'Diagrama', position: 'main-bottom', enabled: true, ordering: 1,
          settingsJson: JSON.stringify({ mermaidText: 'sequenceDiagram' })
        }],
        getExtensions: async () => [],
        plugins: [loadmodulePlugin],
        importModule: async () => { throw new Error('chave nativa nunca vai ao extension loader'); }
      });
      appBind.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
      /* O body double precisa expor o target/pre da instância citada para
       * o desenho assíncrono do bind: o diagrama acima desenha na página;
       * aqui o mesmo documentDouble acha [data-mj-module] MAS o querySelector
       * interno vem do DOM real do querySelectorAll — devolvemos uma
       * instância COM os nós internos. */
      const source = { textContent: 'sequenceDiagram', setAttribute() {}, getAttribute: () => null };
      const target = { innerHTML: '', classList: { toggle() {} }, setAttribute() {}, querySelector: () => null };
      citedDrawDoc.body.querySelectorAll = (selector) => (selector === '[data-mj-module="mod_mj_mermaid"]' ? [{
        querySelector: (sel) => (sel === '.mod-mj-mermaid__source' ? source : sel === '[data-mermaid-target]' ? target : sel === '[data-mermaid-error]' ? { hidden: true, removeAttribute() {} } : null)
      }] : []);
      await appBind.router.navigate('#/article/artigo-diagrama');
      appBind.stop();
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.ok(renderCalls.length >= 1, 'o bind da navegação DESENHOU a instância citada (render da biblioteca chamado pelo bind pós-navegação)');
      assert.match(target.innerHTML, /data-probe="luna"/, 'o SVG da biblioteca entrou no target da instância na página (fluxo real bind→draw)');
    } finally {
      if (previousMermaid === undefined) delete globalThis.mermaid;
      else globalThis.mermaid = previousMermaid;
    }
  }

  /* (4b) citação SEM instância: bind ainda liga (o diagrama citado desenha
   * sozinho) — e módulo desligado citado não liga nada. */
  {
    const vendorSeenNoInstance = [];
    const noInstanceDoc = {
      body: { innerHTML: '', querySelectorAll: (selector) => (selector === '[data-mj-module="mod_mj_mermaid"]' ? [{ dataset: {} }] : []), querySelector: () => null },
      documentElement: {}, title: '',
      head: { appendChild: (node) => { if (node?.tagName === 'script') vendorSeenNoInstance.push(String(node.src ?? node._src ?? '')); } },
      createElement: (tag) => { const node = { tagName: tag, setAttribute() {}, addEventListener() {}, remove() {} }; if (tag === 'script') Object.defineProperty(node, 'src', { set(v) { node._src = v; }, get() { return node._src ?? ''; } }); return node; },
      baseURI: 'https://site.invalid/', links: []
    };
    const articleOnly = [{
      ...ARTICLES[0], alias: 'so-citacao', introtext: '<p>A</p>{loadmodule mod_mj_mermaid}<p>B</p>', fulltext: ''
    }];
    const app = createApplication({
      autoStart: false, documentRef: noInstanceDoc, adapter: createFakeAdapter({ menus: MENUS, articles: articleOnly, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [],
      getExtensions: async () => [],
      plugins: [loadmodulePlugin],
      importModule: async () => { throw new Error('chave nativa nunca vai ao extension loader'); }
    });
    app.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
    await app.router.navigate('#/article/so-citacao');
    app.stop();
    await new Promise((resolve) => setTimeout(resolve, 50));
    /* render com settings PADRÃO sai vazio (sem mermaidText configurado) —
     * mas o bind do módulo citado não acha instância no DOM ⇒ sem vendor.
     * Este é o contrato real: a citação SEM settings não desenha raiz. */
    assert.ok(!noInstanceDoc.body.innerHTML.includes('data-mj-module="mod_mj_mermaid"'), 'citação com settings padrão vazio não desenha raiz (vazio por design do módulo)');
    assert.equal(vendorSeenNoInstance.filter((src) => src.includes('mermaid.min.js')).length, 0, 'sem desenho citado não há instância para o bind (nenhum vendor)');

    /* Módulo DESLIGADO citado: registro enabled:false desliga o canônico
     * (regra F1a/F2-b) — nada desenha e nada liga. */
    const vendorSeenDisabled = [];
    const disabledDoc = {
      body: { innerHTML: '', querySelectorAll: () => [], querySelector: () => null },
      documentElement: {}, title: '',
      head: { appendChild: (node) => { if (node?.tagName === 'script') vendorSeenDisabled.push(String(node.src ?? node._src ?? '')); } },
      createElement: (tag) => { const node = { setAttribute() {}, addEventListener() {}, remove() {} }; if (tag === 'script') Object.defineProperty(node, 'src', { set(v) { node._src = v; }, get() { return node._src ?? ''; } }); return node; },
      baseURI: 'https://site.invalid/', links: []
    };
    const articleDisabled = [{
      ...ARTICLES[0], alias: 'citado-desligado', introtext: '<p>A</p>{loadmodule mod_diagram}<p>B</p>', fulltext: ''
    }];
    const appDisabled = createApplication({
      autoStart: false, documentRef: disabledDoc, adapter: createFakeAdapter({ menus: MENUS, articles: articleDisabled, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [],
      getExtensions: async () => [{ key: 'mod_mj_mermaid', type: 'Module', enabled: false }],
      plugins: [loadmodulePlugin],
      importModule: async () => { throw new Error('extensão desabilitada não é importada'); }
    });
    appDisabled.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
    await appDisabled.router.navigate('#/article/citado-desligado');
    appDisabled.stop();
    assert.ok(!disabledDoc.body.innerHTML.includes('class="mod-mj-mermaid"'), 'módulo desligado citado não desenha (regra F1a estendida à família)');
    assert.equal(vendorSeenDisabled.filter((src) => src.includes('mermaid.min.js')).length, 0, 'módulo desligado citado não injeta vendor');

    /* Segurança da sanitização na citação: conteúdo hostil no settings do
     * article é bloqueado, e a saída de módulo não vira vetor — o texto com
     * <script> no CORPO do artigo segue escapado/removido. */
    const hostileDoc = { body: { innerHTML: '', querySelectorAll: () => [], querySelector: () => null }, documentElement: {}, title: '', head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, addEventListener() {}, remove() {} }), baseURI: 'https://site.invalid/', links: [] };
    const hostileArticle = [{
      ...ARTICLES[0], alias: 'hostil', introtext: '<p>A</p><script>alert(1)</script>{loadmodule mod_footer}<p onmouseover="alert(2)">B</p>', fulltext: ''
    }];
    const appHostile = createApplication({
      autoStart: false, documentRef: hostileDoc, adapter: createFakeAdapter({ menus: MENUS, articles: hostileArticle, categories: CATEGORIES }),
      config: { siteName: 'Site' },
      getModuleInstances: async () => [],
      getExtensions: async () => [],
      plugins: [loadmodulePlugin],
      importModule: async () => { throw new Error('nada aqui'); }
    });
    appHostile.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
    await appHostile.router.navigate('#/article/hostil');
    appHostile.stop();
    assert.ok(!hostileDoc.body.innerHTML.includes('<script>alert'), 'script no corpo do artigo continua REMOVIDO pela sanitização');
    assert.ok(!hostileDoc.body.innerHTML.includes('onmouseover'), 'handler inline no corpo do artigo continua REMOVIDO');
  }

  console.log('mod diagram F2-c1: arquivos/xml/licença auditados; vendor 5,5 MB carregado SÓ no bind da instância (nem com plugin de conteúdo); chave antiga canoniza; render/classes de origem preservados; citação {loadmodule} mantém markup e bind (revisão Luna)');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runModDiagramTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
