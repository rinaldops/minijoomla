import assert from 'node:assert/strict';
import { createModuleRegistry } from '../src/libraries/minijoomla/modules/registry.js';
import { createApplication } from '../src/index.js';

/*
 * 0.18.0 — Comportamento de módulo no navegador (`bind`): o host chama
 * `bind(body, ctx)` uma vez por chave renderizada depois de inserir o HTML,
 * guarda a limpeza devolvida e a executa antes da próxima renderização.
 * Falhas de um módulo (exceção ou retorno não-função) nunca derrubam a página
 * nem o `bind` dos outros módulos.
 */

function documentDouble() {
  return { body: { innerHTML: '' }, documentElement: {}, head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, addEventListener() {} }), baseURI: 'https://site.invalid/' };
}

const ADAPTER = {
  listMenus: async () => [],
  listTags: async () => [],
  listArticles: async () => ({ items: [] })
};

function renderHomeApp({ documentRef, importModule, getModuleInstances, webUrl = '/sites/exemplo' } = {}) {
  return createApplication({
    autoStart: false, documentRef, adapter: ADAPTER, webUrl,
    config: { homeShowComponent: false },
    getModuleInstances,
    getExtensions: async () => [
      { key: 'mod-mJ-interativo', type: 'Module', enabled: true, entryPointUrl: '/fixtures/interativo.js' },
      { key: 'mod-mJ-estatico', type: 'Module', enabled: true, entryPointUrl: '/fixtures/estatico.js' },
      { key: 'mod-mJ-quebrado', type: 'Module', enabled: true, entryPointUrl: '/fixtures/quebrado.js' },
      { key: 'mod-mJ-inativo', type: 'Module', enabled: false, entryPointUrl: '/fixtures/inativo.js' }
    ],
    importModule
  });
}

