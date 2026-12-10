/*
 * mod_mj_quick_links_pro — portê do exemplo SPFx `react-quick-links-pro`.
 *
 * Links rápidos em três estilos de exibição (displayStyle): `cards` (grade com
 * ícone, título e resumo), `buttons` (pílulas com gradiente) e `list` (coluna
 * com borda realçada no hover) — mesmas opções/aparências do original.
 *
 * Tamanho uniforme (pedido do usuário): em TODOS os estilos os itens ficam do
 * mesmo tamanho do maior — grade com colunas iguais + `grid-auto-rows: 1fr`
 * no CSS (na Lista: mesma altura de linha e largura uniforme); título longo
 * quebra linha dentro do item, sem cortar.
 *
 * Ícone do item ("mostrar ícones", pedido do usuário): o **ícone do artigo**
 * (`attribsJson.icon`, SVG via `context.icon` do host — nunca montado aqui)
 * vence; sem ícone no artigo, mantém o comportamento do portê: imagem do
 * artigo (mesma regra do camap-v3-news-band) — `attribsJson.images.image_intro`
 * com conteúdo vence; vazio, a primeira `<img>` do texto do artigo (introtext;
 * senão fulltext); sem imagem, a inicial do título em quadrado de destaque
 * ("adaptada"). Descrição do card ⇒ resumo em texto puro do introtext.
 * `description` do parâmetro é o texto introdutório da seção (como o campo do
 * web part original).
 *
 * Edição inline (painel do original: adicionar/editar/excluir, escolher lista)
 * ⇒ "edição pelo painel" do MiniJoomla (artigos). Sem artigos ⇒ ''.
 *
 * Largura em % (novo `cardWidth`, pedido do usuário): cada item ocupa N%
 * da largura do módulo NOS TRÊS estilos — a grade inteira (`auto-fit` de
 * track `calc(N% − gap do estilo)`, centralizada) vai inline no <ul>
 * (Cartões 20px, Botões 12px, Lista 4px). Cabem ~⌊100/N⌋ itens por linha
 * contando o gap (30% ⇒ ~3; 50% ⇒ 2; 90/100% ⇒ 1); vazio ⇒ grade fluida
 * atual. Ver `percentGridStyle`.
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

/* `cardWidth` (novidade M4b): percentual por item, 5–100; vazio/não número ⇒
 * null (comportamento atual). Pode chegar como number (painel) ou string
 * (host antigo); um "%" final é tolerado e removido. Fora da faixa, gruda
 * no limite (o painel também valida min/max). */
export function resolveCardWidth(value) {
  const raw = String(value ?? '').trim().replace(/%$/, '').trim();
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  return Math.min(100, Math.max(5, parsed));
}

/* Track de grade por estilo: N% MENOS o gap (senão 3×(30%+gap) estoura a
 * linha). gap px = 20 cartões / 12 botões / 4 lista, os mesmos do CSS.
 * Devolve 'grid-template-columns:repeat(auto-fit, calc(N% - Gpx))' — a
 * grade inteira vai inline no <ul> (padrão do mermaid com width em %),
 * então o CSS não lê % por var(). */
export function percentGridStyle(cardWidth, style) {
  const width = resolveCardWidth(cardWidth);
  if (!width) return '';
  const gap = style === 'buttons' ? 12 : style === 'list' ? 4 : 20;
  return `grid-template-columns:repeat(auto-fit, calc(${width}% - ${gap}px));justify-content:center;`;
}

/*
 * Ícone do artigo (`attribsJson.icon`, contrato MiniJoomla 0.19.0): o SVG vem
 * de `context.icon(nome, { size })` — seguro por construção (o host só aceita
 * nomes da biblioteca); host antigo sem `context.icon` ou nome desconhecido ⇒
 * '' (cai no comportamento anterior do portê: imagem/inicial).
 */
export function articleIconName(article) {
  return String(parseJsonObject(article?.attribsJson).icon ?? '').trim();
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
      return { title, href, newTab, image, iconName: articleIconName(article), initial, summary, tooltip };
    })
    .filter((item) => item.title && item.href !== '#');
}

