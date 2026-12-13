import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createApplication } from '../src/index.js';
import { createModuleRegistry } from '../src/libraries/minijoomla/modules/registry.js';
import { breadcrumbsModule } from '../src/modules/mod_breadcrumbs/mod_breadcrumbs.js';
import { BUILTIN_MODULE_TYPES, NATIVE_MODULE_PACKAGES, moduleTypeCatalog, findModuleType, MODULE_ADVANCED_PARAMS } from '../src/libraries/minijoomla/application/module-catalog.js';
import { BUILTIN_MODULE_KEYS } from '../src/libraries/minijoomla/application/extension-input.js';
import { renderModuleForm } from '../src/administrator/components/com_modules/tmpl/module/edit.js';

/*
 * Breadcrumbs como módulo selecionável (0.24.0, trilha 2): tipo
 * `breadcrumbs` no catálogo com os 3 parâmetros de sempre (showHome,
 * showLast, separator), instância que desenha a MESMA trilha da página e
 * substitui a embutida sem duplicar (escopos full e header), settings
 * funcionando na instância, instância desabilitada não substitui, e HTML de
 * paridade: com settings padrão a instância produz o HTML idêntico ao do
 * breadcrumbs embutido para a mesma rota (sem invólucro extra quando não há
 * margens/largura na aba Avançado).
 */

const MENUS = [
  { id: 1, title: 'Início', path: '/', ordering: 1 },
  { id: 2, title: 'Serviços', path: '/servicos', ordering: 2 },
  { id: 3, title: 'Alfa', path: '/servicos/alfa', parentId: 2, ordering: 1 }
];

const ADAPTER = {
  listMenus: async () => MENUS.map((item) => ({ ...item })),
  listArticles: async () => ({ items: [], total: 0, page: 1, pageSize: 5, pages: 0 }),
  listCategories: async () => [],
  listTags: async () => [],
  getCategory: async (alias) => ({ id: 1, title: 'Serviços', alias })
};

function documentDouble() {
  return { body: { innerHTML: '' }, documentElement: {}, title: '', head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, addEventListener() {} }), baseURI: 'https://site.invalid/' };
}

const BREADCRUMB_NAV_RE = /<nav aria-label="Breadcrumb"[\s\S]*?<\/nav>/g;
const firstBreadcrumbNav = (html) => /<nav aria-label="Breadcrumb"[\s\S]*?<\/nav>/.exec(String(html ?? ''))?.[0] ?? '';
/* O ordinal dos submenus do menu é global ao processo (instância e embutido
 * nunca coexistem na mesma página); a comparação de páginas inteiras o neutraliza. */
const neutralizeMenuOrdinal = (html) => String(html ?? '').replace(/mj-menu-\d+-sub-/g, 'mj-menu-N-sub-');

function instance(overrides = {}) {
  return { extensionKey: 'breadcrumbs', title: 'Trilha', position: 'breadcrumbs', ordering: 1, enabled: true, settingsJson: '{}', ...overrides };
}

