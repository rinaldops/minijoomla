/*
 * mod_mj_quick_links_hierarchy — portê do exemplo SPFx `react-quick-links-hierarchy`.
 *
 * Árvore recolhível: a categoria `categoryAlias` é a raiz; as subcategorias
 * (via `context.categories`, por `parentId`) são os nós (pastas); os artigos
 * PUBLICADOS de cada categoria são os links (regra comum: rótulo = título;
 * destino = Link A `attribsJson.urls.urla` por `safeUrl` ou a rota do artigo;
 * nova aba quando `urls.targeta` pede nova janela ou o destino é externo).
 *
 * Nós recolhíveis com `<details>/<summary>` nativo (estado inicial como o
 * original: recolhido, configurável) — sem JS de estado. O `bind` liga os
 * botões "Expandir tudo"/"Recolher tudo" por instância (parâmetro
 * `showToggleButtons`, padrão visível). "Somente último nível" (`leavesOnly`,
 * pedido do usuário) mostra só os artigos das categorias folha; as cores dos
 * botões pintam SÓ os botões Expandir/Recolher (`__toggle`) — cabeçalhos
 * (`__header`) e links dos artigos (`__child-link`) mantêm o visual original
 * —, inline por instância (`style="--mod-toggle-…"` na raiz,
 * só quando preenchidas).
 *
 * O CRUD na página (painel de configuração do original: adicionar/editar/
 * excluir/reordenar, ativo/inativo, ícones, lista) ⇒ "edição pelo painel" do
 * MiniJoomla: categorias e artigos são editados nos painéis administrativos.
 *
 * Sem nós com artigos ⇒ `render` devolve ''.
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

function matchesCategory(article, categoryId) {
  return String(article.categoryId ?? '') === String(categoryId ?? '');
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

/* Link de um artigo pela regra comum (Link A ou rota). */
export function articleHref(article, articleLink) {
  const urls = parseJsonObject(article.attribsJson).urls ?? {};
  const raw = typeof urls.urla === 'string' ? urls.urla.trim() : '';
  const targeta = String(urls.targeta ?? '').trim().toLowerCase();
  if (raw) {
    const candidate = safeUrl(raw);
    if (candidate !== '#') {
      return { href: candidate, newTab: targeta === '_blank' || /^https?:/i.test(candidate) };
    }
  }
  return { href: articleRoute(article.alias, articleLink), newTab: false };
}

/* Artigos publicados da categoria, na ordem (ordering vence; senão orderBy). */
export function sortArticles(list, orderBy) {
  const dateOf = (article) => {
    for (const field of DATE_FIELDS) if (article[field]) {
      const time = Date.parse(article[field]);
      if (Number.isFinite(time)) return time;
    }
    return 0;
  };
  return [...list].sort((left, right) => {
    const lOrder = Number(left.ordering), rOrder = Number(right.ordering);
    const hasL = Number.isFinite(lOrder), hasR = Number.isFinite(rOrder);
    if (hasL && hasR && lOrder !== rOrder) return lOrder - rOrder;
    if (hasL !== hasR) return hasL ? -1 : 1;
    if (orderBy === 'publishUp') return dateOf(right) - dateOf(left);
    return String(left.title ?? '').localeCompare(String(right.title ?? ''), 'pt-BR');
  });
}

/*
 * Árvore pura: categorias filhas de `rootId` como nós (recursivas), artigos de
 * cada categoria como links. Nó sem artigos (nem próprios nem de descendentes)
 * é descartado — não publica pasta vazia.
 *
 * "Somente último nível" (`leavesOnly`, pedido do usuário): quando ligado, só
 * os artigos das categorias folha (sem subcategorias) aparecem; artigos de
 * categorias intermediárias ficam ocultos, mas a estrutura de categorias até
 * as folhas continua visível para navegação. A contagem segue o que é exibido.
 */
