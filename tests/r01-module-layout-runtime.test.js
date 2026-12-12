import assert from 'node:assert/strict';
import { createApplication } from '../src/index.js';
import { createFakeAdapter } from '../src/libraries/minijoomla/infrastructure/fake-adapter.js';
import { packTemplateMetadata } from '../src/libraries/minijoomla/application/template-metadata.js';
import { resolveModuleEntries } from '../src/libraries/minijoomla/modules/dynamic-modules.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/*
 * R-01 (PLANO-R-01 §2.3/§2.4, fase 3 — decisão da revisão adversarial):
 * a escolha de layout por instância de módulo vive no CAMPO INDEPENDENTE
 * `moduleLayout` da linha de MiniJoomlaModuleInstances (camelCase do
 * SharePoint `ModuleLayout`), NUNCA em settingsJson.
 *
 * Bloqueante resolvido: dados PRÉ-R-01 podem conter `moduleLayout` dentro do
 * settingsJson como parâmetro próprio de extensão (string, número, com ou sem
 * settingsSchema) — o runtime NÃO interpreta, NÃO remove e NÃO reduz esses
 * valores: settingsJson chega INTEGRAL ao desenho (original OU layout do
 * template). Sem adivinhar pelo catálogo, sem migração automática.
 *
 * A coluna ausente (sites 0.21 sem provisionamento) devolve `undefined` =
 * sem escolha → default do template se declarado → desenho original. Valor
 * inválido/órfão na COLUNA recua pelo resolvedor do contrato; função que
 * lança/devolve não-string cai no original naquela chamada com aviso
 * genérico. Invólucro (chrome/CSS/margens), bind e cleanup continuam do
 * núcleo/módulo original. Rollback: a coluna com '' ou valor removido
 * restaura o desenho original; a 0.21.0 ignora a coluna (mapper por
 * mapping) e nunca a grava.
 */

const ARTICLES = [
  { id: 1, title: 'Um', alias: 'um', introtext: '<p>intro um</p>', fulltext: '', category: 'noticias', tags: ['guia'], published: true, featured: true, publishUp: '2026-03-01', publishDown: null },
  { id: 2, title: 'Dois', alias: 'dois', introtext: '<p>intro dois</p>', fulltext: '', category: 'noticias', tags: ['guia'], published: true, featured: false, publishUp: '2026-04-01', publishDown: null },
  { id: 3, title: 'Tres', alias: 'tres', introtext: '<p>intro tres</p>', fulltext: '', category: 'noticias', tags: [], published: true, featured: false, publishUp: '2026-05-01', publishDown: null }
];
const CATEGORIES = [{ id: 1, title: 'Notícias', alias: 'noticias', parentId: null, description: '' }];
const MENUS = [
  { id: 1, title: 'Início', path: '/', published: true, ordering: 1 },
  { id: 2, title: 'Notícias', path: '/category/noticias', published: true, ordering: 2 }
];

function documentDouble() {
  const links = [];
  return {
    body: { innerHTML: '', querySelector: () => null, querySelectorAll: () => ([]) },
    documentElement: {}, title: '',
    baseURI: 'https://site.invalid/examples/index.html',
    head: { appendChild: (link) => links.push(link) },
    createElement: () => ({ setAttribute() {}, addEventListener() {}, remove() {} }),
    links
  };
}

const CATALOG = [
  { target: 'module:articles-latest', name: 'default', label: 'Recentes cartão' },
  { target: 'module:articles-latest', name: 'compacto', label: 'Recentes compacto' },
  { target: 'module:mod-mJ-instalado', name: 'default', label: 'Instalado padrão' },
  { target: 'module:mod-mJ-instalado', name: 'lista', label: 'Instalado lista' },
  { target: 'module:menu', name: 'default', label: 'Menu do template' },
  { target: 'module:breadcrumbs', name: 'default', label: 'Breadcrumbs do template' }
];
function templateModule(overrides = {}) {
  const draw = (marker) => () => `<section data-r01-mod="${marker}">`;
  const module = {
    renderShell: ({ content = '', menus = '', breadcrumbs = '', modules = {} } = {}) =>
      `<div data-template="layouts">${content}${menus}${breadcrumbs}${Object.entries(modules).map(([position, html]) => `<div data-mj-position-${position}>${html}</div>`).join('')}</div>`,
    supportsHeader: true,
    headerPositions: ['menu'],
    supportsFooter: true,
    footerPositions: ['footer'],
    layouts: {
      'module:articles-latest': { default: draw('latest-default'), compacto: draw('latest-compacto') },
      'module:mod-mJ-instalado': { default: draw('installed-default'), lista: draw('installed-lista') },
      'module:menu': { default: draw('menu-default') },
      'module:breadcrumbs': { default: draw('breadcrumbs-default') }
    }
  };
  return { ...module, ...overrides, layouts: overrides.layouts ?? module.layouts };
}
const TEMPLATE_ROW = (catalog = CATALOG) => ({
  key: 'layouts', enabled: true,
  entryPointUrl: '/templates/layouts.js',
  positionsJson: '["sidebar","bottom-a","main-bottom","footer"]',
  styles: packTemplateMetadata([], [], undefined, catalog)
});

