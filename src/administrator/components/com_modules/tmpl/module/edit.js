/*
 * Formulário de instância de módulo (com_modules do Joomla: abas Módulo,
 * Parâmetros, Atribuição de menu e Avançado). View pura: recebe os dados já
 * carregados e normalizados pelo coordenador e devolve só HTML — leitura do
 * formulário, conversão de datas, ETag e gravação continuam em
 * com_minijoomla/extension-pages.js.
 */
import { escapeHtml } from '../../../../../libraries/minijoomla/security/sanitize.js';
import { MODULE_ADVANCED_PARAMS } from '../../../../../libraries/minijoomla/application/module-catalog.js';
import { MODULE_ASSIGNMENTS, ASSIGNMENT_ROUTES } from '../../../../../libraries/minijoomla/application/module-assignment.js';
import {
  options, paramFields, tabs, formActions, assignmentSummary,
  STATE_LABELS, ASSIGNMENT_LABELS, ROUTE_LABELS, LEGACY_ASSIGNMENT_REASONS
} from '../../../com_minijoomla/extension-pages.js';

const esc = (value) => escapeHtml(String(value ?? ''));

/*
 * R-01 aditivo (PLANO-R-01 "Aditivo — armazenamento seguro do layout de
 * módulo", aprovado em 11/12/2026): linha **Layout** da aba Módulo. O estado
 * vem pronto de `moduleLayoutFieldState` (extension-pages.js):
 *
 *  - Capacidade FAIL-CLOSED ESTRILO (`canWrite` false sem a prova explícita
 *    `layoutColumnConfirmed` — readback de nome/tipo/não obrigatoriedade da
 *    coluna ModuleLayout feito pela composição): seletor DESABILITADO com
 *    aviso fixo; o submit NÃO envia o campo e todas as demais alterações
 *    salvam normalmente, com ou sem a coluna (presença da propriedade na
 *    linha NÃO é prova de tipo/Required).
 *  - Com a prova: seletor habilitado com "Padrão do template", as
 *    alternativas do catálogo do template ativo para `module:<chave>` e a
 *    escolha órfã ATUAL da COLUNA como opção VISÍVEL "(atual — fora do
 *    catálogo)" (troca de template/catálogo removido nunca descarta o
 *    valor); escolher o padrão limpa ('' grava explicitamente). Rótulos do
 *    catálogo são ESCAPADOS (nunca HTML do pacote).
 *  - `settings.moduleLayout` (parâmetro próprio, declarado ou legado): o
 *    seletor NÃO lê, NÃO exibe e NÃO altera esse valor — ele permanece em
 *    Configurações byte a byte, entregue à extensão, sem qualquer nota ou
 *    interpretação aqui (auditoria R-01).
 */
function moduleLayoutField(layoutState) {
  if (!layoutState) return '';
  const catalogOptions = [['', 'Padrão do template'], ...layoutState.entries.map((entry) => [entry.name, entry.label])];
  if (layoutState.orphan) catalogOptions.push([layoutState.currentValue, `${layoutState.currentValue} (atual — fora do catálogo)`]);
  if (!layoutState.canWrite) {
    return `<div class="admin-field" data-ext-module-layout><label>Layout</label><select id="admin-module-layout" disabled data-ext-module-layout-select>${options(catalogOptions, '')}</select><p class="admin-help" role="note" data-ext-module-layout-note>A escolha por instância requer a coluna ModuleLayout confirmada neste site (nome, tipo e não obrigatoriedade verificados); nada é gravado ao salvar e as demais alterações permanecem normais.</p></div>`;
  }
  return `<div class="admin-field" data-ext-module-layout><label for="admin-module-layout">Layout</label><select id="admin-module-layout" name="moduleLayout" data-ext-module-layout-select>${options(catalogOptions, layoutState.currentValue)}</select></div>`;
}

