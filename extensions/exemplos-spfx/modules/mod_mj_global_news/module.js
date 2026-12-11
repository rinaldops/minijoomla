/*
 * mod_mj_global_news — notícias de um endereço configurável: JSON no formato
 * newsapi (por exemplo o arquivo gravado por um fluxo do Power Automate) ou
 * RSS 2.0 em XML de provedores que liberem CORS. Porta do exemplo SPFx
 * `react-global-news-sp2019`, SEM chave de API (decisão do usuário): nunca há
 * parâmetro de chave/token. O endpoint aceita URL https ou caminho
 * server-relative do próprio site (lido com credenciais da mesma origem).
 * A raiz nasce oculta e só aparece quando há itens montados; falha ⇒ a
 * seção continua oculta (a mensagem de administrador aparece no lugar da
 * lista quando a fonte responde com conteúdo inválido).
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

function safeUrl(value = '') {
  const url = String(value ?? '').trim();
  let parsed;
  try { parsed = new URL(url, 'https://minijoomla.invalid'); } catch { return '#'; }
  const protocol = parsed.protocol.toLowerCase();
  if (!url || BLOCKED_URL.test(url) || /[\u0000-\u0020\u007f]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

function boolSetting(settings, name) {
  const value = settings?.[name];
  return value === true || value === 1 || value === '1';
}

/* pagesize: 3–100, default 12 (o mesmo default do dataservices do original). */
export function normalizePagesize(settings) {
  const number = Number.parseInt(String(settings?.pagesize ?? '').trim(), 10);
  if (!Number.isFinite(number)) return 12;
  return Math.min(100, Math.max(3, number));
}

/* Fontes: ids separados por vírgula; no máximo 20 (limite do original). */
export function normalizeSources(settings) {
  const raw = String(settings?.sources ?? '').trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 20);
}

/* Lista de domínios: "a.com, b.com" ⇒ "a.com,b.com" (sem espaços), como o original passa. */
function normalizeDomains(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  return raw
    .split(',')
    .map((domain) => domain.trim())
    .filter(Boolean)
    .join(',');
}

/*
 * Normaliza o endpoint: URL https (como hoje) OU caminho server-relative do
 * próprio site (começa com "/", dentro do webUrl do site, sem "..", sem "//",
 * sem esquema). Devolve { kind: 'https' | 'site', url } ou null. Os filtros
 * newsapi (país, categoria, idioma, domínios…) só se aplicam ao kind https.
 *
 * Caminho do site: a validação e o `fetch` usam o MESMO caminho canônico,
 * nunca a string crua — o parser de URL do navegador trata `.%2e`, `%2e.` e
 * `%2e%2e` como segmento ".." ao resolver, o que sairia do site com as
 * credenciais da mesma origem. O caminho bruto é decodificado em camadas até
 * estabilizar (cobre dupla codificação, ex.: `%252e`); recusa qualquer "%"
 * que decodifique para ".", "/" ou "\", segmentos "."/ "..", "//", "\",
 * caracteres de controle e esquema, em qualquer camada. O caminho canônico
 * (`pathname` resolvido contra a origem da página) precisa ficar dentro de
 * `webUrl + '/'`, e é ele que o `fetch` recebe.
 */
const PERCENT_PATH_TRIPLET = /%2e|%2f|%5c/i;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/* Percorre o valor bruto em camadas de decodificação até estabilizar
 * (máx. 6); null quando um percent-encoding é inválido ou não estabiliza. */
function decodeLayers(value) {
  const layers = [String(value)];
  let current = String(value);
  for (let round = 0; round < 6; round += 1) {
    let next;
    try { next = decodeURIComponent(current); } catch { return null; }
    if (next === current) return layers;
    layers.push(next);
    current = next;
  }
  return null;
}

function hasDotSegment(pathname) {
  return pathname.split('/').some((segment) => segment === '.' || segment === '..');
}

