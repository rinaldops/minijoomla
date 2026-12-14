/*
 * mod_mj_news — feed de notícias (porte do exemplo SPFx `spfx-news`).
 * Fonte: ARTIGOS PUBLICADOS do MiniJoomla (`context.articles`).
 * `source`: `all` (todos), `featured` (só destaques) ou `category`
 * (aliases por vírgula em `categoryAliases`) — correspondência do
 * dataSourceMode original (all/org-selected). Mais recentes primeiro,
 * limitado por `maxNews` (1–100). Seis layouts com a composição do
 * original (Feature, Filmstrip, Grid, List, Marquee, Masonry).
 * `bind`: botão de compartilhar (navigator.share, senão clipboard),
 * reordenação por arraste (allowDrag; ordem em localStorage por instância)
 * e letreiro (marquee) com animação CSS (pausa no hover; desligada quando
 * o usuário pede movimento reduzido). Imagem do card = `image_intro` ou, se
 * vazio, a primeira `<img>` do texto do artigo (introtext/fulltext).
 * showViewsLikes/showComments e
 * atualização automática não existem no MiniJoomla.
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
  if (!url || BLOCKED_URL.test(url) || /[\u0000-\u0020\u007F]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  atilde: 'ã', otilde: 'õ', ccedil: 'ç', acirc: 'â', ecirc: 'ê', ocirc: 'ô', agrave: 'à',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  Atilde: 'Ã', Otilde: 'Õ', Ccedil: 'Ç', Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô', Agrave: 'À'
};

function decodeEntities(value = '') {
  return String(value).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code = entity[1] === 'x' || entity[1] === 'X'
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try { return String.fromCodePoint(code); } catch { return match; }
    }
    const named = NAMED_ENTITIES[entity];
    return named === undefined ? match : named;
  });
}

function plainText(html) {
  return decodeEntities(String(html ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/* ---- imagem do artigo: image_intro vence; senão a primeira <img> do texto ---- */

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
 * por regex restrita, decodifica entidades ANTES de validar (`&#106;avascript:`
 * tem de ser recusado) e devolve '' quando o src falha no safeUrl. */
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

/* Imagem do artigo (mesma regra do camap-v3-news-band): `image_intro` com
 * conteúdo vence; vazio, a primeira <img> do introtext (senão do fulltext).
 * Alt = `image_intro_alt` → alt da <img> → título. Só a URL validada e o alt
 * em texto puro saem daqui — nunca HTML cru. */
function articleImage(article) {
  const images = parseJsonObject(article.attribsJson).images;
  const data = images && typeof images === 'object' ? images : {};
  const declaredImage = typeof data.image_intro === 'string' ? data.image_intro.trim() : '';
  const title = plainText(article.title);
  const embedded = declaredImage
    ? { image: '', imageAlt: '' }
    : firstEmbeddedImage(firstNonBlank(article.introtext, article.fulltext), title);
  return { image: firstNonBlank(declaredImage, embedded.image), imageAlt: firstNonBlank(data.image_intro_alt, embedded.imageAlt) };
}

function parseJsonObject(value) {
  if (value === undefined || value === null || value === '') return {};
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch { return {}; }
}

/* ---- funções puras (testadas no Node) ---- */

const SOURCES = new Set(['all', 'featured', 'category']);
const LAYOUTS = new Set(['feature', 'filmstrip', 'grid', 'list', 'marquee', 'masonry']);
const DIRECTIONS = new Set(['vertical', 'horizontal']);