export async function runModuleBindTests() {
  const previousWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.map(String).join(' '));

  try {
    // 1. register: `bind` presente e não-função é recusado; sem `bind` é aceito.
    const registry = createModuleRegistry();
    assert.throws(() => registry.register('invalido', { settings: {}, render: () => '', bind: 'não é função' }), /Módulo inválido: invalido/);
    assert.doesNotThrow(() => registry.register('sem-bind', { settings: {}, render: () => '' }));
    assert.equal(typeof registry.bind('ausente', null, {}), 'function');

    // 2. registry.bind é noop para ausente/desabilitado/sem bind e isola exceção.
    registry.register('com-bind', { settings: {}, render: () => '', bind: () => () => 'limpo' });
    registry.register('desabilitado', { settings: {}, render: () => '', enabled: false, bind: () => () => 'nao-deve' });
    registry.register('lanca', { settings: {}, render: () => '', bind: () => { throw new Error('boom'); } });
    registry.register('sem-cleanup', { settings: {}, render: () => '', bind: () => 'não é função' });
    assert.equal(registry.bind('ausente', null, {})(), undefined);
    assert.equal(registry.bind('desabilitado', null, {})(), undefined);
    assert.equal(typeof registry.bind('sem-bind', null, {}), 'function');
    assert.equal(registry.bind('com-bind', null, {})(), 'limpo');
    registry.bind('lanca', null, {});
    assert.ok(warnings.some((message) => message.includes('ligar o comportamento')), 'bind que lança emite aviso genérico');
    assert.equal(typeof registry.bind('sem-cleanup', null, {}), 'function');
    warnings.length = 0;

    // 3. Página completa: bind chamado um vez por chave renderizada, com o body
    // e com ctx.webUrl; módulo inativo/ausente da página não é chamado; a
    // limpeza roda antes da renderização seguinte (outra rota).
    {
      const documentRef = documentDouble();
      const bindCalls = [];
      const cleanups = [];
      const importModule = async (url) => {
        if (url === '/fixtures/interativo.js') return { default: {
          settings: {},
          render: () => '<div data-mj-module="mod-mJ-interativo">Interativo</div>',
          bind: (root, context) => { bindCalls.push({ key: 'interativo', root, context }); return () => cleanups.push('interativo'); }
        } };
        if (url === '/fixtures/estatico.js') return { default: {
          settings: {},
          render: () => '<div>Estático</div>',
          bind: () => { bindCalls.push({ key: 'estatico' }); return () => cleanups.push('estatico'); }
        } };
        if (url === '/fixtures/quebrado.js') return { default: {
          settings: {},
          render: () => '<div>Quebrado</div>',
          bind: () => { bindCalls.push({ key: 'quebrado' }); throw new Error('boom'); }
        } };
        throw new Error(`import inesperado: ${url}`);
      };
      const instances = [
        { extensionKey: 'mod-mJ-interativo', position: 'bottom-a', enabled: true, settingsJson: '{}' },
        { extensionKey: 'mod-mJ-estatico', position: 'bottom-a', enabled: true, settingsJson: '{}' },
        { extensionKey: 'mod-mJ-quebrado', position: 'bottom-b', enabled: true, settingsJson: '{}' },
        { extensionKey: 'mod-mJ-inativo', position: 'bottom-b', enabled: true, settingsJson: '{}' }
      ];
      const app = renderHomeApp({ documentRef, importModule, getModuleInstances: async () => instances });
      try {
        documentRef.body.innerHTML = 'resíduo anterior';
        await app.router.navigate('#/');
        assert.ok(documentRef.body.innerHTML.includes('Interativo'), 'a página renderiza o módulo com bind');
        assert.ok(documentRef.body.innerHTML.includes('Estático'), 'a página renderiza o módulo estático');
        assert.equal(bindCalls.length, 3, 'bind chamado uma vez por chave renderizada (interativo, estático, quebrado)');
        assert.equal(bindCalls.filter((call) => call.key === 'interativo').length, 1, 'módulo ativo chamado exatamente uma vez');
        assert.equal(bindCalls.filter((call) => call.key === 'inativo').length, 0, 'módulo inativo não é chamado');
        assert.equal(bindCalls[0].root, documentRef.body, 'bind recebe o body');
        assert.equal(bindCalls[0].context.webUrl, '/sites/exemplo', 'ctx.webUrl correto');
        assert.ok(bindCalls[0].context.articleLink && bindCalls[0].context.link && bindCalls[0].context.sanitizeEditorHtml, 'ctx traz link/articleLink/sanitizeEditorHtml');
        assert.ok(warnings.some((message) => message.includes('ligar o comportamento')), 'bind que lança emite aviso genérico');
        assert.ok(cleanups.length === 0, 'limpeza ainda não rodou');
        warnings.length = 0;
        await app.router.navigate('#/search');
        assert.deepEqual(cleanups.sort(), ['estatico', 'interativo'], 'limpezas rodam antes da renderização seguinte');
        assert.equal(bindCalls.filter((call) => call.key === 'interativo').length, 2, 'nova navegação chama bind de novo');
      } finally { app.stop(); }
      assert.deepEqual([...new Set(cleanups)].sort(), ['estatico', 'interativo'], 'stop também executa as limpezas pendentes');
    }

    // 4. render de módulo comum recebe categories (sem articles-categories) e
    // webUrl; fora do articles-categories a lista vem da lista plana do adapter
    // (UM listCategories, SEM contagem por categoria) e sem `count`.
    {
      const documentRef = documentDouble();
      const contexts = [];
      const articleCalls = [];
      const importModule = async () => ({ default: {
        settings: {},
        render: (context) => { contexts.push(context); return '<div>Sonda</div>'; },
        bind: () => () => {}
      } });
      const app = createApplication({
        autoStart: false, documentRef, webUrl: '/sites/exemplo',
        adapter: {
          listMenus: async () => [], listTags: async () => [],
          listArticles: async (options = {}) => { articleCalls.push(options); return { items: [], total: 0, page: 1, pageSize: options.pageSize ?? 50, pages: 0 }; },
          listCategories: async () => [
            { id: 2, title: 'Filha', alias: 'filha', parentId: 1, description: 'desc filha' },
            { id: 1, title: 'Raiz', alias: 'raiz', parentId: null, description: 'desc raiz' }
          ]
        },
        config: { homeShowComponent: false },
        getModuleInstances: async () => [{ extensionKey: 'mod-mJ-interativo', position: 'top-a', enabled: true, settingsJson: '{}' }],
        getExtensions: async () => [{ key: 'mod-mJ-interativo', type: 'Module', enabled: true, entryPointUrl: '/fixtures/interativo.js' }],
        importModule
      });
      try {
        await app.router.navigate('#/');
        assert.equal(contexts.length, 1);
        assert.equal(contexts[0].webUrl, '/sites/exemplo', 'render recebe webUrl');
        assert.deepEqual(contexts[0].categories, [
          { id: 2, title: 'Filha', alias: 'filha', parentId: 1, description: 'desc filha' },
          { id: 1, title: 'Raiz', alias: 'raiz', parentId: null, description: 'desc raiz' }
        ], 'categories vem da lista plana (id/title/alias/parentId/description), sem count');
        assert.ok(contexts[0].categories.every((category) => !('count' in category)), 'sem articles-categories não há count');
        assert.ok(articleCalls.every((options) => !Object.hasOwn(options, 'category')), 'sem articles-categories não há chamada de contagem por categoria');
      } finally { app.stop(); }
    }

    // 4b. COM articles-categories na página: mantém o comportamento anterior —
    // árvore achatada com count (uma contagem por categoria) e ordenação da árvore.
    {
      const documentRef = documentDouble();
      const contexts = [];
      const articleCalls = [];
      const probeModule = {
        settings: {},
        render: (context) => { contexts.push(context); return '<div>Sonda</div>'; },
        bind: () => () => {}
      };
      const app = createApplication({
        autoStart: false, documentRef, webUrl: '/sites/exemplo',
        adapter: {
          listMenus: async () => [], listTags: async () => [],
          listArticles: async (options = {}) => { articleCalls.push(options); return { items: [], total: Object.hasOwn(options, 'category') ? 3 : 0, page: 1, pageSize: options.pageSize ?? 50, pages: 0 }; },
          listCategories: async () => [
            { id: 1, title: 'Raiz', alias: 'raiz', parentId: null, description: 'desc raiz' },
            { id: 2, title: 'Filha', alias: 'filha', parentId: 1, description: 'desc filha' }
          ]
        },
        config: { homeShowComponent: false },
        getModuleInstances: async () => [
          { extensionKey: 'articles-categories', position: 'top-a', enabled: true, settingsJson: '{}' },
          { extensionKey: 'mod-mJ-interativo', position: 'top-a', enabled: true, settingsJson: '{}' }
        ],
        getExtensions: async () => [
          { key: 'articles-categories', type: 'Module', enabled: true, entryPointUrl: 'native:articles-categories' },
          { key: 'mod-mJ-interativo', type: 'Module', enabled: true, entryPointUrl: '/fixtures/interativo.js' }
        ],
        importModule: async (url) => (url === 'native:articles-categories' ? { default: { settings: {}, render: () => '<div>Categorias</div>' } } : { default: probeModule })
      });
      try {
        await app.router.navigate('#/');
        assert.ok(contexts.length >= 1, 'o módulo sonda renderizou');
        assert.ok(articleCalls.some((options) => Object.hasOwn(options, 'category') && options.pageSize === 1), 'com articles-categories há contagem por categoria');
        assert.deepEqual(contexts[0].categories, [
          { id: 1, title: 'Raiz', alias: 'raiz', parentId: null, description: 'desc raiz', count: 3 },
          { id: 2, title: 'Filha', alias: 'filha', parentId: 1, description: 'desc filha', count: 3 }
        ], 'com articles-categories a árvore achatada mantém count e ordem da árvore');
      } finally { app.stop(); }
    }

    // 5. listCategories falhando: categories: [] sem derrubar a página.
    {
      const documentRef = documentDouble();
      const contexts = [];
      const importModule = async () => ({ default: { settings: {}, render: (context) => { contexts.push(context); return '<div>Sonda</div>'; } } });
      const app = createApplication({
        autoStart: false, documentRef, webUrl: '/sites/exemplo',
        adapter: {
          listMenus: async () => [], listTags: async () => [], listArticles: async () => ({ items: [] }),
          listCategories: async () => { throw new Error('boom'); }
        },
        config: { homeShowComponent: false },
        getModuleInstances: async () => [{ extensionKey: 'mod-mJ-interativo', position: 'top-a', enabled: true, settingsJson: '{}' }],
        getExtensions: async () => [{ key: 'mod-mJ-interativo', type: 'Module', enabled: true, entryPointUrl: '/fixtures/interativo.js' }],
        importModule
      });
      try {
        await app.router.navigate('#/');
        assert.ok(documentRef.body.innerHTML.includes('Sonda'), 'página renderiza mesmo com listCategories quebrado');
        assert.deepEqual(contexts[0].categories, [], 'categories chega vazia quando a fonte falha');
      } finally { app.stop(); }
    }

    // 6. Escopo híbrido FOOTER: módulo com bind renderizado na posição footer
    // recebe bind(body, ctx) DEPOIS do HTML no DOM, com o ctx completo; a
    // limpeza roda na navegação seguinte (a mesma do renderFooterOnly).
    {
      const previousLocation = globalThis.location;
      globalThis.location = { hash: '#/article/untouched' };
      const documentRef = documentDouble();
      const bindCalls = [];
      const cleanups = [];
      const importModule = async () => ({ default: {
        settings: {},
        render: () => '<div data-mj-module="mod-mJ-interativo">Rodapé interativo</div>',
        bind: (root, context) => { bindCalls.push({ root, context, htmlNoMomento: documentRef.body.innerHTML }); return () => cleanups.push('footer'); }
      } });
      const app = createApplication({
        documentRef, autoStart: false, scope: 'footer',
        homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time',
        webUrl: '/sites/local', adapter: ADAPTER,
        config: { siteName: 'Time fixture' },
        getModuleInstances: async () => [{ extensionKey: 'mod-mJ-interativo', title: 'Rodapé interativo', position: 'footer', ordering: 1, settingsJson: '{}', enabled: true }],
        getExtensions: async () => [{ key: 'mod-mJ-interativo', type: 'Module', enabled: true, entryPointUrl: '/fixtures/interativo.js' }],
        importModule
      });
      try {
        await app.start();
        assert.ok(bindCalls.length === 1, 'footer: bind chamado uma vez');
        assert.ok(bindCalls[0].htmlNoMomento.includes('Rodapé interativo'), 'footer: o HTML do módulo já está no DOM quando o bind roda');
        assert.equal(bindCalls[0].root, documentRef.body, 'footer: bind recebe o body');
        assert.equal(bindCalls[0].context.webUrl, '/sites/local', 'footer: ctx.webUrl correto');
        assert.ok(bindCalls[0].context.articleLink && bindCalls[0].context.link && bindCalls[0].context.sanitizeEditorHtml, 'footer: ctx traz link/articleLink/sanitizeEditorHtml');
        assert.equal(typeof bindCalls[0].context.timezone, 'string', 'footer: ctx traz timezone');
        assert.equal(bindCalls[0].context.siteName, 'Time fixture', 'footer: ctx traz siteName');
        assert.ok(cleanups.length === 0, 'footer: limpeza ainda não rodou');
        await app.router.navigate('#/category/quem-somos');
        assert.deepEqual(cleanups, ['footer'], 'footer: limpeza roda na navegação seguinte');
        assert.equal(bindCalls.length, 2, 'footer: nova navegação chama bind de novo');
      } finally { app.stop(); globalThis.location = previousLocation; }
    }

    // 7. Escopo híbrido HEADER: módulo com bind renderizado numa posição de
    // cabeçalho recebe bind(body, ctx) depois do HTML no DOM, com o ctx
    // completo; a limpeza roda na navegação seguinte.
    {
      const previousLocation = globalThis.location;
      globalThis.location = { hash: '#/article/untouched' };
      const documentRef = documentDouble();
      const bindCalls = [];
      const cleanups = [];
      const importModule = async () => ({ default: {
        settings: {},
        render: () => '<div data-mj-module="mod-mJ-interativo">Topo interativo</div>',
        bind: (root, context) => { bindCalls.push({ root, context, htmlNoMomento: documentRef.body.innerHTML }); return () => cleanups.push('header'); }
      } });
      const app = createApplication({
        documentRef, autoStart: false, scope: 'header',
        homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time',
        webUrl: '/sites/local', adapter: ADAPTER,
        config: { siteName: 'Time fixture' },
        getModuleInstances: async () => [{ extensionKey: 'mod-mJ-interativo', title: 'Topo interativo', position: 'topbar', ordering: 1, settingsJson: '{}', enabled: true }],
        getExtensions: async () => [{ key: 'mod-mJ-interativo', type: 'Module', enabled: true, entryPointUrl: '/fixtures/interativo.js' }],
        importModule
      });
      try {
        await app.start();
        // Escopo header só responde à rota '/' (contract hybrido); como o
        // header navega a rota '/' na montagem, o bind roda nela.
        assert.ok(bindCalls.length === 1, 'header: bind chamado uma vez');
        assert.ok(bindCalls[0].htmlNoMomento.includes('Topo interativo'), 'header: o HTML do módulo já está no DOM quando o bind roda');
        assert.equal(bindCalls[0].root, documentRef.body, 'header: bind recebe o body');
        assert.equal(bindCalls[0].context.webUrl, '/sites/local', 'header: ctx.webUrl correto');
        assert.ok(bindCalls[0].context.articleLink && bindCalls[0].context.link && bindCalls[0].context.sanitizeEditorHtml, 'header: ctx traz link/articleLink/sanitizeEditorHtml');
        assert.equal(typeof bindCalls[0].context.timezone, 'string', 'header: ctx traz timezone');
        assert.equal(bindCalls[0].context.siteName, 'Time fixture', 'header: ctx traz siteName');
        // No escopo header o bind só corre na rota '/' do ativeRoute; limpeza
        // referente à montagem roda no stop() do host (cleanupShell).
        assert.ok(cleanups.length === 0, 'header: limpeza ainda não rodou');
        app.stop();
        assert.deepEqual(cleanups, ['header'], 'header: limpeza roda no stop do host');
      } finally { app.stop(); globalThis.location = previousLocation; }
    }

    // 8. Limpeza síncrona exigida pelo contrato: bind async devolve Promise,
    // o host trata como retorno inválido (noop) — sem limpeza, sem warn de erro.
    {
      const registry = createModuleRegistry();
      registry.register('bind-async', { settings: {}, render: () => '', bind: async () => () => {} });
      warnings.length = 0;
      const cleanup = registry.bind('bind-async', null, {});
      assert.equal(typeof cleanup, 'function', 'Promise de bind async é tratado como retorno inválido e devolve noop');
      assert.equal(cleanup(), undefined, 'o noop não faz nada');
      assert.deepEqual(warnings, [], 'retorno inválido não emite warn');
    }

    console.log('ok - bind 0.18.0: registro valida bind, host chama por chave renderizada com ctx completo nos três caminhos (página, header híbrido, footer híbrido) depois do HTML no DOM, limpeza antes da próxima renderização, falhas isoladas, categories (plana sem count fora do articles-categories; árvore com count com ele) e webUrl no render');
  } finally {
    console.warn = previousWarn;
  }
}

if (process.argv[1] && process.argv[1].endsWith('module-bind.test.js')) {
  runModuleBindTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
