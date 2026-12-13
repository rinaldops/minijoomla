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
  ['layout-row', 'mod_layout_row']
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
