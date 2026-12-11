/*
 * Caminho canônico do item de menu, na biblioteca pública do site: o runtime
 * do site lê a configuração da página da categoria no item de menu (0.17.39)
 * e não pode depender do painel; o seletor de tipo do com_menus apenas
 * re-exporta o que sempre exportou. `buildMenuPath` gera o `path` a partir do
 * tipo/alvo e `parseMenuPath` é o seu inverso; caminhos já persistidos que não
 * correspondem a nenhum tipo continuam como "custom" e são preservados byte a
 * byte.
 */

/** Ordem por item de menu, derivada das opções reais de `com_content` (orderBy); a rotulagem do painel fica em articleOrderOptions. */
export const ARTICLE_ORDER_KEYS = Object.freeze(['publishUp-desc', 'publishUp-asc', 'title-asc']);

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
