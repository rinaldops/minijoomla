/*
 * Extensao `Module` - "Cabecalho de secao" (CAMAP V3), spec §4.3.
 *
 * Em todas as paginas internas o topo e um CABECALHO DE SECAO, separado do
 * conteudo: breadcrumb, nome da secao ativa e o titulo + texto introdutorio
 * de um artigo-manchete da secao. Abaixo vem o artigo ou a categoria
 * selecionada, com titulo proprio (spec §4.4).
 *
 * Por que uma extensao e nao um parametro de template: o cabecalho e CONTEUDO
 * editorial. O editor aponta a categoria onde vivem os artigos-manchete pelo
 * painel, o modulo e atribuido a uma posicao acima do componente e pode ser
 * habilitado/desabilitado por instancia - mesmo padrao de
 * `camap-v3-category-cards` e `camap-v3-page-toc`.
 *
 * AUTOLIMITACAO (mesma razao da page-toc): o escopo do painel
 * `route:category` e largo demais e o token exato `category:<alias>` e
 * rejeitado pela regex do MINIJOOMLA porque o alias real tem maiuscula
 * (`Institucional`). A extensao se limita sozinha pela rota ativa, sem
 * depender de correcao de terceiros.
 *
 * Ausente na Home (spec §4.3): `routeMatchesSection` so casa rotas internas,
 * nunca '/' nem '/#/'.
 *
 * NENHUM TEXTO INVENTADO. A cadeia de dados e estritamente:
 *   - eyebrow   = titulo do item de menu ativo; se nao houver, titulo da
 *                 categoria-mae (ou da propria categoria, se for de nivel 1);
 *                 se nao houver, o cabecalho nao renderiza;
 *   - h1        = titulo do artigo-manchete; sem ele, titulo da categoria;
 *   - subtitulo = introtext do artigo-manchete em texto puro; sem ele, a
 *                 descricao real da categoria; sem ela, omitido.
 * Qualquer elo ausente e OMITIDO, nunca substituido por texto de recheio.
 *
 * Fonte dos dados: `context` ja chega populado pelo runtime do MINIJOOMLA
 * (`index.js`, `moduleContext`): `menus`, `activePath`, `articles`,
 * `categories` e `articleLink`. Nada e lido de `window.location`, o que
 * mantem o modulo correto em navegacao SPA e testavel sem DOM.
 *
 * Autocontencao deliberada (mesmo padrao do pacote `camap-v3` - ver
 * `../../index.js`): `escapeHtml`/`safeUrl` duplicados aqui, nao importados
 * de `web-devs/MINIJOOMLA/src/`.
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
 * Converte HTML editorial em TEXTO PURO, para o subtitulo.
 *
 * O introtext do artigo vem como HTML do editor. O subtitulo e texto, entao
 * as tags sao removidas ANTES do escape - nunca depois, senao o escape
 * produziria `&lt;p&gt;` visivel na tela. As entidades mais comuns sao
 * decodificadas em seguida para que `&amp;` nao apareca como `&amp;amp;`.
 *
 * A remocao e deliberadamente conservadora: primeiro remove `script`/`style`
 * COM o conteudo, depois as demais tags. Assim um `onerror` dentro de um
 * `<script>` nao sobrevive como texto.
 */
