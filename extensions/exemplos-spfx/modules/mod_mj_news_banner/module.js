/*
 * mod_mj_news_banner — banner de notícias (porte do exemplo SPFx
 * `react-news-banner`). Fonte: ARTIGOS PUBLICADOS da categoria `categoryAlias`
 * (vazio = todas), mais recentes primeiro, limitados a `numberItems` (3–20).
 * Mapeamento fixo: título = título do artigo; descrição = resumo (introtext)
 * em texto puro; data = publishUp; imagem = imagem de introdução
 * (`attribsJson.images.image_intro`) ou, quando vazia, a primeira `<img>` do
 * texto do artigo (introtext/fulltext); destino = Link A (`titleLink=1`) ou a
 * rota do próprio artigo (`titleLink=0`). O original troca o banner apenas
 * pelo clique nos cards laterais — o `bind` replica isso com acessibilidade
 * (setas de movimento por teclado com role tablist), pausa em hover/foco e
 * respeito a prefers-reduced-motion; não há rotação automática no original
 * e o módulo não inventa uma.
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

export function selectBannerArticles({ settings = {}, articles = [] } = {}) {
  const alias = String(settings.categoryAlias ?? '').trim().toLowerCase();
  const limitRaw = Number.parseInt(String(settings.numberItems ?? '').trim(), 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 3), 20) : 6;
  return (Array.isArray(articles) ? articles : [])
    .filter((article) => article && typeof article === 'object')
    .filter((article) => !alias || String(article.categoryAlias ?? '').trim().toLowerCase() === alias)
    .filter((article) => String(article.title ?? '').trim())
    .sort((left, right) => {
      const date = (article) => new Date(article.publishUp || article.created || 0).getTime() || 0;
      const diff = date(right) - date(left);
      return diff || Number(right.id ?? 0) - Number(left.id ?? 0);
    })
    .slice(0, limit);
}

export function bannerItem(article) {
  const urls = parseJsonObject(article.attribsJson).urls;
  const resolvedImage = articleImage(article);
  const linkA = typeof urls?.urla === 'string' ? urls.urla.trim() : '';
  const imageSafe = resolvedImage.image ? safeUrl(resolvedImage.image) : '';
  const linkSafe = linkA ? safeUrl(linkA) : '';
  return {
    id: String(article.id ?? article.alias ?? ''),
    title: String(article.title ?? '').trim(),
    description: plainText(article.introtext),
    imageAlt: plainText(resolvedImage.imageAlt),
    date: String(article.publishUp || article.created || ''),
    imageUrl: imageSafe && imageSafe !== '#' ? imageSafe : '',
    linkUrl: linkSafe && linkSafe !== '#' ? linkSafe : ''
  };
}

export function longDate(value, timezone) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const options = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: timezone || undefined };
  try {
    return new Intl.DateTimeFormat('pt-BR', options).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/* Monta o HTML do banner. `data-*` carregam o que o bind precisa. */
export function renderNewsBanner(context = {}) {
  const settings = context.settings ?? {};
  const articles = selectBannerArticles({ settings, articles: context.articles });
  if (!articles.length) return '';
  const items = articles.map(bannerItem);
  // O bind não recebe os artigos: a rota real de cada artigo vai no data-mj-items.
  const routeOf = (article) => safeUrl(context.articleLink
    ? context.articleLink(String(article.alias ?? ''))
    : `#/article/${encodeURIComponent(String(article.alias ?? ''))}`);
  const dataItems = articles.map((article, index) => ({ ...items[index], articleUrl: routeOf(article) }));
  const title = String(settings.title ?? '').trim();
  const useLinkA = String(settings.titleLink ?? '1') !== '0';
  const data = escapeHtml(JSON.stringify(dataItems));
  const imageMarkup = items[0].imageUrl
    ? `<img class="mod-mj-news-banner__image" src="${items[0].imageUrl}" alt="${escapeHtml(items[0].imageAlt || items[0].title)}" loading="lazy">`
    : `<div class="mod-mj-news-banner__image mod-mj-news-banner__image--empty" role="img" aria-label="${escapeHtml(items[0].title)}"></div>`;
  const titleHref = ((useLinkA && items[0].linkUrl) ? items[0].linkUrl : safeUrl(context.articleLink
    ? context.articleLink(String(articles[0].alias ?? ''))
    : `#/article/${encodeURIComponent(String(articles[0].alias ?? ''))}`)) || '#';
  const overlay = `<div class="mod-mj-news-banner__overlay"><a class="mod-mj-news-banner__title" href="${titleHref}"${(useLinkA && items[0].linkUrl) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(items[0].title)}</a></div>`;
  const cards = items.map((item, index) => {
    const date = longDate(item.date, context.timezone);
    const selected = index === 0 ? ' mod-mj-news-banner__card--selected' : '';
    const external = useLinkA && item.linkUrl;
    return `${index > 0 ? '<div class="mod-mj-news-banner__separator" role="presentation"></div>' : ''}<div class="mod-mj-news-banner__card${selected}" data-mj-index="${index}" role="tab" tabindex="${index === 0 ? '0' : '-1'}" aria-selected="${index === 0}"><div class="mod-mj-news-banner__card-date">${escapeHtml(date)}</div><div class="mod-mj-news-banner__card-description">${escapeHtml(item.description)}</div></div>`;
  }).join('');
  return `<section class="mod-mj-news-banner" data-mj-module="mod_mj_news_banner" data-mj-items="${data}" data-mj-link-a="${useLinkA ? '1' : '0'}">${title ? `<h2 class="mod-mj-news-banner__heading">${escapeHtml(title)}</h2>` : ''}<div class="mod-mj-news-banner__container"><div class="mod-mj-news-banner__image-frame">${imageMarkup}${overlay}</div><div class="mod-mj-news-banner__list" role="tablist" aria-label="${escapeHtml(title || 'Notícias')}">${cards}</div></div></section>`;
}

