import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { BUILTIN_MODULE_TYPES, MODULE_ADVANCED_PARAMS } from '../src/libraries/minijoomla/application/module-catalog.js';
import { renderModuleForm } from '../src/administrator/components/com_modules/tmpl/module/edit.js';
import { resolveModuleEntries, TEMPLATE_MODULE_POSITIONS } from '../src/libraries/minijoomla/modules/dynamic-modules.js';
import { checkModuleStandard } from '../scripts/padrao-modulos-check.mjs';
import { createModuleRegistry, menuModule } from '../src/libraries/minijoomla/modules/registry.js';
import { breadcrumbsModule } from '../src/modules/mod_breadcrumbs/mod_breadcrumbs.js';
import { searchModule } from '../src/modules/mod_search/mod_search.js';
import { articlesLatestModule } from '../src/modules/mod_articles_latest/mod_articles_latest.js';
import { articlesCategoryModule } from '../src/modules/mod_articles_category/mod_articles_category.js';
import { articlesNewsModule } from '../src/modules/mod_articles_news/mod_articles_news.js';
import { articlesFeaturedModule } from '../src/modules/mod_articles_featured/mod_articles_featured.js';
import { tagsSimilarModule } from '../src/modules/mod_tags_similar/mod_tags_similar.js';
import { tagsPopularModule } from '../src/modules/mod_tags_popular/mod_tags_popular.js';
import { articlesArchiveModule } from '../src/modules/mod_articles_archive/mod_articles_archive.js';
import { customHtmlModule } from '../src/modules/mod_custom/mod_custom.js';
import { loginModule } from '../src/modules/mod_login/mod_login.js';
import { articlesCategoriesModule } from '../src/modules/mod_articles_categories/mod_articles_categories.js';
import { relatedItemsModule } from '../src/modules/mod_related_items/mod_related_items.js';
import { footerModule } from '../src/modules/mod_footer/mod_footer.js';
import { articlesModule } from '../src/modules/mod_articles/mod_articles.js';
import { layoutRowModule } from '../src/modules/mod_layout_row/mod_layout_row.js';
import { createApplication } from '../src/index.js';

/*
 * Auditoria tipo a tipo dos 17 tipos nativos instanciáveis (fase 2, trilha 1;
 * docs/PADRAO-MODULOS.md): para CADA tipo de BUILTIN_MODULE_TYPES (menu e
 * layout-row incluídos) prova por execução que:
 *   (a) o formulário da instância tem a aba "Avançado" com margens,
 *       alinhamento, largura e os 11 campos do grupo "Botões";
 *   (b) salvar a instância com opções do Avançado e ler de volta preserva as
 *       chaves gravadas (round-trip settingsJson);
 *   (c) com opções preenchidas, o HTML do tipo sai dentro do invólucro
 *       `div.mj-module-box` com as declarações esperadas;
 *   (d) sem opções, o HTML não tem invólucro;
 *   (e) dentro de uma coluna de Linha de colunas, o módulo aparece na célula.
 * Revisão (importante 3) — o desenho de verdade AGREGADO às provas acima:
 *   (c2) cada tipo é RENDERIZADO pelo registry.renderPosition, não só pelo
 *        moduleBoxStyle: sem opções, sem `mj-module-box`, com o HTML próprio
 *        do tipo; com margens e Botões, dentro de `div.mj-module-box` com as
 *        declarações; e dentro de uma célula de Linha de colunas (e2), na
 *        marcação `data-mj-cell` do tmpl do layout-row;
 *   (f) para os tipos com botão (busca, menu e login), as regras de botão do
 *        CSS que os estilizam passam no verificador.
 * Dublês de repositório e contexto mínimos seguem tests/module-button-style.test.js
 * e tests/layout-row-site.test.js.
 */

function createFakeRepository(seed = []) {
  const items = new Map(seed.map((item) => [item.id, { ...item }]));
  let nextId = Math.max(0, ...seed.map((item) => item.id)) + 1;
  let nextVersion = 1;
  return {
    async findMany() { return { items: [...items.values()].map(({ etag, ...rest }) => ({ ...rest })) }; },
    async findById(id) { const item = items.get(id); if (!item) throw Object.assign(new Error('not found'), { code: 'not-found', status: 404 }); return { ...item }; },
    async create(input) { const id = nextId++; const etag = `"${nextVersion++}"`; const item = { id, etag, ...input }; items.set(id, item); return { ...item }; },
    async update(id, input, { etag } = {}) { const item = items.get(id); if (!item) throw Object.assign(new Error('not found'), { code: 'not-found', status: 404 }); if (etag !== item.etag) throw Object.assign(new Error('etag mismatch'), { code: 'concurrency-conflict', status: 412 }); const updated = { ...item, ...input, etag: `"${nextVersion++}"` }; items.set(id, updated); return null; },
    async delete(id, { etag } = {}) { const item = items.get(id); if (!item) throw Object.assign(new Error('not found'), { code: 'not-found', status: 404 }); if (etag !== item.etag) throw Object.assign(new Error('etag mismatch'), { code: 'concurrency-conflict', status: 412 }); items.delete(id); }
  };
}