export function toPlainText(value = '') {
  return String(value ?? '')
    .replace(/<script[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/*
 * Autolimitacao de rota interna.
 *
 * Casa SO rotas internas conhecidas do roteador do host (`index.js`, tabela
 * de rotas): /category/<alias>, /article/<alias>, /tag/<alias>, /tags,
 * /archive, /search, /categories. NUNCA casa a Home ('/', '/#/', ''), nem
 * uma pagina desconhecida - ali nao ha "secao" a anunciar e o cabecalho
 * reservaria uma faixa vazia.
 *
 * `/#/` e `#/` aparecem quando o caminho chega ja com hash de rota: o
 * fragmento e descartado antes da comparacao, e o que sobra ('/') nao casa.
 */
export function routeMatchesSection(activePath) {
  const raw = String(activePath ?? '');
  const path = raw.split('?')[0].split('#')[0].trim();
  if (!path || path === '/') return false;
  return /^\/(?:category|article|tag)\/[^/]+\/?$/.test(path)
    || /^\/(?:tags|archive|search|categories)\/?$/.test(path);
}

/*
 * Alias da secao a partir da rota ativa. A Home e as rotas sem alias devolvem
 * string vazia.
 */
export function sectionAliasFromPath(activePath) {
  const path = String(activePath ?? '').split('?')[0].split('#')[0];
  const match = /^\/category\/([^/]+)\/?$/.exec(path);
  if (!match) return '';
  let alias = match[1];
  try { alias = decodeURIComponent(alias); } catch { /* alias ja literal */ }
  return alias.trim();
}

function sameAlias(left, right) {
  return String(left ?? '').trim().toLowerCase() === String(right ?? '').trim().toLowerCase();
}

function normalizePath(value) {
  const path = String(value ?? '').split('?')[0].split('#')[0].trim();
  if (!path || path === '/') return '';
  return path.endsWith('/') ? path.slice(0, -1) : path;
}

/*
 * Percorre a arvore de menus (o host entrega itens com `children`) e devolve
 * o titulo do item publicado que aponta para o caminho ativo. A arvore e
 * varrida em profundidade; a PRIMEIRA correspondencia ganha, e itens sem
 * caminho ou com caminho '/' sao ignorados.
 */
function findMenuTitle(menus, path) {
  const queue = Array.isArray(menus) ? [...menus] : [];
  let guard = 0;
  while (queue.length && guard < 500) {
    guard += 1;
    const item = queue.shift();
    if (!item || typeof item !== 'object') continue;
    if (Array.isArray(item.children)) queue.push(...item.children);
    const candidate = normalizePath(item.path ?? item.route ?? item.href);
    if (!candidate) continue;
    if (candidate.toLowerCase() === path.toLowerCase()) {
      const title = String(item.title ?? '').trim();
      if (title) return title;
    }
  }
  return '';
}

/*
 * Nome da secao (eyebrow). Precedencia:
 *
 *   1. item de menu ativo que aponta para a rota ativa - e o rotulo que o
 *      usuario ve na navegacao, portanto e o dado mais fiel;
 *   2. categoria-mae da rota (`/category/filha` -> titulo da mae);
 *   3. a propria categoria da rota, quando ela e de nivel 1.
 *
 * A busca no menu compara o CAMINHO normalizado, sem caixa e sem query, e
 * ignora o item "Inicio" (caminho '/'), pois anunciar "Inicio" num cabecalho
 * de secao seria texto errado, nao dado real.
 */
export function resolveSectionName(activePath, { menus = [], categories = [] } = {}) {
  const path = normalizePath(activePath);
  if (!path) return '';
  const menuTitle = findMenuTitle(menus, path);
  if (menuTitle) return menuTitle;

  const alias = sectionAliasFromPath(activePath);
  if (!alias) return '';
  const list = Array.isArray(categories) ? categories : [];
  const current = list.find((category) => sameAlias(category?.alias, alias));
  if (!current) return '';
  const parent = current.parentId != null && current.parentId !== ''
    ? list.find((category) => String(category?.id) === String(current.parentId))
    : null;
  return String((parent || current)?.title ?? '').trim();
}

/*
 * Escolhe o artigo-manchete da secao.
 *
 * O artigo fica numa categoria PROPRIA, configuravel (`headerCategory`), com
 * um artigo por secao identificado pelo alias igual ao da secao (spec §4.3).
 * Quando a categoria nao esta configurada, aceita-se um artigo cujo alias
 * seja igual ao da secao em qualquer categoria - assim uma instalacao sem
 * configuracao explicita continua funcionando sem texto inventado.
 *
 * Sem correspondencia: `null`. O chamador decide pelo fallback da categoria.
 */
export function resolveHeadline(activePath, { articles = [], headerCategory = '' } = {}) {
  const alias = sectionAliasFromPath(activePath);
  if (!alias) return null;
  const list = Array.isArray(articles) ? articles : [];
  const wanted = String(headerCategory ?? '').trim();
  const scoped = wanted
    ? list.filter((article) => sameAlias(article?.categoryAlias ?? article?.category, wanted))
    : list;
  const candidate = scoped.find((article) => sameAlias(article?.alias, alias));
  if (!candidate) return null;
  const title = String(candidate.title ?? '').trim();
  const subtitle = toPlainText(candidate.introtext);
  if (!title && !subtitle) return null;
  return { title, subtitle };
}

/*
 * Trilha exibida no cabecalho.
 *
 * O host NAO passa `crumbs` para os modulos (`index.js` monta as trilhas
 * localmente, em `onNavigate`), entao a trilha e reconstruida apenas do que
 * ja esta no contexto: (categoria-mae) > secao, sempre depois de "Inicio".
 * A trilha real da posicao `breadcrumbs` do host continua sendo a fonte
 * exibida no shell - aqui nao se duplica o mecanismo nem se inventa nivel.
 */
export function resolveTrail(activePath, { menus = [], categories = [] } = {}) {
  const path = normalizePath(activePath);
  if (!path) return [];
  const trail = [];
  const alias = sectionAliasFromPath(activePath);
  if (alias) {
    const list = Array.isArray(categories) ? categories : [];
    const current = list.find((category) => sameAlias(category?.alias, alias));
    if (current) {
      const chain = [];
      let node = current;
      const seen = new Set();
      while (node && !seen.has(String(node.id))) {
        seen.add(String(node.id));
        chain.unshift(node);
        node = node.parentId != null && node.parentId !== ''
          ? list.find((category) => String(category?.id) === String(node.parentId))
          : null;
      }
      for (const entry of chain) {
        const title = String(entry?.title ?? '').trim();
        if (title && String(entry.alias ?? '').trim()) {
          trail.push({ label: title, href: `/category/${encodeURIComponent(String(entry.alias))}` });
        }
      }
    }
  }
  if (!trail.length) {
    const name = resolveSectionName(activePath, { menus, categories });
    if (name) trail.push({ label: name });
  }
  return trail;
}

/*
 * Corpo do cabecalho. Separado de `render` para que os testes exercitem a
 * composicao sem depender do contrato completo de contexto do host.
 */
export function renderPageHeader(context = {}) {
  const settings = context.settings && typeof context.settings === 'object' ? context.settings : {};
  const activePath = context.activePath;
  if (!routeMatchesSection(activePath)) return '';

  const menus = Array.isArray(context.menus) ? context.menus : [];
  const categories = Array.isArray(context.categories) ? context.categories : [];
  const articles = Array.isArray(context.articles) ? context.articles : [];
  const articleLink = typeof context.articleLink === 'function'
    ? context.articleLink
    : (alias) => `/article/${encodeURIComponent(String(alias ?? ''))}`;
  const headerCategory = typeof settings.headerCategory === 'string' ? settings.headerCategory.trim() : '';

  const eyebrow = resolveSectionName(activePath, { menus, categories });
  if (!eyebrow) return '';

  const alias = sectionAliasFromPath(activePath);
  const category = alias ? categories.find((entry) => sameAlias(entry?.alias, alias)) : null;
  const headline = resolveHeadline(activePath, { articles, headerCategory });

  /*
   * h1: artigo-manchete; sem ele, o nome real da categoria da rota; sem ela,
   * o proprio eyebrow (que tambem e dado real). Nenhum caso produz titulo
   * inventado - se nada existir, o cabecalho nao renderiza.
   */
  const title = headline?.title
    || String(category?.title ?? '').trim()
    || eyebrow;
  if (!title) return '';

  /* Subtitulo: introtext do manchete; sem ele, a descricao REAL da
   * categoria; sem ela, e OMITIDO (nao existe terceira fonte de dado). */
  const subtitle = headline?.subtitle || toPlainText(category?.description);
  const link = headline && alias ? String(articleLink(alias) ?? '') : '';

  const trail = resolveTrail(activePath, { menus, categories });
  const items = [{ label: 'In\u00edcio', href: '/' }, ...trail];
  const breadcrumb = items.map((item, index) => {
    const isLast = index === items.length - 1;
    const label = escapeHtml(item.label);
    return isLast || !item.href
      ? `<li class="camap-v3-page-header__crumb" aria-current="page">${label}</li>`
      : `<li class="camap-v3-page-header__crumb"><a href="${safeUrl(item.href)}">${label}</a></li>`;
  }).join('<span class="camap-v3-page-header__crumb-sep" aria-hidden="true">\u203A</span>');

  const subtitleMarkup = subtitle
    ? `<p class="camap-v3-page-header__subtitle">${escapeHtml(subtitle)}</p>`
    : '';
  const titleMarkup = link
    ? `<a class="camap-v3-page-header__permalink" href="${safeUrl(link)}">${escapeHtml(title)}</a>`
    : escapeHtml(title);

  return '<header class="camap-v3-page-header">'
    + '<span class="camap-v3-page-header__texture" aria-hidden="true"></span>'
    + '<div class="camap-v3-page-header__inner">'
    + `<nav class="camap-v3-page-header__crumbs" aria-label="${escapeHtml('Trilha de navega\u00e7\u00e3o')}">`
    + `<ol class="camap-v3-page-header__crumb-list">${breadcrumb}</ol></nav>`
    + `<p class="camap-v3-page-header__eyebrow">${escapeHtml(eyebrow)}</p>`
    + `<h1 class="camap-v3-page-header__title">${titleMarkup}</h1>`
    + subtitleMarkup
    + '</div>'
    + '</header>';
}

export const pageHeaderModule = {
  name: 'mod_page_header',
  settings: { position: 'main-top', headerCategory: '' },
  settingsSchema: { headerCategory: 'string' },
  render: renderPageHeader
};

export default pageHeaderModule;