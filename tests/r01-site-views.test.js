import assert from 'node:assert/strict';
import { createApplication } from '../src/index.js';
import { createFakeAdapter } from '../src/libraries/minijoomla/infrastructure/fake-adapter.js';
import { buildMenuPath } from '../src/libraries/minijoomla/application/menu-path.js';
import { packTemplateMetadata } from '../src/libraries/minijoomla/application/template-metadata.js';

/*
 * R-01 (PLANO-R-01 §2.2–§2.4, fase 3 — frente "integração das views no site"):
 * o resolutor ligado às oito views em src/libraries/minijoomla/index.js.
 *
 * - Os oito alvos de view recebem exatamente os mesmos argumentos posicionais
 *   das funções originais; o processamento de conteúdo/plugins continua antes
 *   do desenho (a alternativa recebe o viewModel/contexto já preparado).
 * - A escolha vem EXCLUSIVAMENTE do item de menu correspondente da página
 *   (critério de item ativo já usado pelo site); parâmetro arbitrário da URL
 *   de navegação (`?viewLayout=` na query da rota) não seleciona nada.
 * - Itens duplicados ambíguos não elegem arbitrariamente; sem item correspondente
 *   vale o `default` do template e depois o desenho original do núcleo.
 * - Função que lança ou retorna não-string cai no desenho original naquela
 *   chamada, com aviso genérico; catálogo ausente/inconsistente não muda nada.
 * - Pacote somente site: caminho sem src/administrator (composição equals do
 *   teste de pacote site-only; aqui coberto por renderizar real com adapter
 *   fake e sem painel).
 */

// ---- fixtures ----------------------------------------------------------

function documentDouble() {
  return {
    body: { innerHTML: '', querySelector: () => null, querySelectorAll: () => ([]) },
    documentElement: {}, title: '', baseURI: 'https://site.invalid/examples/index.html'
  };
}

const ARTICLES = [
  { id: 1, title: 'Artigo Um', alias: 'um', introtext: '<p>Intro um</p>', fulltext: '<p>Corpo um</p>', category: 'noticias', tags: ['guia'], published: true, featured: true, publishUp: '2026-03-01', publishDown: null },
  { id: 2, title: 'Artigo Dois', alias: 'dois', introtext: '<p>Intro dois</p>', fulltext: '', category: 'noticias', tags: ['guia', 'outro'], published: true, featured: false, publishUp: '2026-04-01', publishDown: null }
];
const CATEGORIES = [
  { id: 1, title: 'Notícias', alias: 'noticias', parentId: null, description: '<p>Desc noticias</p>' },
  { id: 2, title: 'Serviços', alias: 'servicos', parentId: null, description: '' }
];

/** Catálogo declarativo do template de teste: um par default+alternativa por alvo de view. */
const LAYOUT_CATALOG = [
  { target: 'com_content.featured', name: 'default', label: 'Featured padrão' },
  { target: 'com_content.featured', name: 'hero', label: 'Featured hero' },
  { target: 'com_content.article', name: 'default', label: 'Artigo padrão' },
  { target: 'com_content.article', name: 'compacto', label: 'Artigo compacto' },
  { target: 'com_content.category', name: 'grade', label: 'Categoria em grade' },
  { target: 'com_content.categories', name: 'arvores', label: 'Árvores' },
  { target: 'com_tags.tag', name: 'simples', label: 'Tag simples' },
  { target: 'com_tags.tags', name: 'tabela', label: 'Tags em tabela' },
  { target: 'com_finder.search', name: 'linhas', label: 'Busca em linhas' },
  { target: 'com_content.archive', name: 'meses', label: 'Arquivo por meses' }
];

/** Entrypoint do template de teste: mesmos alvos/nomes do catálogo (interseção completa). */
function layoutTemplateModule(overrides = {}) {
  const draw = (marker) => () => `<section data-r01-layout="${marker}">`;
  const module = {
    renderShell: ({ content = '', modules = {} } = {}) => `<div data-template="layouts">${content}</div>`,
    layouts: {
      'com_content.featured': { default: draw('featured-default'), hero: draw('featured-hero') },
      'com_content.article': { default: draw('article-default'), compacto: draw('article-compacto') },
      'com_content.category': { grade: draw('category-grade') },
      'com_content.categories': { arvores: draw('categories-arvores') },
      'com_tags.tag': { simples: draw('tag-simples') },
      'com_tags.tags': { tabela: draw('tags-tabela') },
      'com_finder.search': { linhas: draw('search-linhas') },
      'com_content.archive': { meses: draw('archive-meses') }
    }
  };
  return { ...module, ...overrides, layouts: overrides.layouts ?? module.layouts };
}

