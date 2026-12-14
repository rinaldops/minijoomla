/*
 * Módulo `camap-v3-news-band` — faixa editorial de notícias destacadas.
 *
 * Consome `context.featuredArticles`, que o host entrega já resolvido
 * (`moduleContext.featuredArticles = adapter.listArticles({featured:true,
 * pageSize:50}).items` — MINIJOOMLA src/libraries/minijoomla/index.js:323).
 * Não faz fetch próprio, não conhece GUID de lista e não inventa conteúdo:
 * título, resumo e link saem exclusivamente do artigo real.
 *
 * Hierarquia (referência `01-pagina-inicial.png`): o primeiro item é a notícia
 * principal e recebe `camap-v3-news-band__card--lead`; no desktop ele ocupa a
 * coluna larga e as demais ficam empilhadas à direita. A marcação é idêntica
 * para todos os cards — só a classe do primeiro muda, e o estado vazio honesto
 * continua valendo: sem artigo, a faixa inteira sai da composição.
 *
 * Como todo módulo do pacote, re-declara `escapeHtml`/`safeUrl` localmente de
 * propósito: um módulo é carregado isolado e não importa helpers de
  * `../../index.js`. O CSS próprio desta faixa vive no pacote, em
  * `media/css/news-band.css`, e é declarado pelo descritor do pacote
  * (`manifest.derived.json`), que é o único caminho aceito para um módulo
  * declarar CSS — `extension-manifest.js` descarta `styles` de módulos no
  * manifesto declarativo (só templates o aceitam).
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

/* Mesma implementação forte de `security/sanitize.js`, `camap-v3-hero` e
 * `camap-v3-category-cards`: parseia com `new URL`, exige protocolo da
 * allowlist, recusa userinfo e barra invertida (que o browser normaliza para
 * `/` e usa para escapar da origem) e devolve `'#'` — nunca `''`. */