/** Módulo INSTALADO (extensão Module com settingsSchema simples). */
function installedModuleFixture({ render, bind, schema } = {}) {
  return {
    default: {
      settings: { position: 'sidebar' },
      settingsSchema: schema ?? { limit: 'number' },
      render: render ?? (({ settings = {} } = {}) => `<p class="installed-original" data-limit="${settings.limit ?? '?'}" data-ml="${typeof settings.moduleLayout === 'string' ? settings.moduleLayout : typeof settings.moduleLayout === 'number' ? String(settings.moduleLayout) : ''}">instalado</p>`),
      ...(bind !== undefined ? { bind } : {})
    }
  };
}

function mountSite({ module = templateModule(), catalog = CATALOG, instances = [], extensions = [], installed = null, scope, homeUrl, config = {} } = {}) {
  const doc = documentDouble();
  const app = createApplication({
    documentRef: doc,
    autoStart: false,
    ...(scope ? { scope } : {}),
    ...(homeUrl !== undefined ? { homeUrl, webUrl: '/sites/local' } : {}),
    config: { templateKey: 'layouts', ...config },
    adapter: createFakeAdapter({ articles: ARTICLES, categories: CATEGORIES, menus: MENUS }),
    getModuleInstances: async () => instances,
    getExtensions: async () => extensions,
    getTemplate: async () => [TEMPLATE_ROW(catalog)],
    importModule: async (url) => (String(url).includes('/fixtures/instalado') ? installed : module)
  });
  return { app, doc, html: () => doc.body.innerHTML };
}

/** Linha de instância como o repositório devolve (camelCase por mapping). */
const instance = (overrides = {}) => ({
  id: 1, title: 'Instância', extensionKey: 'articles-latest', position: 'sidebar', ordering: 1, enabled: true, settingsJson: '{}', ...overrides
});

const installedExtension = () => [
  { key: 'mod-mJ-instalado', type: 'Module', enabled: true, entryPointUrl: '/fixtures/instalado.js' }
];

export async function runR01ModuleLayoutRuntimeTests() {
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    await runCases(warnings);
  } finally {
    console.warn = originalWarn;
  }
  console.log('ok - r01 module layout runtime: escolha no campo independente moduleLayout da linha, settingsJson pré-R-01 (string/número, com/sem schema) preservado integral e nunca interpretado, coluna ausente/corrompida/órfã com fallback seguro, embutidos default, bind/cleanup/CSS/invólucro, legacy e pacote somente site');
}

