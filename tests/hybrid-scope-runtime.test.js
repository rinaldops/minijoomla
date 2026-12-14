import assert from 'node:assert/strict';
import { createApplication } from '../src/index.js';

function documentDouble() {
  const links = [];
  return {
    body: { innerHTML: '' }, documentElement: {}, baseURI: 'https://site.invalid/examples/index.html',
    head: { appendChild: (link) => links.push(link) }, createElement: () => ({ setAttribute(name, value) { this[name] = value; }, remove() { links.splice(links.indexOf(this), 1); } }), links
  };
}

const ADAPTER = (menus) => ({
  listMenus: async () => menus,
  listArticles: async () => ({ items: [] }),
  listTags: async () => []
});

const ROUTE_MENUS = [
  { id: 1, title: 'Início', path: '/' },
  { id: 2, title: 'Quem somos', path: '/category/quem-somos' },
  { id: 3, title: 'Nosso time', path: '/article/nosso-time', parentId: 2 },
  { id: 4, title: 'Portal externo', path: 'https://externo.example.com/time', type: 'url' }
];

const footerInstances = [
  { extensionKey: 'footer', title: 'Rodapé do site', position: 'footer', ordering: 2, settingsJson: '{}', enabled: true },
  { extensionKey: 'custom-html', title: 'Link no rodapé', position: 'footer', ordering: 1, settingsJson: JSON.stringify({ html: '<a href="#/article/contato">Fale conosco</a>' }), enabled: true },
  { extensionKey: 'articles-latest', title: 'Recentes', position: 'sidebar', ordering: 1, settingsJson: '{}', enabled: true }
];

const assignedAllOnly = { extensionKey: 'custom-html', title: 'Em toda página', position: 'footer', ordering: 3, settingsJson: JSON.stringify({ html: '<p id="footer-all-pages">Todas</p>' }), enabled: true, assignment: 'all' };
const assignedMenuItem = { extensionKey: 'custom-html', title: 'Só no Nosso time', position: 'footer', ordering: 4, settingsJson: JSON.stringify({ html: '<p id="footer-menu-item">Só aqui</p>' }), enabled: true, assignment: 'only', assignmentJson: JSON.stringify(['menu:3']) };
const assignedOtherItem = { extensionKey: 'custom-html', title: 'Só em outra página', position: 'footer', ordering: 5, settingsJson: JSON.stringify({ html: '<p id="footer-other-item">Outra</p>' }), enabled: true, assignment: 'only', assignmentJson: JSON.stringify(['menu:2']) };

