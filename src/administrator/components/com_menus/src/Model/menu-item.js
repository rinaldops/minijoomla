/*
 * Seletor de tipo de item de menu (com_menus): em vez de digitar o `path`
 * à mão, o administrador escolhe um tipo e um alvo e o caminho existente
 * (/category/<alias>, /article/<alias> ...) é gerado. Caminhos já
 * persistidos que não correspondem a nenhum tipo continuam editáveis como
 * "custom" e são preservados byte a byte.
 */
import { ValidationError } from '../../../../../libraries/minijoomla/core/contracts.js';
import { findComponentOptions } from '../../../../../libraries/minijoomla/application/component-options.js';
// parseMenuPath/buildMenuPath vivem na biblioteca pública do site (menu-path.js):
// o runtime do site usa o caminho do item de menu e não pode depender do painel.
import { ARTICLE_ORDER_KEYS, buildMenuPath, parseMenuPath } from '../../../../../libraries/minijoomla/application/menu-path.js';

export { ARTICLE_ORDER_KEYS, buildMenuPath, parseMenuPath };

/** Rotulagem canônica da ordem por item de menu, derivada das opções reais de `com_content` (orderBy). */
export function articleOrderOptions() {
  const options = findComponentOptions('content').params.find((param) => param.name === 'orderBy').options;
  return ARTICLE_ORDER_KEYS.map((key) => ({ value: key, ...(options.find((option) => option.value === key) ?? {}) }));
}

export const FILTER_FIELD_KEYS = Object.freeze(['show']);
const FILTER_FIELD_LABELS = Object.freeze({ show: 'Mostrar' });

/** Rotulagem canônica do campo de filtro por item de menu, no mesmo estilo de articleOrderOptions. */
export function filterFieldOptions() {
  return FILTER_FIELD_KEYS.map((key) => ({ value: key, label: FILTER_FIELD_LABELS[key] }));
}

// Lista de artigos (0.17.39): formato Blog ou Tabela escolhido por item de menu; '' é Nenhum.
export const ARTICLE_LIST_KEYS = Object.freeze(['blog', 'table']);
const ARTICLE_LIST_LABELS = Object.freeze({ blog: 'Blog', table: 'Tabela' });

/** Rotulagem canônica da lista de artigos por item de menu, no mesmo estilo de filterFieldOptions. */
export function articleListOptions() {
  return ARTICLE_LIST_KEYS.map((key) => ({ value: key, label: ARTICLE_LIST_LABELS[key] }));
}

export const MENU_TYPES = Object.freeze([
  { key: 'home', label: 'Início (página inicial)' },
  { key: 'category', label: 'Categoria', target: 'category' },
  { key: 'article', label: 'Artigo', target: 'article' },
  { key: 'tag', label: 'Tag', target: 'tag' },
  { key: 'tags', label: 'Lista de tags' },
  { key: 'search', label: 'Busca' },
  { key: 'archive', label: 'Arquivo de artigos' },
  { key: 'url', label: 'URL externa', target: 'url' }
]);

export function toMenuFormValues(record = {}) {
  const parsed = parseMenuPath(record.path ?? '/category/noticias');
  const type = record.path === undefined ? 'category' : parsed.type;
  return { ...record, menuType: type, targetCategory: parsed.category ?? '', targetArticle: parsed.article ?? '', targetTag: parsed.tag ?? '', targetUrl: parsed.url ?? '', articleOrder: parsed.articleOrder ?? '', articleList: parsed.articleList ?? '', filterField: parsed.filterField ?? '' };
}

export function menuTypeOptions(values) {
  const options = MENU_TYPES.map((type) => ({ value: type.key, label: type.label }));
  if (values.menuType === 'custom') options.push({ value: 'custom', label: `Caminho existente (preservado): ${values.path}` });
  return options;
}

export function prepareMenuFormValues(rawValues, record = {}) {
  const { menuType, targetCategory, targetArticle, targetTag, targetUrl, articleOrder, articleList, filterField, ...input } = rawValues;
  if (articleOrder !== undefined && articleOrder !== '' && !ARTICLE_ORDER_KEYS.includes(articleOrder)) throw new ValidationError('Ordem dos artigos inválida.');
  if (articleList !== undefined && articleList !== '' && !ARTICLE_LIST_KEYS.includes(articleList)) throw new ValidationError('Lista de artigos inválida.');
  if (filterField !== undefined && filterField !== '' && !FILTER_FIELD_KEYS.includes(filterField)) throw new ValidationError('Campo de filtro inválido.');
  const path = menuType === 'custom' ? record.path : buildMenuPath({ type: menuType, category: targetCategory, article: targetArticle, tag: targetTag, url: targetUrl, articleOrder, articleList, filterField });
  if (!path) throw new ValidationError('Escolha o destino do item de menu (categoria, artigo, tag ou URL http/https).');
  return { ...input, path };
}
