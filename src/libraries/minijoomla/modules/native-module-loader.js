/*
 * F1b (docs/PLANO-PADRONIZACAO-NOMES.md §4, item 1): módulos nativos são
 * importados SÓ quando há instância deles na página (ou um {loadmodule} no
 * corpo de um artigo). O `import()` dinâmico é a única forma do navegador
 * não baixar os 17 módulos — e, na F2, os recursos pesados (Mermaid, 5,3 MB)
 * — em toda visita. Este arquivo é o CATÁLOGO de importação: cada chave
 * canônica aponta para o entrypoint do módulo, e o resolvedor chama o
 * importador EXATAMENTE da chave pedida, nunca outra URI.
 *
 * menu/breadcrumbs são os ÚNICOS também registrados no arranque (embutidos
 * no shell, desenhados mesmo SEM instância) — index.js os registra antes da
 * primeira navegação, e o mapa abaixo os mantém para completude do catálogo.
 * mod_articles_featured depende da posse legada (`articles-featured`
 * instalado): o import só ocorre quando a posse é `native` (sem extensão
 * legada), decidida por navegação pelo `canRegister` do host.
 *
 * O stage-release valida cada `import('./literal')` como dependência do
 * grafo da release: os arquivos entram no empacotamento, mas o navegador
 * só transfere o que a página instancia.
 */
const NATIVE_MODULE_IMPORTERS = Object.freeze({
  mod_articles_latest: () => import('../../../modules/mod_articles_latest/mod_articles_latest.js'),
  mod_articles_category: () => import('../../../modules/mod_articles_category/mod_articles_category.js'),
  mod_articles_news: () => import('../../../modules/mod_articles_news/mod_articles_news.js'),
  mod_articles_featured: () => import('../../../modules/mod_articles_featured/mod_articles_featured.js'),
  mod_tags_similar: () => import('../../../modules/mod_tags_similar/mod_tags_similar.js'),
  mod_tags_popular: () => import('../../../modules/mod_tags_popular/mod_tags_popular.js'),
  mod_articles_archive: () => import('../../../modules/mod_articles_archive/mod_articles_archive.js'),
  mod_custom: () => import('../../../modules/mod_custom/mod_custom.js'),
  mod_login: () => import('../../../modules/mod_login/mod_login.js'),
  mod_articles_categories: () => import('../../../modules/mod_articles_categories/mod_articles_categories.js'),
  mod_related_items: () => import('../../../modules/mod_related_items/mod_related_items.js'),
  mod_footer: () => import('../../../modules/mod_footer/mod_footer.js'),
  mod_articles: () => import('../../../modules/mod_articles/mod_articles.js'),
  mod_layout_row: () => import('../../../modules/mod_layout_row/mod_layout_row.js'),
  mod_search: () => import('../../../modules/mod_search/mod_search.js'),
  mod_menu: () => import('../../../modules/mod_menu/mod_menu.js'),
  mod_breadcrumbs: () => import('../../../modules/mod_breadcrumbs/mod_breadcrumbs.js'),
  /* F2-b (docs/PLANO-PADRONIZACAO-NOMES.md §3.2): pacotes CAMAP V3 movidos
   * para src/modules — import sob demanda pela canônica. */
  mod_banner_hero: () => import('../../../modules/mod_banner_hero/mod_banner_hero.js'),
  mod_feature_band: () => import('../../../modules/mod_feature_band/mod_feature_band.js'),
  mod_quote_band: () => import('../../../modules/mod_quote_band/mod_quote_band.js'),
  mod_category_cards: () => import('../../../modules/mod_category_cards/mod_category_cards.js'),
  mod_news_band: () => import('../../../modules/mod_news_band/mod_news_band.js'),
  mod_links_band: () => import('../../../modules/mod_links_band/mod_links_band.js'),
  mod_footer_menu: () => import('../../../modules/mod_footer_menu/mod_footer_menu.js'),
  mod_page_toc: () => import('../../../modules/mod_page_toc/mod_page_toc.js'),
  mod_page_header: () => import('../../../modules/mod_page_header/mod_page_header.js'),
  /* F2-c1 (docs/PLANO-PADRONIZACAO-NOMES.md §3.3): o módulo Mermaid migra
   * como mod_diagram — import sob demanda pela canônica. O VENDOR
   * (mermaid.min.js, 5,5 MB) NÃO entra no import: o module.js só o injeta
   * como <script> no bind da instância (uma vez por página). */
  mod_diagram: () => import('../../../modules/mod_diagram/mod_diagram.js'),
  /* F2-c2 (docs/PLANO-PADRONIZACAO-NOMES.md §3.3): os 14 SPFx restantes
   * migram para src/modules — import sob demanda pelas canônicas; os
   * module.js seguem byte-a-byte da família (render-only, sem vendor). */
  mod_articles_showcase: () => import('../../../modules/mod_articles_showcase/mod_articles_showcase.js'),
  mod_content_rollup: () => import('../../../modules/mod_content_rollup/mod_content_rollup.js'),
  mod_news_feed: () => import('../../../modules/mod_news_feed/mod_news_feed.js'),
  mod_news_banner: () => import('../../../modules/mod_news_banner/mod_news_banner.js'),
  mod_news_external: () => import('../../../modules/mod_news_external/mod_news_external.js'),
  mod_links_list: () => import('../../../modules/mod_links_list/mod_links_list.js'),
  mod_links_grid: () => import('../../../modules/mod_links_grid/mod_links_grid.js'),
  mod_links_tree: () => import('../../../modules/mod_links_tree/mod_links_tree.js'),
  mod_links_styles: () => import('../../../modules/mod_links_styles/mod_links_styles.js'),
  mod_button: () => import('../../../modules/mod_button/mod_button.js'),
  mod_glossary: () => import('../../../modules/mod_glossary/mod_glossary.js'),
  mod_birthdays: () => import('../../../modules/mod_birthdays/mod_birthdays.js'),
  mod_org_chart: () => import('../../../modules/mod_org_chart/mod_org_chart.js'),
  mod_site_groups: () => import('../../../modules/mod_site_groups/mod_site_groups.js')
});

