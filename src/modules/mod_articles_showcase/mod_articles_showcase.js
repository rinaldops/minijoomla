/*
 * mod_mj_hero — vitrine "hero" com artigos publicados do MiniJoomla.
 * Porta do exemplo SPFx `react-hero-webpart`: a coleção editada no painel do
 * SPFx vira artigos da categoria configurada (`categoryAlias`); a paginação
 * (que lá era um controle React) acontece no `bind`, com degradação graciosa
 * (sem JS, a primeira página fica visível). Na colagem (showCollage) cada
 * item mostra só o Título, sempre visível (sem overlay de título/texto).
 */

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}

const BLOCKED_URL = /^(?:javascript|data|vbscript|file):/i;

/* Mesma sanitização forte do mod_camap_v3_links_band: allowlist de protocolo,
 * sem userinfo, sem barra invertida, `'#'` quando inválida. */
function safeUrl(value = '') {
  const url = String(value ?? '').trim();
  let parsed;
  try { parsed = new URL(url, 'https://minijoomla.invalid'); } catch { return '#'; }
  const protocol = parsed.protocol.toLowerCase();
  if (!url || BLOCKED_URL.test(url) || /[\u0000-\u0020\u007f]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

/* Atributos JSON do artigo (string JSON ou objeto). */
function parseAttribs(article) {
  const raw = article?.attribsJson;
  if (!raw || typeof raw !== 'object') {
    if (typeof raw !== 'string' || !raw.trim()) return {};
    try { return JSON.parse(raw) ?? {}; } catch { return {}; }
  }
  return raw;
}

/* Resumo em texto puro: introtext + fulltext sem tags, truncado em 150 como o hero original. */
function plainSummary(article) {
  const text = String(article?.introtext ?? '') + ' ' + String(article?.fulltext ?? '');
  const plain = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) return '';
  return plain.length > 150 ? plain.slice(0, 150) + '…' : plain;
}

/* ---- imagem do artigo: image_intro vence; senão a primeira <img> do texto ---- */

/* `(?<![\w:-])` impede que `data-src`, `xlink:href` ou `ng-src` sejam lidos como
 * `src`: `\b` sozinho NÃO separa `-`/`:` (`-` conta como fronteira em regex). */
const IMG_TAG = /<img\b[^>]*>/i;
const IMG_SRC = /(?<![\w:-])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;

/* Primeiro valor com conteúdo real (não vazio/só espaços): `'' ?? x` manteria
 * o vazio e esconderia a imagem derivada do texto. */
function firstNonBlank(...values) {
  for (const value of values) {
    const text = String(value ?? '').trim();
    if (text) return text;
  }
  return '';
}

/* Entidades HTML numéricas/nomeadas básicas: decodificadas ANTES de validar a
 * URL (`&#106;avascript:` tem de ser recusado, não aceito como texto). */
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

/* Primeira <img> embutida no HTML (introtext; vazio, fulltext): lê só o src
 * por regex restrita e devolve '' quando o src falha no safeUrl. */
function firstEmbeddedImage(html) {
  const tag = String(html ?? '').match(IMG_TAG);
  if (!tag) return '';
  const match = tag[0].match(IMG_SRC);
  if (!match) return '';
  return decodeEntities(match[1] ?? match[2] ?? match[3] ?? '');
}

/* Imagem do artigo (mesma regra do camap-v3-news-band): `image_intro` com
 * conteúdo vence; vazio, a primeira <img> do introtext (senão do fulltext).
 * Só a URL validada sai daqui — nunca HTML cru. */
function introImage(article) {
  const images = parseAttribs(article).images;
  const declaredImage = images && typeof images === 'object' ? String(images.image_intro ?? '').trim() : '';
  const image = firstNonBlank(declaredImage, firstEmbeddedImage(firstNonBlank(article?.introtext, article?.fulltext)));
  if (!image) return '';
  const safe = safeUrl(image);
  return safe === '#' ? '' : safe;
}

/* Link A do artigo (attribsJson.urls.urla + alvo targeta), como os demais módulos. */
function linkA(article) {
  const urls = parseAttribs(article).urls;
  const url = urls && typeof urls === 'object' ? String(urls.urla ?? '').trim() : '';
  if (!url) return { href: '', target: false };
  const safe = safeUrl(url);
  if (safe === '#') return { href: '', target: false };
  return { href: safe, target: String(urls.targeta ?? '').trim().toLowerCase() === '_blank' };
}

function isPublished(article) {
  if (!article || typeof article !== 'object') return false;
  if (article.trashed === true) return false;
  if (article.published === false || article.published === 0 || article.published === '0') return false;
  if (article.published === true || article.published === 1 || article.published === '1') return true;
  const state = article.state;
  if (state === undefined || state === null || state === '') return true;
  return state === 1 || state === '1' || state === true;
}

function boolSetting(settings, name) {
  const value = settings?.[name];
  return value === true || value === 1 || value === '1';
}

/* normaliza com limites (1–50), default 5 = pageLimit fixo do original. */
export function normalizeTotalShow(settings) {
  const number = Number.parseInt(String(settings?.totalShow ?? '').trim(), 10);
  if (!Number.isFinite(number) || number < 1) return 5;
  return Math.min(50, number);
}

const MAX_ITEMS = 500;

/*
 * Seleciona e normaliza os itens do hero a partir dos artigos:
 * - categoria configurada (vazio ⇒ [] ⇒ render devolve '');
 * - publicados, mais recentes primeiro (publishUp, fallback created, decrescente);
 * - destino: Link A válido ou rota real do artigo (context.articleLink).
 */
export function buildHeroItems({ settings = {}, articles = [], articleLink } = {}) {
  const alias = String(settings.categoryAlias ?? '').trim().toLowerCase();
  if (!alias) return [];
  const list = Array.isArray(articles) ? articles : [];
  const items = list
    .filter((article) => isPublished(article) && String(article.categoryAlias ?? '').trim().toLowerCase() === alias)
    .sort((left, right) => {
      const date = (article) => {
        const time = Date.parse(String(article?.publishUp || article?.created || ''));
        return Number.isFinite(time) ? time : 0;
      };
      return date(right) - date(left);
    })
    .map((article) => {
      const link = linkA(article);
      const route = typeof articleLink === 'function' ? articleLink(String(article.alias ?? '')) : `#/article/${encodeURIComponent(String(article.alias ?? ''))}`;
      const href = link.href || safeUrl(route);
      return {
        id: String(article.id ?? ''),
        title: String(article.title ?? '').trim(),
        summary: plainSummary(article),
        image: introImage(article),
        href,
        external: Boolean(link.href),
        target: link.target || Boolean(link.href)
      };
    })
    .filter((item) => item.title && item.href !== '#');
  if (boolSetting(settings, 'showAllHero')) return items.slice(0, MAX_ITEMS);
  return items.slice(0, normalizeTotalShow(settings));
}

/* Quantas páginas de `perPage` itens a lista comporta (mínimo 1). */
export function pageCount(totalItems, perPage) {
  const size = Math.max(1, Number.parseInt(String(perPage ?? ''), 10) || 5);
  return Math.max(1, Math.ceil(Math.max(0, totalItems) / size));
}

/* Classe de variante da grade pela contagem de itens DA PÁGINA EXIBIDA
 * (heroOne/heroThree do original eram escolhidos pela fatia em exibição). */
export function gridVariant(itemCount) {
  if (itemCount === 1) return ' mod-mj-hero__grid--one';
  if (itemCount === 3) return ' mod-mj-hero__grid--three';
  return '';
}

/* Quantos itens a página `page` exibe (última página pode ser menor). */
function itemsOnPage(total, perPage, page) {
  if (total <= perPage) return total;
  const pages = pageCount(total, perPage);
  if (page === pages) return total - (pages - 1) * perPage;
  return perPage;
}

/* Item do hero: <a> com imagem de fundo inline (validada) e overlays título/resumo.
 * Na colagem só o Título aparece (sempre visível, sem hover): o overlay de
 * título+texto é exclusivo da vitrine em grade. */
function renderHeroItem(item, page, { collage, hidden }) {
  const imageStyle = item.image
    ? `background-image:url('${item.image}')`
    : 'background-color:rgba(31, 41, 51, 0.35)';
  const externalAttrs = item.external && item.target ? ' target="_blank" rel="noopener noreferrer"' : '';
  const summary = item.summary ? `<span class="mod-mj-hero__info">${escapeHtml(item.summary)}</span>` : '';
  const overlay = collage ? '' : `<span class="mod-mj-hero__overlay"><span class="mod-mj-hero__overlay-title">${escapeHtml(item.title)}</span>${summary}</span>`;
  return `<a class="mod-mj-hero__item${collage ? ' mod-mj-hero__item--collage' : ''}" href="${item.href}"${externalAttrs} data-page="${page}"${hidden ? ' hidden' : ''} style="background-repeat:no-repeat;background-position:center;background-size:cover;${imageStyle}"><span class="mod-mj-hero__title">${escapeHtml(item.title)}</span>${overlay}</a>`;
}

/* Botões de paginação — mesma semântica do Pagination PnP (primeira/anterior/próxima/última). */
function renderPaginationMarkup(pages, { hideFirstPageJump, hideLastPageJump }) {
  if (pages <= 1) return '';
  const first = hideFirstPageJump ? '' : '<button type="button" class="mod-mj-hero__page-jump" data-hero-page="1" aria-label="Primeira página" title="Primeira página">&laquo;</button>';
  const prev = '<button type="button" class="mod-mj-hero__page-nav" data-hero-page-prev aria-label="Página anterior" title="Página anterior">&lsaquo;</button>';
  const next = '<button type="button" class="mod-mj-hero__page-nav" data-hero-page-next aria-label="Próxima página" title="Próxima página">&rsaquo;</button>';
  const last = hideLastPageJump ? '' : `<button type="button" class="mod-mj-hero__page-jump" data-hero-page="${pages}" aria-label="Última página" title="Última página">&raquo;</button>`;
  return `<nav class="mod-mj-hero__pagination" aria-label="Paginação do hero">${first}${prev}<span class="mod-mj-hero__page-status" data-hero-status aria-live="polite">Página 1 de ${pages}</span>${next}${last}</nav>`;
}

/*
 * Render: raiz com data-* (perPage/pages) e TODOS os itens com `data-page`;
 * a primeira página fica visível sem JS (o `bind` oculta as demais e liga os
 * controles). Paginação renderizada só quando showAllHero + isPaginated
 * (mesma condição do original: Pagination só existia com showAllHero).
 */
export function renderHero(context = {}) {
  const { settings = {}, articles = [], articleLink } = context;
  const items = buildHeroItems({ settings, articles, articleLink });
  if (!items.length) return '';
  const collage = boolSetting(settings, 'showCollage');
  const title = String(settings.title ?? '').trim();
  const perPage = normalizeTotalShow(settings);
  const paginating = boolSetting(settings, 'showAllHero') && boolSetting(settings, 'isPaginated');
  const pages = paginating ? pageCount(items.length, perPage) : 1;
  const bodyItems = items
    .map((item, index) => {
      const page = paginating ? Math.floor(index / perPage) + 1 : 1;
      return renderHeroItem(item, page, { collage, hidden: paginating && page > 1 });
    })
    .join('');
  /* Variante da grade pela contagem da página em exibição (R3: o original
   * escolhia heroOne/heroThree pela fatia; sem paginação a fatia é tudo). */
  const firstPageCount = paginating ? itemsOnPage(items.length, perPage, 1) : items.length;
  const variant = gridVariant(firstPageCount);
  const body = collage
    ? `<div class="mod-mj-hero__collage" data-hero-body>${bodyItems}</div>`
    : `<div class="mod-mj-hero__grid${variant}" data-hero-body data-hero-total="${items.length}">${bodyItems}</div>`;
  const heading = title ? `<h2 class="mod-mj-hero__heading">${escapeHtml(title)}</h2>` : '';
  const pagination = paginating ? renderPaginationMarkup(pages, { hideFirstPageJump: boolSetting(settings, 'hideFirstPageJump'), hideLastPageJump: boolSetting(settings, 'hideLastPageJump') }) : '';
  return `<section class="mod-mj-hero" data-mj-module="mod_mj_hero" data-hero-per-page="${perPage}" data-hero-pages="${pages}"${collage ? ' data-hero-collage="1"' : ''}>${heading}${body}${pagination}</section>`;
}

/* Bind: paginação por instância; devolve limpeza que remove os listeners. */
function bindHeroInstance(root) {
  const items = [...root.querySelectorAll('[data-page]')];
  const pages = Number.parseInt(root.getAttribute('data-hero-pages') || '1', 10) || 1;
  const perPage = Number.parseInt(root.getAttribute('data-hero-per-page') || '5', 10) || 5;
  const body = root.querySelector('[data-hero-body]');
  const total = Number.parseInt(root.getAttribute('data-hero-total') || String(items.length), 10) || items.length;
  const jumpButtons = [];
  for (const button of root.querySelectorAll('[data-hero-page]')) {
    const target = Number.parseInt(button.getAttribute('data-hero-page'), 10);
    if (Number.isFinite(target)) jumpButtons.push([button, target]);
  }
  const prevButton = root.querySelector('[data-hero-page-prev]');
  const nextButton = root.querySelector('[data-hero-page-next]');
  const status = root.querySelector('[data-hero-status]');
  let page = 1;

  /* R3: a variante da grade reflete a contagem da página em exibição
   * (troca junto com a página, como heroOne/heroThree pela fatia). */
  function updateGridVariant() {
    if (!body || !body.classList) return;
    const current = itemsOnPage(total, perPage, page);
    const variant = String(gridVariant(current)).trim();
    body.classList.remove('mod-mj-hero__grid--one', 'mod-mj-hero__grid--three');
    if (variant) body.classList.add(...variant.split(' ').filter(Boolean));
  }

  function updateUi() {
    for (const [button, target] of jumpButtons) button.disabled = target === page;
    if (prevButton) prevButton.disabled = page <= 1;
    if (nextButton) nextButton.disabled = page >= pages;
    if (status) status.textContent = `Página ${page} de ${pages}`;
    updateGridVariant();
  }

  function goTo(target) {
    const clamped = Math.min(pages, Math.max(1, target));
    if (clamped === page) {
      updateUi();
      return;
    }
    page = clamped;
    for (const item of items) {
      const itemPage = Number.parseInt(item.getAttribute('data-page') || '1', 10) || 1;
      if (itemPage === page) item.removeAttribute('hidden');
      else item.setAttribute('hidden', 'hidden');
    }
    updateUi();
  }

  const listeners = [];
  for (const [button, target] of jumpButtons) {
    const listener = () => goTo(target);
    button.addEventListener('click', listener);
    listeners.push([button, listener]);
  }
  const prevListener = () => goTo(page - 1);
  prevButton?.addEventListener('click', prevListener);
  if (prevButton) listeners.push([prevButton, prevListener]);
  const nextListener = () => goTo(page + 1);
  nextButton?.addEventListener('click', nextListener);
  if (nextButton) listeners.push([nextButton, nextListener]);
  updateUi();
  return () => { for (const [button, listener] of listeners) button.removeEventListener('click', listener); };
}

export function bindHero(root) {
  const instances = root?.querySelectorAll ? [...root.querySelectorAll('[data-mj-module="mod_mj_hero"]')] : [];
  const cleanups = instances.map((instance) => bindHeroInstance(instance));
  return () => { for (const cleanup of cleanups) cleanup(); };
}

export default {
  name: 'mod_articles_showcase',
  settings: {
    categoryAlias: '',
    title: '',
    showCollage: false,
    showAllHero: false,
    isPaginated: false,
    totalShow: 5,
    hideFirstPageJump: false,
    hideLastPageJump: false
  },
  settingsSchema: [
    { name: 'categoryAlias', type: 'text', label: 'Alias da categoria dos artigos' },
    { name: 'title', type: 'text', label: 'Título' },
    { name: 'showCollage', type: 'radio', label: 'Mostrar em colagem (grade de itens)' },
    { name: 'showAllHero', type: 'radio', label: 'Mostrar todos os artigos da categoria' },
    { name: 'isPaginated', type: 'radio', label: 'Paginar a lista' },
    { name: 'totalShow', type: 'number', label: 'Itens por página/por vitrine' },
    { name: 'hideFirstPageJump', type: 'radio', label: 'Esconder botão Primeira página' },
    { name: 'hideLastPageJump', type: 'radio', label: 'Esconder botão Última página' }
  ],
  render: renderHero,
  bind: bindHero
};
