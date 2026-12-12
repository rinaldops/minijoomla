/*
 * Seletores de `type="icon"`/`type="color"` no painel (0.19.0). O ícone é uma
 * grade de prévia com busca por nome/rótulo pt-BR e "Sem ícone"; a cor é
 * `<input type="color">` + texto + "Padrão" (vazio). Componente puro:
 * `iconPickerField`/`colorPickerField` devolvem HTML com `<input>` (hidden ou
 * text) que carrega o valor no submit comum (`name` é o MESMO do campo), e
 * `bindIconPicker`/`bindColorPicker` ligam os controles no `<form>` montado —
 * `readParamInputs`/`readEditableFormValues` continuam lendo pelo `name`.
 */
import { escapeHtml } from '../../../libraries/minijoomla/security/sanitize.js';
import { iconCatalog, isKnownIcon, renderIcon } from '../../../libraries/minijoomla/icons/index.js';
import { isCssColor } from '../../../libraries/minijoomla/application/declared-params.js';

const esc = (value) => escapeHtml(String(value ?? ''));
const CATALOG = iconCatalog();
export function iconPickerField({ pickId, name, label, help = '', value = '' }) {
  if (typeof value !== 'string' || !isKnownIcon(value)) value = '';
  const current = CATALOG.find((icon) => icon.name === value) ?? null;
  const currentPreview = current ? renderIcon(current.name, { size: 20 }) : '';
  const grid = CATALOG.map((icon) => `<button type="button" class="admin-icon-option${icon.name === value ? ' is-selected' : ''}" data-icon-option="${esc(icon.name)}" aria-pressed="${icon.name === value ? 'true' : 'false'}" title="${esc(icon.label)}">${renderIcon(icon.name, { size: 20 })}<span class="admin-icon-option-name">${esc(icon.name)}</span></button>`).join('');
  return `<div class="admin-field admin-icon-field" data-icon-picker="${esc(name)}" data-icon-hidden-input="${esc(name)}">
  <label for="${esc(pickId)}-search">${esc(label)}</label>
  <p class="admin-icon-current${current ? '' : ' is-empty'}" data-icon-current>${currentPreview}<span data-icon-current-name>${esc(current ? current.name : 'Sem ícone')}</span></p>
  <div class="admin-icon-controls">
    <input type="search" id="${esc(pickId)}-search" data-icon-search placeholder="Buscar por nome ou rótulo" aria-label="${esc(label)}: buscar ícone">
    <button type="button" class="admin-btn admin-btn-ghost" data-icon-clear${value ? '' : ' disabled aria-disabled="true"'}>Sem ícone</button>
  </div>
  <input type="hidden" name="${esc(name)}" value="${esc(value)}">
  <div class="admin-icon-grid" role="listbox" aria-label="${esc(label)}"${help ? ` aria-describedby="${esc(pickId)}-help"` : ''} data-icon-grid hidden>${grid}</div>
  ${help ? `<p class="admin-help" id="${esc(pickId)}-help">${esc(help)}</p>` : ''}
</div>`;
}

/*
 * Expande/recolhe, filtra pela busca (nome + rótulo + keywords, sem
 * acento/caixa) e sincroniza o input escondido com a escolha. Acessível
 * por teclado: os botões da grade são `<button>` nativos (Tab/Enter/Espaço)
 * e o estado tem `aria-pressed`; a busca em `<input type="search">`
 * atualiza a lista a cada tecla.
 */
