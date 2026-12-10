/*
 * mod_mj_quick_links_grid — portê do exemplo SPFx `react-quick-links-grid`.
 *
 * Grade responsiva de ícone + título. Dados: artigos PUBLICADOS da categoria
 * `categoryAlias` (regra comum): rótulo = título; destino = Link A
 * (`attribsJson.urls.urla` por `safeUrl`) ou a rota do artigo; nova aba quando
 * `urls.targeta` pede nova janela ou o destino é externo.
 *
 * Tamanho uniforme (pedido do usuário): todos os cartões ficam do tamanho do
 * maior — colunas iguais (`minmax(120px, 1fr)`) + `grid-auto-rows: 1fr` no
 * CSS; título longo quebra linha dentro do cartão, sem cortar.
 *
 * Ícone do cartão: por pedido, o **ícone do artigo** (`attribsJson.icon`, SVG
 * via `context.icon` do host — nunca montado aqui) vence quando "mostrar
 * ícones" está ligado e o host o fornece; sem ícone no artigo, mantém o
 * comportamento do portê: imagem do artigo (mesma regra do camap-v3-news-band):
 * `attribsJson.images.image_intro` com conteúdo vence; vazio, a primeira `<img>`
 * do texto do artigo (introtext; senão fulltext), lida por regex restrita e
 * rejeita mailto/data/blob/javascript/file: e `#`, depois `safeUrl`. Sem
 * imagem, a inicial do título num quadrado com a cor de destaque.
 *
 * Sem artigos publicados na categoria ⇒ `render` devolve ''.
 */

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

const BLOCKED_URL = /^(?:javascript|data|vbscript|file):/i;

