/*
 * mod_mj_global_news — notícias de um endereço https configurável no formato
 * JSON da newsapi (por exemplo um proxy corporativo). Porta do exemplo SPFx
 * `react-global-news-sp2019`, SEM chave de API (decisão do usuário): o
 * endereço configurado já é o endpoint; filtros preenchidos viram parâmetros
 * de query. A raiz nasce oculta e só aparece quando há itens montados.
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
 * Monta o endereço final: endpoint https + filtros preenchidos como parâmetros
 * de query (URLSearchParams). Retorna '' quando o endpoint não é https válido.
 */
export function buildNewsUrl(settings = {}) {
  const base = String(settings.endpoint ?? '').trim();
  if (!base || !/^https:\/\//i.test(base)) return '';
  let url;
  try { url = new URL(base); } catch { return ''; }
  if (url.protocol !== 'https:' || url.username || url.password) return '';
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

/* Item de notícia normalizado: imagem só https; campos como texto puro. */
export function normalizeArticle(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const link = String(raw.url ?? '').trim();
  const safeLink = link ? safeUrl(link) : '#';
  const image = /^https:\/\//i.test(String(raw.urlToImage ?? '').trim()) ? String(raw.urlToImage).trim() : '';
  const source = raw.source && typeof raw.source === 'object' ? String(raw.source.name ?? '').trim() : '';
  return {
    title: String(raw.title ?? '').trim(),
    description: String(raw.description ?? '').trim(),
    url: safeLink,
    image,
    source: source || String(raw.author ?? '').trim() || '—',
    publishedAt: String(raw.publishedAt ?? '')
  };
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

/* Item HTML (lista ou cartão): link em nova aba com rel, imagem só https. */
function renderNewsItem(article, { tiles }) {
  const href = article.url;
  if (href === '#') return '';
  const image = article.image
    ? `<img class="mod-mj-global-news__image" src="${escapeHtml(article.image)}" alt="" loading="lazy">`
    : '<span class="mod-mj-global-news__image mod-mj-global-news__image--empty" aria-hidden="true"></span>';
  const description = article.description ? `<p class="mod-mj-global-news__description">${escapeHtml(article.description)}</p>` : '';
  const date = formatPublishedDate(article.publishedAt);
  const meta = `<p class="mod-mj-global-news__meta">${escapeHtml(article.source)}${date ? ` · ${escapeHtml(date)}` : ''}</p>`;
  return `<article class="mod-mj-global-news__item">${image}<div class="mod-mj-global-news__body"><h3 class="mod-mj-global-news__title"><a href="${href}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.title)}</a></h3>${description}${meta}</div></article>`;
}

/*
 * Render: raiz hidden com data-news-url (endereço já montado) e o `bind`
 * busca, monta os itens e só então mostra a raiz. Sem endpoint https ⇒ ''.
 */
export function renderGlobalNews(context = {}) {
  const settings = context.settings ?? {};
  const url = buildNewsUrl(settings);
  if (!url) return '';
  const title = String(settings.title ?? '').trim();
  const tiles = String(settings.viewOption ?? 'list') === 'tiles';
  const heading = title ? `<h2 class="mod-mj-global-news__heading">${escapeHtml(title)}</h2>` : '';
  return `<section class="mod-mj-global-news${tiles ? ' mod-mj-global-news--tiles' : ''}" data-mj-module="mod_mj_global_news" data-news-url="${escapeHtml(url)}" hidden>${heading}<div class="mod-mj-global-news__list" data-news-list aria-live="polite"></div></section>`;
}

/* Bind: busca (10 s de tempo-limite, sem credenciais), monta itens, revela a raiz. */
export function bindGlobalNews(root, context = {}) {
  const instances = root?.querySelectorAll ? [...root.querySelectorAll('[data-mj-module="mod_mj_global_news"]')] : [];
  const controllers = instances.map((instance) => {
    const url = instance.getAttribute('data-news-url') ?? '';
    const list = instance.querySelector('[data-news-list]');
    const viewTiles = instance.classList.contains('mod-mj-global-news--tiles');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const populate = (articles) => {
      if (!list || !articles.length) return;
      list.innerHTML = articles.map((article) => renderNewsItem(article, { tiles: viewTiles })).join('');
      instance.removeAttribute('hidden');
    };
    fetch(url, { credentials: 'omit', signal: controller.signal, headers: { Accept: 'application/json' } })
      .then((response) => {
        if (!response.ok) throw new Error('http');
        return response.json();
      })
      .then((payload) => populate(parseNewsResponse(payload)))
      .catch(() => { /* raiz permanece oculta */ })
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
    excludeDomains: ''
  },
  settingsSchema: [
    { name: 'endpoint', type: 'url', label: 'Endereço https que responde no formato JSON newsapi' },
    { name: 'title', type: 'text', label: 'Título' },
    { name: 'viewOption', type: 'list', label: 'Visualização' },
    { name: 'pagesize', type: 'number', label: 'Quantidade de artigos (3 a 100)' },
    { name: 'query', type: 'text', label: 'Palavra-chave ou frase de busca' },
    { name: 'queryTitleOnly', type: 'radio', label: 'Buscar somente no título do artigo' },
    { name: 'category', type: 'list', label: 'Categoria' },
    { name: 'country', type: 'list', label: 'País' },
    { name: 'language', type: 'list', label: 'Idioma' },
    { name: 'sources', type: 'text', label: 'Fontes (ids newsapi separados por vírgula, até 20)' },
    { name: 'domains', type: 'text', label: 'Domínios (separados por vírgula)' },
    { name: 'excludeDomains', type: 'text', label: 'Domínios excluídos (separados por vírgula)' }
  ],
  render: renderGlobalNews,
  bind: bindGlobalNews
};
