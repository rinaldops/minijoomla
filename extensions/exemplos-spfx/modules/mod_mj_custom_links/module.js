/*
 * mod_mj_custom_links — portê do exemplo SPFx `react-custom-links`.
 *
 * Dados: artigos PUBLICADOS da categoria `categoryAlias` (regra comum da frente):
 * rótulo = título; destino = Link A (`attribsJson.urls.urla`, sanitizado por
 * `safeUrl`) ou a rota real do artigo; abre em nova aba quando o Link A pede
 * nova janela (urls.targeta) ou quando o destino é externo (o original do SPFx
 * abria tudo em nova aba; interno segue a rota na mesma aba).
 *
 * Cores/dimensões: os parâmetros são aplicados APENAS por custom properties
 * inline na raiz (`style="--mod-bg:...;--mod-fg:...;--mod-font-size:...;--mod-max-width:...;--mod-max-height:..."`),
 * nunca CSS cru — tudo é validado antes (cores por forma; números com os
 * mesmos limites dos sliders do original).
 *
 * Sem artigos publicados na categoria ⇒ `render` devolve '' (a seção sai da
 * composição; o placeholder "configure a web part" do SPFx não se aplica).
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

/* ---- cores: #rgb | #rrggbb | rgb() | rgba(); inválida ⇒ '' (usa o padrão) ---- */
function safeColor(value) {
  const color = String(value ?? '').trim().toLowerCase();
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(color)) return color;
  const fn = /^rgba?\(\s*([0-9]{1,3})\s*,\s*([0-9]{1,3})\s*,\s*([0-9]{1,3})\s*(?:,\s*(0|0?\.[0-9]+|1(?:\.0+)?)\s*)?\)$/i.exec(color);
  if (!fn) return '';
  const parts = [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return '';
  const alpha = fn[4] === undefined ? 1 : Number(fn[4]);
  if (!(alpha >= 0 && alpha <= 1)) return '';
  return fn[4] === undefined ? `rgb(${parts.join(', ')})` : `rgba(${parts.join(', ')}, ${alpha})`;
}