export function renderQuickLinksPro(context = {}) {
  const settings = context.settings ?? {};
  const items = resolveProItems(settings, context.articles, context.articleLink);
  if (!items.length) return '';
  const style = ['cards', 'buttons', 'list'].includes(settings.displayStyle) ? settings.displayStyle : 'cards';
  const showIcons = isOn(settings.showIcons);
  const description = String(settings.description ?? '').trim();
  const descriptionMarkup = description ? `<p class="mod-mj-quick-links-pro__description">${escapeHtml(plainText(description))}</p>` : '';
  /* Ícone do artigo via context.icon (tamanho acompanha o estilo: 40 nos
   * cartões, 20 nas pílulas e 24 na lista — os mesmos do portê). */
  const iconSizeForStyle = style === 'buttons' ? 20 : style === 'list' ? 24 : 40;
  const svgOf = (item) => {
    if (typeof context.icon !== 'function' || !item.iconName) return '';
    return String(context.icon(item.iconName, { size: iconSizeForStyle }) ?? '');
  };
  const visualOf = (item) => {
    if (!showIcons) return '';
    const iconSvg = svgOf(item);
    if (iconSvg) return `<span class="mod-mj-quick-links-pro__icon mod-mj-quick-links-pro__icon--svg" aria-hidden="true">${iconSvg}</span>`;
    if (item.image) return `<img class="mod-mj-quick-links-pro__icon" src="${item.image.src}" alt="${escapeHtml(item.image.alt)}" loading="lazy">`;
    return `<span class="mod-mj-quick-links-pro__icon mod-mj-quick-links-pro__icon--initial" aria-hidden="true">${escapeHtml(item.initial)}</span>`;
  };

  const cards = items.map((item) => {
    const externalAttr = item.newTab ? ' target="_blank" rel="noopener noreferrer"' : '';
    const visual = visualOf(item);
    const summaryMarkup = item.summary ? `<span class="mod-mj-quick-links-pro__summary">${escapeHtml(item.summary)}</span>` : '';
    if (style === 'buttons') {
      return `<li class="mod-mj-quick-links-pro__entry"><a class="mod-mj-quick-links-pro__button" href="${item.href}"${externalAttr} title="${escapeHtml(item.tooltip)}">${visual}<span class="mod-mj-quick-links-pro__text">${escapeHtml(item.title)}</span></a></li>`;
    }
    if (style === 'list') {
      return `<li class="mod-mj-quick-links-pro__entry"><a class="mod-mj-quick-links-pro__list-item" href="${item.href}"${externalAttr} title="${escapeHtml(item.tooltip)}">${visual}<span class="mod-mj-quick-links-pro__text">${escapeHtml(item.title)}</span></a></li>`;
    }
    return `<li class="mod-mj-quick-links-pro__entry"><a class="mod-mj-quick-links-pro__card" href="${item.href}"${externalAttr} title="${escapeHtml(item.tooltip)}">` +
      (visual ? `<span class="mod-mj-quick-links-pro__card-icon">${visual}</span>` : '') +
      `<span class="mod-mj-quick-links-pro__card-content"><span class="mod-mj-quick-links-pro__card-title">${escapeHtml(item.title)}</span>${summaryMarkup}</span>` +
      `</a></li>`;
  }).join('');

  /* Largura em % (novo cardWidth): cada item ocupa calc(N% − gap do
   * estilo) por uma track auto-fit inline no <ul> (padrão do mermaid com
   * width em %), centralizada; vazio ⇒ grade fluida automática do CSS
   * (comportamento atual). */
  const gridStyle = percentGridStyle(settings.cardWidth, style);
  const gridClasses = `mod-mj-quick-links-pro__grid mod-mj-quick-links-pro__grid--${style}${gridStyle ? ' mod-mj-quick-links-pro__grid--percent' : ''}`;
  return `<div class="mod-mj-quick-links-pro" data-mj-module="mod_mj_quick_links_pro" data-style="${style}">${descriptionMarkup}` +
    `<ul class="${gridClasses}"${gridStyle ? ` style="${gridStyle}"` : ''}>${cards}</ul></div>`;
}

const modMjQuickLinksPro = {
  name: 'mod_mj_quick_links_pro',
  settings: { categoryAlias: '', description: '', displayStyle: 'cards', orderBy: 'title', showIcons: true, cardWidth: null },
  settingsSchema: [
    { name: 'categoryAlias', type: 'string', label: 'Alias da categoria dos links' },
    { name: 'description', type: 'string', label: 'Texto introdutório da seção (vazio oculta)' },
    { name: 'displayStyle', type: 'string', label: 'Estilo de exibição' },
    { name: 'orderBy', type: 'string', label: 'Ordem dos links (sem ordering no artigo)' },
    { name: 'showIcons', type: 'boolean', label: 'Mostrar ícones dos itens' },
    { name: 'cardWidth', type: 'string', label: 'Largura de cada item em % da largura do módulo (5 a 100; vazio = automática)' }
  ],
  render: renderQuickLinksPro
};

export default modMjQuickLinksPro;
