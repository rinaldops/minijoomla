/*
 * Extensão `Module` — "Hero" (CAMAP V3).
 *
 * Correção de arquitetura (14/11/2026): uma rodada anterior transformou o
 * Hero em parâmetro FIXO do template (`heroLine1..4` em
 * `camap-v3.manifest.json`/`index.js`), o que resolvia a dúvida sobre
 * conteúdo editável sem HTML, mas destruía a flexibilidade real de
 * módulo — posição configurável, habilitar/desabilitar pelo painel,
 * múltiplas instâncias. Esta extensão corrige isso aplicando o MESMO
 * padrão já usado por `camap2/extensions/camap/mod_camap_hero` e
 * `mse-platform/modules/*`: uma extensão de módulo instalável de
 * verdade (`type: "Module"`, `entryPointUrl`, `defaultPosition: "hero"`),
 * atribuível a qualquer posição do template como qualquer outro módulo.
 *
 * **Rotação da Linha 3 preservada.** Módulos do MINIJOOMLA são
 * `render(context)` puro — sem lifecycle client-side próprio (`bind()`
 * só existe para templates, ver
 * `web-devs/MINIJOOMLA/src/libraries/minijoomla/application/
 * template-runtime.js`). Para não perder a rotação, este módulo emite a
 * lista inteira de `rotatingWords` serializada em
 * `data-camap-v3-hero-words` (mesmo contrato já existente no template
 * `camap-v3` antes desta correção) — e é o `bindShell()` do TEMPLATE
 * (que tem lifecycle real) quem continua animando, buscando esse
 * atributo em QUALQUER lugar do shell renderizado, não importando se o
 * HTML veio do template ou de um módulo atribuído a uma posição. Essa é
 * uma capacidade genérica oferecida pelo template `camap-v3` a qualquer
 * módulo que emita essa marcação — documentada aqui e em
 * `../../index.js` (`bindShell`). Em qualquer outro template que não
 * conheça esse atributo, o módulo ainda funciona: só a 1ª palavra
 * aparece, estática, sem erro.
 *
 * **Autocontenção deliberada (mesmo padrão do pacote `camap-v3` — ver
 * `../../index.js`):** `escapeHtml`/`safeUrl` duplicados aqui, não
 * importados de `web-devs/MINIJOOMLA/src/`.
 *
 * **CSS próprio:** vive no pacote, em `media/css/hero.css`, e é declarado
 * pelo descritor do pacote (`manifest.derived.json`, gerado por
 * `scripts/publish-module.mjs`). Esse é o ÚNICO caminho aceito para um
 * módulo declarar CSS: o manifesto declarativo simples (`type: "Module"`,
 * instalado via `#/installer`) descarta `styles` de módulos —
 * `extension-manifest.js` só preenche `result.styles` dentro do ramo
 * `if (type === 'Template')`. O host então injeta o `<link>` pelo mapa
 * `moduleStyles`, montado a partir do descritor aprovado. Instalado num host
 * que não suporte o descritor, o módulo renderiza sem estilo, não sem
 * funcionar.
 *
 * Contrato de módulo: `{ name, settings, settingsSchema, render(context) }`
 * — mesmo shape de `mod_custom`/`camap-v3-category-cards`.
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

const ROTATING_SEPARATOR = '|';

/**
 * Aceita `rotatingWords` como array já pronto (JSON persistido) OU como
 * texto simples com itens separados por `|` (forma mais fácil de digitar
 * num campo de texto único do painel — mesma convenção do extinto
 * `heroLine3` do template). Nunca lança; entrada ausente/vazia devolve [].
 */
function parseRotatingWords(value) {
  if (Array.isArray(value)) return value.map((item) => String(item ?? '').trim()).filter(Boolean);
  const raw = String(value ?? '').trim();
  if (!raw) return [];
  if (raw.startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
    } catch { /* falls through to the plain-text form below */ }
  }
  return raw.split(ROTATING_SEPARATOR).map((item) => item.trim()).filter(Boolean);
}

export function renderHero(settings = {}) {
  const kicker = String(settings.kicker ?? '').trim();
  const title = String(settings.title ?? '').trim();
  const lead = String(settings.lead ?? '').trim();
  const words = parseRotatingWords(settings.rotatingWords);
  const rotatingMarkup = words.length > 1
    ? `<span class="camap-v3-hero__rotating-wrap"><span class="camap-v3-hero__rotating-word" data-camap-v3-hero-word>${escapeHtml(words[0])}</span></span>`
    : words.length === 1
      ? `<span class="camap-v3-hero__rotating-word">${escapeHtml(words[0])}</span>`
      : '';
  const wordsAttr = words.length > 1 ? ` data-camap-v3-hero-words="${escapeHtml(JSON.stringify(words))}"` : '';

  const actionIcon = String(settings.actionIcon ?? '→').trim();
  const actionIconMarkup = actionIcon ? `<span aria-hidden="true">${escapeHtml(actionIcon)}</span>` : '';
  const actionLabel = String(settings.actionLabel ?? '').trim();
  const action = actionLabel && settings.actionUrl && safeUrl(settings.actionUrl) !== '#'
    ? `<p class="camap-v3-hero__actions"><a class="camap-v3-hero__action" href="${safeUrl(settings.actionUrl)}">${escapeHtml(actionLabel)}${actionIconMarkup}</a></p>`
    : '';

  const safeImage = settings.image ? safeUrl(settings.image) : '';
  const media = safeImage && safeImage !== '#'
    ? `<img class="camap-v3-hero__image" src="${safeImage}" alt="${escapeHtml(settings.imageAlt ?? '')}">`
    : '';

  const copy = `<div class="camap-v3-hero__copy"${wordsAttr}>${kicker ? `<p class="camap-v3-hero__kicker">${escapeHtml(kicker)}</p>` : ''}${title ? `<h2 class="camap-v3-hero__title">${escapeHtml(title)}</h2>` : ''}${rotatingMarkup ? `<p class="camap-v3-hero__rotating">${rotatingMarkup}</p>` : ''}${lead ? `<p class="camap-v3-hero__lead">${escapeHtml(lead)}</p>` : ''}${action}</div>`;

  const mediaMarkup = media ? `<div class="camap-v3-hero__media">${media}</div>` : '';
  return `<section class="camap-v3-hero">${copy}<span class="camap-v3-hero__divider" aria-hidden="true"></span>${mediaMarkup}</section>`;
}

export const heroModule = {
  name: 'mod_banner_hero',
  settings: {
    position: 'hero', kicker: '', title: '', lead: '', rotatingWords: '',
    actionLabel: '', actionUrl: '', actionIcon: '→', image: '', imageAlt: ''
  },
  settingsSchema: {
    kicker: 'string', title: 'string', lead: 'string', rotatingWords: 'string',
    actionLabel: 'string', actionUrl: 'string', actionIcon: 'string', image: 'string', imageAlt: 'string'
  },
  render: ({ settings = {} } = {}) => renderHero(settings)
};

export default heroModule;