function clampInt(value, fallback, min, max) {
  const number = typeof value === 'number' ? value : Number.parseInt(String(value ?? '').trim(), 10);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function parseJsonObject(value) {
  if (value === undefined || value === null || value === '') return {};
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function plainText(html) {
  return String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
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

/* Regra comum: destino do artigo-link = Link A sanitizado, ou a rota do artigo. */
function articleRoute(alias, articleLink) {
  const clean = String(alias ?? '').trim();
  if (!clean) return '#';
  if (typeof articleLink === 'function') {
    const url = String(articleLink(clean) ?? '');
    return url && url !== '#' ? url : `#/article/${encodeURIComponent(clean)}`;
  }
  return `#/article/${encodeURIComponent(clean)}`;
}

function resolveLink(article, articleLink) {
  const urls = parseJsonObject(article.attribsJson).urls ?? {};
  const raw = typeof urls.urla === 'string' ? urls.urla.trim() : '';
  const target = String(urls.targeta ?? '').trim().toLowerCase();
  if (raw) {
    const href = safeUrl(raw);
    if (href !== '#') {
      const newTab = target === '_blank' || (!/^#/.test(href) && /^https?:/i.test(href));
      return { href, newTab };
    }
  }
  return { href: articleRoute(article.alias, articleLink), newTab: false };
}

/* Artigos da categoria publicados; `ordering` do artigo vence; sem ordering,
 * aplica `orderBy` (título / data de publicação). */
export function resolveItems(settings, articles, articleLink) {
  const alias = String(settings.categoryAlias ?? '').trim();
  if (!alias) return [];
  const list = (Array.isArray(articles) ? articles : []).filter((article) => matchesCategory(article, alias) && isPublished(article));
  const orderBy = String(settings.orderBy ?? 'title');
  const dateOf = (article) => {
    for (const field of DATE_FIELDS) if (article[field]) {
      const time = Date.parse(article[field]);
      if (Number.isFinite(time)) return time;
    }
    return 0;
  };
  const sorted = [...list].sort((left, right) => {
    const lOrder = Number(left.ordering), rOrder = Number(right.ordering);
    const hasL = Number.isFinite(lOrder), hasR = Number.isFinite(rOrder);
    if (hasL && hasR && lOrder !== rOrder) return lOrder - rOrder;
    if (hasL !== hasR) return hasL ? -1 : 1;
    if (orderBy === 'publishUp') return dateOf(right) - dateOf(left);
    return String(left.title ?? '').localeCompare(String(right.title ?? ''), 'pt-BR');
  });
  return sorted.map((article) => {
    const title = plainText(article.title);
    const link = resolveLink(article, articleLink);
    const description = plainText(article.introtext);
    /* `title` do <a> = rótulo visível (igual ao original: title={link.linkName}). */
    return { title, description, href: link.href, newTab: link.newTab };
  }).filter((item) => item.title && item.href !== '#');
}

export function resolveStyles(settings) {
  return {
    background: safeColor(settings.backgroundColor),
    foreground: safeColor(settings.color),
    fontSize: clampInt(settings.fontSize, 16, 8, 30),
    maxWidth: clampInt(settings.maxWidth, 280, 280, 1200),
    maxHeight: clampInt(settings.maxHeight, 400, 400, 800)
  };
}

export function renderCustomLinks(context = {}) {
  const settings = context.settings ?? {};
  const items = resolveItems(settings, context.articles, context.articleLink);
  if (!items.length) return '';
  const style = resolveStyles(settings);
  /* Cada custom property aparece UMA vez, já com o valor final (parâmetro
   * válido ou padrão) — duplicar com o default por último faria o default
   * vencer em CSS (última declaração ganha), ignorando a cor do usuário. */
  const tokens = [
    `--mod-bg: ${style.background || '#0b6e4f'};`,
    `--mod-fg: ${style.foreground || '#ffffff'};`,
    `--mod-muted: rgba(255, 255, 255, 0.75);`,
    `--mod-font-size: ${style.fontSize}px;`,
    `--mod-max-width: ${style.maxWidth}px;`,
    `--mod-max-height: ${style.maxHeight}px;`
  ];
  const rootStyle = tokens.join(' ');
  const title = String(settings.title ?? '').trim();
  const titleMarkup = title ? `<p class="mod-mj-custom-links__title">${escapeHtml(title)}</p>` : '';
  const links = items.map((item) => {
    const externalAttr = item.newTab ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<li class="mod-mj-custom-links__item"><a class="mod-mj-custom-links__link" href="${item.href}"${externalAttr} title="${escapeHtml(item.title)}">` +
      `<span class="mod-mj-custom-links__icon" aria-hidden="true">🔗</span>` +
      `<span class="mod-mj-custom-links__label">${escapeHtml(item.title)}</span>` +
      (item.description ? `<span class="mod-mj-custom-links__description">${escapeHtml(item.description)}</span>` : '') +
      `</a></li>`;
  }).join('');
  return `<div class="mod-mj-custom-links" data-mj-module="mod_mj_custom_links">` +
    `<div class="mod-mj-custom-links__container" style="${rootStyle}">${titleMarkup}` +
    `<ul class="mod-mj-custom-links__list">${links}</ul></div></div>`;
}

const modMjCustomLinks = {
  name: 'mod_mj_custom_links',
  settings: {
    categoryAlias: '', title: '', orderBy: 'title',
    backgroundColor: '', color: '',
    fontSize: 16, maxWidth: 280, maxHeight: 400
  },
  settingsSchema: [
    { name: 'categoryAlias', type: 'string', label: 'Alias da categoria dos links' },
    { name: 'title', type: 'string', label: 'Título exibido no bloco (vazio oculta)' },
    { name: 'orderBy', type: 'string', label: 'Ordem dos links (sem ordering no artigo)' },
    { name: 'backgroundColor', type: 'string', label: 'Cor de fundo (#rgb, #rrggbb, rgb() ou rgba(); inválida usa o padrão)' },
    { name: 'color', type: 'string', label: 'Cor do texto e ícones (#rgb, #rrggbb, rgb() ou rgba(); inválida usa o padrão)' },
    { name: 'fontSize', type: 'number', label: 'Tamanho da fonte (8 a 30)' },
    { name: 'maxWidth', type: 'number', label: 'Largura máxima (280 a 1200)' },
    { name: 'maxHeight', type: 'number', label: 'Altura máxima (400 a 800)' }
  ],
  render: renderCustomLinks
};

export default modMjCustomLinks;