/** Registro do template no catálogo com envelope de metadados (contrato template-metadata.js). */
const TEMPLATE_ROW = () => ({
  key: 'layouts', enabled: true,
  entryPointUrl: '/templates/layouts.js',
  positionsJson: '["sidebar"]',
  styles: packTemplateMetadata([], [], undefined, LAYOUT_CATALOG)
});

/**
 * Monta o app do site com o template de layouts ativo. `open(hash)` registra
 * as rotas (start) e navega; devolve o HTML do body.
 */
function mountSite({ menus = [], module = layoutTemplateModule(), config = {}, warnings = null } = {}) {
  const doc = documentDouble();
  const app = createApplication({
    documentRef: doc, autoStart: false, config: { templateKey: 'layouts', ...config },
    adapter: createFakeAdapter({ articles: ARTICLES, categories: CATEGORIES, menus }),
    getModuleInstances: async () => [],
    getTemplate: async () => [TEMPLATE_ROW()],
    importModule: async () => module
  });
  const collected = warnings ?? [];
  const open = async (hash = '#/') => {
    await app.start();
    await app.router.navigate(hash);
    return doc.body.innerHTML;
  };
  return { app, doc, active: () => app, html: () => doc.body.innerHTML, open, collected };
}

/** Menu item publicado com path canônico (como o painel grava). */
function menuItem(id, path) {
  return { id, title: `Item ${id}`, published: true, path };
}

// ---- testes ------------------------------------------------------------

export async function runR01SiteViewRouterTests() {
  // Avisos genéricos são parte do contrato (emitidos em inconsistência/falha):
  // a suíte captura TODOS sob stub e cada seção valida os que lhe interessam.
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    await runViewRouterCases(warnings);
  } finally {
    console.warn = originalWarn;
  }
  assert.ok(warnings.some((args) => String(args[0]).includes('layout de template indisponível')), 'aviso genérico emitido ao menos uma vez nos casos de falha/inconsistência');
  console.log('ok - r01 site views: oito alvos integrados, escolha pelo item de menu correspondente, query arbitrária ignorada, duplicados sem eleição, fallback em throw/não-string, catálogo ausente/inconsistente sem efeito, segurança da escolha e regressão do design original');
}

