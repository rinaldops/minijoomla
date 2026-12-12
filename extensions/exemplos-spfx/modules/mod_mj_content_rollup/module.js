/*
 * mod_mj_content_rollup — agregador de notícias (portê do exemplo SPFx
 * `react-content-rollup`). A fonte são os ARTIGOS PUBLICADOS do MiniJoomla
 * (`context.articles`), ordenados mais recentes primeiro. `categoryAlias`
 * (vazio = todas as categorias) substitui a lista do SharePoint original;
 * `query` (texto simples, sem diferenciar maiúsculas/acentos) substitui a
 * busca KQL. Sem artigos ⇒ render devolve '' (a seção sai da composição).
 * Sem `bind`: o módulo é uma lista de links estáticos.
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

/* Texto puro de um HTML (resumo), para busca e exibição. */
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

/* Busca sem diferenciar maiúsculas/acentos: NFD remove os diacríticos. */
function normalizeSearch(value = '') {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function parseJsonObject(value) {
  if (value === undefined || value === null || value === '') return {};
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch { return {}; }
}

/* Imagem do artigo (mesma regra do camap-v3-news-band): `image_intro` com
 * conteúdo vence; vazio, a primeira <img> do introtext (senão do fulltext).
 * Só a URL validada saí — nunca HTML cru. */
function articleImage(article) {
  const images = parseJsonObject(article.attribsJson).images;
  const data = images && typeof images === 'object' ? images : {};
  const declaredImage = typeof data.image_intro === 'string' ? data.image_intro.trim() : '';
  const title = plainText(article.title);
  const embedded = declaredImage
    ? { image: '', imageAlt: '' }
    : firstEmbeddedImage(firstNonBlank(article.introtext, article.fulltext), title);
  const image = firstNonBlank(declaredImage, embedded.image);
  if (!image) return '';
  const src = safeUrl(image);
  return src === '#' ? '' : src;
}

function articleLinkUrl(article, context) {
  const urls = parseJsonObject(article.attribsJson).urls;
  const data = urls && typeof urls === 'object' ? urls : {};
  const linkA = typeof data.urla === 'string' ? data.urla.trim() : '';
  if (linkA) {
    const safe = safeUrl(linkA);
    if (safe !== '#') return { href: safe, external: true };
  }
  const alias = String(article.alias ?? '').trim();
  if (alias && typeof context.articleLink === 'function') return { href: safeUrl(context.articleLink(alias)), external: false };
  return null;
}

/* Cor validada: #rgb, #rrggbb ou rgb()/rgba(); inválida ⇒ '' (padrão). */
function validatedColor(value) {
  const token = String(value ?? '').trim();
  if (/^#[0-9a-fA-F]{3}$/.test(token)) return token.toLowerCase();
  if (/^#[0-9a-fA-F]{6}$/.test(token)) return token.toLowerCase();
  const match = token.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(0|1|0?\.\d+)\s*)?\)$/i);
  if (match && [match[1], match[2], match[3]].every((part) => Number(part) <= 255)) return token.replace(/\s+/g, ' ').trim();
  return '';
}

function clampMaxItems(value) {
  const limit = Number.parseInt(String(value ?? '').trim(), 10);
  if (!Number.isFinite(limit) || limit < 1) return 6;
  return Math.min(limit, 15);
}

function sortByNewest(left, right) {
  const date = (article) => new Date(article.publishUp || article.created || 0).getTime() || 0;
  const diff = date(right) - date(left);
  if (diff) return diff;
  return Number(right.id ?? 0) - Number(left.id ?? 0);
}

export function selectArticles({ settings = {}, articles = [] } = {}) {
  const alias = String(settings.categoryAlias ?? '').trim().toLowerCase();
  const query = normalizeSearch(plainText(settings.query));
  const limit = clampMaxItems(settings.maxItems);
  return (Array.isArray(articles) ? articles : [])
    .filter((article) => article && typeof article === 'object')
    .filter((article) => !alias || String(article.categoryAlias ?? '').trim().toLowerCase() === alias)
    .filter((article) => {
      if (!query) return true;
      const haystack = normalizeSearch(`${plainText(article.title)} ${plainText(article.introtext)}`);
      return haystack.includes(query);
    })
    .sort(sortByNewest)
    .slice(0, limit);
}