export const NATIVE_MODULE_KEYS = Object.freeze(Object.keys(NATIVE_MODULE_IMPORTERS));

/*
 * F2-b (docs/PLANO-PADRONIZACAO-NOMES.md §4, item 2): folhas de estilo de
 * módulo nativo endereçadas pela PRÓPRIA versão do núcleo (media/mod_<nome>/),
 * sem passar pelo extensions-host.json. Os 17 nativos originais não têm CSS
 * próprio; os pacotes CAMAP movidos na F2-b declaram as folhas deles aqui.
 * Os caminhos são declarados relativos a este arquivo
 * (application/module-styles.js resume contra import.meta.url) e apontam
 * para a versão da release em que o núcleo rodou — nunca para outra release.
 * As classes CSS de origem (.camap-v3-*) são MANTIDAS (decisão 5 do plano).
 */
export const NATIVE_MODULE_STYLES = Object.freeze({
  mod_banner_hero: ['../../../media/mod_banner_hero/css/hero.css'],
  mod_feature_band: ['../../../media/mod_feature_band/css/feature-band.css'],
  mod_quote_band: ['../../../media/mod_quote_band/css/mission.css'],
  mod_category_cards: ['../../../media/mod_category_cards/css/category-cards.css'],
  mod_news_band: ['../../../media/mod_news_band/css/news-band.css'],
  mod_links_band: ['../../../media/mod_links_band/css/links-band.css'],
  mod_footer_menu: ['../../../media/mod_footer_menu/css/footer.css'],
  mod_page_toc: ['../../../media/mod_page_toc/css/page-toc.css'],
  mod_page_header: ['../../../media/mod_page_header/css/page-header.css'],
  /* F2-c1: folha do mod_diagram (a do Mermaid original, classes .mod-mj-mermaid
   * mantidas — decisão 5). O vendor js/mermaid.min.js NÃO é folha: só o bind
   * o injeta, por instância. F2-c2: as 14 folhas SPFx migradas (mesma forma —
   * classes .mod-mj-* das famílias mantidas). */
  mod_diagram: ['../../../media/mod_diagram/css/mermaid.css'],
  mod_articles_showcase: ['../../../media/mod_articles_showcase/css/hero.css'],
  mod_content_rollup: ['../../../media/mod_content_rollup/css/content-rollup.css'],
  mod_news_feed: ['../../../media/mod_news_feed/css/news.css'],
  mod_news_banner: ['../../../media/mod_news_banner/css/news-banner.css'],
  mod_news_external: ['../../../media/mod_news_external/css/global-news.css'],
  mod_links_list: ['../../../media/mod_links_list/css/custom-links.css'],
  mod_links_grid: ['../../../media/mod_links_grid/css/quick-links-grid.css'],
  mod_links_tree: ['../../../media/mod_links_tree/css/quick-links-hierarchy.css'],
  mod_links_styles: ['../../../media/mod_links_styles/css/quick-links-pro.css'],
  mod_button: ['../../../media/mod_button/css/enhanced-button.css'],
  mod_glossary: ['../../../media/mod_glossary/css/glossary.css'],
  mod_birthdays: ['../../../media/mod_birthdays/css/birthdays.css'],
  mod_org_chart: ['../../../media/mod_org_chart/css/org-chart.css'],
  mod_site_groups: ['../../../media/mod_site_groups/css/group-viewer.css']
});