export function bindIconPicker(scope, name) {
  const picker = scope?.querySelector?.(`[data-icon-picker="${name}"]`);
  if (!picker || picker.dataset.iconBound === 'true') return;
  const input = picker.querySelector?.('[name]');
  const grid = picker.querySelector?.('[data-icon-grid]');
  const search = picker.querySelector?.('[data-icon-search]');
  const clear = picker.querySelector?.('[data-icon-clear]');
  const currentName = picker.querySelector?.('[data-icon-current-name]');
  const currentWrap = picker.querySelector?.('[data-icon-current]');
  const offline = (icon) => `${icon.name} ${icon.label} ${icon.keywords}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const setVisible = () => {
    if (!grid) return;
    const term = String(search?.value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (const option of grid.querySelectorAll?.('[data-icon-option]') ?? []) {
      const icon = CATALOG.find((entry) => entry.name === option.dataset.iconOption);
      option.hidden = Boolean(term) && !(icon && offline(icon).includes(term));
    }
  };
  const select = (option) => {
    const iconName = option?.dataset?.iconOption;
    if (!iconName) return;
    if (input) input.value = iconName;
    for (const other of grid?.querySelectorAll?.('[data-icon-option].is-selected') ?? []) {
      other.classList.remove('is-selected');
      other.setAttribute('aria-pressed', 'false');
    }
    option.classList.add('is-selected');
    option.setAttribute('aria-pressed', 'true');
    if (currentName) currentName.textContent = iconName;
    if (currentWrap) {
      currentWrap.classList.remove('is-empty');
      const preview = renderIcon(iconName, { size: 20 });
      currentWrap.innerHTML = `${preview}<span data-icon-current-name>${escapeHtml(iconName)}</span>`;
    }
    if (clear) { clear.disabled = false; clear.setAttribute('aria-disabled', 'false'); }
  };
  const clearValue = () => {
    if (input) input.value = '';
    for (const other of grid?.querySelectorAll?.('[data-icon-option].is-selected') ?? []) {
      other.classList.remove('is-selected');
      other.setAttribute('aria-pressed', 'false');
    }
    if (currentWrap) {
      currentWrap.innerHTML = '<span data-icon-current-name>Sem ícone</span>';
      currentWrap.classList.add('is-empty');
    }
    if (clear) { clear.disabled = true; clear.setAttribute('aria-disabled', 'true'); }
  };
  search?.addEventListener?.('input', () => { if (grid && grid.hidden) grid.hidden = false; setVisible(); });
  for (const option of grid?.querySelectorAll?.('[data-icon-option]') ?? []) option.addEventListener?.('click', () => select(option));
  clear?.addEventListener?.('click', () => clearValue());
  picker.dataset.iconBound = 'true';
}


/*
 * `type="color"` (0.19.0): seletor de cor REAL no painel. `<input type="color">`
 * nativo + campo de texto espelhado (para digitar/colar a cor) + botão
 * "Padrão" que limpa = vazio, que o host continua tratando como "usar o padrão
 * do módulo" (docs/EXTENSOES.md). O input de texto é o que carrega o `name` no
 * submit; o swatch só espelha/ajuda a escolher.
 */
export function colorPickerField({ pickId, name, label, help = '', value = '' }) {
  const safe = typeof value === 'string' && isCssColor(value) ? value : '';
  const swatchValue = /^#[0-9a-fA-F]{6}$/.test(safe) ? safe : '';
  return `<div class="admin-field admin-color-field" data-color-picker="${esc(name)}">
  <label for="${esc(pickId)}-text">${esc(label)}</label>
  <div class="admin-color-controls">
    <input type="color" id="${esc(pickId)}-swatch" data-color-swatch value="${esc(swatchValue || '#000000')}" aria-label="${esc(label)}: escolher cor">
    <input type="text" id="${esc(pickId)}-text" name="${esc(name)}" value="${esc(safe)}" placeholder="#rrggbb" maxlength="32"${help ? ` aria-describedby="${esc(pickId)}-help"` : ''}>
    <button type="button" class="admin-btn admin-btn-ghost" data-color-clear${safe ? '' : ' disabled aria-disabled="true"'}>Padrão</button>
  </div>
  ${help ? `<p class="admin-help" id="${esc(pickId)}-help">${esc(help)}</p>` : ''}
</div>`;
}

/* Sincroniza swatch <-> texto e "Padrão" (vazio). O texto segue sendo a
 * fonte do valor no submit; o swatch espelha apenas cores de 6 dígitos
 * (formato do `<input type="color">`); o host valida no save. */
export function bindColorPicker(scope, name) {
  const picker = scope?.querySelector?.(`[data-color-picker="${name}"]`);
  if (!picker || picker.dataset.colorBound === 'true') return;
  const text = picker.querySelector?.('[type="text"]');
  const swatch = picker.querySelector?.('[type="color"]');
  const clear = picker.querySelector?.('[data-color-clear]');
  const sync = () => {
    const value = String(text?.value ?? '').trim();
    const valid = isCssColor(value);
    if (swatch) swatch.value = valid && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : '#000000';
    if (clear) {
      clear.disabled = !valid;
      clear.setAttribute('aria-disabled', valid ? 'false' : 'true');
    }
  };
  swatch?.addEventListener?.('input', () => { if (text) text.value = swatch.value; sync(); });
  text?.addEventListener?.('input', sync);
  clear?.addEventListener?.('click', () => { if (text) text.value = ''; sync(); });
  picker.dataset.colorBound = 'true';
}
