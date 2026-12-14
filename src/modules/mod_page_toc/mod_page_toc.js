/*
 * Extensao `Module` - "Nesta pagina" (CAMAP V3).
 *
 * Coluna lateral de sumario ("Nesta pagina") pedida pelo usuario no aceite
 * visual da 0.20.17, item 7: a pagina 02 Institucional precisa de uma coluna
 * a esquerda com os itens reais da categoria, no lugar da grade generica.
 *
 * Por que uma extensao e nao um parametro de template: a coluna e CONTEUDO
 * editorial. O editor escolhe a categoria pelo painel, o modulo e atribuido a
 * posicao `sidebar-left-top` e pode ser habilitado/desabilitado por
 * instancia - exatamente o mesmo padrao de `camap-v3-category-cards`.
 *
 * Fonte dos dados: `context.articles` ja chega populado pelo runtime do
 * MINIJOOMLA com `categoryAlias` resolvido (ver
 * `MINIJOOMLA/src/libraries/minijoomla/index.js`, `moduleContext`).
 * Nao ha texto fixo nem item inventado: cada linha e um artigo publicado.
 *
 * Autocontencao deliberada (mesmo padrao do pacote `camap-v3` - ver
 * `../../index.js`): `escapeHtml`/`safeUrl` duplicados aqui.
 *
 * Contrato de modulo: `{ name, settings, settingsSchema, render(context) }`.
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
  if (!url || BLOCKED_URL.test(url) || /[\u0000- \u007f]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

/*
 * Autolimitacao de rota (0.1.1). O host entrega 'context.activePath' - o
 * caminho ativo do menu, ja resolvido pelo runtime (index.js, menuActivePath).
 * Nao lemos 'window.location': o contexto do host e a fonte correta e
 * funciona igual em navegacao SPA.
 *
 * Motivo: o escopo do painel aceita 'route:category', que e largo demais
 * (casa 03/04/06 tambem). O token exato 'category:<alias>' e rejeitado pela
 * regex do MINIJOOMLA ('category:' exige minusculas, module-assignment.js
 * linha 16) porque o alias real e 'Institucional', com I maiusculo. A
 * extensao se limita sozinha, sem depender de correcao de terceiros.
 *
 * Casa a rota quando o caminho for '/category/<alias>' (query '?layout=list'
 * ignorada; comparacao sem diferenciar maiusculas/minusculas). Sem alias
 * configurado, nao ha como limitar com seguranca: nao renderiza.
 */
export function routeMatchesCategory(activePath, category) {
  const wanted = String(category ?? '').trim().toLowerCase();
  if (!wanted) return false;
  const path = String(activePath ?? '').split('?')[0].split('#')[0];
  const match = /^\/category\/([^/]+)\/?$/.exec(path);
  if (!match) return false;
  let alias = match[1];
  try { alias = decodeURIComponent(alias); } catch { /* alias ja literal */ }
  return alias.trim().toLowerCase() === wanted;
}

const MAX_ITEMS = 20;
const DEFAULT_LIMIT = 8;

/*
 * `heading` e `category` sao texto de configuracao (nao HTML). O titulo so
 * entra quando existe, para que uma instancia sem titulo nao produza um
 * cabecalho vazio com margem fantasma.
 */
export function renderPageToc({ settings = {}, articles = [], activePath, articleLink = (alias) => `#/article/${encodeURIComponent(alias)}` } = {}) {
  const category = typeof settings.category === 'string' ? settings.category.trim() : '';
  if (!routeMatchesCategory(activePath, category)) return '';
  const source = Array.isArray(articles) ? articles : [];
  const limit = Math.min(MAX_ITEMS, Math.max(1, Number(settings.limit) || DEFAULT_LIMIT));
  const items = source
    .filter((article) => article && article.alias && (article.categoryAlias ?? article.category) === category)
    .sort((left, right) => String(right.publishUp ?? '').localeCompare(String(left.publishUp ?? '')))
    .slice(0, limit);
  if (!items.length) return '';
  const heading = String(settings.heading ?? '').trim();
  const titleMarkup = heading ? `<h2 class="camap-v3-page-toc__heading">${escapeHtml(heading)}</h2>` : '';
  const links = items.map((article) => `<li><a href="${safeUrl(articleLink(article.alias ?? ''))}">${escapeHtml(article.title ?? '')}</a></li>`).join('');
  return `<nav class="camap-v3-page-toc" aria-label="${escapeHtml(heading || 'Nesta p\u00e1gina')}">${titleMarkup}<ul class="camap-v3-page-toc__list">${links}</ul></nav>`;
}

export const pageTocModule = {
  name: 'mod_page_toc',
  settings: { position: 'sidebar-left-top', category: '', heading: 'Nesta p\u00e1gina', limit: DEFAULT_LIMIT },
  settingsSchema: { category: 'string', heading: 'string', limit: 'number' },
  render: renderPageToc
};

export default pageTocModule;
