/*
 * Caminho canônico do item de menu, na biblioteca pública do site: o runtime
 * do site lê a configuração da página da categoria no item de menu (0.17.39)
 * e não pode depender do painel; o seletor de tipo do com_menus apenas
 * re-exporta o que sempre exportou. `buildMenuPath` gera o `path` a partir do
 * tipo/alvo e `parseMenuPath` é o seu inverso; caminhos já persistidos que não
 * correspondem a nenhum tipo continuam como "custom" e são preservados byte a
 * byte.
 *
 * R-01 (PLANO-R-01 §2.3): a escolha de layout de view do item de menu persiste
 * no `path` canônico como `viewLayout=<nome>` — chave distinta do legado
 * `layout=list`. Nome válido: ^[a-z][a-z0-9-]{0,39}$; vazio/ausente é omitido.
 * Tipos com view: home, article, category, tag, tags, search, archive. Em
 * home/tags/search/archive e article/tag é a única query aceita
 * (`?viewLayout=<nome>`, ex.: `/search?viewLayout=grade`); em category fica
 * sempre POR ÚLTIMO na ordem canônica (orderBy, articleList, filterField,
 * viewLayout). Links externos (url) e caminhos customizados nunca recebem
 * viewLayout, e o legado `layout=list` permanece inalterado (sem viewLayout).
 * `parseMenuPath` só reconhece a forma exata que `buildMenuPath` geraria
 * (round-trip estrito): query duplicada, fora da ordem canônica, com nome
 * inválido ou com chaves extras continua `{ type: 'custom' }`, preservada byte
 * a byte.
 */

/** Ordem por item de menu, derivada das opções reais de `com_content` (orderBy); a rotulagem do painel fica em articleOrderOptions. */
export const ARTICLE_ORDER_KEYS = Object.freeze(['publishUp-desc', 'publishUp-asc', 'title-asc']);

// R-01: nome de layout de view do template, mesma regra do catálogo (PLANO-R-01 §2.1): ^[a-z][a-z0-9-]{0,39}$.
const VIEW_LAYOUT_NAME = /^[a-z][a-z0-9-]{0,39}$/;

/** Nome `viewLayout` válido ([a-z][a-z0-9-]{0,39}) ou '' quando ausente/vazio/inválido. */
export function normalizeViewLayoutName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return VIEW_LAYOUT_NAME.test(name) ? name : '';
}

const SIMPLE = { home: '/', tags: '/tags', search: '/search', archive: '/archive' };
const segment = (value) => encodeURIComponent(String(value ?? '').trim());
// Component externo (CONTRATO §3): path canônico /c/<element>/<pathDeclarado>.
// O segmento declarado é preservado LITERALMENTE (bijeção com parseMenuPath);
// nunca geramos link por coincidência com o nome da view.
const COMPONENT_MENU_PATH = /^\/c\/(com_[a-z][a-z0-9_]{2,39})\/([a-z0-9-]{1,40}[a-z0-9-/]{0,120})$/;