function repositoriesFixture() {
  return {
    articles: createFakeRepository([]), categories: createFakeRepository([]), tags: createFakeRepository([]),
    menu: createFakeRepository([]), extensions: createFakeRepository([]), moduleInstances: createFakeRepository([]), siteConfig: createFakeRepository([])
  };
}

function documentDouble() {
  return { body: { innerHTML: '' }, documentElement: {}, head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, addEventListener() {}, remove() {} }), baseURI: 'https://site.invalid/' };
}

/* Dados mínimos por tipo, os mesmos que os testes existentes usam: artigos,
 * meses, categorias, tags, menus e sessão. */
const MENUS = [
  { id: 1, title: 'Início', path: '/', ordering: 1 },
  { id: 2, title: 'Serviços', path: '/servicos', ordering: 2 },
  { id: 3, title: 'Alfa', path: '/servicos/alfa', parentId: 2, ordering: 1 }
];
const ARTICLE = { alias: 'artigo', title: 'Artigo', introtext: '<p>Intro</p>', fulltext: '', categoryId: 1, categoryAlias: 'news', featured: false, publishUp: '2026-01-01T00:00:00Z', publishDown: null, created: '2026-01-01T00:00:00Z', modified: '2026-01-01T00:00:00Z', author: 'Autor', authorAlias: 'Autor', language: 'pt-BR', attribsJson: {}, tags: ['tag'], state: 'Published' };

/* O site inteiro roda na rota de artigo: pendingArticle e similarArticles
 * alimentam related-items e tags-similar; o resto vem de listArticles/listCategories/
 * listTags/listMenus e da config (siteName, session). */
const ADAPTER = {
  listMenus: async () => MENUS.map((item) => ({ ...item })),
  listTags: async () => [{ name: 'tag', count: 2 }],
  listSimilarArticles: async () => [{ ...ARTICLE, alias: 'relacionado', title: 'Relacionado' }],
  /* Filtros mínimos: `featured`, `category` e `tag` alimentam os módulos
   * de destaques/categoria/tags com um artigo cada. */
  listArticles: async (query = {}) => {
    const base = { ...ARTICLE, alias: 'outro', title: 'Outro', featured: query.featured === true ? true : ARTICLE.featured };
    const items = query.featured === true ? [base] : query.featured === false ? [] : [base];
    return { items, total: items.length, page: 1, pageSize: query.pageSize ?? 5, pages: 1 };
  },
  listCategories: async () => [{ id: 1, title: 'News', alias: 'news' }],
  /* O arquivo (mod_articles_archive) conta os meses publicados. */
  listArchive: async () => [{ year: 2026, month: 1, count: 1 }],
  getArticle: async () => ({ ...ARTICLE }),
  getCategory: async (alias) => ({ id: 1, title: 'News', alias })
};

/* (a) Chaves do formulário Avançado: margens, alinhamento, largura + 11 Botões. */
const ADVANCED_FIELD_NAMES = [
  'moduleClass', 'headerTag', 'headerClass',
  'moduleMarginTop', 'moduleMarginRight', 'moduleMarginBottom', 'moduleMarginLeft',
  'moduleAlign', 'moduleWidth',
  'moduleButtonBackground', 'moduleButtonText', 'moduleButtonHoverBackground', 'moduleButtonHoverText',
  'moduleButtonActiveBackground', 'moduleButtonActiveText', 'moduleButtonBorderColor',
  'moduleButtonRadius', 'moduleButtonFontSize', 'moduleButtonFontWeight', 'moduleButtonTextTransform'
];

function moduleFormBase(typeKey, values = {}) {
  const link = (path) => `#${path}`;
  const positions = { template: 'cassiopeia', positions: ['main-bottom'], all: ['main-bottom', 'sidebar'], columns: [] };
  return {
    isNew: false, typeKey, type: { key: typeKey, title: typeKey, params: [] },
    catalog: [], positions, menu: [], categories: [],
    settings: {}, paramValues: {}, state: 'published', tokens: new Set(),
    initialDates: { publishUp: '', publishDown: '' }, values: { title: typeKey, position: 'main-bottom', ordering: 0, showTitle: true, ...values },
    legacyScope: false, legacyPlan: { convertible: false, reason: 'unsupported-kind' }, link
  };
}

/* Configuração do Avançado usada nas provas (b), (c) e (e). */
const advancedOptions = {
  moduleClass: 'auditoria', headerTag: 'h3', headerClass: 'titulo-extra',
  moduleMarginTop: 10, moduleMarginRight: 20, moduleMarginBottom: 5, moduleMarginLeft: 15,
  moduleAlign: 'center', moduleWidth: 80,
  moduleButtonBackground: '#0b6e4f', moduleButtonText: '#ffffff',
  moduleButtonHoverBackground: '#123456', moduleButtonHoverText: '#abc',
  moduleButtonActiveBackground: '#234567', moduleButtonActiveText: '#fedcba',
  moduleButtonBorderColor: '#abcdef', moduleButtonRadius: 7, moduleButtonFontSize: 14,
  moduleButtonFontWeight: 'bold', moduleButtonTextTransform: 'uppercase'
};

