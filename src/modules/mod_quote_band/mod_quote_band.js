/*
 * Extensão `Module` — "Missão" (CAMAP V3).
 *
 * Correção de arquitetura (14/11/2026): a rodada anterior transformou a
 * Missão em parâmetro FIXO do template (`missionLabel`/`missionQuote`),
 * perdendo a flexibilidade real de módulo (posição configurável,
 * habilitar/desabilitar, múltiplas instâncias). Esta extensão corrige
 * isso aplicando o mesmo padrão de `camap-v3-hero`/`camap-v3-category-cards`
 * — módulo instalável de verdade (`type: "Module"`,
 * `defaultPosition: "main-top"`), atribuível a qualquer posição.
 *
 * MISSAO-02 (29/11/2026): o parâmetro `quote` vira campo `editor` — o
 * mesmo TinyMCE dos artigos, no painel — e chega aqui como HTML
 * formatado. A extensão NUNCA exibe o valor cru: consome o sanitizador
 * do host (`context.sanitizeEditorHtml`, que preserva alinhamento,
 * tamanho, fonte, cor, negrito, itálico, sublinhado, entrelinha, recuo
 * e imagens) e, em host antigo sem a função, cai no fallback de texto
 * puro, sem tags, escapado. As quatro margens da faixa (superior,
 * direita, inferior, esquerda) são parâmetros `number` 0–600 que saem
 * como `padding` inline na raiz, e o rótulo ganha alinhamento próprio
 * (`labelAlign`: left/center/right).
 *
 * **Autocontenção deliberada (mesmo padrão do pacote `camap-v3` — ver
 * `../../index.js`):** `escapeHtml` duplicado aqui.
 *
 * Contrato de módulo: `{ name, settings, settingsSchema, render(context) }`.
 */

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

const MARGIN_LIMIT = 600;
const DEFAULT_MARGINS = { marginTop: 72, marginRight: 72, marginBottom: 0, marginLeft: 72 };
const LABEL_ALIGNS = new Set(['left', 'center', 'right']);

/* Margem ausente, vazia ou inválida usa o default da tabela; valor válido
 * vira inteiro limitado a 0–600. */
function marginOf(settings, name) {
  const raw = settings[name];
  if (raw === undefined || raw === null) return DEFAULT_MARGINS[name];
  const trimmed = String(raw).trim();
  if (!trimmed) return DEFAULT_MARGINS[name];
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return DEFAULT_MARGINS[name];
  return Math.min(MARGIN_LIMIT, Math.max(0, Math.round(value)));
}

/* Texto visível: sem tags, sem `&nbsp;` e com espaços colapsados. */
function visibleText(html) {
  return String(html).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
}

export function renderMission(settings = {}, sanitize) {
  const quote = String(settings.quote ?? '').trim();
  if (!quote) return '<p class="module-empty" role="status">Nenhuma citação configurada.</p>';

  /* HTML do editor: SOMENTE pelo sanitizador do host, nunca o valor cru.
   * Fallback (host antigo): texto puro, sem tags, escapado, num <p>. */
  let html;
  if (typeof sanitize === 'function') {
    html = sanitize(quote);
  } else {
    html = `<p>${escapeHtml(visibleText(quote))}</p>`;
  }

  /* Estado vazio: nada de texto visível E nenhuma `<img>` no HTML sanitizado. */
  if (!visibleText(html) && !String(html).includes('<img')) {
    return '<p class="module-empty" role="status">Nenhuma citação configurada.</p>';
  }

  const label = String(settings.label ?? '').trim();
  const align = LABEL_ALIGNS.has(settings.labelAlign) ? settings.labelAlign : 'left';
  const margins = `${marginOf(settings, 'marginTop')}px ${marginOf(settings, 'marginRight')}px ${marginOf(settings, 'marginBottom')}px ${marginOf(settings, 'marginLeft')}px`;
  return `<div class="camap-v3-mission" style="padding:${margins}">${label ? `<span class="camap-v3-mission__eyebrow camap-v3-mission__eyebrow--${align}">${escapeHtml(label)}</span>` : ''}<blockquote class="camap-v3-mission__quote">${html}</blockquote></div>`;
}

export const missionModule = {
  name: 'mod_quote_band',
  settings: { position: 'main-top', label: '', labelAlign: 'left', quote: '', marginTop: 72, marginRight: 72, marginBottom: 0, marginLeft: 72 },
  settingsSchema: { label: 'string', labelAlign: 'string', quote: 'string', marginTop: 'number', marginRight: 'number', marginBottom: 'number', marginLeft: 'number' },
  render: ({ settings = {}, sanitizeEditorHtml } = {}) => renderMission(settings, sanitizeEditorHtml)
};

export default missionModule;