export function formatDate(value, timezone) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const options = { day: 'numeric', month: 'short', year: 'numeric', timeZone: timezone || undefined };
  try {
    return new Intl.DateTimeFormat('pt-BR', options).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

const LAYOUT_CLASS = {
  card: 'mod-mj-content-rollup--card',
  minimal: 'mod-mj-content-rollup--minimal',
  bold: 'mod-mj-content-rollup--bold',
  compact: 'mod-mj-content-rollup--compact'
};

/* Funções puras testadas no Node. */
export function frameInlineStyle({ backgroundMode = 'transparent', backgroundColor = '', showBorder = false } = {}) {
  const mode = String(backgroundMode || 'transparent');
  let background = '';
  if (mode === 'white') background = '#ffffff';
  else if (mode === 'neutral') background = 'rgba(128, 128, 128, 0.06)';
  else if (mode === 'accent') background = 'color-mix(in srgb, var(--mj-accent, #0b6e4f) 8%, transparent)';
  else if (mode === 'custom') background = validatedColor(backgroundColor);
  const declarations = [];
  if (background) declarations.push(`background:${background}`);
  // Igual ao computeFrameStyle do original: radius/padding de 16px na moldura
  // externa apenas quando ela tem fundo ou borda.
  const hasBorder = String(showBorder) === 'true' || showBorder === '1' || showBorder === 1 || showBorder === true;
  if (hasBorder) declarations.push('border:1px solid var(--mj-line, #d9dee5)');
  if (background || hasBorder) declarations.push('border-radius:8px', 'padding:16px');
  return declarations.join(';');
}

function articleThumb(article) {
  const image = articleImage(article);
  if (!image) return '';
  return `<img class="mod-mj-content-rollup__thumb" src="${image}" alt="" loading="lazy">`;
}

export function rollupItemHtml(article, context = {}, categories = []) {
  const title = String(article.title ?? '').trim();
  if (!title) return '';
  const category = categories.find((row) => String(row.alias ?? '').toLowerCase() === String(article.categoryAlias ?? '').toLowerCase());
  const siteLabel = category ? String(category.title ?? '') : String(article.categoryAlias ?? '');
  const link = articleLinkUrl(article, context);
  const date = formatDate(article.publishUp || article.created, context.timezone);
  const titleMarkup = link
    ? `<a class="mod-mj-content-rollup__link" href="${link.href}"${link.external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(title)}</a>`
    : `<span class="mod-mj-content-rollup__link">${escapeHtml(title)}</span>`;
  const metaParts = [];
  if (siteLabel) metaParts.push(`<span class="mod-mj-content-rollup__site">${escapeHtml(siteLabel)}</span>`);
  if (date) metaParts.push(`<span class="mod-mj-content-rollup__date">${escapeHtml(date)}</span>`);
  const meta = metaParts.length ? `<p class="mod-mj-content-rollup__meta">${metaParts.join('')}</p>` : '';
  return `<li class="mod-mj-content-rollup__item">${articleThumb(article)}<p class="mod-mj-content-rollup__item-title">${titleMarkup}</p>${meta}</li>`;
}

export function renderContentRollup(context = {}) {
  const settings = context.settings ?? {};
  const articles = selectArticles({ settings, articles: context.articles });
  if (!articles.length) return '';
  const title = String(settings.title ?? '').trim();
  const layout = LAYOUT_CLASS[settings.layout] ? settings.layout : 'card';
  const style = frameInlineStyle(settings);
  /* Padronização (fase 2): o parâmetro próprio de mostrar o título foi
   * retirado (duplicava o "Mostrar título" da instância). O cabeçalho
   * aparece só com "Título da seção" preenchido; um settings antigo com
   * aquele parâmetro guardado é ignorado. */
  const head = title ? `<h2 class="mod-mj-content-rollup__heading">${escapeHtml(title)}</h2>` : '';
  const items = articles.map((article) => rollupItemHtml(article, context, context.categories ?? [])).filter(Boolean).join('');
  return `<section class="mod-mj-content-rollup ${LAYOUT_CLASS[layout]}" data-mj-module="mod_mj_content_rollup"${style ? ` style="${escapeHtml(style)}"` : ''}>${head}<ul class="mod-mj-content-rollup__list">${items}</ul></section>`;
}

const modMjContentRollup = {
  name: 'mod_mj_content_rollup',
  settings: {
    title: 'Notícias da organização',
    categoryAlias: '',
    query: '',
    layout: 'card',
    maxItems: '6',
    showBorder: '0',
    backgroundMode: 'transparent',
    backgroundColor: '#eef3f8'
  },
  settingsSchema: [
    { name: 'title', type: 'text', label: 'Título da seção' },
    { name: 'categoryAlias', type: 'text', label: 'Alias da categoria (vazio = todas)' },
    { name: 'query', type: 'text', label: 'Filtrar por texto (título + resumo)' },
    { name: 'layout', type: 'select', label: 'Layout', options: [
      { value: 'card', label: 'Card' }, { value: 'minimal', label: 'Minimal' },
      { value: 'bold', label: 'Bold' }, { value: 'compact', label: 'Compact' }
    ] },
    { name: 'maxItems', type: 'number', label: 'Quantidade máxima de itens (1 a 15)' },
    { name: 'showBorder', type: 'checkbox', label: 'Mostrar borda na moldura' },
    { name: 'backgroundMode', type: 'select', label: 'Fundo da moldura', options: [
      { value: 'transparent', label: 'Transparente (padrão)' }, { value: 'white', label: 'Branco' },
      { value: 'neutral', label: 'Cinza claro' }, { value: 'accent', label: 'Tom do destaque' },
      { value: 'custom', label: 'Cor personalizada' }
    ] },
    { name: 'backgroundColor', type: 'text', label: 'Cor personalizada (#rgb, #rrggbb ou rgb()/rgba())' }
  ],
  render(context = {}) { return renderContentRollup(context); }
};

export default modMjContentRollup;
