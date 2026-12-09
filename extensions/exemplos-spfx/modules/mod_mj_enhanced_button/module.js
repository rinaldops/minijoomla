/*
 * mod_mj_enhanced_button — portê do exemplo SPFx `react-enhanced-button`.
 *
 * Botão único configurável: rótulo, link (https:, caminho relativo ou #hash —
 * sempre por `safeUrl`), comportamento do link, alinhamento, raio, dimensões e
 * três campos de CSS LIVRE filtrados por ALLOWLIST antes de virar markup:
 *
 *  - `buttonStyles`/`containerStyles` ⇒ `style` inline (só declarações aprovadas);
 *  - `buttonOnHoverStyles` ⇒ um único `<style>` escopado por id determinístico
 *    da instância (`[data-mj-btn="<hash>"]:hover{...}`), gerado só com
 *    declarações aprovadas. O hash deriva dos parâmetros, então instâncias
 *    idênticas compartilham a regra sem colisão (o original usava `useId()`).
 *
 * Allowlist de propriedades: cores, `background-color`, bordas e raio,
 * `padding*`, `margin*`, `font-*`, `letter-spacing`, `line-height`, `text-*`,
 * `box-shadow`, `opacity`, `transition`, `width`/`height`/`min-*`/`max-*`,
 * `display`, `justify-content`, `align-items`, `gap`, `cursor`.
 * Valor contendo `url(`, `expression(`, `\`, `/*`, `<`, `>`, `@`, `!important`,
 * `javascript:` ou `behavior` descarta a DECLARAÇÃO inteira.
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

/* ---------------- allowlist de CSS livre ---------------- */

const ALLOWED_PROPERTIES = new Set([
  'color', 'background-color', 'background',
  'border', 'border-width', 'border-style', 'border-color',
  'border-top', 'border-right', 'border-bottom', 'border-left',
  'border-radius', 'border-top-left-radius', 'border-top-right-radius',
  'border-bottom-left-radius', 'border-bottom-right-radius',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'font-family', 'font-size', 'font-style', 'font-weight',
  'letter-spacing', 'line-height',
  'text-align', 'text-decoration', 'text-transform',
  'box-shadow', 'opacity', 'transition',
  'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
  'display', 'justify-content', 'align-items', 'gap', 'cursor'
]);

const BAD_VALUE = /url\(|expression\(|\\|\/\*|<|>|@|!important|javascript:|behavior/i;

/* Analisa `propriedade: valor; ...` e devolve só as declarações aprovadas. */
export function filterDeclarations(cssText) {
  const approved = [];
  for (const declaration of String(cssText ?? '').split(';')) {
    const match = /^(-?[a-z][a-z-]*)\s*:\s*(.+)$/i.exec(declaration.trim());
    if (!match) continue;
    const property = match[1].toLowerCase();
    const value = match[2].trim();
    if (!ALLOWED_PROPERTIES.has(property)) continue;
    if (!value || BAD_VALUE.test(value) || BAD_VALUE.test(property)) continue;
    approved.push(`${escapeHtml(property)}: ${escapeHtml(value)}`);
  }
  return approved;
}

export function styleAttribute(declarations) {
  return declarations.length ? ` style="${declarations.join('; ')}"` : '';
}

/* Id determinístico da instância: hash do conteúdo, estável entre renderizações. */
function instanceHash(text) {
  let hash = 0x811c9dc5;
  const input = String(text);
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

/* Comprimento CSS simples (px/%/em/rem/vh/vw sem funções). */
const SAFE_LENGTH = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|%|em|rem|vh|vw)?$/;

function safeMetric(value) {
  const metric = String(value ?? '').trim().toLowerCase();
  if (!metric) return '';
  return SAFE_LENGTH.test(metric) ? metric : '';
}

export function renderEnhancedButton(context = {}) {
  const settings = context.settings ?? {};
  const label = String(settings.label ?? '').trim();
  if (!label) return '';
  const link = String(settings.link ?? '').trim();
  const href = link ? safeUrl(link) : '';
  const linkBehaviour = ['_self', '_blank'].includes(settings.linkBehaviour) ? settings.linkBehaviour : '_blank';
  const alignment = ['flex-start', 'center', 'flex-end'].includes(settings.buttonAlignment) ? settings.buttonAlignment : 'flex-start';
  const borderRadius = ['0', '4px', '9999px', '100%'].includes(String(settings.borderRadius ?? '')) ? String(settings.borderRadius) : '4px';
  const width = safeMetric(settings.width);
  const height = safeMetric(settings.height);

  const containerApproved = filterDeclarations(settings.containerStyles);
  const buttonApproved = filterDeclarations(settings.buttonStyles);
  const hoverApproved = filterDeclarations(settings.buttonOnHoverStyles);

  const containerDeclarations = [`justify-content: ${alignment}`];
  const buttonDeclarations = [`border-radius: ${borderRadius}`];
  if (width) buttonDeclarations.push(`width: ${width}`);
  if (height) buttonDeclarations.push(`height: ${height}`);

  const hash = instanceHash(JSON.stringify([
    alignment, borderRadius, width, height, containerApproved, buttonApproved, hoverApproved, label, href
  ]));
  const hoverStyle = hoverApproved.length
    ? `<style>.mod-mj-enhanced-button[data-mj-btn="${hash}"] .mod-mj-enhanced-button__link:hover{${hoverApproved.join('; ')}}</style>`
    : '';

  return `${hoverStyle}` +
    `<div class="mod-mj-enhanced-button" data-mj-module="mod_mj_enhanced_button" data-mj-btn="${hash}"${styleAttribute(containerDeclarations.concat(containerApproved))}>` +
    `<a class="mod-mj-enhanced-button__link" href="${href || '#'}" target="${escapeHtml(linkBehaviour)}" rel="noopener noreferrer"${styleAttribute(buttonDeclarations.concat(buttonApproved))}>${escapeHtml(label)}</a>` +
    `</div>`;
}

const modMjEnhancedButton = {
  name: 'mod_mj_enhanced_button',
  settings: {
    label: '', link: '', linkBehaviour: '_blank',
    buttonAlignment: 'flex-start', borderRadius: '4px', width: '', height: '',
    containerStyles: '', buttonStyles: '', buttonOnHoverStyles: ''
  },
  settingsSchema: [
    { name: 'label', type: 'string', label: 'Texto do botão' },
    { name: 'link', type: 'string', label: 'Link (URL https:, caminho relativo ou #hash)' },
    { name: 'linkBehaviour', type: 'string', label: 'Comportamento do link' },
    { name: 'buttonAlignment', type: 'string', label: 'Alinhamento do botão' },
    { name: 'borderRadius', type: 'string', label: 'Raio da borda' },
    { name: 'width', type: 'string', label: 'Largura (px, %, em ou rem; vazio usa auto)' },
    { name: 'height', type: 'string', label: 'Altura (px, %, em ou rem; vazio usa auto)' },
    { name: 'containerStyles', type: 'string', label: 'Estilos do container (CSS livre filtrado por allowlist)' },
    { name: 'buttonStyles', type: 'string', label: 'Estilos do botão (CSS livre filtrado por allowlist)' },
    { name: 'buttonOnHoverStyles', type: 'string', label: 'Estilos do botão no hover (CSS livre filtrado por allowlist)' }
  ],
  render: renderEnhancedButton
};

export default modMjEnhancedButton;
