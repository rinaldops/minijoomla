/*
 * Linha de colunas (tmpl default). A linha é estrutura, não conteúdo: nunca
 * desenha título (showTitle moduleTitle são ignorados), e sem `layoutRowCells`
 * (escopos header/footer e qualquer desenho fora do laço principal do site)
 * devolve ''. O HTML das células vem pronto do registro dos módulos e não é
 * sanitizado de novo — é o mesmo HTML que a posição renderizou.
 */
import { layoutRowColumnCount, layoutRowColumns as declaredColumns, layoutRowGap, layoutRowGridStyle } from '../../../libraries/minijoomla/modules/layout-row.js';
import { escapeHtml } from '../../../libraries/minijoomla/security/sanitize.js';

export function renderDefault({ settings = {}, layoutRowCells, layoutRowColumns: columnsFromContext } = {}) {
  if (!layoutRowCells || typeof layoutRowCells !== 'object' || Array.isArray(layoutRowCells)) return '';
  const count = layoutRowColumnCount(settings);
  if (!count) return '';
  const declared = Array.isArray(columnsFromContext) ? columnsFromContext : declaredColumns(settings);
  const cells = declared.slice(0, count).map((name) => name
    ? `<div class="mj-layout-row__cell" data-mj-cell="${escapeHtml(name)}">${layoutRowCells[name] ?? ''}</div>`
    : '<div class="mj-layout-row__cell"></div>').join('');
  return `<div class="mj-layout-row" data-mj-layout-row style="${layoutRowGridStyle(count, layoutRowGap(settings))}">${cells}</div>`;
}
