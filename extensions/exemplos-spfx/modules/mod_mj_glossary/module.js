/*
 * mod_mj_glossary — glossário A–Z em acordeão com busca livre.
 * Porta do exemplo SPFx `react-modern-glossary`: a lista SharePoint
 * (Title/Description/Status/AlphabetLetter) vira artigos publicados da
 * categoria `categoryAlias`; a interação (índice A–Z, expandir/recolher tudo,
 * busca sem diferenciar maiúsculas/acentos) acontece no `bind`.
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

function parseAttribs(article) {
  const raw = article?.attribsJson;
  if (!raw || typeof raw !== 'object') {
    if (typeof raw !== 'string' || !raw.trim()) return {};
    try { return JSON.parse(raw) ?? {}; } catch { return {}; }
  }
  return raw;
}

/* Cor por parâmetro type="color": o host valida #rrggbb; aqui só aceita esse
 * formato (qualquer outra coisa ⇒ '' ⇒ parâmetro ignorado, padrão do CSS). */
function safeColor(value) {
  const color = String(value ?? '').trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(color) ? color : '';
}

/* Cores do glossário por instância: letras A–Z e demais botões separados.
 * Sem custom property no CSS — o valor de cada parâmetro preenchido vira
 * `--mod-gloss-*` inline na raiz; vazio/inválido ⇒ chave ausente (CSS usa
 * o padrão no var()). */
export function resolveGlossaryColors(settings = {}) {
  const vars = {};
  const map = [
    ['letterBg', '--mod-gloss-letter-bg'],
    ['letterColor', '--mod-gloss-letter-color'],
    ['letterHoverBg', '--mod-gloss-letter-hover-bg'],
    ['letterHoverColor', '--mod-gloss-letter-hover-color'],
    ['letterActiveBg', '--mod-gloss-letter-active-bg'],
    ['letterActiveColor', '--mod-gloss-letter-active-color'],
    ['buttonBg', '--mod-gloss-button-bg'],
    ['buttonColor', '--mod-gloss-button-color'],
    ['buttonHoverBg', '--mod-gloss-button-hover-bg'],
    ['buttonHoverColor', '--mod-gloss-button-hover-color']
  ];
  for (const [name, token] of map) {
    const color = safeColor(settings[name]);
    if (color) vars[token] = color;
  }
  return vars;
}

function linkA(article) {
  const urls = parseAttribs(article).urls;
  const url = urls && typeof urls === 'object' ? String(urls.urla ?? '').trim() : '';
  if (!url) return '';
  const safe = safeUrl(url);
  return safe === '#' ? '' : safe;
}

