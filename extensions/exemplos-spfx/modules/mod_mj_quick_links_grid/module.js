/*
 * mod_mj_quick_links_grid — portê do exemplo SPFx `react-quick-links-grid`.
 *
 * Grade responsiva de ícone + título. Dados: artigos PUBLICADOS da categoria
 * `categoryAlias` (regra comum): rótulo = título; destino = Link A
 * (`attribsJson.urls.urla` por `safeUrl`) ou a rota do artigo; nova aba quando
 * `urls.targeta` pede nova janela ou o destino é externo.
 *
 * Ícone do cartão (o original usava nome de ícone Fluent numa coluna da lista):
 * a imagem de introdução do artigo (`attribsJson.images.image_intro`), lida e
 * sanitizada como o core (`renderIntroImage`): rejeita mailto/data/blob/
 * javascript/file: e "#", depois `safeUrl`. Sem imagem, a inicial do título num
 * quadrado com a cor de destaque ("adaptada").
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

/* Imagem de introdução sanitizada (mesma regra do renderIntroImage do core). */
export function introImage(article) {
  const images = parseJsonObject(article.attribsJson).images;
  const data = images && typeof images === 'object' ? images : {};
  const raw = typeof data.image_intro === 'string' ? data.image_intro.trim() : '';
  if (!raw || /^(?:mailto|data|blob|javascript|file):/i.test(raw) || raw.startsWith('#')) return '';
  const src = safeUrl(raw);
  return src === '#' ? '' : { src, alt: String(data.image_intro_alt ?? '').trim() };
}

/* Ordenação: ordering do artigo (v2.0 do original: orderby asc), senão orderBy. */
export function resolveGridItems(settings, articles, articleLink) {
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
      const initial = (title.match(/\p{L}/u) ?? ['?'])[0].toUpperCase();
      return { title, href, newTab, image, initial, ariaTitle: String(urls.urlatext ?? '').trim() || title };
    })
    .filter((item) => item.title && item.href !== '#');
}

export function renderQuickLinksGrid(context = {}) {
  const settings = context.settings ?? {};
  const items = resolveGridItems(settings, context.articles, context.articleLink);
  if (!items.length) return '';
  const listTitle = String(settings.listTitle ?? '').trim();
  const titleMarkup = listTitle ? `<p class="mod-mj-quick-links-grid__title">${escapeHtml(listTitle)}</p>` : '';
  const cards = items.map((item) => {
    const externalAttr = item.newTab ? ' target="_blank" rel="noopener noreferrer"' : '';
    const visual = item.image
      ? `<img class="mod-mj-quick-links-grid__icon" src="${item.image.src}" alt="${escapeHtml(item.image.alt)}" loading="lazy">`
      : `<span class="mod-mj-quick-links-grid__icon mod-mj-quick-links-grid__icon--initial" aria-hidden="true">${escapeHtml(item.initial)}</span>`;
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
  settings: { categoryAlias: '', listTitle: '', orderBy: 'title' },
  settingsSchema: [
    { name: 'categoryAlias', type: 'string', label: 'Alias da categoria dos links' },
    { name: 'listTitle', type: 'string', label: 'Título da grade (vazio oculta)' },
    { name: 'orderBy', type: 'string', label: 'Ordem dos links (sem ordering no artigo)' }
  ],
  render: renderQuickLinksGrid
};

export default modMjQuickLinksGrid;
