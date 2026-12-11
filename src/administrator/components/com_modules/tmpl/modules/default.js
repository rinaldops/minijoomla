import { escapeHtml } from '../../../../../libraries/minijoomla/security/sanitize.js';
import { moduleState } from '../../../../../libraries/minijoomla/application/module-assignment.js';
import { assignmentSummary, selectAllCell, selectionCell, stateIcon } from '../../../com_minijoomla/extension-pages.js';
import { renderColumnFilter } from '../../../com_minijoomla/render-list.js';

const esc = (value) => escapeHtml(String(value ?? ''));
const STATE_LABELS = { published: 'Publicado', unpublished: 'Despublicado', trashed: 'Na lixeira' };
const COLUMN_LABELS = { state: 'Estado', title: 'Título', type: 'Tipo de módulo', position: 'Posição', pages: 'Páginas', ordering: 'Ordem' };

export function renderModulesTable(rows, { link, types, positions, columnFilters = [], columnFormId = 'admin-list', returnParams = {}, silentColumns = new Set() } = {}) {
  /*
   * O cabeçalho é montado à parte porque os mesmos botões de filtro por
   * coluna precisam aparecer também quando a lista está vazia — sem
   * isso, filtrar por um valor sem resultado deixaria o usuário preso,
   * sem como voltar para "Todos" pela coluna.
   */
  const filterFor = (column) => columnFilters.find((filter) => filter.column === column);
  const header = Object.keys(COLUMN_LABELS).map((column, index) => {
    const filter = filterFor(column);
    return `<th scope="col" class="admin-th${filter ? ' admin-th-filterable' : ''}"><span class="admin-th-label">${esc(COLUMN_LABELS[column])}</span>${filter ? renderColumnFilter(filter, index) : ''}</th>`;
  }).join('');
  const head = `${selectAllCell}${header}<th scope="col" class="admin-th"><span class="admin-th-label">Ação</span></th>`;
  if (!rows.length) return `<div class="admin-table-wrap"><table class="admin-list" data-colfilter-form="${esc(columnFormId)}"><caption class="visually-hidden">Módulos do site</caption><thead><tr>${head}</tr></thead></table></div><p class="admin-empty">Nenhum módulo encontrado.</p>`;
  /*
   * Linha de colunas (0.21.0): a célula Posição mostra o RÓTULO da coluna
   * (`Linha "Botões" — coluna 2 de 3 (cel-mid)`), não só o nome; o módulo
   * numa coluna de linha despublicada ou na lixeira recebe o aviso
   * "Coluna sem linha publicada" (`silentColumns`, mesmo estado em que o
   * site não desenha a coluna).
   */
  const columnLabel = (position) => Array.isArray(positions?.columns)
    ? (positions.columns.find((column) => column.name === position)?.label ?? null)
    : null;
  const tableRows = rows.map((row) => {
    const state = moduleState(row);
    const type = types.get(row.extensionKey);
    const toggle = state === 'trashed'
      ? `<button type="button" class="admin-btn admin-btn-ghost" data-ext-action="restore" data-ext-id="${esc(row.id)}" aria-label="Restaurar ${esc(row.title)}">Restaurar</button>`
      : `<button type="button" class="admin-btn admin-btn-ghost" data-ext-action="${state === 'published' ? 'unpublish' : 'publish'}" data-ext-id="${esc(row.id)}" aria-label="${state === 'published' ? 'Despublicar' : 'Publicar'} ${esc(row.title)}">${stateIcon(state, STATE_LABELS[state])}</button>`;
    const label = columnLabel(row.position);
    const badgeText = label ?? row.position;
    const knownPosition = positions.positions.includes(row.position) || positions.all.includes(row.position) || silentColumns.has(row.position);
    const badge = `<span class="admin-badge${knownPosition ? '' : ' is-muted'}">${esc(badgeText)}</span>`;
    const silentWarning = silentColumns.has(row.position)
      ? '<div class="admin-list-note">Coluna sem linha publicada</div>'
      : (label ? `<div class="admin-list-note">${esc(label)}</div>` : '');
    return `<tr>${selectionCell(row.id, row.title)}<td>${toggle}</td><td><a href="${esc(link(`/moduleInstances/${row.id}`, returnParams))}">${esc(row.title)}</a>${row.note ? `<div class="admin-list-note">Nota: ${esc(row.note)}</div>` : ''}</td><td>${esc(type?.title ?? row.extensionKey)}</td><td>${badge}${silentWarning}</td><td>${esc(assignmentSummary(row))}</td><td>${esc(row.ordering ?? 0)}</td><td class="admin-col-action"><button type="button" class="admin-btn admin-btn-ghost" data-ext-action="duplicate" data-ext-id="${esc(row.id)}" aria-label="Duplicar ${esc(row.title)}">Duplicar</button></td></tr>`;
  }).join('');
  return `<div class="admin-table-wrap"><table class="admin-list" data-colfilter-form="${esc(columnFormId)}"><caption class="visually-hidden">Módulos do site</caption><thead><tr>${head}</tr></thead><tbody>${tableRows}</tbody></table></div>`;
}
