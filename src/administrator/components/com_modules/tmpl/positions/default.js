/*
 * Pré-visualização de posições do template (equivalente administrativo do
 * `tp=1` do Joomla): cada posição declarada pelo template com os módulos
 * atribuídos a ela, mais os módulos em posições que o template não exibe.
 * View pura: recebe o catálogo de posições e os módulos já carregados.
 */
import { escapeHtml } from '../../../../../libraries/minijoomla/security/sanitize.js';
import { moduleState } from '../../../../../libraries/minijoomla/application/module-assignment.js';

const esc = (value) => escapeHtml(String(value ?? ''));
const STATE_LABELS = { published: 'Publicado', unpublished: 'Despublicado', trashed: 'Na lixeira' };

export function renderPositionsPreview(positions, modules, { link, layoutRows = [] } = {}) {
  const rows = Array.isArray(modules) ? modules : [];
  const moduleList = (assigned) => assigned.length
    ? `<ul>${assigned.map((row) => `<li><a href="${esc(link(`/moduleInstances/${row.id}`))}">${esc(row.title)}</a> <span class="admin-badge${moduleState(row) === 'published' ? '' : ' is-muted'}">${esc(STATE_LABELS[moduleState(row)])}</span></li>`).join('')}</ul>`
    : '<p>Vazia</p>';
  const boxes = positions.positions.map((position) => {
    const assigned = rows.filter((row) => row.position === position).sort((a, b) => (Number(a.ordering) || 0) - (Number(b.ordering) || 0));
    return `<section class="admin-position-box" aria-label="Posição ${esc(position)}"><h2>${esc(position)}</h2>${moduleList(assigned)}</section>`;
  }).join('');
  const orphan = rows.filter((row) => !positions.positions.includes(row.position));
  const orphanHtml = orphan.length ? `<h2 class="admin-section-title">Módulos em posições que este template não exibe</h2><ul>${orphan.map((row) => `<li><a href="${esc(link(`/moduleInstances/${row.id}`))}">${esc(row.title)}</a> — <code>${esc(row.position)}</code></li>`).join('')}</ul>` : '';
  /*
   * Linha de colunas (0.21.0): seção própria depois das posições do
   * template — cada linha com o título e a posição em que está publicada,
   * e cada coluna com o nome e os módulos dela, na ordem. Os módulos das
   * colunas continuam saindo no laço comum acima (nas caixas de posição e
   * no órfãos); aqui eles ficam agrupados por coluna, como o site desenha.
   */
  const rowSections = (Array.isArray(layoutRows) ? layoutRows : []).map(({ row, columns }) => {
    const columnBoxes = (Array.isArray(columns) ? columns : []).map((name) => {
      const assigned = rows.filter((instance) => instance.position === name).sort((a, b) => (Number(a.ordering) || 0) - (Number(b.ordering) || 0));
      return `<li><h3>${esc(name)}</h3>${moduleList(assigned)}</li>`;
    }).join('');
    return `<li><h3>${esc(row?.title ?? '')}</h3><p>Posição: <code>${esc(row?.position ?? '')}</code></p><ul>${columnBoxes}</ul></li>`;
  }).join('');
  const layoutRowsHtml = rowSections
    ? `<h2 class="admin-section-title" id="admin-layout-rows-title">Linhas de colunas</h2><ul class="admin-position-grid" aria-labelledby="admin-layout-rows-title">${rowSections}</ul>`
    : '';
  return `<div class="admin-position-grid">${boxes}</div>${orphanHtml}${layoutRowsHtml}`;
}