// Export names by canonical key: each src/modules/mod_<nome>/mod_<nome>.js has
// one spec entry ('<varName>Module'), except mod_custom e os pacotes F2
// (CAMAP/SPFx), que exportam via `export default`.
const NATIVE_EXPORT_ACCESS = Object.freeze({
  mod_articles_latest: 'articlesLatestModule',
  mod_articles_category: 'articlesCategoryModule',
  mod_articles_news: 'articlesNewsModule',
  mod_articles_featured: 'articlesFeaturedModule',
  mod_tags_similar: 'tagsSimilarModule',
  mod_tags_popular: 'tagsPopularModule',
  mod_articles_archive: 'articlesArchiveModule',
  mod_custom: 'default',
  mod_login: 'loginModule',
  mod_articles_categories: 'articlesCategoriesModule',
  mod_related_items: 'relatedItemsModule',
  mod_footer: 'footerModule',
  mod_articles: 'articlesModule',
  mod_layout_row: 'layoutRowModule',
  mod_search: 'searchModule',
  mod_menu: 'menuModule',
  mod_breadcrumbs: 'breadcrumbsModule',
  mod_banner_hero: 'default',
  mod_feature_band: 'default',
  mod_quote_band: 'default',
  mod_category_cards: 'default',
  mod_news_band: 'default',
  mod_links_band: 'default',
  mod_footer_menu: 'default',
  mod_page_toc: 'default',
  mod_page_header: 'default',
  mod_diagram: 'default',
  mod_articles_showcase: 'default',
  mod_content_rollup: 'default',
  mod_news_feed: 'default',
  mod_news_banner: 'default',
  mod_news_external: 'default',
  mod_links_list: 'default',
  mod_links_grid: 'default',
  mod_links_tree: 'default',
  mod_links_styles: 'default',
  mod_button: 'default',
  mod_glossary: 'default',
  mod_birthdays: 'default',
  mod_org_chart: 'default',
  mod_site_groups: 'default'
});

export function isNativeModuleKey(key) {
  return typeof key === 'string' && Object.hasOwn(NATIVE_MODULE_IMPORTERS, key);
}

/*
 * Fábrica do carregador nativo de um núcleo (createApplication). Mantém um
 * cache de promessas por chave (um import por chave por núcleo, inclusive
 * após falha re-tentar em outra navegação); `importModule` injetável existe
 * só para os testes determinísticos — produção usa o import() estático
 * do mapa, que o stage-release reescreve para o caminho da release.
 */
export function createNativeModuleLoader({ importModule, canRegister = () => true, onError = () => {} } = {}) {
  const pending = new Map();
  const loaded = new Map();

  async function nativeImport(key) {
    if (typeof importModule === 'function') {
      const namespace = await importModule(key);
      return namespace?.[NATIVE_EXPORT_ACCESS[key]] ?? namespace?.default ?? namespace;
    }
    const namespace = await NATIVE_MODULE_IMPORTERS[key]();
    return namespace?.[NATIVE_EXPORT_ACCESS[key]] ?? null;
  }

  /*
   * Garante que a chave canônica esteja registrada no registro do núcleo
   * antes de renderizar — o equivalente nativo de
   * createExtensionLoader.ensureModuleRegistered. Devolve true quando o
   * módulo está registrado (ou acabou de ser). Falha de import/contrato é
   * isolada (false): a posição fica sem o módulo, sem derrubar a
   * navegação, o mesmo princípio do extension loader.
   */
  async function ensureNativeRegistered(moduleRegistry, key) {
    if (!isNativeModuleKey(key)) return false;
    if (moduleRegistry.has(key) || loaded.has(key)) return true;
    // Posse legada (F1a §4.4): a negação é silenciosa — o host decide quem é
    // dono da chave antes de qualquer import (featuredOwnership).
    let allowed;
    try { allowed = canRegister(key); } catch { allowed = false; }
    if (allowed !== true) return false;
    if (!pending.has(key)) {
      pending.set(key, (async () => {
        try {
          const module = await nativeImport(key);
          if (!module || typeof module.render !== 'function' || !module.settings) throw new TypeError(`Módulo nativo inválido: ${key}`);
          moduleRegistry.register(key, module);
          loaded.set(key, module);
        } catch (error) {
          onError?.({ key, phase: 'native-module-import', error });
          throw error;
        } finally {
          pending.delete(key);
        }
      })());
    }
    try { await pending.get(key); return true; }
    catch { return false; }
  }

  return Object.freeze({ isNativeModuleKey, ensureNativeRegistered });
}