export function clampNumber(value, fallback, min, max) {
  const parsed = Number.parseInt(String(value ?? '').trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

export function validHeight(value, fallback = '100%') {
  const token = String(value ?? '').trim();
  if (/^\d{1,4}(\.\d+)?(px|%)$/.test(token)) return token;
  if (/^\d{1,3}(\.\d+)?vh$/.test(token)) return token;
  if (/^calc\([^()]{1,80}\)$/.test(token) && !/[<>{}]/.test(token)) return token;
  return fallback;
}

export function selectNews({ settings = {}, articles = [] } = {}) {
  const source = SOURCES.has(String(settings.source)) ? String(settings.source) : 'all';
  const aliases = String(settings.categoryAliases ?? '')
    .split(',').map((alias) => alias.trim().toLowerCase()).filter(Boolean);
  const limitRaw = Number.parseInt(String(settings.maxNews ?? '').trim(), 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 10;
  return (Array.isArray(articles) ? articles : [])
    .filter((article) => article && typeof article === 'object')
    .filter((article) => {
      if (source === 'featured') return article.featured === true || article.featured === 1 || article.featured === '1';
      if (source === 'category') return aliases.includes(String(article.categoryAlias ?? '').trim().toLowerCase());
      return true;
    })
    .filter((article) => String(article.title ?? '').trim())
    .sort((left, right) => {
      const date = (article) => new Date(article.publishUp || article.created || 0).getTime() || 0;
      const diff = date(right) - date(left);
      return diff || Number(right.id ?? 0) - Number(left.id ?? 0);
    })
    .slice(0, limit);
}

export function newsCard(article, context = {}, categories = []) {
  const urls = parseJsonObject(article.attribsJson).urls;
  const resolvedImage = articleImage(article);
  const linkA = typeof urls?.urla === 'string' ? urls.urla.trim() : '';
  const imageSafe = resolvedImage.image ? safeUrl(resolvedImage.image) : '';
  const linkSafe = linkA ? safeUrl(linkA) : '';
  const category = categories.find((row) => String(row.alias ?? '').toLowerCase() === String(article.categoryAlias ?? '').toLowerCase());
  const alias = String(article.alias ?? '').trim();
  const articleHref = alias && typeof context.articleLink === 'function' ? safeUrl(context.articleLink(alias)) : '';
  return {
    id: String(article.id ?? alias ?? ''),
    title: String(article.title ?? '').trim(),
    description: plainText(article.introtext),
    date: String(article.publishUp || article.created || ''),
    author: String(article.authorAlias || article.author || '').trim(),
    category: category ? String(category.title ?? '') : String(article.categoryAlias ?? ''),
    imageUrl: imageSafe && imageSafe !== '#' ? imageSafe : '',
    imageAlt: plainText(resolvedImage.imageAlt),
    linkUrl: linkSafe && linkSafe !== '#' ? linkSafe : '',
    articleUrl: articleHref
  };
}

export function shortDate(value, timezone) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const options = { day: '2-digit', month: 'short', year: 'numeric', timeZone: timezone || undefined };
  try {
    return new Intl.DateTimeFormat('pt-BR', options).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/* Altura aplicada aos cards (o `height` do original é a altura do feed). */
function heightCss(height) {
  const valid = validHeight(height);
  // Alturas em %/vh/calc vão para o contêiner; px limita a linha do card.
  if (valid.endsWith('px')) return { container: '', card: valid };
  // 0.2.1: `%` não vai ao contêiner. Dentro das posições do template a referência é a linha inteira, e `height:100%`
  // esticava o módulo (medido no camap-agp: 2410 px para 950 px de conteúdo, espaço vazio antes do módulo seguinte).
  if (valid.endsWith('%')) return { container: '', card: '' };
  return { container: `height:${valid}`, card: '' };
}

function cardHtml(item, settings, timezone) {
  const showAuthorDate = String(settings.showAuthorDate ?? '1') !== '0';
  const showShare = String(settings.showShare ?? '1') !== '0';
  const href = item.linkUrl || item.articleUrl || '#';
  const external = Boolean(item.linkUrl);
  const metaParts = [];
  if (item.category) metaParts.push(`<span class="mod-mj-news-card__category">${escapeHtml(item.category)}</span>`);
  if (showAuthorDate) {
    const date = shortDate(item.date, timezone);
    if (item.author) metaParts.push(`<span class="mod-mj-news-card__author">${escapeHtml(item.author)}</span>`);
    if (date) metaParts.push(`<span class="mod-mj-news-card__date">${escapeHtml(date)}</span>`);
  }
  const meta = metaParts.length ? `<p class="mod-mj-news-card__meta">${metaParts.join('')}</p>` : '';
  const image = item.imageUrl
    ? `<img class="mod-mj-news-card__image" src="${item.imageUrl}" alt="${escapeHtml(item.imageAlt)}" loading="lazy">`
    : `<div class="mod-mj-news-card__image mod-mj-news-card__image--empty" role="presentation"></div>`;
  const bodyLines = clampNumber(settings.bodyLines, 2, 0, 4);
  const body = bodyLines > 0 && item.description
    ? `<p class="mod-mj-news-card__body">${escapeHtml(item.description)}</p>`
    : '';
  const share = showShare
    ? `<button type="button" class="mod-mj-news-card__share" data-mj-share="${escapeHtml(item.articleUrl || item.linkUrl)}" aria-label="Compartilhar ${escapeHtml(item.title)}">Compartilhar</button>`
    : '';
  return { href, external, meta, image, body, share, headline: item.title, item };
}

function applyCardStyles(settings) {
  const headline = clampNumber(settings.headlineLines, 2, 1, 5);
  const body = clampNumber(settings.bodyLines, 2, 0, 4);
  return {
    '--mj-news-headline-lines': String(headline),
    '--mj-news-body-lines': String(Math.max(body, 1)),
    '--mj-news-body-display': body > 0 ? 'block' : 'none'
  };
}

export function renderNews(context = {}) {
  const settings = context.settings ?? {};
  const articles = selectNews({ settings, articles: context.articles ?? [] });
  if (!articles.length) return '';
  const items = articles.map((article) => newsCard(article, context, context.categories ?? []));
  const layout = LAYOUTS.has(String(settings.layout)) ? String(settings.layout) : 'feature';
  const direction = DIRECTIONS.has(String(settings.marqueeDirection)) ? String(settings.marqueeDirection) : 'vertical';
  const heights = heightCss(settings.height);
  const styleVars = applyCardStyles(settings);
  const vars = Object.entries(styleVars).map(([name, value]) => `${name}:${value}`).join(';');
  const rootStyle = `${heights.container ? `${heights.container};` : ''}${vars}`;
  const allowDrag = String(settings.allowDrag ?? '0') === '1';
  const timezone = context.timezone;
  const dragAttr = allowDrag ? ' data-mj-drag="1"' : '';

  const cardMarkup = (item, extraClass = '') => {
    const parts = cardHtml(item, settings, timezone);
    const isLink = Boolean(item.linkUrl || item.articleUrl);
    const tag = isLink ? 'a' : 'span';
    const linkAttrs = isLink ? ` href="${parts.href}"${parts.external ? ' target="_blank" rel="noopener noreferrer"' : ''}` : '';
    return `<article class="mod-mj-news-card${extraClass}" draggable="${allowDrag ? 'true' : 'false'}" data-mj-id="${escapeHtml(item.id)}">${parts.image}<div class="mod-mj-news-card__content">${parts.meta}<${tag} class="mod-mj-news-card__title"${linkAttrs}>${escapeHtml(parts.headline)}</${tag}>${parts.body}${parts.share}</div></article>`;
  };

  let layoutHtml = '';
  if (layout === 'feature') {
    // Um grande (flex 3) + dois normais (flex 2 cada), alternando por linha:
    // a ordem linear dos cards + spans de coluna compõem as linhas do original.
    const cardsMarkup = items.map((item, index) => {
      const inChunk = index % 3;
      const big = inChunk === (Math.floor(index / 3) % 2 === 0 ? 0 : 2);
      return cardMarkup(item, big ? ' mod-mj-news-card--big' : '');
    }).join('');
    layoutHtml = `<div class="mod-mj-news mod-mj-news--feature">${cardsMarkup}</div>`;
  } else if (layout === 'filmstrip') {
    layoutHtml = `<div class="mod-mj-news mod-mj-news--filmstrip">${items.map((item) => cardMarkup(item)).join('')}</div>`;
  } else if (layout === 'grid') {
    layoutHtml = `<div class="mod-mj-news mod-mj-news--grid">${items.map((item) => cardMarkup(item)).join('')}</div>`;
  } else if (layout === 'list') {
    layoutHtml = `<div class="mod-mj-news mod-mj-news--list">${items.map((item) => cardMarkup(item, ' mod-mj-news-card--compact')).join('')}</div>`;
  } else if (layout === 'marquee') {
    layoutHtml = `<div class="mod-mj-news mod-mj-news--marquee mod-mj-news-marquee--${direction}" aria-label="Notícias em rolagem">${items.map((item) => cardMarkup(item, ' mod-mj-news-card--compact')).join('')}</div>`;
  } else {
    // Masonry: colunas CSS — os cards são filhos diretos e colocado nas colunas sozinho.
    layoutHtml = `<div class="mod-mj-news mod-mj-news--masonry">${items.map((item) => cardMarkup(item)).join('')}</div>`;
  }

  const data = escapeHtml(JSON.stringify(items.map((item) => ({ ...item }))));
  return `<section class="mod-mj-news-root" data-mj-module="mod_mj_news" data-mj-news-items="${data}" data-mj-layout="${layout}" data-mj-drag="${allowDrag ? '1' : '0'}"${rootStyle ? ` style="${escapeHtml(rootStyle)}"` : ''}${dragAttr}>${layoutHtml}</section>`;
}

/* ---- bind: compartilhar, arraste, letreiro ---- */

function storageKey(root) {
  const layout = root.getAttribute('data-mj-layout') || 'feature';
  const drag = root.getAttribute('data-mj-drag') || '0';
  const heading = root.querySelector?.('.mod-mj-news-card__title')?.textContent || '';
  return `mod_mj_news:${layout}:${drag}:${heading.slice(0, 40)}`;
}

function orderFromStorage(root) {
  try {
    const raw = globalThis.localStorage?.getItem(storageKey(root));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'string').slice(0, 200) : null;
  } catch { return null; }
}

function saveOrderToStorage(root, order) {
  try { globalThis.localStorage?.setItem(storageKey(root), JSON.stringify(order)); } catch { /* silencioso */ }
}

export function reorderElements(cards, order) {
  const byId = new Map([...cards].map((card) => [card.getAttribute('data-mj-id') ?? '', card]));
  const result = [];
  for (const id of order) { const card = byId.get(String(id)); if (card) { result.push(card); byId.delete(String(id)); } }
  for (const card of byId.values()) result.push(card);
  return result;
}

function bindShareButtons(root) {
  const buttons = [...root.querySelectorAll('.mod-mj-news-card__share')];
  const handlers = [];
  const timers = [];
  const view = root.ownerDocument?.defaultView ?? globalThis;
  for (const button of buttons) {
    const handler = () => {
      const url = (button.getAttribute('data-mj-share') || '').replace(/&amp;/g, '&');
      const title = button.getAttribute('aria-label') || url;
      const origin = view.location?.origin ?? '';
      const pathname = view.location?.pathname ?? '';
      const absolute = /^https?:/i.test(url) ? url : `${origin}${pathname}${url.startsWith('#') ? url : `#${url}`}`;
      if (typeof view.navigator?.share === 'function') {
        view.navigator.share({ title, url: absolute }).catch(() => {});
        return;
      }
      if (view.navigator?.clipboard?.writeText) {
        view.navigator.clipboard.writeText(absolute).then(() => {
          button.textContent = 'Link copiado';
          // O timer e cancelado na limpeza: um re-render do host antes dos
          // 2 s nao pode tocar um botao que saiu do DOM.
          timers.push(view.setTimeout(() => { button.textContent = 'Compartilhar'; }, 2000));
        }).catch(() => {});
      }
    };
    button.addEventListener('click', handler);
    handlers.push({ button, handler });
  }
  return () => {
    for (const { button, handler } of handlers) button.removeEventListener('click', handler);
    for (const timer of timers) view.clearTimeout?.(timer);
    timers.length = 0;
  };
}

function bindDrag(root) {
  const cards = [...root.querySelectorAll('.mod-mj-news-card')];
  if (!cards.length) return () => {};
  let dragged = null;
  const handlers = [];
  const add = (card, type, handler) => { card.addEventListener(type, handler); handlers.push({ target: card, type, handler }); };
  const container = root.querySelector('.mod-mj-news') ?? root;
  const applyOrder = () => {
    const order = [...container.querySelectorAll('.mod-mj-news-card')].map((card) => card.getAttribute('data-mj-id') ?? '');
    saveOrderToStorage(root, order);
  };
  for (const card of cards) {
    add(card, 'dragstart', (event) => { dragged = card; card.classList.add('mod-mj-news-card--dragging'); try { event.dataTransfer?.setData('text/plain', card.getAttribute('data-mj-id') ?? ''); event.dataTransfer.effectAllowed = 'move'; } catch { /* sem dataTransfer */ } });
    add(card, 'dragover', (event) => { if (dragged && dragged !== card) { event.preventDefault(); try { event.dataTransfer.dropEffect = 'move'; } catch { /* sem dataTransfer */ } card.classList.add('mod-mj-news-card--drop-target'); } });
    add(card, 'dragleave', () => { card.classList.remove('mod-mj-news-card--drop-target'); });
    add(card, 'drop', (event) => {
      if (!dragged || dragged === card) return;
      event.preventDefault();
      card.classList.remove('mod-mj-news-card--drop-target');
      const parent = card.parentNode;
      const rect = card.getBoundingClientRect?.();
      const after = rect && event.clientY > rect.top + rect.height / 2;
      if (after) parent.insertBefore(dragged, card.nextSibling);
      else parent.insertBefore(dragged, card);
    });
    // dragend roda depois do drop (ou de um arraste cancelado): ponto único de persistência.
    add(card, 'dragend', () => { dragged = null; card.classList.remove('mod-mj-news-card--dragging'); applyOrder(); });
  }
  return () => { for (const { target, type, handler } of handlers) target.removeEventListener(type, handler); };
}

function applyStoredOrder(root) {
  const order = orderFromStorage(root);
  if (!order || !order.length) return;
  const container = root.querySelector('.mod-mj-news') ?? root;
  const cards = [...container.querySelectorAll('.mod-mj-news-card')];
  const organized = reorderElements(cards, order);
  for (const card of organized) (card.parentNode ?? container).appendChild(card);
}

function bindNews(root) {
  const instances = root.querySelectorAll('[data-mj-module="mod_mj_news"]');
  const cleanups = [];
  for (const instance of instances) {
    if (instance.getAttribute('data-mj-drag') === '1') applyStoredOrder(instance);
    cleanups.push(bindShareButtons(instance));
    if (instance.getAttribute('data-mj-drag') === '1') cleanups.push(bindDrag(instance));
  }
  return () => { cleanups.forEach((cleanup) => cleanup()); };
}

const modMjNews = {
  name: 'mod_news_feed',
  settings: {
    source: 'all', categoryAliases: '', maxNews: '10', layout: 'feature', height: '100%',
    headlineLines: '2', bodyLines: '2', marqueeDirection: 'vertical', allowDrag: '0',
    showAuthorDate: '1', showShare: '1'
  },
  settingsSchema: [
    { name: 'source', type: 'select', label: 'Fonte', options: [
      { value: 'all', label: 'Todos os artigos' }, { value: 'featured', label: 'Somente destaques' },
      { value: 'category', label: 'Por categorias' }
    ] },
    { name: 'categoryAliases', type: 'text', label: 'Aliases de categoria (vírgula; usa com fonte Por categorias)' },
    { name: 'maxNews', type: 'number', label: 'Número máximo de notícias (1 a 100)' },
    { name: 'layout', type: 'select', label: 'Layout', options: [
      { value: 'feature', label: 'Destaque' }, { value: 'filmstrip', label: 'Tira de filme' },
      { value: 'grid', label: 'Grade' }, { value: 'list', label: 'Lista' },
      { value: 'marquee', label: 'Letreiro' }, { value: 'masonry', label: 'Alvenaria' }
    ] },
    { name: 'height', type: 'text', label: 'Altura do card (ex.: 320px, 80vh; % ou vazio = automática)' },
    { name: 'headlineLines', type: 'number', label: 'Linhas do título (1 a 5)' },
    { name: 'bodyLines', type: 'number', label: 'Linhas da descrição (0 a 4; 0 oculta)' },
    { name: 'marqueeDirection', type: 'select', label: 'Direção do letreiro', options: [
      { value: 'vertical', label: 'Vertical' }, { value: 'horizontal', label: 'Horizontal' }
    ] },
    { name: 'allowDrag', type: 'checkbox', label: 'Permitir reordenar arrastando' },
    { name: 'showAuthorDate', type: 'checkbox', label: 'Mostrar autor e data' },
    { name: 'showShare', type: 'checkbox', label: 'Mostrar botão de compartilhar' }
  ],
  render(context = {}) { return renderNews(context); },
  bind(root) { return bindNews(root); }
};

export default modMjNews;