export function buildTree({ settings, categories = [], articles = [], articleLink }) {
  const rootAlias = String(settings.categoryAlias ?? '').trim().toLowerCase();
  if (!rootAlias) return { root: null, nodes: [] };
  const cats = Array.isArray(categories) ? categories : [];
  const root = cats.find((category) => String(category.alias ?? '').toLowerCase() === rootAlias) ?? null;
  const rootId = root ? String(root.id) : '';
  const orderBy = String(settings.orderBy ?? 'title');
  const onlyLeaves = settings.leavesOnly === true || settings.leavesOnly === 1 || String(settings.leavesOnly) === '1';
  const published = (Array.isArray(articles) ? articles : []).filter(isPublished);
  const byParent = new Map();
  for (const category of cats) {
    if (!category || category.id === undefined || category.id === null) continue;
    const parentId = String(category.parentId ?? '');
    if (!byParent.has(parentId)) byParent.set(parentId, []);
    byParent.get(parentId).push(category);
  }
  /* Nós ordenados por título pt-BR — o original ordena os itens por SortOrder
   * asc com desempate por Title; sem SortOrder para categorias, o desempate
   * por título vira a ordem principal (como declarado no inventário). */
  const byNodeTitle = (left, right) => String(left?.title ?? '').localeCompare(String(right?.title ?? ''), 'pt-BR');
  for (const siblings of byParent.values()) siblings.sort((left, right) => byNodeTitle(left, right));

  const articleList = (categoryId) => sortArticles(published.filter((article) => matchesCategory(article, categoryId)), orderBy)
    .map((article) => {
      const title = String(article.title ?? '').trim();
      const resolved = articleHref(article, articleLink);
      return { title, href: resolved.href, newTab: resolved.newTab, alias: article.alias };
    })
    .filter((link) => link.title && link.href !== '#');

  function nodeOf(category) {
    const id = String(category.id);
    const childCategories = byParent.get(id) ?? [];
    const leaf = childCategories.length === 0;
    const children = childCategories
      .map(nodeOf)
      .filter((child) => child.links.length || child.nodes.length);
    const links = !onlyLeaves || leaf ? articleList(id) : [];
    return {
      id, title: String(category.title ?? '').trim(), leaf, links, nodes: children,
      count: links.length + children.reduce((total, child) => total + child.count, 0)
    };
  }

  if (!root) return { root: null, nodes: [] };
  const nodes = (byParent.get(rootId) ?? []).map(nodeOf).filter((node) => node.links.length || node.nodes.length);
  const rootLeaf = (byParent.get(rootId) ?? []).length === 0;
  const directRootLinks = !onlyLeaves || rootLeaf ? articleList(String(root.id)) : [];
  return { root: { id: String(root.id), title: String(root.title ?? '').trim(), count: nodes.reduce((total, node) => total + node.count, 0) + directRootLinks.length }, nodes, rootLinks: directRootLinks };
}

/* ---- cores dos botões: #rgb | #rrggbb | rgb() | rgba(); inválida ⇒ '' ---- */
function safeColor(value) {
  const color = String(value ?? '').trim().toLowerCase();
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(color)) return color;
  const fn = /^rgba?\(\s*([0-9]{1,3})\s*,\s*([0-9]{1,3})\s*,\s*([0-9]{1,3})\s*(?:,\s*(0|0?\.[0-9]+|1(?:\.0+)?)\s*)?\)$/i.exec(color);
  if (!fn) return '';
  const parts = [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return '';
  const alpha = fn[4] === undefined ? 1 : Number(fn[4]);
  if (!(alpha >= 0 && alpha <= 1)) return '';
  return fn[4] === undefined ? `rgb(${parts.join(', ')})` : `rgba(${parts.join(', ')}, ${alpha})`;
}

/*
 * Cores dos botões do módulo (pedido do usuário): pintam SÓ os botões
 * "Expandir tudo"/"Recolher tudo" (`__toggle`); o HEADER de categoria
 * (`__header`) e os LINKS dos artigos (`__child-link`) mantêm o visual
 * original. Por instância: cada custom property SÓ quando preenchida,
 * inline na raiz (`style="--mod-…"`); o CSS lê com `var(--mod-…, padrão)`.
 * Vazio = visual atual de cada elemento.
 */