function safeUrl(value = '') {
  const url = String(value ?? '').trim();
  let parsed;
  try { parsed = new URL(url, 'https://minijoomla.invalid'); } catch { return '#'; }
  const protocol = parsed.protocol.toLowerCase();
  if (!url || BLOCKED_URL.test(url) || /[\u0000-\u0020\u007f]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

const MAX_ITEMS = 12;
const DEFAULT_LIMIT = 3;
const SUMMARY_MAX_LENGTH = 180;

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  atilde: 'ã', otilde: 'õ', ccedil: 'ç', acirc: 'â', ecirc: 'ê',
  ocirc: 'ô', agrave: 'à', ordm: 'º', ordf: 'ª',
    // Aspas tipográficas: o Introtext real do artigo 21 usa `&ldquo;`/`&rdquo;`.
    // Sem elas o par ficaria literal no texto publicável.
    ldquo: '\u201C', rdquo: '\u201D', lsquo: '\u2018', rsquo: '\u2019', hellip: '\u2026', ndash: '\u2013', mdash: '\u2014',
    Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
    Atilde: 'Ã', Otilde: 'Õ', Ccedil: 'Ç', Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô', Agrave: 'À'
};

  /* Decodifica entidades HTML conhecidas. A busca é CASE-EXATA (`&Aacute;` é
   * `Á`, não `á`): normalizar para minúsculas trocava maiúsculas acentuadas por
   * minúsculas. Pontos de código fora do Unicode válido (ou surrogates) mantêm o
   * texto original em vez de lançar `RangeError`. Nada aqui reintroduz markup:
   * o resultado passa por `escapeHtml` antes de virar HTML. */
function decodeEntities(value = '') {
    const decodeCodePoint = (match, digits, radix) => {
      const code = Number.parseInt(digits, radix);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code) : match;
    };
    return String(value ?? '')
      .replace(/&([a-zA-Z]+);/g, (match, name) => NAMED_ENTITIES[name] ?? match)
      .replace(/&#(\d+);/g, (match, digits) => decodeCodePoint(match, digits, 10))
      .replace(/&#[xX]([0-9a-fA-F]+);/g, (match, digits) => decodeCodePoint(match, digits, 16));
}

/* Resumo em texto puro: o introtext real chega como HTML (e frequentemente
 * truncado no meio de uma tag), então decodifica entidades, remove marcação,
 * colapsa espaços e corta por palavra inteira. */
function summarize(html, maxLength = SUMMARY_MAX_LENGTH) {
  const text = decodeEntities(String(html ?? '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= maxLength) return text;
  const clipped = text.slice(0, maxLength);
  const lastSpace = clipped.lastIndexOf(' ');
  return `${(lastSpace > maxLength * 0.6 ? clipped.slice(0, lastSpace) : clipped).trimEnd()}…`;
}

/* Título em texto puro. Os títulos reais do host também chegam com entidades
 * (`&Aacute;gua`), e antes iam direto para `escapeHtml`, aparecendo como
 * `&amp;aacute;gua` na página. Decodifica uma vez; o `escapeHtml` do render
 * transforma `<`, `>` e `&` em texto seguro — nunca em markup. */
function plainText(value) {
  return decodeEntities(String(value ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function parseItems(value, fallback) {
  if (Array.isArray(value)) return value;
  const text = String(value ?? '').trim();
  if (!text) return fallback;
  // Lista simples "a,b,c" ou JSON completo "[...]"; a forma JSON permite
  // descrever o item inteiro sem depender das listas do SharePoint.
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  return text.split(',').map((part) => part.trim()).filter(Boolean);
}

function parseLimit(value, fallback) {
  const limit = Number.parseInt(String(value ?? '').trim(), 10);
  if (!Number.isFinite(limit) || limit < 1) return fallback;
  return Math.min(limit, MAX_ITEMS);
}

/* O alias real pode conter espaços e `%` ("integração  equipes  Vitória"),
 * então cada segmento é codificado separadamente para o link do host. */
function articleLink(alias) {
  const clean = String(alias ?? '').trim();
  if (!clean) return '#';
  return `#/article/${encodeURIComponent(clean)}`;
}

/* Extrai a PRIMEIRA imagem embutida no corpo (`introtext`). O dado real prova
 * que a matéria destacada Id 21 tem a imagem dentro do `introtext`
 * (`Fulltext = null`, `AttribsJson = null`), então sem isso o card sai sem
 * mídia. Lê apenas `src` e `alt` por regex restrita, nunca injeta HTML nem
 * atributos crus: a URL volta por `safeUrl` e o alt por `escapeHtml` no render.
 * `alt` vazio cai no texto informado (o título real). Sem imagem real, devolve
 * vazio — nunca placeholder inventado. */
const IMG_TAG = /<img\b[^>]*>/i;
/* `(?<![\w:-])` impede que `data-src`, `xlink:href` ou `ng-src` sejam lidos como
 * `src`: `\b` sozinho NÃO separa `-`/`:` (`-` conta como fronteira em regex),
 * então `<img data-src="/a.jpg">` era aceito como se tivesse `src`. */
const IMG_SRC = /(?<![\w:-])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;
const IMG_ALT = /(?<![\w:-])alt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;

/* Primeiro valor com conteúdo real (não vazio/só espaços). `??` NÃO serve aqui:
 * o host e o JSON entregam `''` e `'   '`, e `'' ?? x` mantém o vazio — foi
 * exatamente esse caminho que escondia a imagem derivada. */
function firstNonBlank(...values) {
  for (const value of values) {
    const text = String(value ?? '').trim();
    if (text) return text;
  }
  return '';
}

function firstEmbeddedImage(html, fallbackAlt = '') {
  const tag = String(html ?? '').match(IMG_TAG);
  if (!tag) return { image: '', imageAlt: '' };
  // Ancorado: casa o atributo `src`, nunca o `src` de dentro de `data-src`
  // (a classe `\b` sozinha não separa os dois, pois `-` conta como fronteira).
  const pick = (regex) => {
    const match = tag[0].match(regex);
    if (!match) return '';
    // Decodifica entidades ANTES de validar: `&#106;avascript:` precisa ser
    // julgado como `javascript:`, não como a string inofensiva com `&`.
    // Decodificar aqui é seguro porque o valor NUNCA volta como HTML cru —
    // `safeUrl` re-escapa e o render aplica `escapeHtml` de novo.
    return decodeEntities(match[1] ?? match[2] ?? match[3] ?? '');
  };
  const src = pick(IMG_SRC);
  if (safeUrl(src) === '#') return { image: '', imageAlt: '' };
  return { image: src, imageAlt: plainText(pick(IMG_ALT)) || String(fallbackAlt ?? '').trim() };
}

function resolveItems(settings, featuredArticles) {
  const manual = parseItems(settings.items, null);
  if (manual) {
    return manual
      .map((item) => ({
            title: plainText(item?.title),
            summary: item?.summary ?? '',
            alias: item?.alias ?? '',
            url: item?.url ?? '',
            image: item?.image ?? '',
            imageAlt: item?.imageAlt ?? '',
            label: item?.label ?? ''
          }))
          // O filtro roda sobre o título JÁ normalizado: um título que era só
          // marcação (`<b></b>`) vira vazio e o item é descartado, como antes.
          .filter((item) => item.title);
  }
  return (Array.isArray(featuredArticles) ? featuredArticles : []).map((article) => {
    let attribs = {};
    try {
      attribs = JSON.parse(article.attribsJson ?? '{}') ?? {};
    } catch {
      attribs = {};
    }
    const images = attribs.images ?? {};
      const title = plainText(article.title ?? article.Title ?? '');
      const introtext = article.introtext ?? article.Introtext ?? '';
          // `image_intro` só manda quando tem conteúdo real; vazio ou só espaços é
          // ausência (o mesmo caso que descartava a imagem derivada).
          const declaredImage = String(images.image_intro ?? '').trim();
          const embedded = declaredImage
        ? { image: '', imageAlt: '' }
        : firstEmbeddedImage(introtext, title);
    return {
        title,
        summary: introtext,
      alias: article.alias ?? article.Alias ?? '',
      url: article.url ?? '',
            image: firstNonBlank(declaredImage, embedded.image),
            imageAlt: firstNonBlank(images.image_intro_alt, embedded.imageAlt),
      label: article.categoryTitle ?? article.CategoryTitle ?? ''
    };
  }).filter((item) => item.title);
}

function renderCard(item, isLead) {
  // `safeUrl` devolve `'#'` para entrada inválida/vazia (contrato do host), então
    // o fallback testa o valor real: URL do artigo > link derivado do alias.
    const direct = safeUrl(item.url);
    const href = direct !== '#' ? direct : safeUrl(articleLink(item.alias));
  const rawMedia = safeUrl(item.image);
  const media = rawMedia === '#' ? '' : rawMedia;
  const alt = String(item.imageAlt ?? '').trim();
    // Sem `image_intro` real o card não reserva área de mídia — nem coluna, nem
    // bloco neutro: o texto ocupa o card inteiro. Só com imagem real se emite a
    // marcação de mídia (e a classe `--media` que a dimensiona na grade).
  const mediaMarkup = media
    ? `<div class="camap-v3-news-band__media"><img class="camap-v3-news-band__image" src="${media}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async"></div>`
      : '';
  const summary = summarize(item.summary);
  const label = item.label
    ? `<span class="camap-v3-news-band__label">${escapeHtml(item.label)}</span>`
    : '';
  // O primeiro card é a notícia principal da faixa (coluna larga no desktop);
  // os demais ficam empilhados. A marcação é a mesma — só muda a classe.
  const lead = isLead ? ' camap-v3-news-band__card--lead' : '';
    const withMedia = media ? ' camap-v3-news-band__card--media' : '';
    return `<article class="camap-v3-news-band__card${lead}${withMedia}">${mediaMarkup}<div class="camap-v3-news-band__body">${label}<h3 class="camap-v3-news-band__title"><a class="camap-v3-news-band__link" href="${href}">${escapeHtml(item.title)}</a></h3>${summary ? `<p class="camap-v3-news-band__summary">${escapeHtml(summary)}</p>` : ''}</div></article>`;
}

export function renderNewsBand({ settings = {}, featuredArticles = [] } = {}) {
  const eyebrow = settings.eyebrow
    ? `<span class="camap-v3-news-band__eyebrow">${escapeHtml(settings.eyebrow)}</span>`
    : '';
  const heading = settings.heading
    ? `<h2 class="camap-v3-news-band__heading">${escapeHtml(settings.heading)}</h2>`
    : '';
  const items = resolveItems(settings, featuredArticles)
    .slice(0, parseLimit(settings.limit, DEFAULT_LIMIT))
    .map((item) => ({ ...item, image: firstNonBlank(item.image), imageAlt: firstNonBlank(item.imageAlt) }));
  // Estado vazio honesto: sem artigo não se publica moldura vazia nem exemplo
  // fictício — a faixa inteira sai da composição.
  if (!items.length) return '';
  const cards = items.map((item, index) => renderCard(item, index === 0)).join('');
  return `<section class="camap-v3-news-band"><div class="camap-v3-news-band__head">${eyebrow}${heading}</div><div class="camap-v3-news-band__grid">${cards}</div></section>`;
}

export const newsBandModule = {
  name: 'mod_news_band',
  settings: {
    eyebrow: '',
    heading: '',
    limit: String(DEFAULT_LIMIT),
    items: ''
  },
  settingsSchema: [
    { name: 'eyebrow', type: 'text', label: 'Linha superior (rótulo pequeno)' },
    { name: 'heading', type: 'text', label: 'Título da faixa' },
    { name: 'limit', type: 'text', label: `Quantidade de destaques (1 a ${MAX_ITEMS})` },
    { name: 'items', type: 'textarea', label: 'Destaques manuais (JSON ou lista separada por vírgula; vazio usa os artigos destacados reais)' }
  ],
  render(context = {}) {
    const { settings = {}, featuredArticles = [] } = context;
    return renderNewsBand({ settings, featuredArticles });
  }
};

export default newsBandModule;