/* Texto puro (para busca e contagem) do HTML da definição. */
export function plainText(html) {
  return String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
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

/* Normalização para busca: sem maiúsculas, sem acentos (NFD + remoção de marcas). */
export function normalizeSearch(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/* Letra do grupo do termo: A–Z (acentos normalizados — Á/À => A, Ç => C —
 * porque o índice é o alfabeto latino puro); termo que começa com
 * número/símbolo vai para '#' (como o fallback do original,
 * item.alphabetLetter || '#'). */
export function letterOf(term) {
  const normalized = String(term ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const first = normalized.charAt(0).toUpperCase();
  if (/[A-Z]/.test(first)) return first;
  return '#';
}

/*
 * Termos do glossário a partir dos artigos publicados da categoria.
 * Definição = introtext + fulltext (exibidos SÓ por sanitizeEditorHtml —
 * a busca usa o texto puro equivalente).
 */
export function buildGlossaryTerms({ articles = [], categoryAlias = '', sanitizeEditorHtml } = {}) {
  const alias = String(categoryAlias ?? '').trim().toLowerCase();
  if (!alias) return [];
  const sanitize = typeof sanitizeEditorHtml === 'function' ? sanitizeEditorHtml : (html) => escapeHtml(plainText(html));
  const list = Array.isArray(articles) ? articles : [];
  return list
    .filter((article) => isPublished(article) && String(article.categoryAlias ?? '').trim().toLowerCase() === alias)
    .map((article) => {
      const term = String(article.title ?? '').trim();
      const definitionHtml = sanitize(String(article.introtext ?? '') + String(article.fulltext ?? ''));
      const tags = Array.isArray(article.tags) ? article.tags.map((tag) => String(tag ?? '').trim()).filter(Boolean) : [];
      const href = linkA(article);
      return {
        id: String(article.id ?? ''),
        term,
        letter: letterOf(term),
        definitionHtml,
        definitionText: plainText(String(article.introtext ?? '') + String(article.fulltext ?? '')),
        tags,
        href
      };
    })
    .filter((item) => item.term);
}

/* Grupos A–Z (ordem: A–Z e '#' por último) com termos ordenados (localeCompare pt-BR). */
export function groupTerms(terms) {
  const map = new Map();
  for (const term of terms) {
    if (!map.has(term.letter)) map.set(term.letter, []);
    map.get(term.letter).push(term);
  }
  return [...map.entries()]
    .map(([letter, items]) => ({
      letter,
      items: [...items].sort((left, right) => left.term.localeCompare(right.term, 'pt-BR'))
    }))
    .sort((left, right) => {
      if (left.letter === '#') return 1;
      if (right.letter === '#') return -1;
      return left.letter.localeCompare(right.letter, 'pt-BR');
    });
}

/* Filtra termos pela busca (termo + definição, sem maiúsculas/acentos). */
export function filterTerms(terms, query) {
  const needle = normalizeSearch(String(query ?? '').trim());
  if (!needle) return [...terms];
  return terms.filter((term) => normalizeSearch(term.term).includes(needle) || normalizeSearch(term.definitionText).includes(needle));
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

/* Letras com termo (para habilitar/desabilitar o índice). */
export function lettersWithTerms(terms) {
  return new Set(terms.map((term) => term.letter));
}

/* Item do glossário: acordeão nativo <details>/<summary>. */
function renderTerm(term) {
  const link = term.href
    ? `<a class="mod-mj-glossary__link" href="${term.href}" target="_blank" rel="noopener noreferrer">Ver mais</a>`
    : '';
  const tags = term.tags.length
    ? `<p class="mod-mj-glossary__tags">${term.tags.map((tag) => `<span class="mod-mj-glossary__tag">${escapeHtml(tag)}</span>`).join('')}</p>`
    : '';
  const definition = term.definitionHtml
    ? `<div class="mod-mj-glossary__definition">${term.definitionHtml}</div>`
    : '';
  return `<details class="mod-mj-glossary__item" data-glossary-letter="${escapeHtml(term.letter)}" data-glossary-term="${escapeHtml(normalizeSearch(term.term))}" data-glossary-definition="${escapeHtml(normalizeSearch(term.definitionText))}"><summary class="mod-mj-glossary__summary"><span class="mod-mj-glossary__term">${escapeHtml(term.term)}</span><span class="mod-mj-glossary__chevron" aria-hidden="true">&#8250;</span></summary><div class="mod-mj-glossary__panel">${definition}${tags}${link}</div></details>`;
}

function renderGroup(group, uid) {
  const headingId = `mod-mj-glossary-letter-${escapeHtml(group.letter)}-${uid}`;
  return `<section class="mod-mj-glossary__group" aria-labelledby="${headingId}"><h3 class="mod-mj-glossary__group-heading" id="${headingId}">${escapeHtml(group.letter)}</h3><div class="mod-mj-glossary__group-items">${group.items.map(renderTerm).join('')}</div></section>`;
}

/* Contador de instâncias por página: IDs únicos quando há dois glossários
 * na mesma composição (mesmo padrão do group_viewer, sufixo por instância). */
let instanceCounter = 0;

/*
 * Render: glossário completo (grupos A–Z, acordeões nativos) + índice A–Z +
 * controles. Sem JS: todos os grupos visíveis, `<details>` funcionam nativos,
 * e o índice não filtra (botões sem efeito) — degradação graciosa.
 */
export function renderGlossary(context = {}) {
  const { settings = {}, articles = [], sanitizeEditorHtml } = context;
  const terms = buildGlossaryTerms({ articles, categoryAlias: settings.categoryAlias, sanitizeEditorHtml });
  if (!terms.length) return '';
  instanceCounter += 1;
  const uid = instanceCounter;
  const searchId = `mod-mj-glossary-search-${uid}`;
  const title = String(settings.title ?? '').trim();
  const available = lettersWithTerms(terms);
  const letters = [...ALPHABET, ...(available.has('#') ? ['#'] : [])];
  const index = letters.map((letter) => available.has(letter)
    ? `<button type="button" class="mod-mj-glossary__letter" role="tab" aria-selected="false" data-glossary-filter="${escapeHtml(letter)}" title="Mostrar termos com ${escapeHtml(letter)}">${escapeHtml(letter)}</button>`
    : `<button type="button" class="mod-mj-glossary__letter" role="tab" aria-selected="false" disabled title="Nenhum termo com ${escapeHtml(letter)}">${escapeHtml(letter)}</button>`).join('');
  const groups = groupTerms(terms).map((group) => renderGroup(group, uid)).join('');
  const heading = title ? `<h2 class="mod-mj-glossary__heading">${escapeHtml(title)}</h2>` : '';
  const colorVars = resolveGlossaryColors(settings);
  const rootStyle = Object.entries(colorVars).map(([token, color]) => `${token}:${color}`).join(';');
  return `<section class="mod-mj-glossary" data-mj-module="mod_mj_glossary" data-glossary-state="all"${rootStyle ? ` style="${escapeHtml(rootStyle)}"` : ''}>${heading}${index ? `<nav class="mod-mj-glossary__index" role="tablist" aria-label="Filtrar glossário por letra"><button type="button" class="mod-mj-glossary__pill mod-mj-glossary__pill--active" role="tab" aria-selected="true" data-glossary-filter="all">Mostrar tudo</button><button type="button" class="mod-mj-glossary__pill" data-glossary-expand aria-expanded="false">Expandir tudo</button><span class="mod-mj-glossary__divider" aria-hidden="true"></span><div class="mod-mj-glossary__letters">${index}</div></nav>` : ''}<div class="mod-mj-glossary__search"><label class="mod-mj-glossary__search-label" for="${escapeHtml(searchId)}">Buscar termo</label><input type="search" id="${escapeHtml(searchId)}" class="mod-mj-glossary__search-input" placeholder="Buscar termos…" autocomplete="off"></div><div class="mod-mj-glossary__results" data-glossary-results>${groups}</div><p class="mod-mj-glossary__empty" data-glossary-empty hidden>Nenhum termo do glossário corresponde ao filtro atual.</p></section>`;
}

/* Bind: índice A–Z, expandir/recolher tudo e busca — por instância. */
function bindGlossaryInstance(root) {
  const results = root.querySelector('[data-glossary-results]');
  if (!results) return () => {};
  const items = [...results.querySelectorAll('.mod-mj-glossary__item')];
  const groups = [...results.querySelectorAll('.mod-mj-glossary__group')];
  const emptyMessage = root.querySelector('[data-glossary-empty]');
  const searchInput = root.querySelector('.mod-mj-glossary__search-input');
  const filterButtons = [...root.querySelectorAll('[data-glossary-filter]')];
  const expandButton = root.querySelector('[data-glossary-expand]');
  let selectedLetter = 'all';
  let query = '';

  const visibleItems = () => items.filter((item) => !item.hasAttribute('hidden'));
  const itemMatches = (item) => {
    if (selectedLetter !== 'all' && item.getAttribute('data-glossary-letter') !== selectedLetter) return false;
    if (query) {
      const term = item.getAttribute('data-glossary-term') ?? '';
      const definition = item.getAttribute('data-glossary-definition') ?? '';
      if (!term.includes(query) && !definition.includes(query)) return false;
    }
    return true;
  };

  function apply() {
    let visible = 0;
    for (const item of items) {
      const show = itemMatches(item);
      if (show) visible += 1;
      item.toggleAttribute('hidden', !show);
    }
    for (const group of groups) {
      const groupVisible = [...group.querySelectorAll('.mod-mj-glossary__item')].some((item) => !item.hasAttribute('hidden'));
      group.toggleAttribute('hidden', !groupVisible);
    }
    if (emptyMessage) emptyMessage.toggleAttribute('hidden', visible > 0);
    if (expandButton) {
      /* R3: como o AlphabetNav do original, desabilita sem itens visíveis. */
      expandButton.disabled = visible === 0;
      expandButton.textContent = allExpanded() ? 'Recolher tudo' : 'Expandir tudo';
    }
  }

  function allExpanded() {
    return visibleItems().length > 0 && visibleItems().every((item) => item.open);
  }

  function setExpand(open) {
    for (const item of visibleItems()) item.open = open;
    if (expandButton) {
      expandButton.textContent = open ? 'Recolher tudo' : 'Expandir tudo';
      expandButton.setAttribute('aria-expanded', String(open));
    }
  }

  const listeners = [];
  const register = (element, event, handler) => {
    element?.addEventListener(event, handler);
    listeners.push([element, event, handler]);
  };

  for (const button of filterButtons) {
    register(button, 'click', () => {
      const value = button.getAttribute('data-glossary-filter') ?? 'all';
      selectedLetter = value;
      for (const other of filterButtons) {
        const active = other === button;
        other.classList.toggle('mod-mj-glossary__pill--active', active);
        other.setAttribute('aria-selected', String(active));
      }
      apply();
    });
  }
  register(expandButton, 'click', () => setExpand(!allExpanded()));
  register(searchInput, 'input', () => {
    query = normalizeSearch(searchInput.value ?? '');
    apply();
  });

  apply();
  return () => { for (const [element, event, handler] of listeners) element?.removeEventListener(event, handler); };
}

export function bindGlossary(root) {
  const instances = root?.querySelectorAll ? [...root.querySelectorAll('[data-mj-module="mod_mj_glossary"]')] : [];
  const cleanups = instances.map((instance) => bindGlossaryInstance(instance));
  return () => { for (const cleanup of cleanups) cleanup(); };
}

export default {
  name: 'mod_mj_glossary',
  settings: {
    categoryAlias: '', title: '',
    letterBg: '', letterColor: '', letterHoverBg: '', letterHoverColor: '', letterActiveBg: '', letterActiveColor: '',
    buttonBg: '', buttonColor: '', buttonHoverBg: '', buttonHoverColor: ''
  },
  settingsSchema: [
    { name: 'categoryAlias', type: 'text', label: 'Alias da categoria dos termos' },
    { name: 'title', type: 'text', label: 'Título' },
    { name: 'letterBg', type: 'color', label: 'Cor de fundo das letras A–Z (vazio = padrão)' },
    { name: 'letterColor', type: 'color', label: 'Cor do texto das letras A–Z (vazio = padrão)' },
    { name: 'letterHoverBg', type: 'color', label: 'Fundo da letra A–Z no hover (vazio = padrão)' },
    { name: 'letterHoverColor', type: 'color', label: 'Texto da letra A–Z no hover (vazio = padrão)' },
    { name: 'letterActiveBg', type: 'color', label: 'Fundo da letra A–Z ativa/selecionada (vazio = padrão)' },
    { name: 'letterActiveColor', type: 'color', label: 'Texto da letra A–Z ativa/selecionada (vazio = padrão)' },
    { name: 'buttonBg', type: 'color', label: 'Cor de fundo dos demais botões (vazio = padrão)' },
    { name: 'buttonColor', type: 'color', label: 'Cor do texto dos demais botões (vazio = padrão)' },
    { name: 'buttonHoverBg', type: 'color', label: 'Fundo dos demais botões no hover (vazio = padrão)' },
    { name: 'buttonHoverColor', type: 'color', label: 'Texto dos demais botões no hover (vazio = padrão)' }
  ],
  render: renderGlossary,
  bind: bindGlossary
};