/** Gera o caminho a partir de { type, category, article, tag, url, articleOrder, articleList, filterField, viewLayout, componentPath }; null quando falta o alvo. */
export function buildMenuPath({ type, category, article, tag, url, articleOrder, articleList, filterField, viewLayout, componentPath } = {}) {
  const layoutName = normalizeViewLayoutName(viewLayout);
  const suffix = layoutName ? `viewLayout=${layoutName}` : '';
  if (Object.hasOwn(SIMPLE, type)) return suffix ? `${SIMPLE[type]}?${suffix}` : SIMPLE[type];
  if (type === 'component') {
    const path = String(componentPath ?? '').trim();
    if (!COMPONENT_MENU_PATH.test(path)) return null;
    return path;
  }
  if (type === 'category' && category) {
    // Sem layout; parâmetros sempre nessa ordem: orderBy, articleList, filterField, viewLayout (R-01).
    const extras = [ARTICLE_ORDER_KEYS.includes(articleOrder) ? `orderBy=${articleOrder}` : '', (articleList === 'blog' || articleList === 'table') ? `articleList=${articleList}` : '', filterField === 'show' ? 'filterField=show' : '', suffix].filter(Boolean);
    return `/category/${segment(category)}${extras.length ? `?${extras.join('&')}` : ''}`;
  }
  if (type === 'article' && article) return `/article/${segment(article)}${suffix ? `?${suffix}` : ''}`;
  if (type === 'tag' && tag) return `/tag/${segment(tag)}${suffix ? `?${suffix}` : ''}`;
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

/** Inverso de buildMenuPath: { type, category, article, tag, url, articleOrder, articleList, filterField, viewLayout, componentPath }; type 'custom' quando não reconhecido. */
export function parseMenuPath(path) {
  const text = String(path ?? '');
  // R-01: `viewLayout=<nome>` aceito como query canônica por tipo com view (home, article,
  // category, tag, tags, search, archive); qualquer outra query nesses tipos continua custom.
  const canonicalLayoutQuery = /^viewLayout=([a-z][a-z0-9-]{0,39})$/;
  const separator = text.indexOf('?');
  const base = separator < 0 ? text : text.slice(0, separator);
  const query = separator < 0 ? '' : text.slice(separator + 1);
  // Component externo (CONTRATO §3): /c/<element>/<pathDeclarado> SEM query —
  // exatamente a forma que buildMenuPath gera; qualquer query vira custom
  // (preservado byte a byte), como nos demais tipos.
  if (separator < 0 && COMPONENT_MENU_PATH.test(base)) {
    return { type: 'component', componentPath: base };
  }
  const simple = Object.entries(SIMPLE).find(([, value]) => value === base);
  if (simple) {
    if (separator < 0) return { type: simple[0] };
    const layout = canonicalLayoutQuery.exec(query);
    return layout ? { type: simple[0], viewLayout: layout[1] } : { type: 'custom' };
  }
  const decode = (value) => { try { return decodeURIComponent(value); } catch { return null; } };
  let match = text.match(/^\/category\/([^/?#]+)(\?.*)?$/);
  if (match && decode(match[1]) !== null) {
    const alias = decode(match[1]);
    if (!match[2]) return { type: 'category', category: alias };
    // forma canônica nova: só quando o caminho é exatamente o que buildMenuPath geraria; o resto segue adiante.
    if (new URLSearchParams(match[2].replace(/^\?/, '')).get('layout') !== 'list') {
      const query2 = new URLSearchParams(match[2].replace(/^\?/, ''));
      const keys = [...query2.keys()];
      const unique = keys.every((key, index) => keys.indexOf(key) === index);
      if (unique && keys.every((key) => ['orderBy', 'articleList', 'filterField', 'viewLayout'].includes(key))) {
        const order = query2.get('orderBy');
        const articleList = query2.get('articleList');
        const filter = query2.get('filterField');
        const layoutName = normalizeViewLayoutName(query2.get('viewLayout'));
        if ((order === null || ARTICLE_ORDER_KEYS.includes(order)) && (articleList === null || articleList === 'blog' || articleList === 'table') && (filter === null || filter === 'show') && (query2.get('viewLayout') === null || layoutName)) {
          const parsed = { type: 'category', category: alias, ...(order ? { articleOrder: order } : {}) };
          if (articleList) parsed.articleList = articleList;
          if (filter) parsed.filterField = filter;
          if (layoutName) parsed.viewLayout = layoutName;
          if (buildMenuPath({ ...parsed }) === text) return parsed;
        }
      }
    }
    const legacy = parseLegacyCategoryList(text, alias);
    if (legacy) return legacy;
    return { type: 'custom' };
  }
  match = text.match(/^\/article\/([^/?#]+)(?:\?(viewLayout=[a-z][a-z0-9-]{0,39}))?$/);
  if (match && decode(match[1]) !== null) {
    const parsed = { type: 'article', article: decode(match[1]) };
    if (match[2]) parsed.viewLayout = match[2].slice('viewLayout='.length);
    return parsed;
  }
  match = text.match(/^\/tag\/([^/?#]+)(?:\?(viewLayout=[a-z][a-z0-9-]{0,39}))?$/);
  if (match && decode(match[1]) !== null) {
    const parsed = { type: 'tag', tag: decode(match[1]) };
    if (match[2]) parsed.viewLayout = match[2].slice('viewLayout='.length);
    return parsed;
  }
  if (/^https?:\/\/[^\s]+$/i.test(text)) return { type: 'url', url: text };
  return { type: 'custom' };
}