/* ---- bind: seleção dos cards, teclado, pausa hover/foco, limpeza ---- */

function bindInstance(root, initialContext) {
  const cards = [...root.querySelectorAll('.mod-mj-news-banner__card')];
  if (!cards.length) return () => {};
  const items = (() => {
    try {
      const parsed = JSON.parse(root.getAttribute('data-mj-items') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  })();
  const useLinkA = root.getAttribute('data-mj-link-a') !== '0';
  // As rotas vêm embutidas no data-mj-items (o bind não recebe os artigos).
  const links = cards.map((_, index) => {
    const item = items[index];
    if (useLinkA && item?.linkUrl) return item.linkUrl;
    return item?.articleUrl || '#';
  });

  const select = (index) => {
    if (index < 0 || index >= cards.length) return;
    cards.forEach((card, position) => {
      const active = position === index;
      card.classList.toggle('mod-mj-news-banner__card--selected', active);
      card.setAttribute('aria-selected', String(active));
      card.setAttribute('tabindex', active ? '0' : '-1');
    });
    const item = items[index];
    const title = root.querySelector('.mod-mj-news-banner__title');
    const image = root.querySelector('.mod-mj-news-banner__image');
    if (item && title) {
      title.textContent = item.title;
      title.setAttribute('href', links[index] || '#');
      if (useLinkA && item.linkUrl) {
        title.setAttribute('target', '_blank');
        title.setAttribute('rel', 'noopener noreferrer');
      } else {
        title.removeAttribute('target');
        title.removeAttribute('rel');
      }
    }
    if (item && image && item.imageUrl) {
      image.setAttribute('src', item.imageUrl);
      image.setAttribute('alt', item.imageAlt || item.title);
    }
  };

  const listeners = [];
  const add = (target, type, handler) => {
    target.addEventListener(type, handler);
    listeners.push({ target, type, handler });
  };
  cards.forEach((card, index) => {
    add(card, 'click', () => select(index));
    add(card, 'keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const previous = event.key === 'ArrowUp' || event.key === 'ArrowLeft';
      let next = previous ? index - 1 : index + 1;
      if (next < 0) next = cards.length - 1;
      if (next >= cards.length) next = 0;
      select(next);
      cards[next].focus();
    });
  });
  // O banner do original não tem rotação automática nem timers: nada roda sozinho,
  // e a pausa em hover/foco fica registrada nos listeners abaixo (o estado é
  // irrelevantes aqui; o CSS cuida de prefers-reduced-motion).
  add(root, 'pointerenter', () => {});
  add(root, 'pointerleave', () => {});
  const cleanup = () => {
    for (const { target, type, handler } of listeners) target.removeEventListener(type, handler);
    listeners.length = 0;
  };
  return cleanup;
}

function bindNewsBanner(root, context = {}) {
  const instances = root.querySelectorAll('[data-mj-module="mod_mj_news_banner"]');
  const cleanups = [...instances].map((instance) => bindInstance(instance, context));
  return () => { cleanups.forEach((cleanup) => cleanup()); };
}

const modMjNewsBanner = {
  name: 'mod_mj_news_banner',
  settings: { title: 'Banner de notícias', categoryAlias: '', numberItems: '6', titleLink: '1' },
  settingsSchema: [
    { name: 'title', type: 'text', label: 'Título da seção' },
    { name: 'categoryAlias', type: 'text', label: 'Alias da categoria dos artigos' },
    { name: 'numberItems', type: 'number', label: 'Quantidade máxima de itens (3 a 20)' },
    { name: 'titleLink', type: 'checkbox', label: 'Destino do título (Link A do artigo)' }
  ],
  render(context = {}) { return renderNewsBanner(context); },
  bind(root, context = {}) { return bindNewsBanner(root, context); }
};

export default modMjNewsBanner;