/* Recusa, em qualquer camada, as formas de travessia exigidas pela ordem. */
function layerIsSafe(layers) {
  return layers.every((layer) => !PERCENT_PATH_TRIPLET.test(layer)
    && !layer.includes('\\')
    && !layer.includes('//')
    && !CONTROL_CHARS.test(layer)
    && !hasDotSegment(layer));
}

/*
 * Caminho server-relative ⇒ pathname canônico (a forma exata que o fetch do
 * navegador pediria, já com travessias simples colapsadas pelo parser de
 * URL). `origin` permite testar fora do navegador; na página é a própria
 * origem (`location.origin`), e um caminho "//outro-host/…" muda a origem
 * resolvida e é recusado. Retorna '' quando o pedido sairia do site.
 */
export function canonicalSitePath(path, origin = 'https://site.invalid') {
  const raw = String(path ?? '');
  if (!raw.startsWith('/') || raw.includes('?') || raw.includes('#') || raw.includes('\\') || CONTROL_CHARS.test(raw)) return '';
  const layers = decodeLayers(raw);
  if (!layers || !layerIsSafe(layers)) return '';
  try {
    const pageOrigin = new URL(String(origin));
    const resolved = new URL(raw, String(origin));
    /* "//outro-host/…" (protocol-relative) muda a origem resolvida ⇒ fora.
     * Fora disso, o scheme vem da própria origem da página — o pedido é
     * sempre da mesma origem; o caminho é que decide o resto. */
    if (resolved.origin !== pageOrigin.origin) return '';
    const pathname = resolved.pathname;
    if (pathname.includes('\\') || pathname.includes('//') || CONTROL_CHARS.test(pathname) || hasDotSegment(pathname)) return '';
    return pathname;
  } catch {
    return '';
  }
}

export function normalizeEndpoint(endpoint, webUrl = '/') {
  const raw = String(endpoint ?? '').trim();
  if (!raw) return null;
  if (/^https:\/\//i.test(raw)) {
    let parsed;
    try { parsed = new URL(raw); } catch { return null; }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    return { kind: 'https', url: parsed.toString() };
  }
  if (!raw.startsWith('/')) return null;
  const pageOrigin = typeof globalThis.location === 'object' && globalThis.location !== null && typeof globalThis.location.origin === 'string' && globalThis.location.origin ? globalThis.location.origin : 'https://site.invalid';
  const pathname = canonicalSitePath(raw, pageOrigin);
  if (!pathname) return null;
  const web = String(webUrl ?? '/').replace(/\/+$/, '');
  if (web) {
    const prefix = web.toLowerCase();
    if (pathname.length < prefix.length || pathname.slice(0, prefix.length + 1).toLowerCase() !== `${prefix}/`) return null;
  }
  return { kind: 'site', url: pathname };
}

/*
 * Monta o endereço final (somente endpoint https): endpoint + filtros
 * preenchidos como parâmetros de query (URLSearchParams). Retorna '' quando
 * o endpoint não é https válido (caminho do site não recebe filtros).
 */
export function buildNewsUrl(settings = {}) {
  const normalized = normalizeEndpoint(settings.endpoint, settings.webUrl);
  if (!normalized || normalized.kind !== 'https') return '';
  let url;
  try { url = new URL(normalized.url); } catch { return ''; }
  const params = url.searchParams;
  const query = String(settings.query ?? '').trim();
  const queryTitleOnly = boolSetting(settings, 'queryTitleOnly');
  if (query) params.set(queryTitleOnly ? 'qInTitle' : 'q', query);
  const category = String(settings.category ?? '').trim();
  if (category) params.set('category', category);
  const country = String(settings.country ?? '').trim();
  if (country && country.toLowerCase() !== 'all') params.set('country', country);
  const language = String(settings.language ?? '').trim();
  if (language && language.toLowerCase() !== 'all') params.set('language', language);
  const sources = normalizeSources(settings);
  if (sources.length) params.set('sources', sources.join(','));
  const domains = normalizeDomains(settings.domains);
  if (domains) params.set('domains', domains);
  const excludeDomains = normalizeDomains(settings.excludeDomains);
  if (excludeDomains) params.set('excludeDomains', excludeDomains);
  params.set('pageSize', String(normalizePagesize(settings)));
  return url.toString();
}

