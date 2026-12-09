/*
 * mod_mj_quick_links_pro — portê do exemplo SPFx `react-quick-links-pro`.
 *
 * Links rápidos em três estilos de exibição (displayStyle): `cards` (grade com
 * ícone, título e resumo), `buttons` (pílulas com gradiente) e `list` (coluna
 * com borda realçada no hover) — mesmas opções/aparências do original.
 *
 * Dados: artigos PUBLICADOS da categoria `categoryAlias` (regra comum): rótulo
 * = título; destino = Link A (`attribsJson.urls.urla` por `safeUrl`) ou a rota
 * do artigo; nova aba quando `urls.targeta` pede nova janela ou destino externo.
 * Ícone do item (IconName Fluent no original) ⇒ imagem de introdução do artigo
 * (`attribsJson.images.image_intro`), ou a inicial do título em quadrado de
 * destaque ("adaptada"). Descrição do card ⇒ resumo em texto puro do introtext.
 * `description` do parâmetro é o texto introdutório da seção (como o campo do
 * web part original).
 *
 * Edição inline (painel do original: adicionar/editar/excluir, escolher lista)
 * ⇒ "edição pelo painel" do MiniJoomla (artigos). Sem artigos ⇒ ''.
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

/* Links resolvidos: rótulo, destino (Link A/rota), ícone (imagem/inicial), resumo. */
export function resolveProItems(settings, articles, articleLink) {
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
      let href, acceptedUrl = '', newTab = false;
      if (rawUrl) {
        const candidate = safeUrl(rawUrl);
        if (candidate !== '#') {
          href = candidate;
          acceptedUrl = rawUrl;
          newTab = targeta === '_blank' || /^https?:/i.test(candidate);
        }
      }
      if (!href) href = articleRoute(article.alias, articleLink);
      const summary = plainText(article.introtext);
      const image = introImage(article);
      const initial = (title.match(/\p{L}/u) ?? ['?'])[0].toUpperCase();
      /* Tooltip: resumo, senão a URL do Link A ACEITA por `safeUrl` — nunca a
       * URL crua rejeitada (ex.: `javascript:`), que não é o destino. Sem
       * Link A válido (rota interna), cai no título, como o original exibia
       * só URL válida. O valor escapa aqui UMA vez; `href` já vem escapado
       * de `safeUrl`/`articleLink` e não é reutilizado. */
      const tooltip = summary || acceptedUrl || title;
      return { title, href, newTab, image, initial, summary, tooltip };
    })
    .filter((item) => item.title && item.href !== '#');
}

export function renderQuickLinksPro(context = {}) {
  const settings = context.settings ?? {};
  const items = resolveProItems(settings, context.articles, context.articleLink);
  if (!items.length) return '';
  const style = ['cards', 'buttons', 'list'].includes(settings.displayStyle) ? settings.displayStyle : 'cards';
  const description = String(settings.description ?? '').trim();
  const descriptionMarkup = description ? `<p class="mod-mj-quick-links-pro__description">${escapeHtml(plainText(description))}</p>` : '';

  const cards = items.map((item) => {
    const externalAttr = item.newTab ? ' target="_blank" rel="noopener noreferrer"' : '';
    const visual = item.image
      ? `<img class="mod-mj-quick-links-pro__icon" src="${item.image.src}" alt="${escapeHtml(item.image.alt)}" loading="lazy">`
      : `<span class="mod-mj-quick-links-pro__icon mod-mj-quick-links-pro__icon--initial" aria-hidden="true">${escapeHtml(item.initial)}</span>`;
    const summaryMarkup = item.summary ? `<span class="mod-mj-quick-links-pro__summary">${escapeHtml(item.summary)}</span>` : '';
    if (style === 'buttons') {
      return `<li class="mod-mj-quick-links-pro__entry"><a class="mod-mj-quick-links-pro__button" href="${item.href}"${externalAttr} title="${escapeHtml(item.tooltip)}">${visual}<span class="mod-mj-quick-links-pro__text">${escapeHtml(item.title)}</span></a></li>`;
    }
    if (style === 'list') {
      return `<li class="mod-mj-quick-links-pro__entry"><a class="mod-mj-quick-links-pro__list-item" href="${item.href}"${externalAttr} title="${escapeHtml(item.tooltip)}">${visual}<span class="mod-mj-quick-links-pro__text">${escapeHtml(item.title)}</span></a></li>`;
    }
    return `<li class="mod-mj-quick-links-pro__entry"><a class="mod-mj-quick-links-pro__card" href="${item.href}"${externalAttr} title="${escapeHtml(item.tooltip)}">` +
      `<span class="mod-mj-quick-links-pro__card-icon">${visual}</span>` +
      `<span class="mod-mj-quick-links-pro__card-content"><span class="mod-mj-quick-links-pro__card-title">${escapeHtml(item.title)}</span>${summaryMarkup}</span>` +
      `</a></li>`;
  }).join('');

  return `<div class="mod-mj-quick-links-pro" data-mj-module="mod_mj_quick_links_pro" data-style="${style}">${descriptionMarkup}` +
    `<ul class="mod-mj-quick-links-pro__grid mod-mj-quick-links-pro__grid--${style}">${cards}</ul></div>`;
}

const modMjQuickLinksPro = {
  name: 'mod_mj_quick_links_pro',
  settings: { categoryAlias: '', description: '', displayStyle: 'cards', orderBy: 'title' },
  settingsSchema: [
    { name: 'categoryAlias', type: 'string', label: 'Alias da categoria dos links' },
    { name: 'description', type: 'string', label: 'Texto introdutório da seção (vazio oculta)' },
    { name: 'displayStyle', type: 'string', label: 'Estilo de exibição' },
    { name: 'orderBy', type: 'string', label: 'Ordem dos links (sem ordering no artigo)' }
  ],
  render: renderQuickLinksPro
};

export default modMjQuickLinksPro;
