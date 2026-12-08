/*
 * Seletor de tipo de item de menu (com_menus): em vez de digitar o `path`
 * à mão, o administrador escolhe um tipo e um alvo e o caminho existente
 * (/category/<alias>, /article/<alias> ...) é gerado. Caminhos já
 * persistidos que não correspondem a nenhum tipo continuam editáveis como
 * "custom" e são preservados byte a byte.
 */
import { ValidationError } from '../../../../../libraries/minijoomla/core/contracts.js';
import { findComponentOptions } from '../../../../../libraries/minijoomla/application/component-options.js';

export const ARTICLE_ORDER_KEYS = Object.freeze(['publishUp-desc', 'publishUp-asc', 'title-asc']);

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

const SIMPLE = { home: '/', tags: '/tags', search: '/search', archive: '/archive' };
const segment = (value) => encodeURIComponent(String(value ?? '').trim());

/** Gera o caminho a partir de { type, category, article, tag, url, articleOrder, articleList, filterField }; null quando falta o alvo. */
export function buildMenuPath({ type, category, article, tag, url, articleOrder, articleList, filterField } = {}) {
  if (Object.hasOwn(SIMPLE, type)) return SIMPLE[type];
  if (type === 'category' && category) {
    // Sem layout; parâmetros sempre nessa ordem: orderBy, articleList, filterField (0.17.39).
    const extras = [ARTICLE_ORDER_KEYS.includes(articleOrder) ? `orderBy=${articleOrder}` : '', (articleList === 'blog' || articleList === 'table') ? `articleList=${articleList}` : '', filterField === 'show' ? 'filterField=show' : ''].filter(Boolean);
    return `/category/${segment(category)}${extras.length ? `?${extras.join('&')}` : ''}`;
  }
  if (type === 'article' && article) return `/article/${segment(article)}`;
  if (type === 'tag' && tag) return `/tag/${segment(tag)}`;
  if (type === 'url' && /^https?:\/\/[^\s]+$/i.test(String(url ?? '').trim())) return String(url).trim();
  return null;
}

/*
 * Legado 0.17.36/0.17.37: `/category/<seg>?layout=list[&orderBy=<key>][&articleList=show][&filterField=show|hide]`,
 * forma EXATA (chaves únicas, nessa ordem). `articleList=show` vira `table`, sem ele `''`;
 * `filterField=show` vira `show` e `filterField=hide` (0.17.36) vira `''`.
 */
function parseLegacyCategoryList(text, alias) {
  if (!/^\/category\/[^/?#]+\?layout=list(&orderBy=[^&]+)?(&articleList=show)?(&filterField=(show|hide))?$/.test(text)) return null;
  const query = new URLSearchParams(text.slice(text.indexOf('?') + 1));
  const order = query.get('orderBy');
  if (order !== null && !ARTICLE_ORDER_KEYS.includes(order)) return null;
  const legacyList = query.get('articleList');
  const legacyFilter = query.get('filterField');
  return {
    type: 'category', category: alias, ...(order ? { articleOrder: order } : {}),
    articleList: legacyList === 'show' ? 'table' : '',
    filterField: legacyFilter === 'show' ? 'show' : ''
  };
}

/** Inverso de buildMenuPath: { type, category, article, tag, url, articleOrder, articleList, filterField }; type 'custom' quando não reconhecido. */
export function parseMenuPath(path) {
  const text = String(path ?? '');
  const simple = Object.entries(SIMPLE).find(([, value]) => value === text);
  if (simple) return { type: simple[0] };
  const decode = (value) => { try { return decodeURIComponent(value); } catch { return null; } };
  let match = text.match(/^\/category\/([^/?#]+)(\?.*)?$/);
  if (match && decode(match[1]) !== null) {
    const alias = decode(match[1]);
    if (!match[2]) return { type: 'category', category: alias };
    // forma canônica nova: só quando o caminho é exatamente o que buildMenuPath geraria; o resto segue adiante.
    if (new URLSearchParams(match[2].replace(/^\?/, '')).get('layout') !== 'list') {
      const query = new URLSearchParams(match[2].replace(/^\?/, ''));
      const keys = [...query.keys()];
      const unique = keys.every((key, index) => keys.indexOf(key) === index);
      if (unique && keys.every((key) => ['orderBy', 'articleList', 'filterField'].includes(key))) {
        const order = query.get('orderBy');
        const articleList = query.get('articleList');
        const filter = query.get('filterField');
        if ((order === null || ARTICLE_ORDER_KEYS.includes(order)) && (articleList === null || articleList === 'blog' || articleList === 'table') && (filter === null || filter === 'show')) {
          const parsed = { type: 'category', category: alias, ...(order ? { articleOrder: order } : {}) };
          if (articleList) parsed.articleList = articleList;
          if (filter) parsed.filterField = filter;
          if (buildMenuPath({ ...parsed }) === text) return parsed;
        }
      }
    }
    const legacy = parseLegacyCategoryList(text, alias);
    if (legacy) return legacy;
    return { type: 'custom' };
  }
  match = text.match(/^\/article\/([^/?#]+)$/);
  if (match && decode(match[1]) !== null) return { type: 'article', article: decode(match[1]) };
  match = text.match(/^\/tag\/([^/?#]+)$/);
  if (match && decode(match[1]) !== null) return { type: 'tag', tag: decode(match[1]) };
  if (/^https?:\/\/[^\s]+$/i.test(text)) return { type: 'url', url: text };
  return { type: 'custom' };
}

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