/* HTML do RSS na descrição ⇒ só texto (sem HTML cru). */
export function stripTags(html) {
  const text = String(html ?? '')
    .replace(/<script[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const codePoint = Number.parseInt(code, 10);
      return codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : ' ';
    })
    .replace(/&[a-z]+;/gi, ' ');
  return text.replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
}

/* Item de notícia normalizado: imagem só https; campos como texto puro. */
export function normalizeArticle(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const link = String(raw.url ?? '').trim();
  const safeLink = link ? safeUrl(link) : '#';
  const image = /^https:\/\//i.test(String(raw.urlToImage ?? '').trim()) ? String(raw.urlToImage).trim() : '';
  const source = raw.source && typeof raw.source === 'object' ? String(raw.source.name ?? '').trim() : '';
  return {
    title: stripTags(raw.title),
    description: stripTags(raw.description),
    url: safeLink,
    image,
    source: source || String(raw.author ?? '').trim() || '—',
    publishedAt: String(raw.publishedAt ?? '')
  };
}

/*
 * Textos a remover do título (lote 4, acréscimos 5 e 6: parâmetro
 * `titleStrip`, textarea, um texto por linha, vale no início OU no fim).
 *
 * Para cada linha não vazia (aparada; depois de tirar hífens, travessões e
 * dois-pontos das pontas — sobra o texto "puro"): se o título COMEÇAR com o
 * texto (sem diferenciar maiúsculas, minúsculas e acentos), remove do
 * início; se TERMINAR, remove do fim; a seguir apara hífens/travessões/
 * dois-pontos/espacos sobrando nas pontas do que restou. Repete com todas
 * as linhas até nenhuma casar (prefixo e sufixo juntos saem em rodadas).
 * O meio do título nunca muda. Título que FICA VAZIO faz a notícia ser
 * descartada pelo `bind` (acréscimo 6): aqui devolve ''.
 */
const WORD_MARKS = '[\\u0300-\\u036f]*';

function escapeRegexLiteral(character) {
  return /[.*+?^${}()|[\]\\]/.test(character) ? `\\${character}` : character;
}

/* Texto em palavras: cada palavra aceita marcas combinantes por letra e as
 * palavras ficam separadas por 1+ espaços (espaços extras tolerados). */
function wordsPattern(text) {
  return String(text ?? '')
    .split(' ')
    .filter(Boolean)
    .map((word) => word.split('').map((character) => /[a-z0-9]/.test(character) ? `${character}${WORD_MARKS}` : escapeRegexLiteral(character)).join(''))
    .join('\\s+');
}

function normalizeLoose(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
}

/* Linhas do textarea: aparadas; separadores das pontas removidos para a
 * comparação (a linha "- Agência -" vira "Agência"); vazias são puladas. */
export function parseTitleStripLines(field) {
  return String(field ?? '')
    .split(/\r?\n/)
    .map((line) => line
      .replace(/^[\s]*[-—–:]+[\s]*/g, '')
      .replace(/[\s]*[-—–:]+[\s]*$/g, '')
      .trim())
    .filter(Boolean);
}

/* 0.3.1: o "resumo" do RSS do Google Notícias é só o título (com link) seguido do nome do veículo — repete o título.
 * O resumo é considerado redundante quando, tirando dele os títulos (original e já limpo), o nome da fonte e os
 * textos de `titleStrip`, sobra menos de 25 letras/dígitos. Resumo redundante não é exibido. */
export function isRedundantDescription(description, { titles = [], source = '', stripLines = [] } = {}) {
  let rest = normalizeLoose(description);
  if (!rest) return true;
  const pieces = [...titles, source, ...stripLines].map(normalizeLoose).filter(Boolean).sort((a, b) => b.length - a.length);
  const before = rest;
  for (const piece of pieces) rest = rest.split(piece).join(' ');
  // Só é repetição se o resumo contém o título/fonte; um resumo curto que não repete nada continua.
  if (rest === before) return false;
  return rest.replace(/[^a-z0-9]+/g, '').length < 25;
}

