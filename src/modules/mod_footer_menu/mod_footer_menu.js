/*
 * Módulo `camap-v3-footer` — rodapé institucional da posição `footer`.
 *
 * Origem dos dados: `context.menus`, a MESMA coleção de itens de menu reais
 * que alimenta o menu principal (`mod_menu` / `renderMenuTree`). Não faz fetch
 * próprio, não conhece GUID de lista e não inventa conteúdo: o rótulo e o
  * endereço de cada link saem exclusivamente do item de menu publicado. Não há
  * lista manual: a spec 4.5 exige que as colunas reflitam os menus reais do
  * site, e um campo livre no painel permitiria publicar link que não existe em
  * menu nenhum — por isso o parâmetro `columns` foi removido.
 *
 * Formato dos itens de menu (o mesmo que `mod_menu/tmpl/default.js` consome):
 *   { id, parentId, title, path, published, ordering }
 * `isMenuItemPublished` aceita `true/1/'1'/'Published'/'publicado'` — e também
 * `undefined`, tratado como publicado, exatamente como no menu.
 *
 * Estado vazio honesto: sem nenhum link real e sem identificação configurada o
 * rodapé inteiro sai da composição — o template nunca desenha uma tarja vazia
 * (a regra de pintura em `css/template.css` é `:not(:empty)`).
 *
  * Roteamento: o `path` do menu é relativo à raiz (`/category/x`), mas o
  * MINIJOOMLA navega client-side por hash (`#/category/x`). `toRoute` converte
  * caminho interno em rota `#/` e deixa URL externa/`mailto:`/hash intactos —
  * sem isso o clique no rodapé abandona o SPA e cai numa página inexistente.
  *
 * Como todo módulo do pacote, re-declara `escapeHtml`/`safeUrl` localmente de
 * propósito: um módulo é carregado isolado e não importa helpers de
  * `../../index.js`. O CSS próprio deste rodapé vive no pacote, em
  * `media/css/footer.css`, e é declarado pelo descritor do pacote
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

/* Mesma implementação forte dos demais módulos do pacote. */
function safeUrl(value = '') {
  const url = String(value ?? '').trim();
  let parsed;
  try { parsed = new URL(url, 'https://minijoomla.invalid'); } catch { return '#'; }
  const protocol = parsed.protocol.toLowerCase();
  if (!url || BLOCKED_URL.test(url) || /[\u0000-\u0020\u007f]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

const PUBLISHED = new Set([true, 1, '1', 'Published', 'published', 'Publicado', 'publicado']);
const MAX_ITEMS = 12;
const DEFAULT_MENU_LIMIT = 8;

function isPublished(item) {
  if (!item || typeof item !== 'object') return false;
  return item.published === undefined || PUBLISHED.has(item.published);
}

function ordering(item) {
  const value = item?.ordering;
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/* Mesma ordenação de irmãos do menu: `ordering` numérico primeiro (asc), depois título. */
function compareItems(left, right) {
  const leftOrder = ordering(left);
  const rightOrder = ordering(right);
  if (leftOrder !== null && rightOrder !== null) return leftOrder - rightOrder;
  if (leftOrder !== null) return -1;
  if (rightOrder !== null) return 1;
  return String(left?.title ?? '').localeCompare(String(right?.title ?? ''));
}

function parseLimit(value, fallback) {
  const limit = Number.parseInt(String(value ?? '').trim(), 10);
  if (!Number.isFinite(limit) || limit < 1) return fallback;
  return Math.min(limit, MAX_ITEMS);
}

/* Coluna a partir dos itens de menu reais: só publicados, ordenados e únicos.
 * `path` vazio ou `#` é descartado — link que não leva a lugar nenhum não
 * entra no rodapé.
 *
 * Só o primeiro nível entra, com as MESMAS duas regras de `buildMenuTree`
 * (`mod_menu/tmpl/default.js`), para o rodapé nunca divergir do menu:
 * - item cujo pai é um item de menu publicado pertence ao submenu e não é
 *   repetido aqui;
 * - descendente de item não publicado fica oculto (`hidden()` lá: sobe a
 *   cadeia de ancestrais e oculta se qualquer um não estiver publicado);
 * - órfão — pai inexistente — é promovido a raiz, como o próprio menu faz. */
function columnFromMenus(menus, limit) {
  const items = (Array.isArray(menus) ? menus : []).filter((item) => item && typeof item === 'object');
  const byId = new Map();
  for (const item of items) {
    const id = item.id === undefined || item.id === null || item.id === '' || item.id === 0 || item.id === '0' ? null : String(item.id);
    if (id !== null && !byId.has(id)) byId.set(id, item);
  }
  const parentKey = (item) => {
    const value = item.parentId;
    return value === undefined || value === null || value === '' || value === 0 || value === '0' ? null : String(value);
  };
  const hiddenByAncestor = (item) => {
    const seen = new Set([item]);
    let current = byId.get(parentKey(item));
    while (current && !seen.has(current)) {
      if (!isPublished(current)) return true;
      seen.add(current);
      current = byId.get(parentKey(current));
    }
    return false;
  };
  const seen = new Set();
  const links = items
    .filter(isPublished)
    .filter((item) => !hiddenByAncestor(item))
    .filter((item) => {
      const key = parentKey(item);
      return key === null || !byId.get(key);
    })
    .sort(compareItems)
    .map((item) => ({ title: String(item?.title ?? '').trim(), path: String(item?.path ?? '').trim() }))
    .filter((link) => {
      if (!link.title || !link.path || link.path === '#') return false;
      const key = link.path.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
  return links.length ? { title: '', links } : null;
}

/* O `path` do menu é relativo à raiz do site (`/category/x`), mas o
 * MINIJOOMLA roteia client-side por hash (`#/category/x`). Sem o `#` o
 * navegador sai do SPA e faz uma navegação real para um caminho que não
 * existe no servidor — o clique quebra. Todo módulo do pacote publica
 * rotas com `#/`; o rodapé precisa fazer o mesmo.
 *
 * Só caminhos internos são convertidos: URL absoluta (`http`/`https`),
 * `mailto:` e rota já em hash passam intactas. */
function toRoute(path) {
  const value = String(path ?? '').trim();
  if (!value) return '#';
  if (value.startsWith('#') || value.startsWith('//')) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return value;
  return value.startsWith('/') ? `#${value}` : `#/${value}`;
}

function renderLink(link) {
  const text = String(link?.title ?? '').trim();
  if (!text) return '';
  return `<li class="camap-v3-footer__item"><a href="${safeUrl(toRoute(link.path))}">${escapeHtml(text)}</a></li>`;
}

function renderColumn(column) {
  const links = (column.links ?? []).map(renderLink).filter(Boolean).join('');
  if (!links) return '';
  const title = column.title ? `<h2 class="camap-v3-footer__column-title">${escapeHtml(column.title)}</h2>` : '';
  return `<div class="camap-v3-footer__column">${title}<ul class="camap-v3-footer__links">${links}</ul></div>`;
}

export function renderFooter({ settings = {}, menus = [], siteName = '' } = {}) {
  const name = String(settings.siteName ?? '').trim() || String(siteName ?? '').trim();
  const limit = parseLimit(settings.menuLimit, DEFAULT_MENU_LIMIT);
  const menuColumn = columnFromMenus(menus, limit);
    const columns = menuColumn ? [menuColumn] : [];

  const tagline = String(settings.tagline ?? '').trim();
  const note = String(settings.note ?? '').trim();
  const identity = [];
  if (name) identity.push(`<p class="camap-v3-footer__name">${escapeHtml(name)}</p>`);
  if (tagline) identity.push(`<p class="camap-v3-footer__tagline">${escapeHtml(tagline)}</p>`);
  const renderedColumns = columns.map(renderColumn).filter(Boolean);

  // Estado vazio honesto: sem link real e sem identificação, nada é publicado.
  if (!renderedColumns.length && !identity.length && !note) return '';

  const identityBlock = identity.length ? `<div class="camap-v3-footer__identity">${identity.join('')}</div>` : '';
  const columnsBlock = renderedColumns.length ? `<div class="camap-v3-footer__columns">${renderedColumns.join('')}</div>` : '';
  const noteBlock = note ? `<div class="camap-v3-footer__bottom"><p class="camap-v3-footer__note">${escapeHtml(note)}</p></div>` : '';
  return `<div class="camap-v3-footer"><div class="camap-v3-footer__inner">${identityBlock}${columnsBlock}</div>${noteBlock}</div>`;
}

export const footerModule = {
  name: 'mod_footer_menu',
  settings: {
    siteName: '',
    tagline: '',
    menuLimit: String(DEFAULT_MENU_LIMIT),
    note: ''
  },
  settingsSchema: [
    { name: 'siteName', type: 'text', label: 'Nome do site (vazio usa o nome real do site)' },
    { name: 'tagline', type: 'text', label: 'Frase de identificação sob o nome' },
    { name: 'menuLimit', type: 'text', label: `Máximo de itens de menu na coluna (1 a ${MAX_ITEMS})` },
    { name: 'note', type: 'text', label: 'Linha inferior (rodapé legal)' }
  ],
  render(context = {}) {
    const { settings = {}, menus = [], siteName = '' } = context;
    return renderFooter({ settings, menus, siteName });
  }
};

export default footerModule;