async function runCases(warnings) {
  // 1. PRÉ-R-01 (bloqueante da revisão): `moduleLayout` DENTRO de settingsJson
  //    é parâmetro de extensão — nunca interpretado como escolha, nunca
  //    removido. String e NÚMERO, com e sem schema no módulo registrado.
  for (const [settingsJson, marker] of [
    [JSON.stringify({ limit: 2, moduleLayout: 'compacto' }), 'string'],
    [JSON.stringify({ limit: 2, moduleLayout: 42 }), 'numero'],
    [JSON.stringify({ moduleLayout: { a: 1 } }), 'objeto']
  ]) {
    const seen = [];
    const module = templateModule();
    module.layouts['module:articles-latest'] = {
      default: (context) => { seen.push(context.settings); return '<section data-r01-mod="latest-default">'; },
      compacto: (context) => { seen.push(context.settings); return '<section data-r01-mod="latest-compacto">'; }
    };
    const view = mountSite({ module, instances: [instance({ settingsJson })] });
    await view.app.start();
    await view.app.router.navigate('#/');
    const settings = seen.at(-1);
    assert.ok(settings, `desenho chamado (settingsJson moduleLayout ${marker})`);
    assert.deepEqual(settings.moduleLayout, JSON.parse(settingsJson).moduleLayout, `valor legado preservado INTEGRAL (${marker})`);
    // SEM escolha na coluna → default do template; o legado em settings não
    // elege alternativa (não é adivinhação: precedência padrão do contrato).
    assert.match(view.html(), /data-r01-mod="latest-default"/, `sem coluna: default do template; legado em settings não vira escolha (${marker})`);
    assert.doesNotMatch(view.html(), /latest-compacto/, `legado em settings nunca seleciona alternativa (${marker})`);
    view.app.stop();
  }
  {
    // Módulo INSTALADO com schema e legado moduleLayout string em settings:
    // preservado e transmitiido ao desenho que rodar; SEM coluna e SEM layout
    // do template para a chave, o desenho ORIGINAL roda com settings integrais.
    const installed = installedModuleFixture();
    const module = templateModule({ layouts: { ...templateModule().layouts, 'module:mod-mJ-instalado': { lista: templateModule().layouts['module:mod-mJ-instalado'].lista } } });
    const view = mountSite({ module, extensions: installedExtension(), installed, instances: [instance({ extensionKey: 'mod-mJ-instalado', settingsJson: JSON.stringify({ moduleLayout: 'lista', limit: 4 }) })], catalog: CATALOG.filter((entry) => !(entry.target === 'module:mod-mJ-instalado' && entry.name === 'default')) });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /data-ml="lista"/, 'instalado recebe o valor legado de settings como parâmetro próprio');
    assert.match(view.html(), /installed-original/, 'sem coluna e sem default no template: desenho original da extensão');
    assert.doesNotMatch(view.html(), /installed-lista/, 'legado em settings não elege alternativa (não é escolha)');
    view.app.stop();
  }
  {
    // COM default declarado do template: o default aplica (legado em settings
    // continua sendo parâmetro e chega integral ao desenho substituto).
    const installed = installedModuleFixture();
    const module = templateModule();
    const seen = [];
    module.layouts['module:mod-mJ-instalado'].default = (context) => { seen.push(context.settings); return '<section data-r01-mod="installed-default">'; };
    const view = mountSite({ module, extensions: installedExtension(), installed, instances: [instance({ extensionKey: 'mod-mJ-instalado', settingsJson: JSON.stringify({ moduleLayout: 'lista', limit: 4 }) })] });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /data-r01-mod="installed-default"/, 'default do template aplicado sem coluna');
    assert.ok(seen.some((settings) => settings?.moduleLayout === 'lista' && settings.limit === 4), 'settings legado chega INTEGRAL ao desenho substituto (nunca removido)');
    view.app.stop();
  }
  // 2. CAMPO INDEPENDENTE: coluna moduleLayout da linha seleciona default e
  //    alternativa; settings segue intacto (com e sem moduleLayout dentro).
  {
    const module = templateModule();
    const seen = [];
    module.layouts['module:articles-latest'].compacto = (context) => { seen.push(context.settings); return '<section data-r01-mod="latest-compacto">'; };
    const view = mountSite({ module, instances: [instance({ moduleLayout: 'compacto', settingsJson: JSON.stringify({ limit: 2, moduleLayout: 'compacto' }) })] });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /data-r01-mod="latest-compacto"/, 'coluna moduleLayout seleciona a alternativa');
    assert.ok(seen.length >= 1, 'desenho substituto chamado');
    assert.equal(seen.at(-1).limit, 2, 'settings existentes preservados na chamada do layout');
    assert.equal(seen.at(-1).moduleLayout, 'compacto', 'valor legado de settings SEGUE no render (não é removido pela coluna)');
    view.app.stop();
  }
  {
    // Sem coluna com default declarado no catálogo: default do template.
    const view = mountSite({ instances: [instance()] });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /data-r01-mod="latest-default"/, 'sem coluna e com default declarado: default do template');
    view.app.stop();
  }
  // 3. INSTALADO: coluna moduleLayout elege default e alternativa na PRIMEIRA
  //    navegação (índice reconstruído após o registro da extensão).
  for (const [moduleLayout, marker] of [['', 'installed-default'], ['lista', 'installed-lista']]) {
    const view = mountSite({ extensions: installedExtension(), installed: installedModuleFixture(), instances: [instance({ extensionKey: 'mod-mJ-instalado', ...(moduleLayout ? { moduleLayout } : {}) })] });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), new RegExp(marker), `instalado com coluna ${JSON.stringify(moduleLayout)} aplica ${marker} na primeira navegação`);
    view.app.stop();
  }
  {
    // Sem coluna e nada declarado para a chave no template: desenho da extensão.
    const module = templateModule({ layouts: { ...templateModule().layouts, 'module:mod-mJ-instalado': {} } });
    const view = mountSite({ module, extensions: installedExtension(), installed: installedModuleFixture(), instances: [instance({ extensionKey: 'mod-mJ-instalado' })] });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /installed-original/, 'instalado sem layouts no template usa o desenho da extensão');
    view.app.stop();
  }
  // 4. ROLLBACK/ÓRFÃO na coluna: valor inexistente no catálogo, fora do
  //    padrão e lixo (número é ignorado já na leitura) recuem no default e
  //    depois no original; '' restaura o desenho padrão sem erro.
  for (const moduleLayout of ['nao-existe', 'MAIÚSCULO', 'a'.repeat(41), 42]) {
    const view = mountSite({ instances: [instance({ moduleLayout })] });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /data-r01-mod="latest-default"/, `coluna inválida/órfã (${JSON.stringify(moduleLayout)}) recua no default do template`);
    view.app.stop();
  }
  {
    // Órfão SEM default no template: desenho original do núcleo.
    const module = templateModule({ layouts: { ...templateModule().layouts, 'module:articles-latest': { compacto: () => '<section data-r01-mod="latest-compacto">' } } });
    const view = mountSite({ module, instances: [instance({ moduleLayout: 'nao-existe' })] });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /module-articles-latest/, 'órfão sem default no template cai no desenho original');
    view.app.stop();
  }
  {
    // ROLLBACK: '' na coluna com default declarado volta ao default do
    // template (não à alternativa anterior) — mesma semântica de "padrão".
    const view = mountSite({ instances: [instance({ moduleLayout: '' })] });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /data-r01-mod="latest-default"/, "coluna '' = padrão (default do template)");
    view.app.stop();
  }
  // 5. Erros do desenho substituto: throw e não-string caem no ORIGINAL naquela
  //    chamada com aviso genérico; nenhum outro código do template é chamado.
  {
    const before = warnings.length;
    const module = templateModule({ layouts: { ...templateModule().layouts, 'module:articles-latest': { default: () => { throw new Error('boom'); }, compacto: () => 42 } } });
    const view = mountSite({ module, instances: [instance({ moduleLayout: 'compacto', position: 'bottom-a' })] });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /module-articles-latest/, 'layout que lança/devolve não-string cai no original');
    const slot = (view.html().match(/data-mj-position-bottom-a>[\s\S]*?<\/div>/) ?? [''])[0];
    assert.ok(!slot.includes('data-r01-mod'), 'nenhum layout emitido para o alvo quando o escolhido falha');
    assert.ok(warnings.slice(before).some((args) => String(args[0]).includes('layout de template indisponível')), 'aviso genérico emitido na falha do layout');
    view.app.stop();
  }
  // 6. Invólucro/chrome: layout substitui o desenho; invólucro do núcleo
  //    (moduleClass, moduleBoxStyle) preservado.
  {
    const view = mountSite({
      instances: [instance({ moduleLayout: 'compacto', settingsJson: JSON.stringify({ moduleClass: 'minha-classe', moduleMarginTop: 10, moduleWidth: 50 }) })]
    });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /module minha-classe/, 'invólucro moduleClass preservado com layout aplicado');
    assert.match(view.html(), /class="mj-module-box"[^>]*style="[^"]*display:inline-block/, 'invólucro de posicionamento (moduleBoxStyle) preservado com layout');
    view.app.stop();
  }
  // 7. BIND/CLEANUP: bind do módulo ORIGINAL por chave, com layout aplicado;
  //    cleanup na navegação seguinte.
  {
    const bindCalls = [];
    const cleanups = [];
    const installed = installedModuleFixture({
      render: () => '<p class="installed-original">bind-alvo</p>',
      bind: (root, context) => { bindCalls.push({ root, context }); return () => cleanups.push('instalado'); }
    });
    const view = mountSite({ extensions: installedExtension(), installed, instances: [instance({ extensionKey: 'mod-mJ-instalado' })] });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /data-r01-mod="installed-default"/, 'layout default aplicado na instância com bind');
    assert.ok(bindCalls.length >= 1, 'bind do módulo ORIGINAL chamado com o layout aplicado');
    await view.app.router.navigate('#/search');
    assert.ok(cleanups.includes('instalado'), 'cleanup do módulo original executado na navegação seguinte');
    view.app.stop();
  }
  // 8. EMBUTIDOS (menu/breadcrumbs, só default): escopo full e híbridos.
  {
    const module = templateModule();
    module.layouts['module:menu'] = { default: () => '<nav data-menu-tree data-r01-mod="menu-default"><ul><li>menu do template</li></ul></nav>' };
    module.layouts['module:breadcrumbs'] = { default: () => '<nav data-r01-mod="breadcrumbs-default">trilha do template</nav>' };
    const view = mountSite({ module });
    await view.app.start();
    await view.app.router.navigate('#/category/noticias');
    assert.match(view.html(), /data-r01-mod="menu-default"/, 'menu embutido usa o default do template (full)');
    assert.match(view.html(), /data-r01-mod="breadcrumbs-default"/, 'breadcrumbs embutidos usam o default do template (full)');
    assert.match(view.html(), /data-menu-tree/, 'layout do menu preserva o marcador DOM exigido pelo bindMenuTree');
    view.app.stop();
  }
  {
    const module = templateModule();
    module.layouts['module:menu'] = { default: () => '<nav data-menu-tree data-r01-mod="menu-default">menu</nav>' };
    module.layouts['module:breadcrumbs'] = { default: () => '<nav data-r01-mod="breadcrumbs-default">trilha</nav>' };
    const view = mountSite({ module, scope: 'header', homeUrl: '/sites/local/Home.aspx' });
    await view.app.start();
    assert.match(view.html(), /data-r01-mod="menu-default"/, 'header híbrido: menu embutido com default do template');
    assert.match(view.html(), /data-r01-mod="breadcrumbs-default"/, 'header híbrido: breadcrumbs embutidos com default do template');
    view.app.stop();
  }
  {
    const view = mountSite({ scope: 'footer', homeUrl: '/sites/local/Home.aspx', instances: [instance({ position: 'footer', moduleLayout: 'compacto' })] });
    await view.app.start();
    assert.match(view.html(), /data-r01-mod="latest-compacto"/, 'footer híbrido: instância com alternativa da coluna');
    view.app.stop();
  }
  // 9. CSS por chave de extensão: o mapa do externalStyles continua por chave
  //    com layout aplicado.
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, config: { templateKey: 'layouts' },
      adapter: createFakeAdapter({ articles: ARTICLES, categories: CATEGORIES, menus: MENUS }),
      getModuleInstances: async () => [instance({ extensionKey: 'mod-mJ-instalado', moduleLayout: 'lista' })],
      getExtensions: async () => [{ key: 'mod-mJ-instalado', type: 'Module', enabled: true, entryPointUrl: '/fixtures/instalado.js' }],
      getTemplate: async () => [TEMPLATE_ROW()],
      importModule: async (url) => (String(url).includes('/fixtures/instalado') ? installedModuleFixture() : templateModule()),
      moduleStyles: { 'mod-mJ-instalado': ['/fixtures/estilo.css'] }
    });
    await app.start();
    await app.router.navigate('#/');
    assert.ok(doc.links.some((link) => link.href === 'https://site.invalid/fixtures/estilo.css'), 'CSS da extensão aplicado com o layout do template');
    app.stop();
  }
  // 10. Layout-row: Linha de colunas intacta (alvo recusado no contrato) e
  //     módulo numa coluna com escolha da coluna.
  {
    const rowInstance = {
      id: 9, title: 'Linha', extensionKey: 'layout-row', position: 'main-bottom', ordering: 1, enabled: true,
      settingsJson: JSON.stringify({ columns: 2, column1: 'col-a', column2: 'col-b', gap: 24 })
    };
    const view = mountSite({
      instances: [rowInstance, instance({ position: 'col-a', moduleLayout: 'compacto' })]
    });
    await view.app.start();
    await view.app.router.navigate('#/');
    assert.match(view.html(), /layout-row-grid|grid-template-columns/, 'linha de colunas preservada (module:layout-row recusado)');
    assert.match(view.html(), /data-r01-mod="latest-compacto"/, 'módulo numa coluna usa a escolha da coluna');
    view.app.stop();
  }
  // 11. BUILTIN e LEGADO: template sem catálogo (cassiopeia / sem envelope) não
  //     aplica layouts; legado em settings e coluna em site não provisionado
  //     (undefined) DEVEM devolver o desenho original — nada muda.
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false,
      adapter: createFakeAdapter({ articles: ARTICLES, categories: CATEGORIES, menus: MENUS }),
      getModuleInstances: async () => [instance({ settingsJson: '{"moduleLayout":"compacto"}' })]
    });
    await app.start();
    await app.router.navigate('#/');
    assert.match(doc.body.innerHTML, /module-articles-latest/, 'builtin sem catálogo mantém o desenho original');
    app.stop();
  }
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, config: { templateKey: 'legado' },
      adapter: createFakeAdapter({ articles: ARTICLES, categories: CATEGORIES, menus: MENUS }),
      getModuleInstances: async () => [instance({ settingsJson: JSON.stringify({ limit: 3, moduleLayout: 'compacto' }) })],
      getTemplate: async () => [{ key: 'legado', enabled: true, entryPointUrl: '/templates/legado.js', positionsJson: '["sidebar"]', styles: '' }],
      importModule: async () => ({
        renderShell: ({ content = '', modules = {} } = {}) => `<div data-template="legado">${content}${Object.entries(modules).map(([position, html]) => `<div data-mj-position-${position}>${html}</div>`).join('')}</div>`,
        layouts: { 'module:articles-latest': { compacto: () => '<section data-r01-mod="legacy-compacto">' } }
      })
    });
    await app.start();
    await app.router.navigate('#/');
    assert.doesNotMatch(doc.body.innerHTML, /data-r01-mod/, 'template legado sem catálogo não aplica layouts de módulo');
    assert.match(doc.body.innerHTML, /module-articles-latest/, 'desenho original do módulo preservado com template legado');
    app.stop();
  }
  // 12. RESOLVE MODULE ENTRIES (contrato puro da leitura da coluna):
  //     string propaga; número/objeto/undefined não; settings intacto.
  {
    const rows = [
      instance({ id: 1, moduleLayout: 'compacto' }),
      instance({ id: 2, moduleLayout: 42 }),
      instance({ id: 3, moduleLayout: { a: 1 } }),
      instance({ id: 4 }),
      instance({ id: 5, moduleLayout: '' })
    ];
    const entries = resolveModuleEntries(rows, { route: 'home' }, new Date(), ['sidebar']);
    assert.equal(entries.sidebar.length, 5, 'todas as linhas publicadas viram entradas');
    assert.equal(entries.sidebar[0].moduleLayout, 'compacto', 'string da coluna propagada');
    assert.ok(!('moduleLayout' in entries.sidebar[1]) && !('moduleLayout' in entries.sidebar[2]), 'lixo (número/objeto) NÃO é propagado');
    assert.ok(!('moduleLayout' in entries.sidebar[3]), 'coluna ausente não cria a chave');
    assert.equal(entries.sidebar[4].moduleLayout, '', "string vazia é escolha explícita de padrão");
  }
  // 13. Somente site: fontes do runtime não importam painel (src/administrator).
  {
    for (const file of [
      '../src/libraries/minijoomla/index.js',
      '../src/libraries/minijoomla/modules/registry.js',
      '../src/libraries/minijoomla/modules/dynamic-modules.js',
      '../src/libraries/minijoomla/application/template-runtime.js'
    ]) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      const imports = source.match(/^import[^\n]*from\s+['"]([^'"]+)['"]/gm) ?? [];
      for (const statement of imports) {
        const specifier = statement.match(/from\s+['"]([^'"]+)['"]/)[1];
        assert.ok(!specifier.includes('administrator'), `import fora do painel (${specifier})`);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  runR01ModuleLayoutRuntimeTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