export function stripTitleTexts(title, lines) {
  let value = String(title ?? '').trim();
  if (!value) return '';
  const list = (Array.isArray(lines) ? lines : parseTitleStripLines(lines));
  /* A comparação acontece na forma NFD do título (letras acentuadas
   * decompostas casam com o padrão sem acento + marcas combinantes); o
   * resultado volta recomposto (NFC) a cada rodada. */
  let changed = true;
  while (changed) {
    changed = false;
    for (const lineText of list) {
      const text = normalizeLoose(lineText);
      if (!text) continue;
      const valueNfd = value.normalize('NFD');
      const startPattern = new RegExp(`^${wordsPattern(text)}(?:\\s*[-—–:]\\s*)?`, 'iu');
      if (startPattern.test(valueNfd)) {
        value = valueNfd.replace(startPattern, '').replace(/[\s]*[-—–:]+[\s]*$/g, '').trim().normalize('NFC');
        changed = true;
        continue;
      }
      const endPattern = new RegExp(`(?:\\s*[-—–:]\\s*)?${wordsPattern(text)}$`, 'iu');
      if (endPattern.test(valueNfd)) {
        value = valueNfd.replace(endPattern, '').replace(/^[\s]*[-—–:]+[\s]*/g, '').trim().normalize('NFC');
        changed = true;
      }
    }
    if (!value) break;
  }
  return value.trim();
}

/*
 * Ordem por data de publicação (lote 4, acréscimo 4a): da mais nova para a
 * mais antiga (publishedAt do JSON / pubDate do RSS); itens SEM data válida
 * vão para o fim mantendo a ordem original entre si (ordenação estável).
 */
export function sortArticlesByDateDesc(articles) {
  const timeOf = (article) => {
    const raw = String(article?.publishedAt ?? '').trim();
    if (!raw) return NaN;
    const time = Date.parse(raw);
    return Number.isFinite(time) ? time : NaN;
  };
  return [...(Array.isArray(articles) ? articles : [])].sort((left, right) => {
    const leftTime = timeOf(left);
    const rightTime = timeOf(right);
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime)) return rightTime - leftTime;
    if (Number.isFinite(leftTime)) return -1;
    if (Number.isFinite(rightTime)) return 1;
    return 0;
  });
}

/* Data formatada em pt-BR (equivalente ao format("LL") do original). */
export function formatPublishedDate(value) {
  const date = new Date(String(value ?? ''));
  if (value === undefined || value === null || String(value).trim() === '' || Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' }).format(date);
  } catch {
    return '';
  }
}

/* Monta a lista de itens a partir do JSON newsapi; [] quando inválido/vazio. */
export function parseNewsResponse(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  if (payload.status === 'error') return [];
  if (!Array.isArray(payload.articles)) return [];
  return payload.articles
    .map(normalizeArticle)
    .filter((article) => article && article.title && article.url !== '#');
}

/*
 * RSS 2.0 (documento DOM já parseado) ⇒ itens no mesmo formato interno do
 * JSON newsapi. Recusa `parsererror` (devolve []). Lê `channel > item`:
 * title, link, pubDate, description (HTML ⇒ só texto), source e imagem de
 * enclosure[url] ou media:content[url] (somente https). `fallbackSource` é o
 * sourceName do painel; vazio usa `channel > title`.
 */