export async function runHybridScopeRuntimeTests() {
  const previousLocation = globalThis.location;
  const warnings = [];
  const previousWarn = console.warn;
  console.warn = (...args) => warnings.push(args.map(String).join(' '));

  // Escopo footer com o template builtin (supportsFooter declarado): a raiz
  // recebe SOMENTE o rodapé; sem router, sem hash, sem document.title.
  {
    const doc = documentDouble();
    globalThis.location = { hash: '#/article/untouched' };
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'footer',
      homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time',
      webUrl: '/sites/local', adapter: ADAPTER(ROUTE_MENUS),
      getModuleInstances: async () => [...footerInstances, assignedAllOnly, assignedMenuItem, assignedOtherItem],
      config: { siteName: 'Time fixture' }
    });
    await app.start();
    const html = doc.body.innerHTML;
    assert.match(html, /data-template-scope="footer"/, 'footer scope renders the template footer');
    assert.match(html, /data-mj-position="footer"/, 'the footer position is rendered');
    assert.doesNotMatch(html, /data-mj-component|site-main|container-footer footer full-width" data-template-region="footer" data-mj-position="footer"><div class="grid-child"><p class="site-credit">|sidebar|breadcrumbs|mod-menu/, 'no component/content/menu in footer scope');
    assert.ok(html.includes('/sites/local/SitePages/NossoTime.aspx#/article/contato'), 'footer links use home-url#/rota');
    assert.ok(html.includes('Fale conosco'), 'footer custom-html module rendered');
    assert.ok(html.includes('Só aqui'), 'module assigned to the activeRoute menu item renders in footer');
    assert.ok(html.includes('Todas'), 'module assigned to all pages renders in footer');
    assert.ok(!html.includes('footer-other-item'), 'module assigned to another menu item stays out');
    assert.ok(!html.includes('Recentes'), 'sidebar module never renders in footer scope');
    assert.equal(globalThis.location.hash, '#/article/untouched', 'footer scope never touches the host hash');
    assert.equal(doc.title, undefined, 'footer scope does not touch document.title');
    app.stop();
  }

  // 0.17.32b, achado 1 da revisão NOSSO-TIME-01: o escopo footer passa ao
  // serviço de estilos as chaves de EXTENSÃO efetivamente renderizadas
  // (entry.name), não as chaves de posição — uma extensão externa na posição
  // footer com moduleStyles próprio recebe o link CSS no documento.
  // (F2-b: a chave precisa ser uma extensão externa GENUÍNA — `camap-v3-*`
  // agora canoniza no nativo migrado e não passa mais pelo extension loader.)
  {
    const doc = documentDouble();
    globalThis.location = { hash: '#/article/untouched' };
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'footer',
      homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time',
      webUrl: '/sites/local', adapter: ADAPTER(ROUTE_MENUS),
      getModuleInstances: async () => [
        { extensionKey: 'third-party-footer', title: 'Rodapé externo', position: 'footer', ordering: 1, settingsJson: '{}', enabled: true }
      ],
      getExtensions: async () => [
        { key: 'third-party-footer', type: 'Module', enabled: true, entryPointUrl: '/extensions/third-party-footer/module.js' }
      ],
      importModule: async () => ({ render: () => '<div>Rendered footer</div>', settings: {} }),
      moduleStyles: { 'third-party-footer': ['/assets/footer.css'] },
      config: { siteName: 'Time fixture' }
    });
    await app.start();
    const html = doc.body.innerHTML;
    assert.ok(html.includes('Rendered footer'), 'external footer extension rendered');
    const cssLinks = doc.links.filter((link) => link.href === 'https://site.invalid/assets/footer.css');
    assert.ok(cssLinks.length > 0, 'the external extension CSS link is applied in footer scope');
    assert.ok(cssLinks.every((link) => link['data-mj-module-style'] === ''), 'the link carries the module style marker');
    app.stop();
  }

  // Escopo footer SEM activeRoute: valem só os módulos atribuídos a todas as páginas.
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'footer',
      homeUrl: '/sites/local/SitePages/NossoTime.aspx',
      webUrl: '/sites/local', adapter: ADAPTER(ROUTE_MENUS),
      getModuleInstances: async () => [...footerInstances, assignedAllOnly, assignedMenuItem, assignedOtherItem],
      config: { siteName: 'Time fixture' }
    });
    await app.start();
    const html = doc.body.innerHTML;
    assert.ok(html.includes('Todas'), 'all-pages module renders without activeRoute');
    assert.ok(!html.includes('Só aqui'), 'menu-item module requires activeRoute');
    app.stop();
  }

  // Escopo footer com template INSTALADO sem supportsFooter: fallback
  // <footer class="minijoomla-footer" data-template-scope="footer"> com o HTML
  // das posições de rodapé.
  {
    const doc = documentDouble();
    const external = { headerPositions: ['menu'], renderShell: (context) => { throw new Error('fallback template must not receive the render call'); } };
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'footer',
      homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time',
      webUrl: '/sites/local', adapter: ADAPTER(ROUTE_MENUS),
      getModuleInstances: async () => footerInstances,
      config: { templateKey: 'external' },
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["footer","sidebar"]' }],
      importModule: async () => external
    });
    await app.start();
    const html = doc.body.innerHTML;
    assert.match(html, /<footer class="minijoomla-footer" data-template-scope="footer">/);
    assert.match(html, /data-mj-position="footer"/, 'fallback renders the declared footer positions');
    assert.ok(html.includes('Fale conosco'), 'fallback carries the footer position HTML');
    assert.ok(!html.includes('Recentes'), 'sidebar module never renders in the footer fallback');
    assert.ok(!html.includes('sidebar-right'), 'fallback has no template shell regions');
    app.stop();
  }

  // Escopo header: activeItem é o nó mais profundo marcado como corrente pela
  // rota; breadcrumbs traz Início (rótulo padrão, rota /) e a trilha completa
  // de ancestrais até o item atual, com links home-url#/rota.
  {
    let received;
    const doc = documentDouble();
    const external = {
      supportsHeader: true, headerPositions: ['menu'],
      renderShell: (context) => { received = context; return '<header></header>'; }
    };
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'header',
      homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time',
      webUrl: '/sites/local', adapter: ADAPTER(ROUTE_MENUS),
      config: { templateKey: 'external' },
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["menu","footer"]' }],
      importModule: async () => external
    });
    await app.start();
    assert.equal(received.scope, 'header');
    assert.deepEqual(received.activeItem, { title: 'Nosso time', path: '/article/nosso-time' }, 'activeItem is the deepest current item');
    assert.match(received.breadcrumbs, /<nav aria-label="Breadcrumb">/);
    assert.match(received.breadcrumbs, /Início/, 'breadcrumb starts with the Início default label');
    assert.match(received.breadcrumbs, /\/sites\/local\/SitePages\/NossoTime\.aspx#\/"/, 'Início links to home-url#/');
    assert.match(received.breadcrumbs, /\/sites\/local\/SitePages\/NossoTime\.aspx#\/category\/quem-somos/, 'ancestor links to home-url#/category/quem-somos');
    assert.match(received.breadcrumbs, /aria-current="page">Nosso time</, 'the current item is the plain aria-current entry');
    assert.ok(!/>Quem somos<\/a>.*>Nosso time</.test(received.breadcrumbs.replace(/\s+/g, ' ')) || received.breadcrumbs.indexOf('quem-somos') < received.breadcrumbs.indexOf('Nosso time'), 'trail order: ancestors before the current item');
    assert.ok(received.breadcrumbs.indexOf('Fale conosco') < 0, 'breadcrumbs come from mod_breadcrumbs, not from modules');
    app.stop();
  }

  // Rota ABSOLUTA de item de menu tipo URL externa: menuPathKey compara a
  // string inteira; o item fica corrente e vira o activeItem do header.
  {
    let received;
    const doc = documentDouble();
    const external = {
      supportsHeader: true, headerPositions: ['menu'],
      renderShell: (context) => { received = context; return '<header></header>'; }
    };
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'header',
      homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: 'https://externo.example.com/time',
      webUrl: '/sites/local', adapter: ADAPTER(ROUTE_MENUS),
      config: { templateKey: 'external' },
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["menu","footer"]' }],
      importModule: async () => external
    });
    await app.start();
    assert.deepEqual(received.activeItem, { title: 'Portal externo', path: 'https://externo.example.com/time' }, 'absolute URL menu item becomes the activeItem');
    assert.ok(received.menus.includes('aria-current="page"'), 'the absolute-URL item is marked current in the menu');
    assert.equal(doc.title, undefined, 'header scope never touches document.title');
    app.stop();
  }

  // Header sem activeRoute: activeItem undefined e só Início no breadcrumb.
  {
    let received;
    const doc = documentDouble();
    const external = {
      supportsHeader: true, headerPositions: ['menu'],
      renderShell: (context) => { received = context; return '<header></header>'; }
    };
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'header',
      homeUrl: '/sites/local/SitePages/NossoTime.aspx',
      webUrl: '/sites/local', adapter: ADAPTER(ROUTE_MENUS),
      config: { templateKey: 'external' },
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["menu","footer"]' }],
      importModule: async () => external
    });
    await app.start();
    assert.equal(received.activeItem, undefined, 'activeItem is undefined without activeRoute');
    assert.ok(received.breadcrumbs.includes('Início'), 'breadcrumb still carries Início');
    assert.ok(!received.breadcrumbs.includes('Nosso time'), 'no current item in the trail without activeRoute');
    app.stop();
  }

  // ===== 0.17.33: o escopo header renderiza as posições de cabeçalho com
  // a atribuição por item de menu — os módulos atribuídos, não um search
  // incondicional. Sem atribuição à posição search, o template não recebe
  // o formulário de busca; com atribuição, recebe.
  {
    const searchInstancesOtherItem = [
      { extensionKey: 'search', title: 'Busca do outro item', position: 'search', ordering: 1, settingsJson: '{}', enabled: true, assignment: 'only', assignmentJson: JSON.stringify(['menu:2']) }
    ];
    let received;
    const doc = documentDouble();
    const external = {
      supportsHeader: true, headerPositions: ['menu', 'search'],
      renderShell: (context) => { received = context; return '<header></header>'; }
    };
    // search atribuído SÓ a outro item de menu: o header da rota híbrida não recebe.
    const otherItemApp = createApplication({
      documentRef: doc, autoStart: false, scope: 'header',
      homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time',
      webUrl: '/sites/local', adapter: ADAPTER(ROUTE_MENUS),
      getModuleInstances: async () => searchInstancesOtherItem,
      config: { templateKey: 'external' },
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["menu","search","footer"]' }],
      importModule: async () => external
    });
    await otherItemApp.start();
    assert.ok(!received.modules.search, 'search assigned to another menu item does not reach the hybrid header');
    otherItemApp.stop();

    // search atribuído a todas as páginas: o header recebe o formulário.
    doc.body.innerHTML = '';
    received = undefined;
    const searchAllPagesApp = createApplication({
      documentRef: doc, autoStart: false, scope: 'header',
      homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time',
      webUrl: '/sites/local', adapter: ADAPTER(ROUTE_MENUS),
      getModuleInstances: async () => [
        { extensionKey: 'search', title: 'Busca de todas as páginas', position: 'search', ordering: 1, settingsJson: '{}', enabled: true, assignment: 'all' }
      ],
      config: { templateKey: 'external' },
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["menu","search","footer"]' }],
      importModule: async () => external
    });
    await searchAllPagesApp.start();
    assert.match(received.modules.search, /form/, 'search assigned to all pages renders in the hybrid header');
    searchAllPagesApp.stop();
  }

  // 0.17.33: extensão externa numa posição de cabeçalho recebe o CSS por
  // CHAVE DE EXTENSÃO (moduleStyles), igual ao escopo footer (achado 1 da
  // revisão NOSSO-TIME-01).
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, scope: 'header',
      homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time',
      webUrl: '/sites/local', adapter: ADAPTER(ROUTE_MENUS),
      getModuleInstances: async () => [
        { extensionKey: 'camap-v3-topbar', title: 'Faixa superior externa', position: 'topbar', ordering: 1, settingsJson: '{}', enabled: true }
      ],
      getExtensions: async () => [
        { key: 'camap-v3-topbar', type: 'Module', enabled: true, entryPointUrl: '/extensions/camap-v3-topbar/module.js' }
      ],
      importModule: async (url) => String(url).endsWith('/template.js')
        ? { renderShell: (context) => `<header topbar-scope>${context.modules.topbar ?? ''}</header>`, supportsHeader: true, headerPositions: ['menu', 'topbar'] }
        : { render: () => '<div>Rendered topbar</div>', settings: {} },
      moduleStyles: { 'camap-v3-topbar': ['/assets/topbar.css'] },
      config: { templateKey: 'external' },
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["menu","topbar","footer"]' }],
    });
    await app.start();
    const html = doc.body.innerHTML;
    assert.ok(html.includes('Rendered topbar'), 'external topbar extension rendered in header scope');
    const cssLinks = doc.links.filter((link) => link.href === 'https://site.invalid/assets/topbar.css');
    assert.ok(cssLinks.length > 0, 'the external extension CSS link is applied in header scope');
    app.stop();
  }

  globalThis.location = previousLocation;
  console.warn = previousWarn;
  assert.deepEqual(warnings.filter((message) => message.includes('data-minijoomla-home-url')), [], 'valid home URLs do not warn');
  console.log('ok - hybrid footer/header scopes render with assignment, fallback template, activeItem, breadcrumbs and absolute URL routes');
}

if (process.argv[1] && new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href === new URL(import.meta.url).href) {
  try { await runHybridScopeRuntimeTests(); }
  catch (error) { console.error(error); process.exitCode = 1; }
}