export function renderModuleForm({ isNew, typeKey, type, catalog, values, positions, menu, categories, settings, paramValues, state, tokens, initialDates, legacyScope, legacyPlan, layoutState = null, link }) {
  const typeOptions = [['', '— selecione —'], ...catalog.map((entry) => [entry.key, entry.builtin ? `${entry.key} (nativo)` : `${entry.title} (${entry.key})${entry.enabled === false ? ' — desabilitado' : ''}`])];
  const typeField = isNew
    ? `<div class="admin-field"><label for="admin-module-type">Tipo de módulo *</label><select id="admin-module-type" name="extensionKey" required data-ext-type-select>${typeOptions.map(([value, label]) => `<option value="${esc(value)}"${value === typeKey && value ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></div>`
    : `<div class="admin-field"><span class="admin-field-label">Tipo de módulo</span><p><strong>${esc(type?.title ?? typeKey)}</strong> <code>${esc(typeKey)}</code></p></div>`;
  const templatePositions = positions.positions.map((position) => [position, position]);
  /*
   * Linha de colunas (0.21.0): as colunas das linhas entram em grupo
   * próprio, com o rótulo da linha — só para módulos comuns; ao editar
   * uma Linha de colunas o grupo some, porque linha não pode ficar
   * dentro de coluna (recursão recusada pelo serviço). Como o nome da
   * coluna também consta em `positions.all` (filtro e lote usam a mesma
   * lista), ele é removido de "Outras posições" para não aparecer duas
   * vezes no seletor.
   */
  const columns = Array.isArray(positions.columns) ? positions.columns : [];
  const editingLayoutRow = typeKey === 'mod_layout_row' || values.extensionKey === 'mod_layout_row';
  const columnNames = new Set(columns.map((column) => column.name));
  const otherPositions = positions.all
    .filter((position) => !positions.positions.includes(position) && !columnNames.has(position))
    .map((position) => [position, position]);
  const columnsGroup = editingLayoutRow ? '' : columns.length
    ? `<optgroup label="Linhas de colunas">${options(columns.map((column) => [column.name, column.label ?? column.name]), values.position)}</optgroup>`
    : '';
  // Posição atual fora do catálogo (coluna de linha na lixeira incluída)
  // continua visível em "Outras posições" para não perder a seleção.
  if (!isNew && typeof values.position === 'string' && values.position && !columnNames.has(values.position)) {
    const known = [...positions.all, ...columns.map((column) => column.name)];
    if (!known.includes(values.position)) otherPositions.push([values.position, `${values.position} (atual — fora do catálogo)`]);
  }
  const positionSelect = `<div class="admin-field"><label for="admin-module-position">Posição</label><select id="admin-module-position" name="position" required><optgroup label="Template ativo (${esc(positions.template)})">${options(templatePositions, values.position)}</optgroup>${otherPositions.length ? `<optgroup label="Outras posições">${options(otherPositions, values.position)}</optgroup>` : ''}${columnsGroup}</select></div>`;
  // R-01: a linha Layout da instância aparece DEPOIS do tipo (a escolha é por
  // tipo) e só para tipos de módulo comuns — a Linha de colunas é alvo
  // recusado no contrato (module:layout-row, §2.2) e não ganha seletor.
  const layoutRow = (!editingLayoutRow && typeKey) ? moduleLayoutField(layoutState) : '';
  const moduleTab = `${typeField}${layoutRow}<div class="admin-field"><label for="admin-module-title">Título *</label><input type="text" id="admin-module-title" name="title" required value="${esc(values.title)}"></div>
<div class="admin-field admin-field-checkbox"><input type="checkbox" id="admin-module-showTitle" name="showTitle"${values.showTitle !== false ? ' checked' : ''}><label for="admin-module-showTitle">Mostrar título</label></div>
${positionSelect}<div class="admin-field"><label for="admin-module-ordering">Ordem</label><input type="number" id="admin-module-ordering" name="ordering" step="1" value="${esc(values.ordering ?? 0)}"></div>
<div class="admin-field"><label for="admin-module-state">Estado</label><select id="admin-module-state" name="state">${options(Object.entries(STATE_LABELS), state)}</select></div>
<div class="admin-field"><label for="admin-module-publishUp">Início da publicação</label><input type="datetime-local" id="admin-module-publishUp" name="publishUp" value="${esc(initialDates.publishUp)}"></div>
<div class="admin-field"><label for="admin-module-publishDown">Fim da publicação</label><input type="datetime-local" id="admin-module-publishDown" name="publishDown" value="${esc(initialDates.publishDown)}"></div>
<div class="admin-field"><label for="admin-module-note">Nota</label><input type="text" id="admin-module-note" name="note" maxlength="255" value="${esc(values.note)}"></div>`;
  const typeDefinitions = type?.params ?? [];
  const check = (token, label) => `<li><input type="checkbox" id="admin-assign-${esc(token.replace(/[^a-zA-Z0-9_-]/g, '-'))}" name="assignmentToken" value="${esc(token)}"${tokens.has(token) ? ' checked' : ''}><label for="admin-assign-${esc(token.replace(/[^a-zA-Z0-9_-]/g, '-'))}">${esc(label)}</label></li>`;
  const legacy = legacyScope ? `<p class="admin-help">Escopo legado atual: ${esc(assignmentSummary(values))}. Mantido até escolher uma nova atribuição.</p>${legacyPlan.convertible
    ? `<div class="admin-field"><p class="admin-help">Prévia equivalente: ${esc(ASSIGNMENT_LABELS[legacyPlan.assignment])}${legacyPlan.assignmentTokens.length ? ` — ${esc(legacyPlan.assignmentTokens.map((token) => ROUTE_LABELS[token.slice(6)] ?? token).join(', '))}` : ''}. Aplicar só preenche o formulário; nada é gravado antes de Salvar e fechar.</p><div><button type="button" class="admin-btn admin-btn-ghost" data-ext-legacy-apply aria-describedby="admin-legacy-assignment-status">Aplicar conversão equivalente</button> <button type="button" class="admin-btn admin-btn-ghost" data-ext-legacy-restore>Restaurar atribuição legada</button></div></div>`
    : `<p class="admin-help" role="note">${esc(LEGACY_ASSIGNMENT_REASONS[legacyPlan.reason] ?? 'Nenhuma conversão automática segura disponível.')}</p>`}<p id="admin-legacy-assignment-status" role="status" aria-live="polite" data-ext-legacy-status></p>` : '';
  const listedTokens = new Set([...menu.map((item) => `menu:${item.id}`), ...categories.filter((category) => category.alias).map((category) => `category:${category.alias}`), ...ASSIGNMENT_ROUTES.map((route) => `route:${route}`)]);
  const unlistedTokens = [...tokens].filter((token) => !listedTokens.has(token));
  const assignmentTab = `${legacy}<div class="admin-field"><label for="admin-module-assignment">Atribuição do módulo</label><select id="admin-module-assignment" name="assignment">${options([...(legacyScope ? [['', 'Manter escopo legado']] : []), ...MODULE_ASSIGNMENTS.map((key) => [key, ASSIGNMENT_LABELS[key]])], values.assignment || (legacyScope ? '' : 'all'))}</select></div>
<fieldset class="admin-assignment"><legend>Itens de menu</legend><ul>${(Array.isArray(menu) ? menu : []).map((item) => check(`menu:${item.id}`, `${item.title} (${item.path ?? ''})`)).join('') || '<li>Nenhum item de menu.</li>'}</ul></fieldset>
<fieldset class="admin-assignment"><legend>Tipos de página</legend><ul>${ASSIGNMENT_ROUTES.map((route) => check(`route:${route}`, ROUTE_LABELS[route])).join('')}</ul></fieldset>
<fieldset class="admin-assignment"><legend>Categorias</legend><ul>${(Array.isArray(categories) ? categories : []).filter((category) => category.alias).map((category) => check(`category:${category.alias}`, category.title)).join('') || '<li>Nenhuma categoria.</li>'}</ul></fieldset>${unlistedTokens.length ? `<fieldset class="admin-assignment"><legend>Atribuições existentes fora do catálogo atual</legend><ul>${unlistedTokens.map((token) => check(token, token)).join('')}</ul></fieldset>` : ''}`;
  // Aba Avançado: campos comuns, depois o grupo "Botões" (0.22.0) com um
  // subtítulo para separar visualmente — mesmos ids/names, a leitura do
  // formulário continua pelo [name="param:…"].
  const advancedCommon = MODULE_ADVANCED_PARAMS.filter((definition) => !definition.name.startsWith('moduleButton'));
  const advancedButtons = MODULE_ADVANCED_PARAMS.filter((definition) => definition.name.startsWith('moduleButton'));
  const advancedTab = `${paramFields('module-advanced', advancedCommon, settings)}<h4 class="admin-help-group">Botões</h4>${paramFields('module-advanced', advancedButtons, settings)}`;
  return `<form class="admin-form" data-ext-form="module">${tabs('module', [['module', 'Módulo', moduleTab + (type ? '' : '<p class="admin-help">Escolha o tipo para ver os parâmetros específicos.</p>')], ['params', 'Parâmetros', type ? paramFields('module', typeDefinitions, paramValues) : '<p class="admin-empty">Escolha o tipo de módulo.</p>'], ['assignment', 'Atribuição de menu', assignmentTab], ['advanced', 'Avançado', advancedTab]])}${formActions(link('/moduleInstances'), isNew ? 'Criar' : 'Salvar e fechar')}</form>`;
}