export function resolveButtonTokens(settings) {
  const tokens = [];
  const push = (property, value) => {
    const color = safeColor(value);
    if (color) tokens.push(`${property}: ${color}`);
  };
  push('--mod-toggle-bg', settings.buttonBackgroundColor);
  push('--mod-toggle-fg', settings.buttonTextColor);
  push('--mod-toggle-hover-bg', settings.buttonHoverBackgroundColor);
  push('--mod-toggle-hover-fg', settings.buttonHoverTextColor);
  return tokens;
}

export function renderQuickLinksHierarchy(context = {}) {
  const settings = context.settings ?? {};
  const showCount = String(settings.showCount ?? '0') === '1' || settings.showCount === true || settings.showCount === 1;
  const startExpanded = String(settings.startExpanded ?? '0') === '1' || settings.startExpanded === true || settings.startExpanded === 1;
  const showToggles = String(settings.showToggleButtons ?? '1') !== '0' && settings.showToggleButtons !== false && settings.showToggleButtons !== 0;
  const { root, nodes, rootLinks } = buildTree({ settings, categories: context.categories, articles: context.articles, articleLink: context.articleLink });
  if (!root || (!nodes.length && !rootLinks.length)) return '';
  const openAttr = startExpanded ? ' open' : '';

  /* Nós em `<details>` recursivos: colapsáveis nativos, marcador ▸/▾ no summary. */
  function nodeMarkup(node) {
    const links = node.links.map((link) => {
      const externalAttr = link.newTab ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<li class="mod-mj-quick-links-hierarchy__child"><a class="mod-mj-quick-links-hierarchy__child-link" href="${link.href}"${externalAttr} title="${escapeHtml(link.title)}">` +
        `<span class="mod-mj-quick-links-hierarchy__child-icon" aria-hidden="true">🔗</span>${escapeHtml(link.title)}</a></li>`;
    }).join('');
    const children = node.nodes.map(nodeMarkup).join('');
    const countMarkup = showCount ? `<span class="mod-mj-quick-links-hierarchy__count">${node.count}</span>` : '';
    return `<details class="mod-mj-quick-links-hierarchy__section"${openAttr}>` +
      `<summary class="mod-mj-quick-links-hierarchy__header">` +
      `<span class="mod-mj-quick-links-hierarchy__icon" aria-hidden="true">📁</span>` +
      `<span class="mod-mj-quick-links-hierarchy__node-title">${escapeHtml(node.title)}</span>${countMarkup}` +
      `</summary>` +
      (children ? `<div class="mod-mj-quick-links-hierarchy__children">${children}</div>` : '') +
      (links ? `<ul class="mod-mj-quick-links-hierarchy__child-list">${links}</ul>` : '') +
      `</details>`;
  }

  const rootLinkMarkup = rootLinks.length
    ? `<ul class="mod-mj-quick-links-hierarchy__child-list mod-mj-quick-links-hierarchy__child-list--root">${rootLinks.map((link) => {
      const externalAttr = link.newTab ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<li class="mod-mj-quick-links-hierarchy__child"><a class="mod-mj-quick-links-hierarchy__child-link" href="${link.href}"${externalAttr} title="${escapeHtml(link.title)}">` +
        `<span class="mod-mj-quick-links-hierarchy__child-icon" aria-hidden="true">🔗</span>${escapeHtml(link.title)}</a></li>`;
    }).join('')}</ul>`
    : '';
  const rootCountMarkup = showCount ? `<span class="mod-mj-quick-links-hierarchy__count">${root.count}</span>` : '';
  const tokens = resolveButtonTokens(settings);
  const rootStyle = tokens.length ? ` style="${tokens.join('; ')}"` : '';
  /* Botões "Expandir tudo"/"Recolher tudo": parâmetro `showToggleButtons`
   * (radio 1/0, padrão 1). Sem eles a contagem (se pedida) fica sozinha. */
  const toggleMarkup = showToggles
    ? `<button type="button" class="mod-mj-quick-links-hierarchy__toggle" data-mj-hierarchy-action="expand">Expandir tudo</button>` +
      `<button type="button" class="mod-mj-quick-links-hierarchy__toggle" data-mj-hierarchy-action="collapse">Recolher tudo</button>`
    : '';
  return `<div class="mod-mj-quick-links-hierarchy" data-mj-module="mod_mj_quick_links_hierarchy"${rootStyle}>` +
    `<div class="mod-mj-quick-links-hierarchy__wrapper">` +
    (showToggles || showCount
      ? `<div class="mod-mj-quick-links-hierarchy__toolbar">${toggleMarkup}${rootCountMarkup}</div>`
      : '') +
    rootLinkMarkup +
    `<div class="mod-mj-quick-links-hierarchy__container">${nodes.map(nodeMarkup).join('')}</div>` +
    `</div></div>`;
}

/*
 * bind: liga "Expandir tudo"/"Recolher tudo" de cada instância. Devolve a
 * função de limpeza exigida pelo host (remove os listeners).
 */
export function bindQuickLinksHierarchy(root, context = {}) {
  const scope = root ?? (typeof document !== 'undefined' ? document : null);
  if (!scope || typeof scope.querySelectorAll !== 'function') return () => {};
  const instances = [...scope.querySelectorAll('[data-mj-module="mod_mj_quick_links_hierarchy"]')];
  const cleanups = [];
  for (const instance of instances) {
    const buttons = [...instance.querySelectorAll('[data-mj-hierarchy-action]')];
    const onToggle = (event) => {
      const action = event.target && event.target.getAttribute ? event.target.getAttribute('data-mj-hierarchy-action') : '';
      if (!action) return;
      for (const details of instance.querySelectorAll('details')) details.open = action === 'expand';
    };
    for (const button of buttons) {
      button.addEventListener('click', onToggle);
      cleanups.push(() => button.removeEventListener('click', onToggle));
    }
  }
  return () => { for (const cleanup of cleanups) cleanup(); };
}

const modMjQuickLinksHierarchy = {
  name: 'mod_mj_quick_links_hierarchy',
  settings: {
    categoryAlias: '', orderBy: 'title', showCount: false, startExpanded: false,
    leavesOnly: false, showToggleButtons: true,
    buttonBackgroundColor: '', buttonTextColor: '', buttonHoverBackgroundColor: '', buttonHoverTextColor: ''
  },
  settingsSchema: [
    { name: 'categoryAlias', type: 'string', label: 'Alias da categoria raiz' },
    { name: 'orderBy', type: 'string', label: 'Ordem dos links (sem ordering no artigo)' },
    { name: 'showCount', type: 'boolean', label: 'Mostrar contagem de links no resumo do nó' },
    { name: 'startExpanded', type: 'boolean', label: 'Abrir a árvore expandida' },
    { name: 'leavesOnly', type: 'boolean', label: 'Somente último nível' },
    { name: 'showToggleButtons', type: 'boolean', label: 'Mostrar botões Expandir tudo/Recolher tudo' },
    { name: 'buttonBackgroundColor', type: 'string', label: 'Cor de fundo dos botões Expandir/Recolher (vazio usa o padrão)' },
    { name: 'buttonTextColor', type: 'string', label: 'Cor do texto dos botões Expandir/Recolher (vazio usa o padrão)' },
    { name: 'buttonHoverBackgroundColor', type: 'string', label: 'Cor de fundo dos botões Expandir/Recolher no hover (vazio usa o padrão)' },
    { name: 'buttonHoverTextColor', type: 'string', label: 'Cor do texto dos botões Expandir/Recolher no hover (vazio usa o padrão)' }
  ],
  render: renderQuickLinksHierarchy,
  bind: bindQuickLinksHierarchy
};

export default modMjQuickLinksHierarchy;