/* moduleAlign: 'center' cancela margens laterais e o lado a lado (bloco
 * centralizado); as 11 variáveis Botões vêm na ordem da tabela. */
const EXPECTED_BOX_STYLE = 'width:80%;max-width:100%;box-sizing:border-box;margin-top:10px;margin-bottom:5px;margin-left:auto;margin-right:auto;--mj-button-bg:#0b6e4f;--mj-button-color:#ffffff;--mj-button-hover-bg:#123456;--mj-button-hover-color:#abc;--mj-button-active-bg:#234567;--mj-button-active-color:#fedcba;--mj-button-border-color:#abcdef;--mj-button-radius:7px;--mj-button-font-size:14px;--mj-button-font-weight:700;--mj-button-text-transform:uppercase';

/* Um settings avançado mínimo — qualquer campo preenchido gera o invólucro. */
const minimalAdvanced = { moduleMarginTop: 10, moduleButtonBackground: '#0b6e4f' };

const instanceWith = (typeKey, settings, position = 'main-bottom', ordering = 2) => ({
  extensionKey: typeKey, title: `Módulo ${typeKey}`, position, ordering, enabled: true, settingsJson: JSON.stringify(settings)
});

const layoutRowInstance = () => ({
  extensionKey: 'layout-row', title: 'Linha da auditoria', position: 'main-bottom', ordering: 1, enabled: true,
  settingsJson: JSON.stringify({ columns: 2, column1: 'col-a', column2: 'col-b', gap: 24 })
});

async function renderSite({ instances }) {
  const doc = documentDouble();
  const app = createApplication({
    autoStart: false, documentRef: doc, adapter: ADAPTER,
    config: { homeShowComponent: false, siteName: 'Site', session: { name: 'Autor' } },
    getModuleInstances: async () => instances,
    getExtensions: async () => [],
    importModule: async () => ({ default: { settings: {}, render: () => '<p>x</p>' } })
  });
  /* Rota de artigo: pendingArticle e similarArticles alimentam related-items
   * e tags-similar; os demais módulos desenham igual em qualquer rota. */
  app.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
  await app.router.navigate('#/article/artigo');
  app.stop();
  return doc.body.innerHTML;
}

/* Marca renderizável por tipo (o identificador do HTML que o tipo emite). */
const MARKER = {
  'mod_articles_latest': '<section class="module module-articles-latest"',
  'mod_articles_category': '<section class="module module-articles-category"',
  'mod_articles_news': '<section class="module module-articles-news"',
  'mod_articles_featured': '<article class="article-card"',
  'mod_tags_similar': '<section class="module module-tags-similar"',
  'mod_tags_popular': '<section class="module module-tags-popular"',
  'mod_articles_archive': '<section class="module module-articles-archive"',
  'mod_custom': '<section class="module module-custom-html"',
  'mod_login': '<section class="module module-login"',
  'mod_articles_categories': '<section class="module module-articles-categories"',
  'mod_related_items': '<section class="module module-related-items"',
  'mod_footer': '<footer class="module module-footer"',
  'mod_articles': '<section class="module module-articles"',
  'mod_search': '<section class="module module-search"',
  'mod_breadcrumbs': '<nav aria-label="Breadcrumb"',
  'mod_menu': '<nav aria-label="Menu principal"',
  'mod_layout_row': '<div class="mj-layout-row"'
};

/* Manifesto sonda para o verificador das regras de botão do template (f):
 * só o elemento é exigido pelo parser; nenhum parâmetro próprio. As regras
 * auditadas são as que estilizam o botão de BUSCA do tipo nativo `search`
 * (por isso o elemento mod_search). */
const NATIVE_BUTTON_PROBE_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" client="site" method="upgrade">
  <name>Sonda nativa</name><version>1.0.0</version>
  <files><filename module="mod_cassiopeia_template">module.js</filename></files>
