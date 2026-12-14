/*
 * Tabela de correspondência permanente de chaves de módulo nativo
 * (docs/PLANO-PADRONIZACAO-NOMES.md, seção 4, item 4). A chave canônica
 * dos 17 tipos nativos é o nome da pasta do Joomla (`mod_*`). Instâncias,
 * layouts de template (R-01) e pacotes antigos gravados com a chave kebab
 * continuam funcionando: toda ENTRADA de dados do núcleo canoniza antes de
 * qualquer comparação; o painel aceita a antiga e grava a canônica.
 */
export const LEGACY_MODULE_KEYS = Object.freeze(Object.fromEntries([
  ['articles', 'mod_articles'],
  ['articles-latest', 'mod_articles_latest'],
  ['articles-category', 'mod_articles_category'],
  ['articles-news', 'mod_articles_news'],
  ['articles-featured', 'mod_articles_featured'],
  ['articles-categories', 'mod_articles_categories'],
  ['articles-archive', 'mod_articles_archive'],
  ['related-items', 'mod_related_items'],
  ['tags-popular', 'mod_tags_popular'],
  ['tags-similar', 'mod_tags_similar'],
  ['custom-html', 'mod_custom'],
  ['search', 'mod_search'],
  ['login', 'mod_login'],
  ['menu', 'mod_menu'],
  ['footer', 'mod_footer'],
  ['breadcrumbs', 'mod_breadcrumbs'],
  ['layout-row', 'mod_layout_row'],
  /* F2-b (docs/PLANO-PADRONIZACAO-NOMES.md §3.2): pacotes CAMAP V3 movidos
   * para src/modules — a chave antiga instalada (persistida nas
   * instâncias/registros) continua válida, canonizando na fronteira. */
  ['camap-v3-hero', 'mod_banner_hero'],
  ['camap-v3-feature-band', 'mod_feature_band'],
  ['camap-v3-mission', 'mod_quote_band'],
  ['camap-v3-category-cards', 'mod_category_cards'],
  ['camap-v3-news-band', 'mod_news_band'],
  ['camap-v3-links-band', 'mod_links_band'],
  ['camap-v3-footer', 'mod_footer_menu'],
  ['camap-v3-page-toc', 'mod_page_toc'],
  ['camap-v3-page-header', 'mod_page_header'],
  /* F2-c1 (docs/PLANO-PADRONIZACAO-NOMES.md §3.3): o módulo Mermaid migra
   * como mod_diagram — a chave antiga instalada (persistida nas
   * instâncias/registros) continua válida, canonizando na fronteira. Os
   * dados, classes CSS (.mod-mj-mermaid*) e data-mj-module="mod_mj_mermaid"
   * seguem os originais (decisão 5); as fontes ficam em
   * extensions/exemplos-spfx até a F3. */
  ['mod_mj_mermaid', 'mod_diagram'],
  /* F2-c2 (docs/PLANO-PADRONIZACAO-NOMES.md §3.3): os 14 SPFx restantes
   * migram para src/modules — a chave antiga é o próprio nome do pacote
   * gravado (instâncias/registros legados continuam válidos, canonizando
   * na fronteira). Classes .mod-mj-* e data-mj-module seguem os originais
   * (decisão 5); as fontes ficam em extensions/exemplos-spfx até a F3. */
  ['mod_mj_hero', 'mod_articles_showcase'],
  ['mod_mj_content_rollup', 'mod_content_rollup'],
  ['mod_mj_news', 'mod_news_feed'],
  ['mod_mj_news_banner', 'mod_news_banner'],
  ['mod_mj_global_news', 'mod_news_external'],
  ['mod_mj_custom_links', 'mod_links_list'],
  ['mod_mj_quick_links_grid', 'mod_links_grid'],
  ['mod_mj_quick_links_hierarchy', 'mod_links_tree'],
  ['mod_mj_quick_links_pro', 'mod_links_styles'],
  ['mod_mj_enhanced_button', 'mod_button'],
  ['mod_mj_glossary', 'mod_glossary'],
  ['mod_mj_birthdays', 'mod_birthdays'],
  ['mod_mj_org_chart', 'mod_org_chart'],
  ['mod_mj_group_viewer', 'mod_site_groups']
]));

/** Chave canônica de um tipo de módulo: a antiga vira a nova (`mod_*`);
 * qualquer outro valor (inclusive não-string) é devolvido sem mudar. */
export function canonicalModuleKey(key) {
  if (typeof key !== 'string') return key;
  // Persistido/congelado: acesso por chave sem invocar acessores.
  const descriptor = Object.getOwnPropertyDescriptor(LEGACY_MODULE_KEYS, key);
  return descriptor && 'value' in descriptor ? descriptor.value : key;
}

/** `true` quando `key` é uma chave antiga com canônica na tabela. */
export function isLegacyModuleKey(key) {
  if (typeof key !== 'string') return false;
  return Object.prototype.hasOwnProperty.call(LEGACY_MODULE_KEYS, key);
}