function safeUrl(value = '') {
  const url = String(value ?? '').trim();
  let parsed;
  try { parsed = new URL(url, 'https://minijoomla.invalid'); } catch { return '#'; }
  const protocol = parsed.protocol.toLowerCase();
  if (!url || BLOCKED_URL.test(url) || /[\u0000-\u0020\u007f]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

function parseJsonObject(value) {
  if (value === undefined || value === null || value === '') return {};
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

/* Entidades HTML mínimas para o src/alt da <img> embutida no texto do artigo:
 * decodificadas ANTES de validar a URL (`&#106;avascript:` tem de ser recusado). */
function decodeEntities(value = '') {
  return String(value ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code = entity[1] === 'x' || entity[1] === 'X'
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try { return String.fromCodePoint(code); } catch { return match; }
    }
    const named = { amp: '&', quot: '"', apos: "'", nbsp: ' ' }[entity];
    return named === undefined ? match : named;
  });
}

function plainText(html) {
  return decodeEntities(String(html ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/* ---- imagem-ícone do artigo: image_intro vence; senão a primeira <img> do texto ---- */

/* `(?<![\w:-])` impede que `data-src`, `xlink:href` ou `ng-src` sejam lidos como
 * `src`: `\b` sozinho NÃO separa `-`/`:` (`-` conta como fronteira em regex). */
const IMG_TAG = /<img\b[^>]*>/i;
const IMG_SRC = /(?<![\w:-])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;
const IMG_ALT = /(?<![\w:-])alt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;

/* Primeiro valor com conteúdo real (não vazio/só espaços): `'' ?? x` manteria
 * o vazio e esconderia a imagem derivada do texto. */
function firstNonBlank(...values) {
  for (const value of values) {
    const text = String(value ?? '').trim();
    if (text) return text;
  }
  return '';
}

/* Primeira <img> embutida no HTML (introtext; vazio, fulltext): lê só src/alt
 * por regex restrita e devolve '' quando o src falha no safeUrl. */
function firstEmbeddedImage(html, fallbackAlt = '') {
  const tag = String(html ?? '').match(IMG_TAG);
  if (!tag) return { image: '', imageAlt: '' };
  const pick = (regex) => {
    const match = tag[0].match(regex);
    if (!match) return '';
    return decodeEntities(match[1] ?? match[2] ?? match[3] ?? '');
  };
  const src = pick(IMG_SRC);
  if (safeUrl(src) === '#') return { image: '', imageAlt: '' };
  return { image: src, imageAlt: plainText(pick(IMG_ALT)) || String(fallbackAlt ?? '').trim() };
}

const DATE_FIELDS = ['publishUp', 'publishDown', 'created'];
function isPublished(article) {
  if (!article || typeof article !== 'object') return false;
  if (article.trashed === true || article.published === false || article.published === 0 || article.published === '0') return false;
  const now = Date.now();
  const up = article.publishUp ? Date.parse(article.publishUp) : NaN;
  const down = article.publishDown ? Date.parse(article.publishDown) : NaN;
  if (Number.isFinite(up) && up > now) return false;
  if (Number.isFinite(down) && down <= now) return false;
  return true;
}

function matchesCategory(article, alias) {
  const wanted = String(alias ?? '').trim().toLowerCase();
  const value = String(article.categoryAlias ?? '').trim().toLowerCase();
  return wanted !== '' && value === wanted;
}

function articleRoute(alias, articleLink) {
  const clean = String(alias ?? '').trim();
  if (!clean) return '#';
  if (typeof articleLink === 'function') {
    const url = String(articleLink(clean) ?? '');
    return url && url !== '#' ? url : `#/article/${encodeURIComponent(clean)}`;
  }
  return `#/article/${encodeURIComponent(clean)}`;
}

/* Imagem do artigo usada como ícone (mesma regra do camap-v3-news-band):
 * `image_intro` com conteúdo vence; vazio, a primeira <img> do introtext
 * (senão do fulltext). Alt = `image_intro_alt` → alt da <img> → título.
 * Rejeita mailto/data/blob/javascript/file: e `#`, depois `safeUrl`. */
export function introImage(article) {
  const images = parseJsonObject(article.attribsJson).images;
  const data = images && typeof images === 'object' ? images : {};
  const declaredImage = typeof data.image_intro === 'string' ? data.image_intro.trim() : '';
  const title = plainText(article.title);
  const embedded = declaredImage
    ? { image: '', imageAlt: '' }
    : firstEmbeddedImage(firstNonBlank(article.introtext, article.fulltext), title);
  const raw = firstNonBlank(declaredImage, embedded.image);
  if (!raw || /^(?:mailto|data|blob|javascript|file):/i.test(raw) || raw.startsWith('#')) return '';
  const src = safeUrl(raw);
  return src === '#' ? '' : { src, alt: firstNonBlank(data.image_intro_alt, embedded.imageAlt) };
}

/* Checkbox do painel (radio 1/0 ⇒ booleano); hosts antigos podem mandar string. */
function isOn(value, defaultWhenMissing = true) {
  if (value === undefined || value === null || value === '') return defaultWhenMissing;
  return value === true || value === 1 || String(value) === '1';
}

/*
 * Ícone do artigo (`attribsJson.icon`, contrato MiniJoomla 0.19.0): o SVG vem
 * de `context.icon(nome, { size })` — seguro por construção (o host só aceita
 * nomes da biblioteca); host antigo sem `context.icon` ou nome desconhecido ⇒
 * '' (cai no comportamento anterior do portê: imagem/inicial).
 */
export function articleIconSvg(article, context) {
  const icon = typeof context?.icon === 'function' ? context.icon : null;
  if (!icon) return '';
  const name = String(parseJsonObject(article?.attribsJson).icon ?? '').trim();
  if (!name) return '';
  return String(icon(name, { size: 40 }) ?? '');
}

/* Ordenação: ordering do artigo (v2.0 do original: orderby asc), senão orderBy. */
export function resolveGridItems(settings, articles, articleLink, context = {}) {
  const alias = String(settings.categoryAlias ?? '').trim();
  if (!alias) return [];
  const orderBy = String(settings.orderBy ?? 'title');
  const dateOf = (article) => {
    for (const field of DATE_FIELDS) if (article[field]) {
      const time = Date.parse(article[field]);
      if (Number.isFinite(time)) return time;
    }
    return 0;
  };
  return (Array.isArray(articles) ? articles : [])
    .filter((article) => matchesCategory(article, alias) && isPublished(article))
    .sort((left, right) => {
      const lOrder = Number(left.ordering), rOrder = Number(right.ordering);
      const hasL = Number.isFinite(lOrder), hasR = Number.isFinite(rOrder);
      if (hasL && hasR && lOrder !== rOrder) return lOrder - rOrder;
      if (hasL !== hasR) return hasL ? -1 : 1;
      if (orderBy === 'publishUp') return dateOf(right) - dateOf(left);
      return String(left.title ?? '').localeCompare(String(right.title ?? ''), 'pt-BR');
    })
    .map((article) => {
      const title = String(article.title ?? '').trim();
      const urls = parseJsonObject(article.attribsJson).urls ?? {};
      const rawUrl = typeof urls.urla === 'string' ? urls.urla.trim() : '';
      const targeta = String(urls.targeta ?? '').trim().toLowerCase();
      let href, newTab = false;
      if (rawUrl) {
        const candidate = safeUrl(rawUrl);
        if (candidate !== '#') {
          href = candidate;
          newTab = targeta === '_blank' || /^https?:/i.test(candidate);
        }
      }
      if (!href) href = articleRoute(article.alias, articleLink);
      const image = introImage(article);
      const iconSvg = articleIconSvg(article, context);
      const initial = (title.match(/\p{L}/u) ?? ['?'])[0].toUpperCase();
      return { title, href, newTab, image, iconSvg, initial, ariaTitle: String(urls.urlatext ?? '').trim() || title };
    })
    .filter((item) => item.title && item.href !== '#');
}

export function renderQuickLinksGrid(context = {}) {
  const settings = context.settings ?? {};
  const items = resolveGridItems(settings, context.articles, context.articleLink, context);
  if (!items.length) return '';
  const showIcons = isOn(settings.showIcons);
  const listTitle = String(settings.listTitle ?? '').trim();
  const titleMarkup = listTitle ? `<p class="mod-mj-quick-links-grid__title">${escapeHtml(listTitle)}</p>` : '';
  const cards = items.map((item) => {
    const externalAttr = item.newTab ? ' target="_blank" rel="noopener noreferrer"' : '';
    let visual = '';
    if (showIcons) {
      if (item.iconSvg) {
        visual = `<span class="mod-mj-quick-links-grid__icon mod-mj-quick-links-grid__icon--svg" aria-hidden="true">${item.iconSvg}</span>`;
      } else if (item.image) {
        visual = `<img class="mod-mj-quick-links-grid__icon" src="${item.image.src}" alt="${escapeHtml(item.image.alt)}" loading="lazy">`;
      } else {
        visual = `<span class="mod-mj-quick-links-grid__icon mod-mj-quick-links-grid__icon--initial" aria-hidden="true">${escapeHtml(item.initial)}</span>`;
      }
    }
    return `<li class="mod-mj-quick-links-grid__item">` +
      `<a class="mod-mj-quick-links-grid__link" href="${item.href}"${externalAttr} title="${escapeHtml(item.ariaTitle)}">` +
      `${visual}<span class="mod-mj-quick-links-grid__label">${escapeHtml(item.title)}</span>` +
      `</a></li>`;
  }).join('');
  return `<div class="mod-mj-quick-links-grid" data-mj-module="mod_mj_quick_links_grid">${titleMarkup}` +
    `<ul class="mod-mj-quick-links-grid__grid">${cards}</ul></div>`;
}

const modMjQuickLinksGrid = {
  name: 'mod_mj_quick_links_grid',
  settings: { categoryAlias: '', listTitle: '', orderBy: 'title', showIcons: true },
  settingsSchema: [
    { name: 'categoryAlias', type: 'string', label: 'Alias da categoria dos links' },
    { name: 'listTitle', type: 'string', label: 'Título da grade (vazio oculta)' },
    { name: 'orderBy', type: 'string', label: 'Ordem dos links (sem ordering no artigo)' },
    { name: 'showIcons', type: 'boolean', label: 'Mostrar ícones dos cartões' }
  ],
  render: renderQuickLinksGrid
};

export default modMjQuickLinksGrid;