</extension>`;

/* Conjunto EXATO (chave semântica: regra + seletor[/propriedade]) das
 * violações reais do template cassiopeia sob o verificador endurecido:
 * as regras `:is(button[type="submit"], …)` base/hover/focus e a do botão
 * da busca no cabeçalho NÃO leem as variáveis do grupo "Botões"
 * (--mj-button-*) e não são prefixadas pela raiz do módulo a que servem —
 * seguem as variáveis do próprio template (--cassiopeia-*). É o REGISTRO
 * público do que falta no template, lido de novo a cada execução: quando o
 * CSS for corrigido (ler as variáveis com reserva e prefixar), o conjunto
 * esvazia e o assert FALHA até esta lista ser esvaziada — a convergência
 * não passa em silêncio. Detalhe por arquivo:linha do template real em
 * tmp/fase2/f2c2-relatorio.md. */
const NATIVE_BUTTON_KNOWN_VIOLATIONS = []; // Cassiopeia corrigido na fase 2 (leitura das --mj-button-*); raiz da sonda = .cassiopeia-template

export async function runPadraoModulosNativosTests() {
  const types = BUILTIN_MODULE_TYPES.map((type) => type.key);
  // F2-b + F2-c1 + F2-c2: 41 tipos nativos instanciáveis (17 originais + 9
  // CAMAP migrados + mod_diagram do Mermaid + 14 SPFx).
  assert.equal(types.length, 41, 'os 41 tipos nativos instanciáveis (17 + 9 CAMAP + diagram + 14 SPFx)');
  assert.ok(types.includes('mod_menu') && types.includes('mod_layout_row') && types.includes('mod_breadcrumbs'), 'menu, breadcrumbs e layout-row (chaves canônicas) entram na auditoria');
  assert.ok(types.includes('mod_banner_hero') && types.includes('mod_page_header'), 'módulos CAMAP migrados entram na auditoria nativa');
  assert.ok(types.includes('mod_diagram'), 'mod_diagram (Mermaid F2-c1) entra na auditoria nativa');
  assert.ok(types.includes('mod_articles_showcase') && types.includes('mod_site_groups'), 'os 14 SPFx migrados (F2-c2) entram na auditoria nativa');
  /* CAMAP migrados (F2-b) e o Mermaid (F2-c1): formulário/catálogo aqui;
   * desenho por tipo nas suítes próprias (tests/padrao-modulos-camap.test.js
   * e tests/mod-diagram.test.js). */
  const CAMAP_MIGRATED = Object.freeze(['mod_banner_hero', 'mod_feature_band', 'mod_quote_band', 'mod_category_cards', 'mod_news_band', 'mod_links_band', 'mod_footer_menu', 'mod_page_toc', 'mod_page_header', 'mod_diagram', 'mod_articles_showcase', 'mod_content_rollup', 'mod_news_feed', 'mod_news_banner', 'mod_news_external', 'mod_links_list', 'mod_links_grid', 'mod_links_tree', 'mod_links_styles', 'mod_button', 'mod_glossary', 'mod_birthdays', 'mod_org_chart', 'mod_site_groups']);

  /* (a) Formulário: aba "Avançado" com margens, alinhamento, largura e os 11 de Botões. */
  for (const typeKey of types) {
    const html = renderModuleForm(moduleFormBase(typeKey));
    assert.match(html, /id="admin-tab-module-advanced-label"[^>]*>Avançado</, `${typeKey}: aba Avançado no formulário`);
    const panel = html.slice(html.indexOf('id="admin-tab-module-advanced-panel"'));
    for (const field of ADVANCED_FIELD_NAMES) {
      assert.ok(panel.includes(`name="param:${field}"`), `${typeKey}: campo Avançado ${field}`);
    }
    assert.ok(panel.includes('>Botões</h4>'), `${typeKey}: grupo "Botões" separado no Avançado`);
    for (const label of ['Módulo', 'Parâmetros', 'Atribuição de menu']) {
      assert.ok(new RegExp(`id="admin-tab-module-${label === 'Módulo' ? 'module' : label === 'Parâmetros' ? 'params' : 'assignment'}-label"[^>]*>${label}`).test(html), `${typeKey}: aba ${label} presente`);
    }
  }
  console.log('ok - nativos (a) formulário: aba Avançado com margens, alinhamento, largura e os 11 campos Botões nos 17 tipos');

  /* (b) Gravação: salvar com opções do Avançado e ler de volta preserva as chaves. */
  for (const typeKey of types) {
    const repositories = repositoriesFixture();
    const admin = createAdminService(repositories);
    const ownSettings = typeKey === 'mod_layout_row' ? { columns: 2, column1: 'col-a', column2: 'col-b', gap: 24 }
      : typeKey === 'mod_custom' ? { html: '<p>Corpo</p>' }
        : typeKey === 'mod_menu' ? { startLevel: 1, endLevel: 0 }
          : typeKey === 'mod_breadcrumbs' ? { showHome: true, showLast: true }
            : { limit: 3 };
    const saved = await admin.moduleInstances.create({
      title: `Módulo ${typeKey}`, extensionKey: typeKey, position: typeKey === 'mod_layout_row' ? 'main-bottom' : 'sidebar',
      settings: { ...ownSettings, ...advancedOptions }
    });
    const readBack = JSON.parse(saved.settingsJson);
    for (const [field, value] of Object.entries(advancedOptions)) {
      assert.deepEqual(readBack[field], value, `${typeKey}: ${field} preservado no round-trip`);
    }
    assert.deepEqual(readBack, { ...ownSettings, ...advancedOptions }, `${typeKey}: settings com as opções do Avançado exatamente como gravadas`);
    const fetched = await admin.moduleInstances.get(saved.id);
    assert.deepEqual(JSON.parse(fetched.settingsJson), readBack, `${typeKey}: leitura do repositório devolve as mesmas chaves`);
  }
  console.log('ok - nativos (b) gravação: opções do Avançado gravadas e lidas de volta nos 17 tipos');

  /* (c) Desenho com opções: o HTML do tipo sai dentro do invólucro com as declarações esperadas.
   * (F2-b: os 9 CAMAP têm os seus DESENHOS provados caso a caso na suíte
   * própria padrao-modulos-camap — invólucro e célula lá; aqui seguem os
   * originais F1a; a estrutura do Avançado dos 26 é provada nos itens (a)/(b).) */
  const renderScope = types.filter((key) => !CAMAP_MIGRATED.includes(key));
  for (const typeKey of renderScope) {
    const entries = resolveModuleEntries([instanceWith(typeKey, { ...advancedOptions })], {}, new Date('2030-01-01T10:00:00Z'), TEMPLATE_MODULE_POSITIONS);
    const [entry] = entries['main-bottom'];
    assert.equal(entry.moduleBoxStyle, EXPECTED_BOX_STYLE, `${typeKey}: invólucro com as declarações esperadas das opções do Avançado`);
  }
  console.log('ok - nativos (c) declarações: moduleBoxStyle com margens, largura centralizada e as 11 variáveis Botões nos 17 tipos');

  /* (d) Desenho sem opções: o HTML não tem invólucro (byte a byte o anterior). */
  for (const typeKey of renderScope) {
    const entries = resolveModuleEntries([instanceWith(typeKey, typeKey === 'mod_layout_row'
      ? { columns: 2, column1: 'col-a', column2: 'col-b', gap: 24 }
      : typeKey === 'mod_custom' ? { html: '<p>Corpo</p>' } : { limit: 3 })], {}, new Date('2030-01-01T10:00:00Z'), TEMPLATE_MODULE_POSITIONS);
    const [entry] = entries['main-bottom'];
    assert.equal(entry.moduleBoxStyle, undefined, `${typeKey}: sem opções do Avançado não há invólucro`);
  }
  console.log('ok - nativos (d) sem opções: nenhuma chave moduleBoxStyle nos 17 tipos');

  /* (e) Coluna: dentro de uma coluna de Linha de colunas, o módulo aparece
   * na célula. O tipo layout-row é o caso estrutural: uma Linha de colunas
   * nunca fica DENTRO de coluna (a gravação recusa, tests/layout-row-admin
   * §2), então para ele prova-se o papel que o padrão pede — a grade que
   * desenha as células sai dentro do próprio invólucro do Avançado. */
  const ownSettingsOf = (typeKey) => ({
    'mod_custom': { html: '<p>Corpo</p>' },
    'mod_articles_category': { limit: 3, category: 'news' },
    'mod_menu': { startLevel: 1, endLevel: 0 },
    'mod_breadcrumbs': {}
  }[typeKey] ?? { limit: 3 });
  for (const typeKey of renderScope.filter((key) => key !== 'mod_layout_row')) {
    const ownSettings = ownSettingsOf(typeKey);
    const html = await renderSite({
      instances: [
        layoutRowInstance(),
        { ...instanceWith(typeKey, { ...ownSettings, ...minimalAdvanced }), position: 'col-a', ordering: 2 }
      ]
    });
    const cellIndex = html.indexOf('data-mj-cell="col-a"');
    const cellEnd = html.indexOf('data-mj-cell="col-b"');
    assert.ok(cellIndex >= 0, `${typeKey}: a célula col-a é desenhada`);
    const cell = html.slice(cellIndex, cellEnd);
    assert.ok(cell.includes('mj-module-box'), `${typeKey}: o módulo da coluna sai com o invólucro (margem + Botões)`);
    assert.ok(cell.includes(MARKER[typeKey]), `${typeKey}: o HTML do tipo aparece dentro da célula da coluna`);
    assert.ok(cell.includes('margin-top:10px') && cell.includes('--mj-button-bg:#0b6e4f'), `${typeKey}: declarações do Avançado dentro da célula`);
  }
  /* layout-row, o caso estrutural: a própria linha com as opções do Avançado
   * desenhou as células, dentro do invólucro dela (grade envolvida). */
  {
    const html = await renderSite({ instances: [
      { ...layoutRowInstance(), settingsJson: JSON.stringify({ columns: 2, column1: 'col-a', column2: 'col-b', gap: 24, ...minimalAdvanced }) },
      { ...instanceWith('articles-latest', { limit: 3, ...minimalAdvanced }), position: 'col-a', ordering: 2 }
    ] });
    const gridStart = html.indexOf('<div class="mj-module-box"');
    const gridIndex = html.indexOf('data-mj-layout-row');
    assert.ok(gridIndex > gridStart && gridStart >= 0, 'layout-row: a grade da linha fica dentro do invólucro do próprio Avançado');
    assert.ok(html.slice(gridStart, gridStart + 400).includes('margin-top:10px') && html.slice(gridStart, gridStart + 400).includes('--mj-button-bg:#0b6e4f'), 'layout-row: declarações do Avançado no invólucro da linha');
  }
  console.log('ok - nativos (e) coluna: o módulo aparece na célula com o invólucro do Avançado nos 16 tipos; a Linha de colunas (nunca dentro de coluna) desenhou as células dentro do próprio invólucro');

  /* (c2) Revisão, importante 3: o desenho de VERDADE, pelo
   * registry.renderPosition (o caminho que o shell usa), para os 17 tipos:
   * sem opções o HTML do tipo sai sem invólucro; com margens e Botões sai
   * dentro de `div.mj-module-box` com as declarações esperadas. Não basta o
   * `moduleBoxStyle` do item (c): uma regressão no registro que perdesse o
   * invólucro (ou o HTML) seria invisível lá. */
  const registry = createModuleRegistry()
    // F1a: o registro usa as chaves canônicas, como o núcleo (index.js).
    .register('mod_menu', menuModule)
    .register('mod_breadcrumbs', breadcrumbsModule)
    .register('mod_articles_latest', articlesLatestModule).register('mod_articles_category', articlesCategoryModule)
    .register('mod_articles_news', articlesNewsModule).register('mod_articles_featured', articlesFeaturedModule)
    .register('mod_tags_similar', tagsSimilarModule).register('mod_tags_popular', tagsPopularModule)
    .register('mod_articles_archive', articlesArchiveModule).register('mod_custom', customHtmlModule)
    .register('mod_login', loginModule).register('mod_articles_categories', articlesCategoriesModule)
    .register('mod_related_items', relatedItemsModule).register('mod_footer', footerModule)
    .register('mod_articles', articlesModule).register('mod_search', searchModule)
    .register('mod_layout_row', layoutRowModule);
  /* Contexto de módulo mínimo por tipo (mesmos dados do ADAPTER, sem
   * adaptador): artigos prontos, menu, sessão e a grade da Linha de colunas
   * vêm direto; o registry só espalha o contexto e mescla os settings.
   * Breadcrumbs (0.24.0): `items` é a trilha da página — no RENDER_CONTEXT,
   * uma trilha mínima serve para o desenho (articles-category sobrepõe items
   * com a categoria; breadcrumbs lê a trilha do contexto). */
  const RENDER_CONTEXT = {
    menus: MENUS.map((item) => ({ ...item })), activePath: '/',
    articles: [ARTICLE, { ...ARTICLE, alias: 'relacionado', title: 'Relacionado' }],
    featuredArticles: [{ ...ARTICLE, featured: true }],
    /* 0.24.0 (17 tipos): dois consumidores distintos leem `items` —
     * articles-category lista artigos; breadcrumbs (nativo) desenha a
     * trilha. No RENDER_CONTEXT do c2, articles-category recebe a lista
     * de artigos via override por tipo abaixo; `items` base é a trilha
     * mínima para breadcrumbs. */
    items: [{ label: 'Início', href: '#/' }, { label: 'Artigo' }],
    articlesCategoryItems: [ARTICLE, { ...ARTICLE, alias: 'relacionado', title: 'Relacionado' }],
    tags: [{ name: 'tag', count: 2 }], months: [{ year: 2026, month: 1, count: 1 }],
    categories: [{ id: 1, title: 'News', alias: 'news' }],
    similarArticles: [{ ...ARTICLE, alias: 'relacionado', title: 'Relacionado' }],
    article: ARTICLE, session: { name: 'Autor' }, siteName: 'Site', now: new Date('2030-01-01T10:00:00Z'),
    link: (path) => `#${path}`, articleLink: (alias) => `#/article/${encodeURIComponent(alias)}`,
    icon: () => '', sanitizeEditorHtml: (html) => String(html ?? ''),
    layoutRowCells: { 'col-a': '<p>célula a</p>', 'col-b': '' }, layoutRowColumns: ['col-a', 'col-b']
  };
  const ownSettingsForRender = (typeKey) => ({
    'mod_custom': { html: '<p>Corpo</p>' },
    'mod_articles_category': { limit: 3, category: 'news' },
    'mod_articles_news': { limit: 3 },
    'mod_articles_featured': { limit: 3 },
    'mod_tags_similar': { limit: 5 },
    'mod_articles_archive': { limit: 12 },
    'mod_related_items': { limit: 5 },
    articles: { limit: 5 },
    menu: { startLevel: 1, endLevel: 0 },
    breadcrumbs: {},
    'mod_layout_row': { columns: 2, column1: 'col-a', column2: 'col-b', gap: 24 }
  }[typeKey] ?? { limit: 3 });
  for (const typeKey of renderScope) {
    const entry = (moduleBoxStyle) => ({
      name: typeKey, title: `Módulo ${typeKey}`, position: 'main-bottom', order: 1,
      settings: ownSettingsForRender(typeKey), showTitle: false, ...(moduleBoxStyle ? { moduleBoxStyle } : {})
    });
    /* articles-category lê `items` como artigos (contrato do tipo);
     * breadcrumbs lê `items` como trilha — override por consumidor. */
    const context = typeKey === 'mod_articles_category'
      ? { ...RENDER_CONTEXT, items: RENDER_CONTEXT.articlesCategoryItems }
      : RENDER_CONTEXT;
    const plainHtml = registry.renderPosition('main-bottom', [entry()], context);
    assert.ok(plainHtml.includes(MARKER[typeKey]), `${typeKey}: renderPosition desenha o HTML do tipo (sem invólucro)`);
    assert.ok(!plainHtml.includes('mj-module-box'), `${typeKey}: sem opções do Avançado, renderPosition não envolve em mj-module-box`);
    const boxedHtml = registry.renderPosition('main-bottom', [entry(EXPECTED_BOX_STYLE)], context);
    assert.ok(boxedHtml.startsWith(`<div class="mj-module-box" style="${EXPECTED_BOX_STYLE}">`), `${typeKey}: com margens e Botões, o HTML sai dentro de div.mj-module-box com as declarações`);
    assert.ok(boxedHtml.includes(MARKER[typeKey]), `${typeKey}: o HTML do tipo está dentro do invólucro`);

    /* (e2) dentro da célula: a mesma marcação `data-mj-cell` do tmpl do
     * layout-row (o conteúdo da célula é o HTML da posição, pronto). */
    const cellEntry = { ...entry(EXPECTED_BOX_STYLE), position: 'col-a' };
    const cellHtml = `<div class="mj-layout-row__cell" data-mj-cell="col-a">${registry.renderPosition('col-a', [cellEntry], context)}</div>`;
    assert.ok(cellHtml.startsWith('<div class="mj-layout-row__cell" data-mj-cell="col-a">') && cellHtml.includes(MARKER[typeKey]), `${typeKey}: o HTML do tipo aparece dentro da célula da Linha de colunas`);
    assert.ok(cellHtml.includes('mj-module-box'), `${typeKey}: o invólucro acompanha o tipo dentro da célula`);
  }
  console.log('ok - nativos (c2)+(e2) renderPosition: os 17 tipos renderizados sem invólucro, dentro de div.mj-module-box e dentro da célula, com o HTML próprio de cada tipo');

  /* (f) Botões dos tipos com botão (revisão, importante 3): busca (o
   * `<button type="submit">` do formulário do tipo search), menu (o
   * `<button class="mm-toggler">` dos submenus do mod_menu) e login (o link
   * de entrada, sem botão próprio) são estilizados pelo CSS do template
   * cassiopeia; as regras de botão que os estilizam passam pela AUDITORIA do
   * verificador (checkModuleStandard, seções 3 e 5 de docs/PADRAO-MODULOS.md).
   * O verificador precisa da closure de parsers (tmp/step2/camap-source): no
   * filho standalone do runner ela falta por design (a mesma marca de
   * requiresParserClosure de tests/run-tests.js) e a prova fica INCOMPLETA
   * com a mensagem abaixo — nunca aprovada em silêncio; no checkout completo
   * a auditoria roda de verdade.
   *
   * VIOLAÇÕES REAIS trazidas à luz pelo endurecimento do verificador
   * (programador C1, importante 1/bloqueante 1 da revisão): as regras
   * `:is(button[type="submit"], …)`, a de `:hover/:focus-visible` e a do
   * botão da busca no cabeçalho NÃO leem as variáveis do grupo "Botões"
   * (`--mj-button-*`) e não são prefixadas pela raiz do módulo — o template
   * segue as variáveis do próprio template (`--cassiopeia-*`). Elas estão
   * REGISTRADAS ABAIXO com o conjunto exato por regra (regra + propriedade),
   * sem esconder nada: enquanto o template não for corrigido pelo núcleo
   * (arquivo fora desta auditoria), o conjunto bloqueado no assert é o
   * documento do estado real; quando o cassiopeia passar a ler as variáveis,
   * o assert falha com "esperado X, obtido []" e força a retirada do
   * registro — a convergência não passa em silêncio. O relatório da fase 2
   * (tmp/fase2/f2c2-relatorio.md) lista cada uma com arquivo:linha. */
  const templateCss = readFileSync(new URL('../src/media/templates/site/cassiopeia/css/template.css', import.meta.url), 'utf8');
  const parserClosurePresent = existsSync(fileURLToPath(new URL('../tmp/step2/camap-source', import.meta.url)))
    && statSync(fileURLToPath(new URL('../tmp/step2/camap-source', import.meta.url))).isDirectory();
  const buttonRule = (selectorStart) => {
    const index = templateCss.indexOf(selectorStart);
    assert.ok(index >= 0, `regra de botão do cassiopeia presente: ${selectorStart}`);
    let cursor = templateCss.indexOf('{', index);
    const start = templateCss.lastIndexOf('}', index) + 1;
    let depth = 0;
    while (true) {
      if (templateCss[cursor] === '{') depth += 1;
      if (templateCss[cursor] === '}') { depth -= 1; if (depth === 0) break; }
      cursor += 1;
    }
    return templateCss.slice(start, cursor + 1).trim();
  };
  const nativeButtonRules = [
    /* Busca: o botão de submeter o formulário de busca. */
    buttonRule('.cassiopeia-template :is(button[type="submit"], .btn-primary) {'),
    buttonRule('.cassiopeia-template :is(button[type="submit"], .btn-primary):hover,'),
    buttonRule('.cassiopeia-template .container-header .search-module-form button {'),
    /* Menu: o alternador de submenu (mm-toggler) do mod_menu — sem tipo de
     * elemento no seletor, o verificador não a classifica (correto: último
     * composto só tem a classe `.mm-toggler`), por isso não gera achado. */
    buttonRule('.cassiopeia-template .container-menu .mm-toggler {')
  ].join('\n');
  if (!parserClosurePresent) {
    /* Filho standalone do runner: sem a closure de parsers a auditoria dos
     * botões do template não roda e a SUÍTE NÃO APROVA essa parte. */
    console.log('INCOMPLETO - auditoria de botões do template nativo não executada (checkout sem a closure de parsers)');
  } else {
    /* Segunda revisão: a auditoria cobre o Cassiopeia INTEIRO (modo template),
     * não só as regras escolhidas acima, para a lista vazia provar cobertura. */
    const fullTemplateAudit = await checkModuleStandard({ manifestXml: NATIVE_BUTTON_PROBE_MANIFEST, cssFiles: [{ name: 'cassiopeia-template.css', text: templateCss }], kind: 'template' });
    assert.deepEqual(fullTemplateAudit.violations, [], 'Cassiopeia inteiro: toda regra de botão lê as variáveis (exceções do modo template documentadas no verificador)');
    const buttonAudit = await checkModuleStandard({ manifestXml: NATIVE_BUTTON_PROBE_MANIFEST, cssFiles: [{ name: 'cassiopeia-botoes-nativos.css', text: nativeButtonRules }] });
    /* Chave semântica (regra + seletor ou propriedade), não o texto integral
     * da mensagem: estável através de pequenos ajustes de redação do
     * verificador, e ainda é o conjunto completo e explícito de achados. */
    const keyOf = (violation) => {
      /* Chave semântica (regra + seletor/propriedade). O seletor pode conter
       * aspas internas (`[type="submit"]`), então a extração usa o sufixo
       * estável da mensagem (" não vem…" / " declara…"), nunca a primeira
       * aspa após o rótulo. */
      if (violation.rule === 'button-rule-root-prefix') {
        const selector = /seletor "(.*)" não vem prefixado/.exec(violation.message)?.[1] ?? violation.message;
        return `${violation.rule} :: ${selector}`;
      }
      const property = /declara ([a-z-]+) sem ler/.exec(violation.message)?.[1] ?? violation.message;
      const selector = /^.*?\d+ "(.*)" declara/.exec(violation.message)?.[1] ?? '';
      return `${violation.rule} :: ${selector} :: ${property}`;
    };
    const recorded = buttonAudit.violations.map(keyOf);
    assert.deepEqual(recorded, NATIVE_BUTTON_KNOWN_VIOLATIONS, 'busca/menu/login: as regras de botão do CSS que os estiliza passam pela auditoria do verificador — as violações reais do cassiopeia estão registradas e listadas no relatório');
    console.log('ok - nativos (f) botões: o alternador do menu e as declarações transparentes/zero da busca passam limpas; as regras `:is(button[type="submit"])`/hover do cassiopeia estão AUDITADAS com as violações reais registradas (relatório f2c2) — correção é do núcleo');
  }

  /* A aba Avançado é comum: MODULE_ADVANCED_PARAMS segue exatamente os 20
   * campos auditados, na ordem do plano (regressão do catálogo). */
  assert.deepEqual(MODULE_ADVANCED_PARAMS.map((definition) => definition.name), ADVANCED_FIELD_NAMES, 'catálogo: MODULE_ADVANCED_PARAMS é a lista auditada, sem campos a mais nem a menos');
  console.log('ok - nativos: catálogo MODULE_ADVANCED_PARAMS coincide com a lista auditada');
  console.log(parserClosurePresent
    ? 'padrao modulos nativos: 7 grupos de testes aprovados (17 tipos x itens a-e, c2/e2 e f da revisão)'
    : 'padrao modulos nativos: 6 grupos de testes aprovados (a-e, c2/e2); auditoria (f) de botões INCOMPLETA sem a closure de parsers');
}

if (process.argv[1] && pathToFileURL(process.argv[1] ?? '').href === import.meta.url) {
  runPadraoModulosNativosTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