async function runViewRouterCases(warnings) {
  // 1. HOME (featured): item de menu home com viewLayout → alternativa elegível.
  {
    const menus = [menuItem(1, buildMenuPath({ type: 'home', viewLayout: 'hero' }))];
    const view = mountSite({ menus });
    const markup = await view.open();
    assert.match(markup, /data-r01-layout="featured-hero"/, 'home seleciona a alternativa do item de menu');
    view.app.stop();
  }
  {
    const markup = await mountSite({ menus: [menuItem(1, '/')] }).open();
    assert.match(markup, /data-r01-layout="featured-default"/, 'home com item sem escolha usa o default do template');
  }
  {
    const markup = await mountSite({ menus: [] }).open();
    assert.match(markup, /data-r01-layout="featured-default"/, 'home sem item de menu correspondente cai no default do template');
  }

  // 2. Query arbitrária da URL de navegação NUNCA seleciona layout.
  {
    const markup = await mountSite({ menus: [] }).open('#/?viewLayout=hero');
    assert.doesNotMatch(markup, /data-r01-layout="featured-hero"/, 'query arbitrária não escolhe a alternativa');
    assert.match(markup, /data-r01-layout="featured-default"/, 'query arbitrária não promove alternativa: default do template');
  }
  {
    const menus = [menuItem(1, buildMenuPath({ type: 'home', viewLayout: 'hero' }))];
    // Query hostil na URL: a escolha continua vindo do ITEM de menu (hero).
    const markup = await mountSite({ menus }).open('#/?viewLayout=nao-existe');
    assert.match(markup, /data-r01-layout="featured-hero"/, 'a escolha do item de menu vence a query da URL');
  }

  // 3. Itens home duplicados (ambíguos) não elegem arbitrariamente.
  {
    const menus = [
      menuItem(1, buildMenuPath({ type: 'home', viewLayout: 'hero' })),
      menuItem(2, buildMenuPath({ type: 'home' }))
    ];
    const markup = await mountSite({ menus }).open();
    assert.doesNotMatch(markup, /featured-hero/, 'itens duplicados não elegem a alternativa');
    assert.match(markup, /featured-default/, 'itens duplicados caem no padrão do template');
  }
  {
    // Item NÃO publicado não configura a página (mesma regra do mod_menu/0.17.39):
    // recua no default do template.
    const menus = [{ id: 1, title: 'Rascunho', published: 'Unpublished', path: buildMenuPath({ type: 'home', viewLayout: 'hero' }) }];
    const markup = await mountSite({ menus }).open();
    assert.doesNotMatch(markup, /featured-hero/, 'item não publicado não escolhe layout');
    assert.match(markup, /featured-default/, 'item não publicado: default do template');
  }

  // 4. ARTICLE: alternativa pelo item de menu; conteúdo/plugins continuam
  //    processados ANTES do desenho (a alternativa recebe o artigo preparado).
  {
    const seen = [];
    const module = layoutTemplateModule({
      layouts: {
        ...layoutTemplateModule().layouts,
        'com_content.article': {
          default: (article) => { seen.push(article.introtext); return '<section data-r01-layout="article-default">'; },
          compacto: (article) => { seen.push(article.introtext); return '<section data-r01-layout="article-compacto">'; }
        }
      }
    });
    const menus = [menuItem(1, buildMenuPath({ type: 'article', article: 'um', viewLayout: 'compacto' }))];
    const markup = await mountSite({ menus, module }).open('#/article/um');
    assert.match(markup, /data-r01-layout="article-compacto"/, 'article seleciona a alternativa do item de menu');
    // Article body do núcleo: introtext preparado pelo pipeline de conteúdo.
    assert.ok(seen.length === 1 && typeof seen[0] === 'string' && seen[0].includes('<p>Intro um</p>'), 'a alternativa recebe o artigo com o conteúdo preparado');
  }
  {
    const menus = [menuItem(1, buildMenuPath({ type: 'article', article: 'um' }))];
    const markup = await mountSite({ menus }).open('#/article/um');
    assert.match(markup, /data-r01-layout="article-default"/, 'article sem escolha usa o default do template');
  }
  {
    // Sem item de menu para o artigo: default do template (nunca a alternativa de outro item).
    const menus = [menuItem(1, buildMenuPath({ type: 'article', article: 'dois', viewLayout: 'compacto' }))];
    const markup = await mountSite({ menus }).open('#/article/um');
    assert.doesNotMatch(markup, /article-compacto/, 'item de OUTRO artigo não escolhe layout para este');
  }

  // 5. CATEGORY: a escolha vem do item da categoria (round-trip com articleList etc.).
  {
    const menus = [menuItem(1, buildMenuPath({ type: 'category', category: 'noticias', articleList: 'table', filterField: 'show', viewLayout: 'grade' }))];
    const markup = await mountSite({ menus }).open('#/category/noticias');
    assert.match(markup, /data-r01-layout="category-grade"/, 'category seleciona via item de menu (com demais parâmetros)');
  }
  {
    // Item da categoria SEM viewLayout: sem default para o alvo, design original.
    const markup = await mountSite({ menus: [menuItem(1, '/category/noticias')] }).open('#/category/noticias');
    assert.doesNotMatch(markup, /data-r01-layout/, 'category sem escolha e sem default usa o design original');
    assert.match(markup, /Notícias/, 'view de categoria original renderizada');
  }
  {
    // Item de OUTRA categoria não escolhe o layout desta página.
    const menus = [menuItem(1, buildMenuPath({ type: 'category', category: 'servicos', viewLayout: 'grade' }))];
    const markup = await mountSite({ menus }).open('#/category/noticias');
    assert.doesNotMatch(markup, /category-grade/, 'item de outra categoria não escolhe layout desta página');
  }

  // 6. CATEGORIES: sem tipo de item de menu para a rota (nenhuma seleção possível):
  //    sem `default` declarado, design original; `default` declarado substitui.
  {
    const markup = await mountSite({ menus: [menuItem(1, '/')] }).open('#/categories');
    assert.doesNotMatch(markup, /data-r01-layout/, 'categories sem default e sem seleção usa o design original');
    assert.match(markup, /categories-list/, 'view de categorias original renderizada');
  }
  {
    const module = layoutTemplateModule({
      layouts: {
        ...layoutTemplateModule().layouts,
        'com_content.categories': { default: () => '<section data-r01-layout="categories-default">' }
      }
    });
    // Catálogo declarado precisa conter o default para elegibilidade — senão é inconsistência.
    const catalogWithDefault = [
      { target: 'com_content.categories', name: 'arvores', label: 'Árvores' },
      { target: 'com_content.categories', name: 'default', label: 'Árvores padrão' }
    ];
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, config: { templateKey: 'layouts' },
      adapter: createFakeAdapter({ articles: ARTICLES, categories: CATEGORIES, menus: [menuItem(1, '/')] }),
      getModuleInstances: async () => [],
      getTemplate: async () => [{
        key: 'layouts', enabled: true, entryPointUrl: '/templates/layouts.js', positionsJson: '["sidebar"]',
        styles: packTemplateMetadata([], [], undefined, catalogWithDefault)
      }],
      importModule: async () => module
    });
    await app.start();
    await app.router.navigate('#/categories');
    app.stop();
    assert.match(doc.body.innerHTML, /data-r01-layout="categories-default"/, 'default declarado do template substitui o design de categories');
  }

  // 7. TAG / TAGS / SEARCH / ARCHIVE via item de menu correspondente.
  {
    const menus = [
      menuItem(1, buildMenuPath({ type: 'tag', tag: 'guia', viewLayout: 'simples' })),
      menuItem(2, buildMenuPath({ type: 'tags', viewLayout: 'tabela' })),
      menuItem(3, buildMenuPath({ type: 'search', viewLayout: 'linhas' })),
      menuItem(4, buildMenuPath({ type: 'archive', viewLayout: 'meses' }))
    ];
    // `search` e `archive` têm paginação/compartilhamento de estado: uma montagem
    // por rota mantém o teste determinístico.
    assert.match(await mountSite({ menus }).open('#/tag/guia'), /data-r01-layout="tag-simples"/, 'tag seleciona via item de menu');
    assert.match(await mountSite({ menus }).open('#/tags'), /data-r01-layout="tags-tabela"/, 'tags seleciona via item de menu');
    assert.match(await mountSite({ menus }).open('#/search?q=um'), /data-r01-layout="search-linhas"/, 'search seleciona via item de menu');
    assert.match(await mountSite({ menus }).open('#/archive'), /data-r01-layout="archive-meses"/, 'archive seleciona via item de menu');
  }
  {
    // Sem item de menu para search e módulo sem a função do catálogo
    // (inconsistência catálogo×funções): design original + aviso genérico.
    const before = warnings.length;
    const searchMissing = layoutTemplateModule({ layouts: { ...layoutTemplateModule().layouts, 'com_finder.search': {} } });
    const view = mountSite({ menus: [], module: searchMissing });
    const markup = await view.open('#/search?q=um');
    view.app.stop();
    assert.doesNotMatch(markup, /data-r01-layout/, 'search sem função correspondente cai no design original');
    assert.match(markup, /resultado\(s\) para/, 'view de busca original renderizada');
    assert.ok(warnings.slice(before).some((args) => String(args[0]).includes('layout de template indisponível')), 'inconsistência catálogo×funções gera aviso genérico');
  }

  // 8. Alternativa escolhida que falha (lança OU retorna não-string): desenho
  //    original NAQUELA chamada, com aviso genérico — nunca outro código do template.
  const failingLayouts = (fail) => layoutTemplateModule({
    layouts: {
      ...layoutTemplateModule().layouts,
      'com_content.featured': {
        ...layoutTemplateModule().layouts['com_content.featured'],
        hero: fail
      }
    }
  });
  for (const [label, fail] of [
    ['throw', () => { throw new Error('boom'); }],
    ['non-string', () => 42]
  ]) {
    const before = warnings.length;
    const view = mountSite({ menus: [menuItem(1, buildMenuPath({ type: 'home', viewLayout: 'hero' }))], module: failingLayouts(fail) });
    const markup = await view.open();
    view.app.stop();
    assert.doesNotMatch(markup, /data-r01-layout/, `alternativa escolhida que falha (${label}) não emite layout do template`);
    assert.match(markup, /featured-page/, `alternativa escolhida que falha (${label}) cai no design original do núcleo`);
    assert.ok(warnings.slice(before).some((args) => String(args[0]).includes('layout de template indisponível')), `aviso genérico emitido (${label})`);
  }

  // 9. Função fora do catálogo declarado não é elegível (cruzamento catálogo×funções).
  {
    const module = layoutTemplateModule({
      layouts: {
        ...layoutTemplateModule().layouts,
        'com_content.category': { ...layoutTemplateModule().layouts['com_content.category'], default: () => '<section data-r01-layout="category-default">' }
      }
    });
    const markup = await mountSite({ menus: [menuItem(1, '/category/noticias')], module }).open('#/category/noticias');
    assert.doesNotMatch(markup, /category-default/, 'função fora do catálogo declarado não é elegível');
  }
  {
    // Pacote legado SEM envelope de metadados: funções existem, mas sem catálogo
    // declarado nenhum layout é aplicado — e nada quebra.
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, config: { templateKey: 'legacy' },
      adapter: createFakeAdapter({ articles: ARTICLES, categories: CATEGORIES, menus: [menuItem(1, '/')] }),
      getModuleInstances: async () => [],
      getTemplate: async () => [{ key: 'legacy', enabled: true, entryPointUrl: '/templates/legacy.js', positionsJson: '["sidebar"]' }],
      importModule: async () => ({
        renderShell: ({ content = '' } = {}) => `<div data-template="legacy">${content}</div>`,
        layouts: { 'com_content.featured': { hero: () => '<section data-r01-layout="featured-hero">' } }
      })
    });
    await app.start();
    assert.doesNotMatch(doc.body.innerHTML, /data-r01-layout/, 'pacote legado sem catálogo declarado não aplica layouts');
    app.stop();
  }

  // 10. Builtin (default/cassiopeia) sem layoutIndex: design featured padrão intacto.
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false,
      adapter: createFakeAdapter({ articles: ARTICLES, categories: CATEGORIES, menus: [menuItem(1, '/')] }),
      getModuleInstances: async () => []
    });
    await app.start();
    assert.match(doc.body.innerHTML, /featured-page/, 'builtin mantém o design featured padrão');
    app.stop();
  }

  // 11. Regressão de HTML do legado: com template de layouts ativo SEM escolha e
  //     SEM default para o alvo, o design original da view é idêntico ao builtin.
  {
    const navigate = async (options) => {
      const doc = documentDouble();
      const app = createApplication({
        documentRef: doc, autoStart: false, ...options,
        adapter: createFakeAdapter({ articles: ARTICLES, categories: CATEGORIES, menus: [menuItem(1, '/category/noticias')] }),
        getModuleInstances: async () => []
      });
      await app.start();
      await app.router.navigate('#/category/noticias');
      app.stop();
      return doc.body.innerHTML;
    };
    const built = await navigate({});
    const noDefaultModule = layoutTemplateModule({ layouts: { ...layoutTemplateModule().layouts, 'com_content.category': {} } });
    const installed = await navigate({
      config: { templateKey: 'layouts' },
      getTemplate: async () => [TEMPLATE_ROW()],
      importModule: async () => noDefaultModule
    });
    const core = (markup) => (markup.match(/<section class="category-page[\s\S]*?<\/section>/) ?? [''])[0].replace(/\s+/g, ' ').trim();
    assert.ok(core(installed).length > 0, 'view de categoria renderizada dentro do template instalado');
    assert.equal(core(installed), core(built), 'design original da view idêntico com template de layouts ativo');
  }

  // 12. Segurança: escolha inválida persistida (item custom com query lida) não
  //     vaza no HTML nem quebra a página; nome nunca é avaliado como código.
  {
    const menus = [menuItem(1, '/?viewLayout=<script>alert(1)</script>')];
    const markup = await mountSite({ menus }).open();
    assert.doesNotMatch(markup, /<script>alert|viewLayout/, 'escolha inválida do item não vaza no HTML');
    assert.match(markup, /featured-default/, 'escolha inválida recua no default do template');
  }
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  runR01SiteViewRouterTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