export async function runBreadcrumbsModuleTests() {
  /* (a) O tipo aparece no catálogo selecionável, com os 3 parâmetros e a aba Avançado. */
  const type = findModuleType(moduleTypeCatalog([]), 'breadcrumbs');
  assert.ok(type, 'tipo breadcrumbs no catálogo');
  assert.equal(type.title, 'Breadcrumbs');
  assert.equal(type.description, 'Trilha de navegação do site.');
  assert.ok(type.builtin, 'breadcrumbs é nativo');
  assert.deepEqual(type.params.map((param) => [param.name, param.type, param.default]),
    [['showHome', 'checkbox', true], ['showLast', 'checkbox', true], ['separator', 'text', '']],
    'os mesmos 3 parâmetros que a entrada avulsa de NATIVE_MODULE_PACKAGES declarava');
  const pkg = NATIVE_MODULE_PACKAGES.find((module) => module.folder === 'mod_breadcrumbs');
  assert.ok(pkg, 'pacote mod_breadcrumbs continua em NATIVE_MODULE_PACKAGES');
  // F1a: chave canônica mod_breadcrumbs; a antiga `breadcrumbs` segue resolvendo pelo catálogo acima.
  assert.equal(pkg.key, 'mod_breadcrumbs');
  assert.deepEqual(pkg.params.map((param) => [param.name, param.type, param.default]), type.params.map((param) => [param.name, param.type, param.default]), 'contrato igual ao do pacote');
  assert.equal(NATIVE_MODULE_PACKAGES.filter((module) => module.folder === 'mod_breadcrumbs').length, 1, 'sem duplicação do pacote');
  assert.equal(NATIVE_MODULE_PACKAGES.length, BUILTIN_MODULE_TYPES.length, 'o número de pacotes nativos gerados não muda (todos vêm de BUILTIN_MODULE_TYPES)');
  assert.ok(BUILTIN_MODULE_KEYS.includes('mod_breadcrumbs'), 'chave mod_breadcrumbs no BUILTIN_MODULE_KEYS');
  assert.ok(BUILTIN_MODULE_TYPES.some((entry) => entry.key === 'mod_breadcrumbs'), 'tipo mod_breadcrumbs no BUILTIN_MODULE_TYPES');
  {
    // A aba Avançado vale para ele como para qualquer tipo nativo.
    const positions = { template: 'cassiopeia', positions: ['breadcrumbs'], all: ['breadcrumbs', 'sidebar'], columns: [] };
    const html = renderModuleForm({
      isNew: false, typeKey: 'breadcrumbs', type: { key: 'breadcrumbs', title: 'Breadcrumbs', params: type.params },
      catalog: [], positions, menu: [], categories: [], settings: {}, paramValues: {},
      state: 'published', tokens: new Set(), initialDates: { publishUp: '', publishDown: '' },
      values: { title: 'Trilha', position: 'breadcrumbs', ordering: 0, showTitle: true }, legacyScope: false,
      legacyPlan: { convertible: false, reason: 'unsupported-kind' }, link: (path) => `#${path}`
    });
    assert.match(html, /id="admin-tab-module-advanced-label"[^>]*>Avançado</, 'aba Avançado no formulário de breadcrumbs');
    const panel = html.slice(html.indexOf('id="admin-tab-module-advanced-panel"'));
    for (const field of MODULE_ADVANCED_PARAMS) assert.ok(panel.includes(`name="param:${field.name}"`), `campo Avançado ${field.name}`);
  }
  console.log('ok - catálogo: tipo breadcrumbs selecionável com showHome/showLast/separator, pacote único e aba Avançado');

  /* (b) Com uma instância em `breadcrumbs`, a página tem UMA trilha só e o embutido sai. */
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
      getModuleInstances: async () => [instance()]
    });
    app.router.routes = [{ name: 'category', pattern: /^\/category\/([^/]+)$/, keys: ['alias'] }];
    await app.router.navigate('#/category/servicos');
    const html = doc.body.innerHTML;
    const navs = html.match(BREADCRUMB_NAV_RE) ?? [];
    assert.equal(navs.length, 1, 'com instância: exatamente uma trilha na página (o embutido sai)');
    assert.ok(html.includes('data-mj-position="breadcrumbs"'), 'a instância é desenhada na posição breadcrumbs');
    app.stop();
  }
  console.log('ok - escopo full: com instância a página tem uma trilha só (o embutido não é passado)');

  /* (c) Sem instância, o HTML da página é idêntico ao de antes. */
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
      getModuleInstances: async () => []
    });
    app.router.routes = [{ name: 'category', pattern: /^\/category\/([^/]+)$/, keys: ['alias'] }];
    await app.router.navigate('#/category/servicos');
    const html = doc.body.innerHTML;
    const navs = html.match(BREADCRUMB_NAV_RE) ?? [];
    assert.equal(navs.length, 1, 'sem instância: a trilha embutida aparece uma vez na região própria do template');
    // Omitido com componentVisible:false, como antes.
    {
      const docHidden = documentDouble();
      const appHidden = createApplication({
        documentRef: docHidden, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
        getModuleInstances: async () => []
      });
      appHidden.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
      await appHidden.router.navigate('#/');
      assert.equal((docHidden.body.innerHTML.match(BREADCRUMB_NAV_RE) ?? []).length, 0, 'sem instância e componentVisible:false: embutido omitido como antes');
      appHidden.stop();
    }
    app.stop();
  }
  console.log('ok - escopo full: sem instância o HTML é idêntico ao de antes (embutido uma vez, omitido com componentVisible:false)');

  /* (d) A instância com settings padrão produz HTML idêntico ao embutido. */
  {
    // O caminho real: a instância desenhada pelo shell usa o MESMO crumbs da página.
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
      getModuleInstances: async () => [instance()]
    });
    app.router.routes = [{ name: 'category', pattern: /^\/category\/([^/]+)$/, keys: ['alias'] }];
    await app.router.navigate('#/category/servicos');
    const pageHtml = doc.body.innerHTML;
    const instanceNav = firstBreadcrumbNav(pageHtml);
    assert.ok(instanceNav, 'a instância desenha a trilha');
    // O embutido para a MESMA rota (mesma página sem instância) — o HTML tem que
    // ser idêntico, sem invólucro a mais (settings padrão, sem Avançado).
    const docBuiltin = documentDouble();
    const appBuiltin = createApplication({
      documentRef: docBuiltin, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
      getModuleInstances: async () => []
    });
    appBuiltin.router.routes = [{ name: 'category', pattern: /^\/category\/([^/]+)$/, keys: ['alias'] }];
    await appBuiltin.router.navigate('#/category/servicos');
    const builtinNav = firstBreadcrumbNav(docBuiltin.body.innerHTML);
    assert.ok(builtinNav, 'o embutido desenha a trilha sem instância');
    assert.equal(instanceNav, builtinNav, 'HTML da instância idêntico ao do embutido para a mesma rota (settings padrão)');
    assert.ok(!instanceNav.includes('mj-module-box'), 'sem invólucro a mais quando a instância não tem margens/largura no Avançado');
    app.stop();
    appBuiltin.stop();
  }
  // Direto pelo registry: a MESMA chamada do embutido e da instância.
  {
    const registry = createModuleRegistry().register('breadcrumbs', breadcrumbsModule);
    const items = [{ label: 'Início', href: '#/' }, { label: 'Serviços', href: '#/category/servicos' }, { label: 'Alfa' }];
    const instanceHtml = registry.renderPosition('breadcrumbs', [{ name: 'breadcrumbs', title: 'Trilha', position: 'breadcrumbs', order: 1, settings: {}, showTitle: false }], { items });
    const builtinHtml = registry.render('breadcrumbs', { items });
    assert.equal(instanceHtml, builtinHtml, 'renderPosition sem opções do Avançado devolve o HTML puro do embutido');
  }
  console.log('ok - paridade: instância com settings padrão produz HTML idêntico ao embutido, sem invólucro extra');

  /* (e) showHome:false, showLast:false e separator funcionam na instância. */
  {
    const registry = createModuleRegistry().register('breadcrumbs', breadcrumbsModule);
    const items = [{ label: 'Início', href: '#/' }, { label: 'Serviços', href: '#/servicos' }, { label: 'Alfa' }];
    const draw = (settings) => registry.renderPosition('breadcrumbs', [{ name: 'breadcrumbs', title: 'Trilha', position: 'breadcrumbs', order: 1, settings, showTitle: false }], { items });
    const showHomeOff = draw({ showHome: false });
    assert.ok(!showHomeOff.includes('Início'), 'showHome:false omite o item Início');
    assert.ok(showHomeOff.includes('Serviços') && showHomeOff.includes('Alfa'), 'os demais itens seguem');
    const showLastOff = draw({ showLast: false });
    assert.ok(!showLastOff.includes('Alfa'), 'showLast:false omite o último item');
    assert.ok(showLastOff.includes('aria-current="page"'), 'o item corrente vira o último visível (contrato do renderDefault)');
    const withSeparator = draw({ separator: '»' });
    assert.ok(withSeparator.includes('class="divider"'), 'separator desenha os divisores');
    assert.ok(withSeparator.includes('aria-hidden="true"'), 'divisor marcado como decorativo');
    assert.equal((withSeparator.match(/class="divider"/g) ?? []).length, 2, 'um divisor entre cada par de itens (3 itens = 2 divisores), nenhum após o último');
  }
  console.log('ok - settings da instância: showHome, showLast e separator funcionam');

  /* (f) No escopo header, a instância numa posição de cabeçalho substitui o embutido;
   * numa posição que não é de cabeçalho, não há substituição no escopo header. */
  {
    let received;
    const external = {
      supportsHeader: true, headerPositions: ['breadcrumbs'],
      renderShell: (context) => { received = context; return '<header></header>'; }
    };
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'header',
      homeUrl: '/sites/local/SitePages/Default.aspx', activeRoute: '/servicos/alfa',
      webUrl: '/sites/local', adapter: ADAPTER, config: { siteName: 'Fixture', templateKey: 'external' },
      getModuleInstances: async () => [instance()],
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["breadcrumbs","footer"]' }],
      importModule: async () => external
    });
    await app.start();
    assert.equal(received.breadcrumbs, '', 'header: com instância em posição de cabeçalho, o embutido NÃO é passado ao template');
    assert.ok(firstBreadcrumbNav(received.modules.breadcrumbs), 'header: a instância é desenhada na posição de módulo');
    app.stop();
  }
  {
    // Posição que NÃO é de cabeçalho: sem substituição no escopo header.
    let received;
    const external = {
      supportsHeader: true, headerPositions: ['menu'],
      renderShell: (context) => { received = context; return '<header></header>'; }
    };
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'header',
      homeUrl: '/sites/local/SitePages/Default.aspx', activeRoute: '/servicos/alfa',
      webUrl: '/sites/local', adapter: ADAPTER, config: { siteName: 'Fixture', templateKey: 'external' },
      getModuleInstances: async () => [instance({ position: 'top-a' })],
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["menu","top-a","footer"]' }],
      importModule: async () => external
    });
    await app.start();
    assert.ok(firstBreadcrumbNav(received.breadcrumbs), 'header: instância fora das posições de cabeçalho não substitui o embutido');
    assert.ok(!firstBreadcrumbNav(received.modules['top-a'] ?? ''), 'header: a instância fora das posições de cabeçalho nem é desenhada no escopo');
    app.stop();
  }
  {
    // Revisão da trilha 2: a trilha vai SÓ para a instância de breadcrumbs. Um
    // articles-category na MESMA posição de cabeçalho (que também lê `items`)
    // não pode receber os objetos {label, href} da trilha como artigos.
    let received;
    const external = {
      supportsHeader: true, headerPositions: ['breadcrumbs'],
      renderShell: (context) => { received = context; return '<header></header>'; }
    };
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'header',
      homeUrl: '/sites/local/SitePages/Default.aspx', activeRoute: '/servicos/alfa',
      webUrl: '/sites/local', adapter: ADAPTER, config: { siteName: 'Fixture', templateKey: 'external' },
      getModuleInstances: async () => [instance({ ordering: 1 }), instance({ extensionKey: 'articles-category', title: 'Categoria', ordering: 2 })],
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["breadcrumbs","footer"]' }],
      importModule: async () => external
    });
    await app.start();
    const position = received.modules.breadcrumbs;
    assert.ok(firstBreadcrumbNav(position), 'header: a instância de breadcrumbs desenha a trilha');
    assert.doesNotMatch(position, /\/article\/undefined/, 'header: articles-category co-localizado não recebe a trilha como artigos');
    /* Sem `items` próprios, o articles-category mostra o estado vazio — prova que não recebeu a trilha. */
    const crumbAt = position.indexOf('aria-label="Breadcrumb"');
    const categoryAt = position.indexOf('Nenhum artigo nesta categoria.');
    assert.ok(categoryAt >= 0, 'header: articles-category co-localizado desenha o próprio estado vazio');
    assert.ok(crumbAt >= 0 && crumbAt < categoryAt, 'header: a ordem das instâncias na posição é preservada (breadcrumbs antes, ordering 1 < 2)');
    app.stop();
  }
  console.log('ok - escopo header: instância em posição de cabeçalho substitui; fora delas, o embutido segue');

  /* (g) Instância desabilitada não substitui. */
  {
    const renderDisabled = async () => {
      const doc = documentDouble();
      const app = createApplication({
        documentRef: doc, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
        getModuleInstances: async () => [instance({ enabled: false })]
      });
      app.router.routes = [{ name: 'category', pattern: /^\/category\/([^/]+)$/, keys: ['alias'] }];
      await app.router.navigate('#/category/servicos');
      app.stop();
      return doc.body.innerHTML;
    };
    const renderEmpty = async () => {
      const doc = documentDouble();
      const app = createApplication({
        documentRef: doc, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
        getModuleInstances: async () => []
      });
      app.router.routes = [{ name: 'category', pattern: /^\/category\/([^/]+)$/, keys: ['alias'] }];
      await app.router.navigate('#/category/servicos');
      app.stop();
      return doc.body.innerHTML;
    };
    const [disabledHtml, emptyHtml] = [await renderDisabled(), await renderEmpty()];
    const navs = disabledHtml.match(BREADCRUMB_NAV_RE) ?? [];
    assert.equal(navs.length, 1, 'instância desabilitada: só a trilha embutida na página');
    assert.equal(neutralizeMenuOrdinal(disabledHtml), neutralizeMenuOrdinal(emptyHtml), 'página com instância desabilitada é idêntica à página sem nenhuma instância');
  }
  {
    // Escopo header: desabilitada também não substitui.
    let received;
    const external = {
      supportsHeader: true, headerPositions: ['breadcrumbs'],
      renderShell: (context) => { received = context; return '<header></header>'; }
    };
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'header',
      homeUrl: '/sites/local/SitePages/Home.aspx', activeRoute: '/servicos/alfa',
      webUrl: '/sites/local', adapter: ADAPTER, config: { siteName: 'Fixture', templateKey: 'external' },
      getModuleInstances: async () => [instance({ enabled: false })],
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["breadcrumbs","footer"]' }],
      importModule: async () => external
    });
    await app.start();
    assert.ok(firstBreadcrumbNav(received.breadcrumbs), 'header: instância desabilitada não substitui o embutido');
    app.stop();
  }
  console.log('ok - instância desabilitada não substitui o embutido (full e header)');

  console.log('breadcrumbs as module: 7 grupos de testes aprovados');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runBreadcrumbsModuleTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