export function parseRssDocument(doc, { fallbackSource = '' } = {}) {
  if (!doc || typeof doc.querySelector !== 'function') return [];
  if (doc.querySelector('parsererror')) return [];
  const channel = doc.querySelector('channel');
  if (!channel) return [];
  const channelTitle = stripTags(channel.querySelector('title')?.textContent ?? '');
  const defaultSource = String(fallbackSource ?? '').trim() || channelTitle || '—';
  return [...doc.querySelectorAll('item')]
    .map((item) => {
      const text = (selector) => stripTags(item.querySelector(selector)?.textContent ?? '');
      const sourceText = String(item.querySelector('source')?.textContent ?? '').trim();
      const enclosureUrl = String(item.querySelector('enclosure')?.getAttribute?.('url') ?? '').trim();
      const mediaContent = [...item.querySelectorAll('*')].find((child) => (child.nodeName ?? '').toLowerCase() === 'media:content');
      const mediaUrl = String(mediaContent?.getAttribute?.('url') ?? '').trim();
      const image = /^https:\/\//i.test(mediaUrl) ? mediaUrl : (/^https:\/\//i.test(enclosureUrl) ? enclosureUrl : '');
      const article = normalizeArticle({
        title: text('title'),
        description: text('description'),
        url: String(item.querySelector('link')?.textContent ?? '').trim(),
        urlToImage: image,
        source: { name: sourceText || defaultSource },
        publishedAt: String(item.querySelector('pubDate')?.textContent ?? '').trim()
      });
      return article;
    })
    .filter((article) => article && article.title && article.url !== '#')
    /* RSS: links só https (http: e afins são descartados). */
    .filter((article) => /^https:\/\//i.test(article.url));
}

/*
 * Detecta o formato da resposta e devolve { kind: 'json' | 'xml', articles }
 * ou null quando nada útil. XML: content-type com xml ou texto começando com
 * "<" ⇒ DOMParser('text/xml'); JSON: o resto, quando parseia como objeto.
 */
export function parseFeedPayload({ text = '', contentType = '', parser = null, fallbackSource = '' }) {
  const type = String(contentType ?? '').toLowerCase();
  const leading = String(text ?? '').replace(/^\uFEFF/, '').trimStart();
  const wantsXml = type.includes('xml') || leading.startsWith('<');
  if (wantsXml) {
    if (!parser || typeof parser.parseFromString !== 'function') return null;
    const doc = parser.parseFromString(String(text), 'text/xml');
    return { kind: 'xml', doc, articles: parseRssDocument(doc, { fallbackSource }) };
  }
  let payload = null;
  try { payload = JSON.parse(String(text)); } catch { return null; }
  return { kind: 'json', payload, articles: parseNewsResponse(payload) };
}

/* Item HTML (lista ou cartão): link em nova aba com rel, imagem só https. */
function renderNewsItem(article, { tiles }) {
  const href = article.url;
  if (href === '#') return '';
  // 0.3.1: sem imagem, nenhum espaço reservado (o retângulo cinza não tinha sentido; o RSS do Google não traz imagem).
  const image = article.image
    ? `<img class="mod-mj-global-news__image" src="${escapeHtml(article.image)}" alt="" loading="lazy">`
    : '';
  const description = article.description ? `<p class="mod-mj-global-news__description">${escapeHtml(article.description)}</p>` : '';
  const date = formatPublishedDate(article.publishedAt);
  const meta = `<p class="mod-mj-global-news__meta">${escapeHtml(article.source)}${date ? ` · ${escapeHtml(date)}` : ''}</p>`;
  return `<article class="mod-mj-global-news__item">${image}<div class="mod-mj-global-news__body"><h3 class="mod-mj-global-news__title"><a href="${href}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.title)}</a></h3>${description}${meta}</div></article>`;
}

/*
 * Render: raiz hidden com o destino (data-news-url), a forma de leitura
 * (data-news-kind: https ⇒ com filtros; site ⇒ caminho inalterado) e o nome
 * da fonte (data-news-source). O caminho do próprio site é gravado na forma
 * CANÔNICA validada (a mesma que o `fetch` recebe, nunca a string original).
 * Sem endpoint válido ⇒ ''. A mensagem de administrador, quando configurada,
 * é revelada pelo `bind` se a fonte responder com conteúdo inválido.
 */
export function renderGlobalNews(context = {}) {
  const settings = context.settings ?? {};
  const normalized = normalizeEndpoint(settings.endpoint, settings.webUrl ?? context.webUrl ?? '/');
  if (!normalized) return '';
  const tiles = String(settings.viewOption ?? 'list') === 'tiles';
  const title = String(settings.title ?? '').trim();
  const adminMessage = String(settings.adminMessage ?? '').trim();
  const sourceName = String(settings.sourceName ?? '').trim();
  const fetchUrl = normalized.kind === 'site' ? normalized.url : buildNewsUrl(settings);
  /* Página de artigos na raiz (lote 4, acréscimo 3): o `bind` limita a
   * exibição com ele a QUALQUER fonte (JSON newsapi, arquivo do site, RSS) —
   * o parâmetro de query `pageSize` só vale para o JSON newsapi com filtros. */
  const pagesize = normalizePagesize(settings);
  /* Textos a remover do título (lote 4, acréscimos 5 e 6): a remoção é no
   * `bind` (sort → strip → descarta vazios → limite), porque o parse não
   * conhece os parâmetros da instância. */
  const titleStrip = String(settings.titleStrip ?? '').trim();
  const heading = title ? `<h2 class="mod-mj-global-news__heading">${escapeHtml(title)}</h2>` : '';
  return `<section class="mod-mj-global-news${tiles ? ' mod-mj-global-news--tiles' : ''}" data-mj-module="mod_mj_global_news" data-news-url="${escapeHtml(fetchUrl)}" data-news-kind="${normalized.kind}" data-news-pagesize="${pagesize}"${sourceName ? ` data-news-source="${escapeHtml(sourceName)}"` : ''}${titleStrip ? ` data-news-titlestrip="${escapeHtml(titleStrip)}"` : ''} hidden>${heading}<div class="mod-mj-global-news__list" data-news-list aria-live="polite"></div>${adminMessage ? `<p class="mod-mj-global-news__admin" data-news-admin hidden>${escapeHtml(adminMessage)}</p>` : ''}</section>`;
}

/* Bind: busca (credenciais conforme a origem; site ⇒ same-origin), detecta
 * o formato pela resposta (JSON newsapi ou RSS 2.0 em XML), monta os itens
 * e só então revela a raiz. Conteúdo inválido (ex.: parsererror do XML) ⇒
 * mensagem de administrador revelada, se configurada; falha de rede/HTTP ⇒
 * raiz permanece oculta sem mensagem. */
export function bindGlobalNews(root, context = {}, { fetchImpl = null, parser = null, timeoutMs = 10000 } = {}) {
  const instances = root?.querySelectorAll ? [...root.querySelectorAll('[data-mj-module="mod_mj_global_news"]')] : [];
  const domParser = parser ?? (typeof globalThis.DOMParser === 'function' ? new globalThis.DOMParser() : null);
  const doFetch = fetchImpl
    ? (url, options) => fetchImpl(url, options)
    : (url, options) => (typeof globalThis.fetch === 'function' ? globalThis.fetch(url, options) : Promise.reject(new Error('no-fetch')));
  const controllers = instances.map((instance) => {
    const url = instance.getAttribute('data-news-url') ?? '';
    const kind = instance.getAttribute('data-news-kind') ?? 'https';
    const fallbackSource = instance.getAttribute('data-news-source') ?? '';
    const titleStrip = parseTitleStripLines(instance.getAttribute('data-news-titlestrip') ?? '');
    const list = instance.querySelector('[data-news-list]');
    const admin = instance.querySelector('[data-news-admin]');
    const viewTiles = instance.classList.contains('mod-mj-global-news--tiles');
    /* Limite de exibição a qualquer fonte (lote 4, acréscimo 3): o painel
     * grava `data-news-pagesize`; sem o atributo não limita (instância
     * antiga), mantendo a faixa 3–100 já validada pelo normalizador. */
    const pagesizeRaw = Number.parseInt(String(instance.getAttribute('data-news-pagesize') ?? ''), 10);
    const pagesize = Number.isFinite(pagesizeRaw) && pagesizeRaw > 0 ? pagesizeRaw : 0;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const populate = (articles) => {
      if (!list || !articles.length) return;
      /* Acréscimos 3–6 do lote 4, na ordem definida: ordenar por data (mais
       * nova primeiro; sem data no fim), remover os textos de `titleStrip`
       * do título, DESCARTAR títulos que ficaram vazios (acréscimo 6) e só
       * então cortar no pagesize — o limite conta só notícias válidas. */
      const ordered = sortArticlesByDateDesc(articles);
      const stripped = titleStrip.length
        ? ordered.map((article) => ({ ...article, originalTitle: article.title, title: stripTitleTexts(article.title, titleStrip) })).filter((article) => article.title)
        : ordered;
      // 0.3.1: resumo que só repete título e fonte (RSS do Google) não é exibido.
      const cleaned = stripped.map((article) => (
        isRedundantDescription(article.description, { titles: [article.originalTitle ?? article.title, article.title], source: article.source, stripLines: titleStrip })
          ? { ...article, description: '' } : article));
      const limited = pagesize > 0 ? cleaned.slice(0, pagesize) : cleaned;
      if (!limited.length) return;
      list.innerHTML = limited.map((article) => renderNewsItem(article, { tiles: viewTiles })).join('');
      instance.removeAttribute('hidden');
    };
    const showAdminMessage = () => {
      if (admin) admin.removeAttribute('hidden');
    };
    Promise.resolve()
      .then(() => doFetch(url, {
        credentials: kind === 'site' ? 'same-origin' : 'omit',
        signal: controller.signal,
        headers: { Accept: 'application/json, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5' }
      }))
      .then((response) => {
        if (!response || !response.ok) throw new Error('http');
        return Promise.all([response.text(), Promise.resolve(response.headers?.get?.('content-type') ?? '')]);
      })
      .then(([text, contentType]) => {
        const parsed = parseFeedPayload({ text, contentType, parser: domParser, fallbackSource });
        if (!parsed || !parsed.articles.length) { showAdminMessage(); return; }
        populate(parsed.articles);
      })
      .catch(() => { /* falha silenciosa: raiz permanece oculta */ })
      .finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  });
  return () => { for (const cleanup of controllers) cleanup(); };
}

export default {
  name: 'mod_mj_global_news',
  settings: {
    endpoint: '',
    title: '',
    viewOption: 'list',
    pagesize: 12,
    query: '',
    queryTitleOnly: false,
    category: '',
    country: 'ALL',
    language: 'all',
    sources: '',
    domains: '',
    excludeDomains: '',
    sourceName: '',
    titleStrip: '',
    adminMessage: ''
  },
  settingsSchema: [
    { name: 'endpoint', type: 'url', label: 'Endereço https (JSON newsapi ou RSS 2.0) ou caminho do próprio site (/site/…)' },
    { name: 'title', type: 'text', label: 'Título' },
    { name: 'viewOption', type: 'list', label: 'Visualização' },
    { name: 'pagesize', type: 'number', label: 'Quantidade de artigos (3 a 100)' },
    { name: 'query', type: 'text', label: 'Palavra-chave ou frase de busca (somente JSON newsapi)' },
    { name: 'queryTitleOnly', type: 'radio', label: 'Buscar somente no título do artigo' },
    { name: 'category', type: 'list', label: 'Categoria (somente JSON newsapi)' },
    { name: 'country', type: 'list', label: 'País (somente JSON newsapi)' },
    { name: 'language', type: 'list', label: 'Idioma (somente JSON newsapi)' },
    { name: 'sources', type: 'text', label: 'Fontes (ids newsapi separados por vírgula, até 20; somente JSON newsapi)' },
    { name: 'domains', type: 'text', label: 'Domínios (separados por vírgula; somente JSON newsapi)' },
    { name: 'excludeDomains', type: 'text', label: 'Domínios excluídos (separados por vírgula; somente JSON newsapi)' },
    { name: 'sourceName', type: 'text', label: 'Nome da fonte (vazio usa o título do canal RSS)' },
    { name: 'titleStrip', type: 'textarea', label: 'Textos a remover do título (um por linha; vale no início ou no fim)' },
    { name: 'adminMessage', type: 'text', label: 'Mensagem quando a fonte responde com conteúdo inválido (vazio oculta)' }
  ],
  render: renderGlobalNews,
  bind: bindGlobalNews
};
