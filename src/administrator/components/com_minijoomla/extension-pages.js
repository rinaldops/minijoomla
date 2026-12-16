/*
 * Telas administrativas de extensões (equivalentes funcionais de
 * com_modules, com_plugins, estilos do com_templates, com_config por
 * componente e com_installer). Cada rota devolve `{ html, bind }`; o
 * `bind` liga os eventos depois que app.js injeta o HTML. Toda escrita
 * usa o ETag capturado ao renderizar a tela (concorrência otimista).
 */
import { escapeHtml } from '../../../libraries/minijoomla/security/sanitize.js';
import { iconPickerField, colorPickerField, bindIconPicker, bindColorPicker } from './icon-picker.js';
import { parseLocalDate } from '../../../libraries/minijoomla/core/format.js';
import { MODULE_ADVANCED_PARAMS } from '../../../libraries/minijoomla/application/module-catalog.js';
import { BUILTIN_TEMPLATES } from '../../../libraries/minijoomla/application/template-styles.js';
import { MODULE_ASSIGNMENTS, moduleState, normalizeAssignmentTokens, normalizeAssignment } from '../../../libraries/minijoomla/application/module-assignment.js';
import { planLegacyModuleAssignment } from '../../../libraries/minijoomla/application/legacy-module-assignment.js';
import { PLUGIN_GROUPS } from '../../../libraries/minijoomla/application/extension-manifest.js';
import { normalizeParamDefinitions, normalizeParamValues, parseJsonObject } from '../../../libraries/minijoomla/application/declared-params.js';
import { canonicalModuleKey } from '../../../libraries/minijoomla/application/module-keys.js';
import { readHomeShowComponent } from '../../../libraries/minijoomla/application/home-settings.js';
import { layoutRowColumnsFromJson } from '../../../libraries/minijoomla/modules/layout-row.js';
import { ValidationError, ownDataValue } from '../../../libraries/minijoomla/core/contracts.js';
import { layoutTargetOfModuleKey } from '../../../libraries/minijoomla/application/template-layouts.js';
import { renderModulesTable } from '../com_modules/tmpl/modules/default.js';
import { renderPositionsPreview } from '../com_modules/tmpl/positions/default.js';
import { renderModuleTypeCatalog } from '../com_modules/tmpl/select/default.js';
import { renderModuleForm } from '../com_modules/tmpl/module/edit.js';
import { renderPluginsTable } from '../com_plugins/tmpl/plugins/default.js';
import { renderPluginForm } from '../com_plugins/tmpl/plugin/edit.js';
import { renderTemplateStylesTable } from '../com_templates/tmpl/styles/default.js';
import { renderTemplateStyleForm } from '../com_templates/tmpl/style/edit.js';
import { renderComponentOptionsCatalog, renderComponentOptionsForm } from '../com_config/tmpl/components/default.js';
import { KIND_LABELS, renderInstalledExtensionsTable, renderInstallForm } from '../com_installer/tmpl/manage/default.js';
import { renderAdminForm, readAdminFormValues } from './render-form.js';
import { SITE_CONFIG_FIELDS } from './field-schemas.js';
import { plusIcon, saveIcon, closeIcon, checkIcon, banIcon, trashIcon, moduleIcon, pluginIcon, configIcon, desktopIcon } from './icons.js';
import { bindColumnFilters, columnsForDomain, parseMulti } from './column-filter.js';
import { rememberListFilters, recallListFilters } from './list-memory.js';

const PAGE_SIZE = 20;

/*
 * R-01 aditivo (PLANO-R-01 "Aditivo — armazenamento seguro do layout de
 * módulo", aprovado em 11/12/2026): estado do seletor **Layout** da
 * instância de módulo. A escolha vive na COLUNA INDEPENDENTE `ModuleLayout`
 * da linha (row.moduleLayout), NUNCA em `settingsJson` — um parâmetro
 * `moduleLayout` dentro das Configurações é propriedade da extensão,
 * entregue íntegro ao desenho, e NÃO é lido, exibido nem interpretado aqui
 * (auditoria R-01: nem como valor do seletor, nem como nota; preservado
 * sem exibição e sem remoção ao salvar).
 *
 * Capacidade FAIL-CLOSED ESTRILO: a gravação só é permitida com a PROVA
 * EXPLÍCITA de readback compatível — `layoutColumnConfirmed === true`,
 * contrato de composição no qual a montagem confirmou nome interno, tipo
 * texto e não obrigatoriedade da coluna após inspeção/readback (frente
 * schema/provisionamento). A PRESENÇA da propriedade na linha lida NÃO é
 * prova: materializar a chave não garante tipo/Required corretos (uma
 * coluna incorreta aceitaria leitura e falharia na gravação, ou aceitaria
 * gravação incompatível). Sem confirmação explícita: seletor desabilitado
 * com aviso fixo e o submit NÃO envia o campo — as demais alterações
 * salvam normalmente em qualquer composição (com ou sem a coluna).
 *
 * Devolve objeto congelado:
 *   - `canWrite`: Boolean — SOMENTE a confirmação explícita habilita;
 *   - `currentValue`: string — valor atual da COLUNA lida da linha
 *     (row.moduleLayout, apenas para EXIBIÇÃO/órfão; lixo não-string não é
 *     selecionável — gravação estrita exige nome canônico);
 *   - `entries`: alternativas do template ATIVO para `module:<chave>`
 *     (ausência de catálogo é o caso normal: []);
 *   - `orphan`: Boolean — valor atual fora do catálogo: preservado como
 *     opção VISÍVEL "(atual — fora do catálogo)" do valor da COLUNA quando
 *     habilitado, removível escolhendo o padrão (nunca descartado por
 *     troca de template/remoção de catálogo).
 *
 * `activeTemplateKey`: chave do template ativo do site, entregue por quem
 * monta a tela a partir do `templateKey` da MESMA resposta de
 * `templateStyles.list()` — o catálogo em si NÃO carrega a marca `isDefault`
 * (ela pertence aos `styles`/`home` e a linhas de listagem marcadas por
 * tela, app.js). Sem a chave explícita, `isDefault` no catálogo é cortesia
 * de compatibilidade e o primeiro entry é o último recurso.
 */
export function moduleLayoutFieldState({ extensionKey, record = {}, layoutColumnConfirmed = false, templateCatalog = [], activeTemplateKey } = {}) {
  const target = layoutTargetOfModuleKey(extensionKey);
  /*
   * O template ATIVO vem do `templateKey` da MESMA resposta de
   * `templateStyles.list()` (derivado do siteConfig pela composição —
   * `admin-extensions-service.js`). O catálogo NÃO carrega `isDefault`:
   * essa marca pertence aos `styles` (coluna `home`) e aparece apenas em
   * linhas de listagem marcadas por quem monta a tela (app.js) — nunca no
   * catálogo que chega aqui. Confundir as duas fontes fazia o seletor cair
   * sempre no primeiro builtin (`default`, sem layouts), mesmo com o site
   * ativo noutro template com catálogo declarado. Sem `activeTemplateKey`
   * (composição legada/testes diretos), a marca `isDefault` é aceita como
   * cortesia de compatibilidade e o primeiro entry segue como último
   * recurso — leitura tolerante, nunca gravação.
   */
  const activeKeyOf = (catalog) => {
    if (typeof activeTemplateKey === 'string' && activeTemplateKey !== '') return activeTemplateKey;
    const marked = catalog.find((template) => template.isDefault === true);
    return marked?.key ?? catalog[0]?.key;
  };
  const key = activeKeyOf(templateCatalog);
  const active = templateCatalog.find((template) => template?.key === key);
  const entries = (active && Array.isArray(active.layouts) ? active.layouts : [])
    .filter((entry) => entry && entry.target === target)
    .map((entry) => ({ name: entry.name, label: String(entry.label ?? entry.name) }));
  // Valor corrente vem EXCLUSIVAMENTE da coluna da linha (row.moduleLayout).
  // A propriedade é lida como DADO próprio; sem a coluna, sem valor. NUNCA
  // de settings — o parâmetro `moduleLayout` dentro de Configurações é da
  // extensão e não participa do seletor em nenhum caminho.
  const rawColumn = typeof record === 'object' && record !== null ? ownDataValue(record, 'moduleLayout') : undefined;
  const currentValue = typeof rawColumn === 'string' ? rawColumn : '';
  const orphan = currentValue !== '' && !entries.some((entry) => entry.name === currentValue);
  return Object.freeze({
    target,
    canWrite: layoutColumnConfirmed === true,
    currentValue,
    entries: Object.freeze(entries.map((entry) => Object.freeze(entry))),
    orphan,
    hasTemplateCatalog: Boolean(active)
  });
}

/*
 * Casamento de um valor de coluna com o parâmetro da URL. O menu de coluna
 * grava SEMPRE a forma múltipla (`~m:a,b`, ver column-filter.js), enquanto a
 * barra de filtros ainda manda o valor cru. Comparar o parâmetro inteiro
 * como escalar (`row.x === params.x`) só funcionava para a barra: com dois
 * valores escolhidos no menu o parâmetro vira `~m:component,module`, que não
 * é igual a nenhuma linha e a lista saía VAZIA. Dentro de uma coluna os
 * valores são OU, como no AutoFiltro.
 */
function matchesColumn(rawValue, value, { ignoreCase = true } = {}) {
  const selected = parseMulti(rawValue ?? '');
  if (!selected.length) return true;
  if (selected.includes('*')) return true;
  const normalize = (input) => (ignoreCase ? String(input ?? '').toLocaleLowerCase() : String(input ?? ''));
  const wanted = normalize(value);
  return selected.some((option) => (option === '' ? wanted === '' : normalize(option) === wanted));
}

export const STATE_LABELS = { published: 'Publicado', unpublished: 'Despublicado', trashed: 'Na lixeira' };
export const ASSIGNMENT_LABELS = { all: 'Em todas as páginas', none: 'Em nenhuma página', only: 'Apenas nas páginas selecionadas', except: 'Em todas, exceto as selecionadas' };
export const ROUTE_LABELS = { home: 'Página inicial', category: 'Blog de categoria', article: 'Artigo', search: 'Busca', archive: 'Arquivo' };
const BATCH_LABELS = { publish: 'Publicar', unpublish: 'Despublicar', trash: 'Enviar para a lixeira', restore: 'Restaurar da lixeira', delete: 'Excluir definitivamente', move: 'Mover para a posição' };
export const LEGACY_ASSIGNMENT_REASONS = {
  'category-intersection': 'O escopo legado combina rota e categoria. As seleções atuais usam OU, não E; converter ampliaria as páginas visíveis. Mantenha o legado ou configure manualmente uma nova atribuição.',
  'unsupported-kind': 'Tipo de escopo legado desconhecido. Nenhuma conversão automática segura disponível.',
  'unsupported-route': 'Rota legada não representável nas seleções atuais. Nenhuma conversão automática segura disponível.',
  'unsupported-category': 'Categoria legada não representável com segurança. Nenhuma conversão automática segura disponível.'
};

const esc = (value) => escapeHtml(String(value ?? ''));
const status = '<p class="admin-form-status admin-management-status" role="status" aria-live="polite" data-ext-status></p>';

/*
 * O recado de um lote precisa SOBREVIVER ao recarregamento da lista. A ação
 * em lote terminava recarregando a lista sem dizer nada acima da tabela,
 * então o usuário não tinha como saber se ela funcionou: a única pista era
 * o estado das linhas mudar, indistinguível do resultado de um filtro.
 * Como o reload re-renderiza a tela inteira e zera `[data-ext-status]`, a
 * mensagem é guardada aqui e consumida pela renderização seguinte.
 */
let pendingBatchStatus = '';

export const MODULE_INSTANCE_COUNT_DESCRIPTION = 'Conta todas as instâncias salvas, inclusive despublicadas e na lixeira; não indica módulos visíveis no site.';

export function renderModuleInstanceHelp(link) {
  return `<p class="admin-help" role="note" id="admin-module-instance-help">Módulo é um tipo de extensão. O card Módulos do site conta instâncias salvas, não tipos habilitados. ${esc(MODULE_INSTANCE_COUNT_DESCRIPTION)} <a href="${esc(link('/moduleInstances/new'))}">Criar módulo</a> · <a href="${esc(link('/moduleInstances'))}">Configurar posição e páginas</a>.</p>`;
}

export function extensionErrorMessage(error, fallback = 'Não foi possível concluir a operação.') {
  if (error?.code === 'concurrency-conflict') return 'O registro ou a configuração foi alterado por outra pessoa. Recarregue antes de tentar novamente.';
  if (error?.name === 'ValidationError' || error instanceof SyntaxError) return error.message;
  return fallback;
}

export function toLocalDateTimeInput(value) {
  if (!value) return '';
  const date = parseLocalDate(value);
  if (!date) return '';
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function options(list, selected) {
  return list.map(([value, label]) => `<option value="${esc(value)}"${String(value) === String(selected ?? '') ? ' selected' : ''}>${esc(label)}</option>`).join('');
}

export function renderParamField(formId, definition, value) {
  const id = `admin-param-${formId}-${definition.name}`;
  const name = `param:${definition.name}`;
  const label = `<label for="${esc(id)}">${esc(definition.label)}</label>`;
  const hints = [definition.description];
  if (definition.type === 'json') hints.push(`JSON: ${definition.valueType === 'array' ? 'lista (array)' : 'objeto'}. O conteúdo é validado antes de salvar.`);
  if (definition.type === 'url') hints.push('Caminho relativo, rota # ou URL HTTPS.');
  const help = hints.filter(Boolean).join(' ');
  const common = `id="${esc(id)}" name="${esc(name)}" data-ext-param="${esc(definition.type)}"${help ? ` aria-describedby="${esc(id)}-help"` : ''}`;
  const helpHtml = help ? `<p class="admin-help" id="${esc(id)}-help">${esc(help)}</p>` : '';
  const wrap = (control, checkbox = false) => `<div class="admin-field${checkbox ? ' admin-field-checkbox' : ''}">${checkbox ? control + label : label + control}${helpHtml}</div>`;
  const maxLength = Number.isSafeInteger(definition.maxLength) ? ` maxlength="${definition.maxLength}"` : '';
  // 0.19.0: `icon`/`color` têm seletores próprios (grade com busca e swatch
  // + texto + "Padrão"), com o valor no MESMO `name` — `readParamInputs`
  // continua lendo pelo `[name="param:<nome>"]` sem mudanças.
  if (definition.type === 'icon') return iconPickerField({ pickId: id, name, label: definition.label, help, value: value ?? definition.default ?? '' });
  if (definition.type === 'color') return colorPickerField({ pickId: id, name, label: definition.label, help, value: value ?? definition.default ?? '' });
  if (definition.type === 'checkbox') return wrap(`<input type="checkbox" ${common}${value ? ' checked' : ''}>`, true);
  if (definition.type === 'select') return wrap(`<select ${common}>${options((definition.options ?? []).map((option) => [option.value, option.label]), value)}</select>`);
  // `editor` (type="editor" do Joomla): o TinyMCE monta sozinho sobre
  // qualquer `<textarea data-admin-richtext>` (app.js bindRichTextEditors),
  // o mesmo editor dos artigos — com upload de imagem. Sem editor rico
  // configurado, continua sendo um `<textarea>` simples funcional.
  if (definition.type === 'editor') return wrap(`<textarea ${common}${maxLength} data-admin-richtext rows="12">${esc(value)}</textarea>`);
  if (['textarea', 'json'].includes(definition.type)) {
    const text = definition.type === 'json' && value !== undefined ? JSON.stringify(value, null, 2) : value;
    // JSON size is checked on its compact representation by the service;
    // pretty-print whitespace must not prevent editing a valid saved value.
    return wrap(`<textarea ${common}${definition.type === 'json' ? ' spellcheck="false"' : maxLength} rows="${definition.type === 'json' ? 8 : 5}">${esc(text)}</textarea>`);
  }
  // type=url rejects server-relative/hash paths via native constraint validation.
  const type = definition.type === 'number' ? 'number' : 'text';
  const limits = definition.type === 'number' ? `${Number.isFinite(definition.min) ? ` min="${definition.min}"` : ''}${Number.isFinite(definition.max) ? ` max="${definition.max}"` : ''} step="any"` : maxLength;
  return wrap(`<input type="${type}" ${common}${limits}${definition.type === 'url' ? ' inputmode="url"' : ''} value="${esc(value)}">`);
}

export function readParamInputs(form, definitions) {
  const values = {};
  for (const definition of definitions) {
    const input = form.querySelector?.(`[name="param:${definition.name}"]`);
    if (!input) continue;
    if (definition.type === 'checkbox') values[definition.name] = Boolean(input.checked);
    // Keep numeric input as text; coerceParam handles blank/default/null and invalid numbers.
    // Never introduce undefined/NaN into the JSON-safe submitted values.
    else if (definition.type === 'number') values[definition.name] = input.value ?? '';
    else values[definition.name] = input.value ?? '';
  }
  return values;
}

export function paramFields(formId, definitions, values = {}) {
  if (!definitions.length) return '<p class="admin-empty">Esta extensão não declara parâmetros.</p>';
  return definitions.map((definition) => {
    const value = Object.hasOwn(values, definition.name) ? values[definition.name] : undefined;
    return renderParamField(formId, definition, value ?? definition.default);
  }).join('');
}

export function tabs(formId, panels) {
  const buttons = panels.map(([key, label], index) => `<button type="button" role="tab" id="admin-tab-${formId}-${key}-label" aria-controls="admin-tab-${formId}-${key}-panel" aria-selected="${index === 0}" data-admin-tab-button tabindex="${index === 0 ? 0 : -1}">${esc(label)}</button>`).join('');
  const bodies = panels.map(([key, , html], index) => `<div role="tabpanel" id="admin-tab-${formId}-${key}-panel" aria-labelledby="admin-tab-${formId}-${key}-label" data-admin-tab-panel${index === 0 ? '' : ' hidden'}>${html}</div>`).join('');
  return `<div class="admin-tabs" role="tablist">${buttons}</div>${bodies}`;
}

export function formActions(cancelHref, label = 'Salvar e fechar') {
  return `<div class="admin-form-actions"><button type="submit" class="admin-btn admin-btn-success">${saveIcon()}${esc(label)}</button><a class="admin-btn admin-btn-ghost admin-form-cancel" href="${esc(cancelHref)}">${closeIcon()}Cancelar</a></div>`;
}

function paginate(rows, pageParam) {
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, Number.parseInt(pageParam, 10) || 1));
  return { page, pageCount, pageRows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) };
}

export function pagination({ page, pageCount }, href) {
  if (pageCount <= 1) return '';
  const items = Array.from({ length: pageCount }, (_, index) => index + 1).map((number) => number === page ? `<span aria-current="page">${number}</span>` : `<a href="${esc(href(number))}">${number}</a>`);
  return `<nav class="admin-pagination" aria-label="Páginas"><ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul></nav>`;
}

/*
 * Barra de filtros da listagem (Frente C3).
 *
 * Um filtro que JÁ tem coluna filtrável na tabela não se repete aqui: dois
 * controles para o mesmo parâmetro davam dois estados de tela para o mesmo
 * recorte, e podiam discordar entre si. Ele sai da barra e passa a viver só
 * no menu do cabeçalho — a query da URL continua sendo lida normalmente.
 *
 * O que NÃO tem coluna (Tag, Idioma, itens por página em Artigos) não pode
 * virar filtro de coluna, então não pode simplesmente sumir: ele vai para o
 * painel "Mais filtros", atrás de um botão. O painel nasce ABERTO quando um
 * desses filtros está ativo — fechado, o recorte aplicado ficaria invisível
 * e sem pista de como desfazê-lo.
 *
 * `columnKeys` são as chaves canônicas com coluna (ver `columnsForDomain`);
 * sem ele o comportamento antigo é preservado integralmente.
 */
/*
 * Botão "Limpar filtros" (pedido 1, 09/12): remove de UMA VEZ tudo o que
 * recorta a tabela — busca, filtros da barra e filtros de coluna — e apaga
 * a memória da lista. `hasListFilters` decide o estado habilitado olhando
 * a query EFETIVA da listagem (URL + memória já resolvidas), porque os
 * filtros de coluna vivem na URL e não nos campos visíveis da barra.
 * `limit` é controle de paginação (não recorta o conteúdo) e `page`
 * pertence à listagem: nenhum dos dois conta como "filtro ativo".
 */
export function hasListFilters(params = {}) {
  return Object.entries(params ?? {}).some(([key, value]) => key !== 'page' && key !== 'limit' && value !== undefined && value !== null && value !== '');
}

export function clearFiltersButton(hasActive = true) {
  return `<button type="button" class="admin-btn admin-btn-ghost" data-ext-clear-filters${hasActive ? '' : ' disabled aria-disabled="true"'}>Limpar filtros</button>`;
}

export function filterBar(id, fields, label = 'Filtrar', { columnKeys = [] } = {}) {
  const hasColumn = (field) => columnKeys.includes(field.name);
  const control = (field) => field.type === 'search'
    ? `<label for="${id}-${field.name}">${esc(field.label)}</label><input type="search" id="${id}-${field.name}" name="${field.name}" value="${esc(field.value)}">`
    : `<label for="${id}-${field.name}" class="visually-hidden">${esc(field.label)}</label><select id="${id}-${field.name}" name="${field.name}">${options(field.options, field.value)}</select>`;
  /*
   * A busca textual nunca vai para o painel: ela é a porta de entrada da
   * barra e continuaria visível mesmo sem coluna correspondente.
   */
  const main = fields.filter((field) => field.type === 'search' || !hasColumn(field));
    const extra = fields.filter((field) => field.type !== 'search' && !hasColumn(field));
  const active = extra.some((field) => String(field.value ?? '') !== '');
  const more = extra.length
    ? `<button type="button" class="admin-morefilters-toggle" data-morefilters-toggle aria-expanded="${active ? 'true' : 'false'}" aria-controls="${id}-morefilters">Mais filtros</button>`
      + `<div class="admin-morefilters" id="${id}-morefilters" data-morefilters${active ? '' : ' hidden'}>${extra.map(control).join('')}</div>`
    : '';
  return `<form class="admin-searchbar" role="search" data-ext-filter="${id}">${main.map(control).join('')}<button type="submit" class="admin-btn admin-btn-primary">${esc(label)}</button></form>${more}`;
}

export function stateIcon(state, label) {
  return `<span class="admin-state-icon${state === 'published' ? ' is-active' : ''}${state === 'trashed' ? ' is-trashed' : ''}" role="img" aria-label="${esc(label)}">${state === 'published' ? checkIcon() : state === 'trashed' ? trashIcon() : banIcon()}</span>`;
}

export function selectionCell(id, title) {
  return `<td class="admin-col-check"><input type="checkbox" data-ext-select value="${esc(id)}" aria-label="Selecionar ${esc(title)}"></td>`;
}

export const selectAllCell = '<th scope="col" class="admin-col-check"><input type="checkbox" data-ext-select-all aria-label="Selecionar todos os itens visíveis"></th>';

export function assignmentSummary(row = {}) {
  const tokens = normalizeAssignmentTokens(row.assignmentJson);
  if (row.assignment && MODULE_ASSIGNMENTS.includes(row.assignment)) {
    return ['only', 'except'].includes(row.assignment) ? `${ASSIGNMENT_LABELS[row.assignment]} (${tokens.length})` : ASSIGNMENT_LABELS[row.assignment];
  }
  if (row.scopeKind === 'Route') return `Rota: ${ROUTE_LABELS[row.scopeRoute] ?? row.scopeRoute}${row.scopeCategoryAlias ? ` (${row.scopeCategoryAlias})` : ''}`;
  return ASSIGNMENT_LABELS.all;
}

export function createExtensionPages({ adminService, documentRef, router, shell, isCurrent = () => true, syncEditors }) {
  const link = (path, params) => router.link(path, params);
  /*
   * Volta com o recorte EFETIVO da listagem (pedido 1, 09/12). A tela de
   * edição herda a query da URL com que foi aberta — mas os PONTOS DE
   * ENTRADA do formulário nem sempre a carregam: em 0.18.1 os links de
   * edição da tabela, o "Novo" da barra e o Duplicar iam LIMPOS, então
   * `listParams(location)` vinha vazio e `navigate(link('/moduleInstances', {}))`
   * regravava a URL limpa — o que APAGA a memória em `effectiveListParams`
   * (URL explícita sem parâmetros vence a memória). O fallback para
   * `recallListFilters` restabelece o contrato de Artigos: voltar SEMPRE
   * reencontra o recorte, tenha ele chegado pela URL ou pela memória.
   */
  const effectiveBackParams = (path, location) => {
    const fromUrl = listParams(location);
    const meaningful = Object.fromEntries(Object.entries(fromUrl).filter(([, value]) => value !== undefined && value !== null && value !== ''));
    return Object.keys(meaningful).length ? fromUrl : { ...fromUrl, ...recallListFilters(path) };
  };
  const backTo = (path, location) => link(path, effectiveBackParams(path, location));
  /*
   * `link` para os formulários de edição: as telas de edição usam o mesmo
   * `link` para fatos DIFERENTES — o "Cancelar" do rodapé (que deve voltar com
   * o recorte) e links internos do formulário (que apontam para a própria
   * edição e não devem carregar filtro de listagem). Somente o primeiro
   * recebe a query; os demais continuam limpos. O recorte também resolve
   * pela MEMÓRIA quando a URL chegou limpa (`effectiveBackParams`), cobrindo
   * o "Novo" da barra e o Duplicar, que até 0.18.1 abriam a edição SEM query.
   */
  const listLinkFor = (location, listPath) => (path, params) => (path === listPath ? link(path, { ...effectiveBackParams(listPath, location), ...params }) : link(path, params));
  const home = () => ({ label: 'Painel de controle', href: link('/') });
  const page = (activeKey, pageTitle, crumbs, bodyHtml, toolbarActionsHtml = '') => shell({ activeKey, pageTitle, breadcrumbItems: [home(), ...crumbs], bodyHtml, toolbarActionsHtml, link });
  const body = () => documentRef.body;
  const report = (message) => { if (!isCurrent()) return; const element = body().querySelector?.('[data-ext-status]'); if (element) element.textContent = message; };
  // 0.19.0: liga os seletores de `type="icon"`/`type="color"` renderizados
  // em QUALQUER formulário de parâmetros (módulo, plugin, estilo, opções de
  // componente) — todos usam renderParamField, então um único ponto de bind.
  function bindParamPickers(scope, definitions) {
    for (const definition of definitions ?? []) {
      if (definition.type === 'icon') bindIconPicker(scope, `param:${definition.name}`);
      if (definition.type === 'color') bindColorPicker(scope, `param:${definition.name}`);
    }
  }

  /*
   * Repõe no `[data-ext-status]` o recado do último lote, agora que a tela
   * foi re-renderizada. É consumido uma única vez: a mensagem pertence à
   * ação que a produziu, não a toda navegação seguinte.
   */
  function flushBatchStatus() {
    if (!pendingBatchStatus) return;
    const message = pendingBatchStatus;
    pendingBatchStatus = '';
    if (isCurrent()) report(message);
  }
  const navigate = (...args) => isCurrent() ? router.navigate(...args) : undefined;
  const reload = (location) => navigate(link(location.path, location.params));

  function bindSubmit(form, save) {
    let saving = false;
    form?.addEventListener?.('submit', async (event) => {
      event?.preventDefault?.();
      if (saving || !isCurrent()) return;
      saving = true;
      try {
        // O TinyMCE só replica o conteúdo no `<textarea>` no `sync()`.
        // Sincronizar TODO editor ativo ANTES de ler os campos do
        // formulário elimina a corrida de gravação (ver app.js, mesma
        // correção do formulário de artigos): sem isso, a última digitação
        // e imagens enviadas podiam não estar no textarea ainda.
        await syncEditors?.();
        await save();
      } finally { saving = false; }
    });
  }

  function bindFilter(location, names) {
    const form = body().querySelector?.('[data-ext-filter]');
    form?.addEventListener?.('submit', async (event) => {
      event?.preventDefault?.();
      if (!isCurrent()) return;
      const params = Object.fromEntries(names.map((name) => [name, form.querySelector?.(`[name="${name}"]`)?.value]).filter(([, value]) => value));
      // Trocar um filtro não pode jogar fora a ordenação escolhida nem os
            // filtros de coluna, que o usuário montou pelo menu do cabeçalho e não
            // têm campo correspondente na barra. O menu grava a chave CANÔNICA
            // (`state`, `template`…) e URLs antigas ainda trazem o alias `col_*`;
            // filtrar por prefixo `col_` sozinho descartava a forma canônica.
            for (const [key, value] of Object.entries(location.params ?? {})) {
              if (names.includes(key) || key === 'page' || value === undefined || value === null || value === '') continue;
              params[key] = value;
            }
      await navigate(link(location.path, params));
    });
  }

  /*
   * "Limpar filtros" (pedido 1): volta à lista SEM nenhum recorte e apaga a
   * memória daquela lista. A navegação limpa JÁ apaga a memória por si
   * (`effectiveListParams`: URL explícita sem parâmetros vence a memória),
   * mas apagar aqui também torna o contrato independente do caminho de
   * navegação — a próxima visita pela sidebar encontra a lista limpa.
   */
  function bindClearFilters(location) {
    const button = body().querySelector?.('[data-ext-clear-filters]');
    button?.addEventListener?.('click', () => {
      if (!isCurrent() || button.disabled) return;
      rememberListFilters(location.path, {});
      navigate(link(location.path));
    });
  }

  function selectedIds() {
    return Array.from(body().querySelectorAll?.('[data-ext-select]') ?? []).filter((input) => input.checked).map((input) => input.value);
  }

  /*
   * Valores distintos de uma coluna, na ordem em que aparecem na tela.
   * Alimenta os menus de filtro das colunas cujas opções não vêm de um
   * catálogo fixo (título, elemento).
   */
  /*
   * Os menus de filtro por coluna (`[data-colfilter]`) navegam para
   * `col_<nome>=valor` — o prefixo mantém o filtro de coluna separado do
   * filtro equivalente da barra (`state`, `position`, `type`…), que pode
   * conviver na mesma URL. As listagens de extensões, porém, sempre leram
   * os nomes sem prefixo; sem esta sobreposição o menu abria, navegava e
      * não filtrava nada.
      *
      * A chave CANÔNICA vence o alias `col_*`, e não o contrário: é a mesma
      * precedência de `canonicalizeParams` (column-filter.js) e a única
      * coerente com os links novos, que já emitem a chave canônica. Invertê-la
      * fazia um `col_*` legado remanescente na URL sobrescrever silenciosamente
      * o filtro que o menu acabou de gravar.
   */
  function listParams(location) {
    const raw = location.params ?? {};
    const params = { ...raw };
    for (const [key, value] of Object.entries(raw)) {
         if (!key.startsWith('col_') || value === undefined || value === '') continue;
         const canonical = key.slice(4);
         if (!Object.hasOwn(params, canonical)) params[canonical] = value;
    }
    return params;
  }

  /*
     * Valores distintos de uma coluna na forma que `renderColumnFilterPanel`
     * consome: objetos `{ value, label, count }`. Pares `[valor, rótulo]` são
     * o formato da barra de filtros, não do painel: entregá-los aqui faria o
     * painel renderizar uma linha por valor com `value`/`label` indefinidos.
       *
       * Regra do AutoFiltro: as opções da coluna X são os valores distintos de
       * X nas linhas que passam por TODOS os filtros ativos, EXCETO o da própria
       * coluna X — inclusive a busca `q` e os filtros da barra. `base` já chega
       * filtrada por tudo que é alheio à coluna; `own` remove só o valor da
       * própria coluna da lista de parâmetros antes de reaplicar o predicado.
     */
      function uniqueValues(rows, pick, options = {}) {
      const { base = rows, predicate = null, params = {}, key = '', aliases = [] } = options;
      const scope = Object.keys(params).length
        ? (() => {
          const copy = { ...params };
          delete copy[key];
          for (const alias of aliases) delete copy[alias];
          return copy;
        })()
        : null;
      const source = predicate && scope ? base.filter((row) => predicate(row, scope)) : base;
    const seen = new Map();
      for (const row of Array.isArray(source) ? source : []) {
      const value = String(pick(row) ?? '').trim();
        if (!value) continue;
        const current = seen.get(value);
        if (current) current.count += 1;
        else seen.set(value, { value, label: value, count: 1 });
    }
      return [...seen.values()];
  }

  /*
   * Monta os menus de filtro por coluna a partir do catálogo canônico
   * (`column-filter.js`), que é a única definição de colunas, rótulos e
   * aliases. As opções saem do conjunto COMPLETO de registros (não só da
   * página corrente), senão um valor que só aparece na página 3 sumiria
   * do menu. `value` é lido com `parseMulti`, aceitando tanto o valor
   * literal quanto a lista multi-valor `~m:a,b`.
   */
  function columnFiltersFor(domain, rows, params = {}, match = null) {
      /*
       * Leitores de valor por domínio. A coluna `state` de módulos não existe
       * no registro: o estado é DERIVADO de `enabled`/`trashed` por
       * `moduleState` (a tabela desenha o ícone por ele). Ler `row.state`
       * devolvia indefinido para toda linha, e o painel do filtro abria com a
       * lista de valores VAZIA — só "(Selecionar tudo)" — sem Publicado nem
       * Despublicado para escolher. Plugins desenham o estado pela MESMA
       * regra (`enabled`), mantida aqui para o painel e a tabela nunca
       * divergirem sobre o que a coluna exibe.
       */
      const readsValue = (entry, row) => {
        if (entry.key === 'state' && (domain === 'modules' || domain === 'plugins')) {
          return domain === 'modules' ? moduleState(row) : (row.enabled ? 'enabled' : 'disabled');
        }
        return row[entry.key];
      };
    return columnsForDomain(domain).map((entry) => ({
      key: entry.key,
      column: entry.column,
      label: entry.label,
        /*
         * O valor ativo é procurado na chave canônica E nos nomes legados da
         * coluna (`col_title`): uma URL antiga continua filtrando, e o botão
         * precisa marcar-se como ativo em qualquer grafia. Comparar só
         * `params[entry.key]` fazia o filtro funcionar com a interface
         * afirmando que não havia filtro nenhum.
         */
        values: parseMulti(
          params[entry.key]
          ?? entry.aliases.map((alias) => params[alias]).find((value) => value !== undefined && value !== null && value !== '')
          ?? ''
        ),
          options: uniqueValues(rows, (row) => readsValue(entry, row), match ? {
          base: rows,
                  /*
                   * `match` é o MESMO predicado da listagem (`moduleFiltered`,
                   * `pluginFiltered`, `styleFiltered`) — a assinatura dele é
                   * `(rows, params)`, não `(row, params)`. Chamá-lo com uma linha
                   * fazia `rows.filter is not a function` e a listagem inteira caía
                   * no cartão de falha, sem tabela nem filtros. Aqui o escopo é
                   * reaplicado sobre o conjunto, devolvendo as linhas que sobram.
                   */
                  predicate: (row, scope) => match([row], scope).length > 0,
          params,
          key: entry.key,
          aliases: entry.aliases
        } : {})
    }));
  }

  function moduleFiltered(rows, params) {
    const term = String(params.q ?? '').trim().toLowerCase();
    return rows.filter((row) => {
      const state = moduleState(row);
      /*
       * Estado: a barra manda `published`/`unpublished`/`trashed`/`*` e o
       * menu manda o mesmo em forma múltipla. Sem valor, o padrão do domínio
       * esconde a lixeira (não é "todos"); com `*`, mostra tudo.
       */
      const rawState = String(params.state ?? '').trim();
      const stateOk = rawState === '*' || parseMulti(rawState).includes('*') ? true
        : parseMulti(rawState).length ? parseMulti(rawState).some((option) => option === state)
        : state !== 'trashed';
      // `state` e `position` são compartilhados pelo menu da coluna e pela
      // barra de filtros; `title`/`type` só existem no menu, porque a busca
      // livre (`q`) cruza título e nota e não isola a coluna.
      return stateOk && matchesColumn(params.position, row.position, { ignoreCase: false }) && matchesColumn(params.type, row.extensionKey)
        && matchesColumn(params.title, row.title)
        && (!term || `${row.title} ${row.note ?? ''}`.toLowerCase().includes(term));
    });
  }

  /*
   * Predicado único de Plugins: a lista e as facetas usam ESTA função, senão
   * o menu ofereceria valores que a lista não devolve (ou o contrário).
   * `enabled` (barra, valores `true`/`false`) e `state` (menu da coluna,
   * `enabled`/`disabled` na forma múltipla) são o mesmo conceito em duas
   * grafias; a barra tem precedência porque é o filtro equivalente.
   */
  function pluginFiltered(rows, params) {
    const term = String(params.q ?? '').trim().toLowerCase();
    const enabledBar = ['true', 'false'].includes(String(params.enabled ?? '').trim()) ? String(params.enabled).trim() : '';
      /*
       * A barra manda `enabled=true|false`; o MENU DA COLUNA manda
       * `state=enabled|disabled` (é a chave canônica da coluna Estado em
       * `CANONICAL_COLUMNS.plugins`). Ler só `params.enabled` fazia o filtro
       * de coluna abrir, navegar e não filtrar nada — a lista continuava
       * mostrando habilitados e desabilitados juntos. As duas grafias
       * alimentam o MESMO conceito; a barra tem precedência porque é o
       * filtro equivalente visível na tela.
       */
      const enabledColumn = enabledBar ? '' : (params.state ?? params.enabled);
    return rows.filter((row) => (!params.group || row.group === params.group)
      && (!enabledBar || Boolean(row.enabled) === (enabledBar === 'true'))
        && matchesColumn(enabledColumn, row.enabled ? 'enabled' : 'disabled', { ignoreCase: false })
      && matchesColumn(params.title, row.title)
      && matchesColumn(params.key, row.key, { ignoreCase: false })
      && (!term || `${row.title} ${row.key}`.toLowerCase().includes(term)));
  }

  /*
   * Predicado único de Estilos de template: a barra manda `template` (chave
   * crua) e o menu da coluna manda `template`/`style` na forma múltipla —
   * `matchesColumn` cobre as duas. O filtro por `col_*` saiu: `listParams`
   * passou a deixar a chave canônica prevalecer, então o alias nunca é o
   * valor efetivo, e filtrar por ele deixava a lista vazia.
   */
  function styleFiltered(styles, params) {
    return styles
      .filter((style) => matchesColumn(params.template, style.template, { ignoreCase: false }))
      .filter((style) => matchesColumn(params.style, style.title));
  }

  function bindSelectAll() {
    const all = body().querySelector?.('[data-ext-select-all]');
      all?.addEventListener?.('change', () => { if (!isCurrent()) return; body().querySelectorAll?.('[data-ext-select]')?.forEach?.((input) => { input.checked = Boolean(all.checked); }); syncBatchBar(); });
      for (const input of Array.from(body().querySelectorAll?.('[data-ext-select]') ?? [])) {
        input.addEventListener?.('change', () => { if (!isCurrent()) return; syncBatchBar(); });
      }
      syncBatchBar();
    }

    /*
     * Adendo 1, item 5: barra de lote contextual, em uma linha, escondida
     * enquanto nada está marcado. O contador é o próprio nó anunciado pelo
     * `aria-live`, então tela e leitor de tela nunca divergem.
     */
    function syncBatchBar() {
      if (!isCurrent()) return;
      const bar = body().querySelector?.('[data-ext-batchbar]');
      if (!bar) return;
      const count = selectedIds().length;
      bar.hidden = count === 0;
      const label = bar.querySelector?.('[data-ext-batch-count]');
      if (label) label.textContent = `${count} selecionado(s)`;
      const action = bar.querySelector?.('[name="batchAction"]')?.value ?? '';
      // "Posição de destino" é um PAR label+select: é o `<label>` que vem
      // primeiro na ordem do DOM, então `querySelector` alternava só ele —
      // o rótulo aparecia e o `<select>` continuava escondido, ou seja, a
      // ação de mover mostrava "Posição de destino" SEM a lista de posições.
      // O fallback do `querySelector` cobre documentos mínimos que só
      // expõem um nó marcado.
      const targets = Array.from(bar.querySelectorAll?.('[data-ext-batch-target-field]') ?? []);
      if (targets.length) for (const target of targets) target.hidden = action !== 'move';
      else if (bar.querySelector?.('[data-ext-batch-target-field]')) bar.querySelector('[data-ext-batch-target-field]').hidden = action !== 'move';
    }

    function bindBatchBar() {
          // Trocar a ação em lote precisa revelar/esconder o campo de destino na
          // hora: sem este listener "Posição de destino" só apareceria na próxima
          // renderização — isto é, nunca, porque a página não recarrega enquanto o
          // usuário só mexe no `<select>`. Em `content-pages.js` o mesmo
          // `syncBatchBar` é disparado pelo `change` do select.
          body().querySelector?.('[data-ext-batch]')?.querySelector?.('[name="batchAction"]')
            ?.addEventListener?.('change', () => { if (!isCurrent()) return; syncBatchBar(); });
      body().querySelector?.('[data-ext-batch-clear]')?.addEventListener?.('click', () => {
        if (!isCurrent()) return;
        body().querySelectorAll?.('[data-ext-select]')?.forEach?.((input) => { input.checked = false; });
        const all = body().querySelector?.('[data-ext-select-all]');
        if (all) { all.checked = false; all.indeterminate = false; }
        syncBatchBar();
      });
  }

  function bindActions(handlers) {
    body().querySelectorAll?.('[data-ext-action]')?.forEach?.((button) => {
      button.addEventListener?.('click', async (event) => {
        event?.preventDefault?.();
        if (button.disabled || !isCurrent()) return;
        const handler = handlers[button.dataset?.extAction];
        if (!handler) return;
        button.disabled = true;
        try { await handler(button.dataset?.extId, button); } catch (error) { report(extensionErrorMessage(error)); } finally { button.disabled = false; }
      });
    });
  }

  /*
   * G2 — lote com FALHA PARCIAL: antes, o relatório era escrito e a lista
   * não recarregava, então os itens que realmente mudaram continuavam
   * aparecendo com o estado antigo (filtro/página "mentindo" sobre o estado
   * real). Agora o erro carrega `partialBatch` com o resumo do lote e
   * `runBatch` decide:
   *   - FALHA TOTAL (nada mudou): só reporta o motivo. Recarregar aqui
   *     seria mentir ao contrário — apresentar como estado novo uma ação
   *     que não alterou nada — e ainda descartaria o foco;
   *   - FALHA PARCIAL (algo mudou): reporta o motivo E recarrega a MESMA
   *     lista com os MESMOS filtros e a MESMA página, para o que mudou
   *     aparecer mudado e o que falhou continuar visível;
   *   - SUCESSO: recarrega como sempre (com filtros e página).
   * `reload` usa `location.params` (a query já resolvida pela memória), então
   * o recarregamento nunca perde o filtro que o usuário tinha.
   */
  function batchReport(result, location) {
      /*
       * Sucesso e falha parcial usam as MESMAS palavras do aceite:
       *   sucesso total  -> "<N> item(ns) atualizado(s)."
       *   falha parcial  -> "<S> atualizado(s), <F> com falha: <titulos>"
       * Antes, o sucesso era silencioso (a lista apenas mudava) e a falha
       * parcial vinha como "processado(s)/falha(s)", que não distinguia o
       * que mudou do que não mudou.
       */
      if (!result.failed.length) {
        pendingBatchStatus = `${result.succeeded.length} item(ns) atualizado(s).`;
        return reload(location);
      }
      throw Object.assign(new Error(`${result.succeeded.length} atualizado(s), ${result.failed.length} com falha: ${result.failed.map((failure) => extensionErrorMessage(failure, failure.message)).join(' ')}`), { partialBatch: true, succeeded: result.succeeded.length });
  }

  async function runBatch(run, ids, action, extra, location) {
    try {
      return await batchReport(await run(ids, action, extra), location);
    } catch (error) {
      if (!error?.partialBatch) throw error;
      // Reporta a falha ANTES de recarregar: o reload re-renderiza a tela,
      // `isCurrent()` desta renderização passa a falso e a mensagem seria
      // engolida (o usuário veria a lista atualizada sem saber o motivo).
        // O recado também é guardado: numa falha TOTAL a lista ainda é
        // recarregada, então a mensagem precisa sobreviver ao re-render.
        const message = `${error.message} Nenhum item foi atualizado.`;
        pendingBatchStatus = message;
        if (isCurrent()) report(message);
      // Só recarrega quando algo realmente mudou. Numa falha total não há
      // estado novo para mostrar e recarregar apresentaria como bem-sucedida
      // uma ação que não alterou nada.
      if (error.succeeded > 0) {
        try { await reload(location); } catch { /* navegação cancelada: a falha já foi reportada */ }
      }
      return undefined;
    }
  }

  // ---------- Módulos (com_modules) ----------

  /*
   * Linha de colunas (0.21.0): colunas de TODAS as linhas, inclusive na
   * lixeira, com o estado de publicação da linha — a lista usa isto para
   * sinalizar "Coluna sem linha publicada". As linhas do catálogo
   * (`positions().columns`) cobrem as fora da lixeira; as da lixeira são
   * lidas aqui das instâncias já carregadas.
   */
  const layoutRowInfo = (rows) => {
    const labels = new Map();
    const silent = new Set();
    const labelOf = (row, name, index, count) => `Linha "${row?.title ?? ''}" — coluna ${index + 1} de ${count} (${name})`;
    for (const row of Array.isArray(rows) ? rows : []) {
      if (row.extensionKey !== 'mod_layout_row' && row.extensionKey !== 'layout-row') continue;
      // Leitura tolerante: linha corrompida não derruba a lista dos módulos.
      const columns = layoutRowColumnsFromJson(row.settingsJson);
      const active = row.trashed !== true && row.enabled !== false;
      columns.forEach((name, index) => {
        labels.set(name, labelOf(row, name, index, columns.length));
        if (!active) silent.add(name);
      });
    }
    return { labels, silent };
  };

  async function moduleListPage(location) {
    const params = listParams(location);
    const [rows, catalog, positions] = await Promise.all([adminService.moduleInstances.list(), adminService.moduleInstances.catalog(), adminService.moduleInstances.positions()]);
    const types = new Map(catalog.map((type) => [type.key, type]));
    /*
     * Rótulo da coluna no filtro e no lote: o mesmo do seletor de posição
     * do formulário ("Linha 'Botões' — coluna 2 de 3 (cel-mid)"),
     * preferindo o rótulo do catálogo do serviço e completando com as
     * colunas de linhas na lixeira, que o catálogo omite.
     */
    const columnLabels = new Map((positions.columns ?? []).map((column) => [column.name, column.label]));
    const info = layoutRowInfo(rows);
    for (const [name, label] of info.labels) if (!columnLabels.has(name)) columnLabels.set(name, label);
    const positionOptions = positions.all.map((position) => [position, columnLabels.get(position) ?? position]);
    const filtered = moduleFiltered(rows, params).sort((a, b) => String(a.position).localeCompare(String(b.position)) || (Number(a.ordering) || 0) - (Number(b.ordering) || 0) || Number(a.id) - Number(b.id));
    const paged = paginate(filtered, params.page);
    const snapshots = (await Promise.all(paged.pageRows.map((row) => adminService.moduleInstances.get(row.id)))).filter(Boolean);
    const etags = new Map(snapshots.map((row) => [String(row.id), row.etag]));
    const filters = `${filterBar('admin-modules-filter', [
      { name: 'q', label: 'Buscar', type: 'search', value: params.q },
      { name: 'state', label: 'Estado', value: params.state, options: [['', '— Estado (exceto lixeira) —'], ['published', 'Publicados'], ['unpublished', 'Despublicados'], ['trashed', 'Na lixeira'], ['*', 'Todos']] },
      { name: 'position', label: 'Posição', value: params.position, options: [['', '— Posição —'], ...positionOptions] },
      { name: 'type', label: 'Tipo de módulo', value: params.type, options: [['', '— Tipo de módulo —'], ...catalog.map((type) => [type.key, type.title])] }
    ])}${clearFiltersButton(hasListFilters(params))}`;
    const batch = `<div class="admin-batchbar" data-ext-batchbar role="region" aria-label="Ações em lote" hidden><span class="admin-batchbar-count" data-ext-batch-count aria-live="polite">0 selecionado(s)</span><form data-ext-batch><select name="batchAction" aria-label="Ação em lote">${options([['', '— Selecione —'], ...Object.entries(BATCH_LABELS)], '')}</select><label for="admin-batch-position" data-ext-batch-target-field hidden>Posição de destino</label><select id="admin-batch-position" name="batchPosition" data-ext-batch-target-field hidden>${options([['', '— Posição —'], ...positionOptions], '')}</select><button type="submit" class="admin-btn">Aplicar</button></form><button type="button" class="admin-btn admin-btn-ghost" data-ext-batch-clear>Limpar seleção</button></div>`;
    const table = renderModulesTable(snapshots, {
      link,
      types,
      positions,
      columnFormId: 'admin-moduleInstances',
            columnFilters: columnFiltersFor('modules', rows, params, moduleFiltered),
      returnParams: params,
      silentColumns: info.silent
    });
    const toolbar = `<a class="admin-btn admin-btn-success" href="${esc(link('/moduleInstances/select', params))}">${plusIcon()}Novo</a><a class="admin-btn admin-btn-ghost" href="${esc(link('/templates/positions', params))}">Pré-visualizar posições</a>`;
    const html = page('moduleInstances', 'Módulos do site', [{ label: 'Módulos do site' }], `${renderModuleInstanceHelp(link)}${status}${filters}${batch}${table}${pagination(paged, (number) => link('/moduleInstances', { ...location.params, page: String(number) }))}`, toolbar);
    const bind = () => {
      bindFilter(location, ['q', 'state', 'position', 'type']);
      bindClearFilters(location);
      bindColumnFilters({ location, link, navigate, scope: body(), domain: 'modules', filters: columnFiltersFor('modules', rows, params, moduleFiltered) });
      bindSelectAll();
      bindBatchBar();
            flushBatchStatus();
      const run = async (ids, action, extra) => runBatch((batchIds, batchAction, batchExtra) => adminService.moduleInstances.batch(batchIds.map((id) => ({ id: Number(id), etag: etags.get(String(id)) })), batchAction, batchExtra), ids, action, extra, location);
      bindActions({
        publish: (id) => run([id], 'publish'), unpublish: (id) => run([id], 'unpublish'), restore: (id) => run([id], 'restore'),
        duplicate: async (id) => { const created = await adminService.moduleInstances.duplicate(Number(id)); await navigate(link(`/moduleInstances/${created.id}`, params)); }
      });
      const form = body().querySelector?.('[data-ext-batch]');
      bindSubmit(form, async () => {
        const action = form.querySelector?.('[name="batchAction"]')?.value;
        const ids = selectedIds();
        if (!action) { report('Escolha uma ação em lote.'); return; }
        if (!ids.length) { report('Selecione ao menos um módulo.'); return; }
        try { await run(ids, action, { position: form.querySelector?.('[name="batchPosition"]')?.value }); } catch (error) { report(extensionErrorMessage(error)); }
      });
    };
    return { html, bind };
  }

  async function moduleTypeSelectPage(location) {
    const catalog = await adminService.moduleInstances.catalog();
    /*
     * A tela de seleção é o primeiro passo do "Novo": a query da listagem
     * precisa ATRAVESSAR o catálogo até o formulário de criação, senão a
     * volta do "Criar" perde o recorte — o mesmo contrato do "Novo" de
     * Artigos, que já embute a query no próprio link (pedido 1).
     */
    const carry = listParams(location);
    return { html: page('moduleInstances', 'Selecionar um tipo de módulo', [{ label: 'Módulos do site', href: backTo('/moduleInstances', location) }, { label: 'Novo' }], `${renderModuleInstanceHelp(link)}${renderModuleTypeCatalog(catalog, { link: (path, params2) => (params2 ? link(path, { ...carry, ...params2 }) : link(path, params2)) })}`) };
  }

  async function moduleEditPage(location, idSegment) {
    const isNew = idSegment === 'new';
      /*
       * A tela de edição carrega a query da listagem (filtros por coluna,
       * busca, ordenação, página) em `location.params`. Salvar, cancelar ou
       * excluir precisa VOLTAR com esse estado, senão o usuário perde o
       * recorte ao gravar e a lista reaparece inteira. `effectiveBackParams`
       * cobre também a chegada SEM query (sidebar, link externo): o recorte
       * volta pela MEMÓRIA da lista, como em Artigos — voltar limpo para uma
       * lista filtrada apagava a memória, que é exatamente o defeito relatado.
       */
      const backParams = effectiveBackParams('/moduleInstances', location);
    const record = isNew ? null : await adminService.moduleInstances.get(Number(idSegment));
    if (!isNew && !record) return null;
    /*
     * Template ATIVO + catálogo vêm da MESMA resposta de
     * `templateStyles.list()` (`{ catalog, templateKey }`, derivado do
     * siteConfig pela composição). O `templateKey` é o que seleciona as
     * alternativas do seletor Layout: o catálogo NÃO carrega `isDefault`
     * (marca dos `styles`/`home`, só presente em linhas de listagem
     * marcadas por tela) — confiar nela aqui fazia o seletor cair no
     * primeiro builtin, sem layouts. Indisponibilidade (composição sem
     * templateStyles): catálogo vazio e sem chave — seletor segue o
     * comportamento normal de ausência, sem derrubar a tela.
     */
    const emptyTemplateState = { catalog: [], templateKey: '' };
    const [catalog, positions, menu, categories, templateState] = await Promise.all([
      adminService.moduleInstances.catalog(), adminService.moduleInstances.positions(),
      adminService.menu?.available === false ? [] : adminService.menu?.list?.() ?? [], adminService.categories?.available === false ? [] : adminService.categories?.list?.() ?? [],
      adminService.templateStyles?.list?.().catch(() => emptyTemplateState) ?? emptyTemplateState
    ]);
    const templatesCatalog = templateState?.catalog ?? [];
    const activeTemplateKey = templateState?.templateKey ?? '';
    /*
     * F1a §4.4b: a edição mostra a chave CANÔNICA. Instâncias antigas
     * (kebab) continuam abrindo: o typeKey exibido/procurado no catálogo é
     * o canônico da chave gravada (a extensão legada dona do tipo — ex.
     * articles-featured — continua com a própria chave, que É a do
     * catálogo); ao salvar, o serviço grava a canônica. `values.extensionKey`
     * segue a chave gravada para o rótulo de posse, e o submit não envia a
     * chave (campo imutável do formulário de edição).
     */
    const persistedKey = isNew ? String(location.params?.type ?? '') : record.extensionKey;
    const typeKey = isNew ? persistedKey : (catalog.some((entry) => entry.key === persistedKey) ? persistedKey : canonicalModuleKey(persistedKey));
    const type = catalog.find((entry) => entry.key === typeKey) ?? null;
    const values = record ?? { enabled: true, ordering: 0, position: positions.positions.includes('sidebar-right') ? 'sidebar-right' : positions.positions[0], showTitle: true, assignment: 'all' };
    const initialDates = Object.fromEntries(['publishUp', 'publishDown'].map((name) => [name, toLocalDateTimeInput(values[name])]));
    const settings = parseJsonObject(values.settingsJson, { strict: true, field: 'settingsJson' });
    const paramValues = typeKey === 'mod_custom' && settings.title === undefined ? { ...settings, title: values.title ?? '' } : settings;
    const state = isNew ? 'published' : moduleState(values);
    const tokens = new Set(normalizeAssignmentTokens(values.assignmentJson));
    normalizeAssignment(values.assignment);
    const typeDefinitions = type?.params ?? [];
    normalizeParamValues([...typeDefinitions, ...MODULE_ADVANCED_PARAMS], settings);
    /*
     * R-01 aditivo (§"Aditivo"): estado do seletor Layout por instância.
     * Capacidade FAIL-CLOSED ESTRILO: a gravação exige a PROVA EXPLÍCITA de
     * readback compatível — `moduleInstances.layoutColumn === true`, contrato
     * da composição (a montagem confirma nome interno/tipo/não obrigatoriedade
     * da coluna ModuleLayout após inspeção; frente schema/provisionamento).
     * Sem a prova, o seletor fica desabilitado e o campo NÃO é enviado ao
     * salvar; as demais alterações salvam normalmente, com ou sem a coluna.
     * O valor corrente vem SÓ da coluna da linha (settings nunca é consultado:
     * `moduleLayout` em Configurações é parâmetro próprio da extensão).
     */
    const layoutState = moduleLayoutFieldState({ extensionKey: typeKey, record: values, layoutColumnConfirmed: adminService.moduleInstances?.layoutColumn === true, templateCatalog: templatesCatalog, activeTemplateKey });
    const legacyScope = !isNew && !values.assignment;
    const legacyPlan = legacyScope ? planLegacyModuleAssignment(values) : null;
    const form = renderModuleForm({ isNew, typeKey, type, catalog, values, positions, menu, categories, settings, paramValues, state, tokens, initialDates, legacyScope, legacyPlan, layoutState, link: listLinkFor(location, '/moduleInstances') });
    const title = isNew ? 'Módulos: Novo' : `Módulos: Editar — ${values.title}`;
    const html = page('moduleInstances', title, [{ label: 'Módulos do site', href: backTo('/moduleInstances', location) }, { label: isNew ? 'Novo' : String(values.title) }], status + form);
    const bind = () => {
      body().querySelector?.('[data-ext-type-select]')?.addEventListener?.('change', (event) => {
        if (!isCurrent()) return;
        const value = event?.target?.value ?? body().querySelector?.('[data-ext-type-select]')?.value;
        navigate(link('/moduleInstances/new', { ...backParams, type: value }));
      });
      const formElement = body().querySelector?.('[data-ext-form="module"]');
      if (formElement) bindParamPickers(formElement, [...typeDefinitions, ...MODULE_ADVANCED_PARAMS]);
      if (legacyScope && legacyPlan.convertible) {
        const assignmentField = formElement?.querySelector?.('[name="assignment"]');
        const tokenFields = () => Array.from(formElement?.querySelectorAll?.('[name="assignmentToken"]') ?? []);
        const legacyReport = (message) => { const element = formElement?.querySelector?.('[data-ext-legacy-status]'); if (element) element.textContent = message; };
        formElement?.querySelector?.('[data-ext-legacy-apply]')?.addEventListener?.('click', () => {
          if (!isCurrent()) return;
          if (!assignmentField) return;
          if (assignmentField.value) { legacyReport('A atribuição foi editada. Restaure o legado antes de aplicar a conversão equivalente. Nenhum dado foi gravado.'); return; }
          const controls = tokenFields();
          if (legacyPlan.assignmentTokens.some((token) => !controls.some((field) => field.value === token))) { legacyReport('A página equivalente não está disponível no formulário. Mantenha o legado. Nenhum dado foi gravado.'); return; }
          assignmentField.value = legacyPlan.assignment;
          for (const field of controls) field.checked = legacyPlan.assignmentTokens.includes(field.value);
          legacyReport('Conversão equivalente aplicada ao formulário. Revise e salve para gravar, ou restaure o legado.');
        });
        formElement?.querySelector?.('[data-ext-legacy-restore]')?.addEventListener?.('click', () => {
          if (!isCurrent()) return;
          if (!assignmentField) return;
          assignmentField.value = '';
          for (const field of tokenFields()) field.checked = tokens.has(field.value);
          legacyReport('Atribuição legada restaurada no formulário. Os demais campos editados foram mantidos; nenhum dado foi gravado.');
        });
      }
      bindSubmit(formElement, async () => {
        try {
          const field = (name) => formElement.querySelector?.(`[name="${name}"]`);
          const chosenType = isNew ? field('extensionKey')?.value : typeKey;
          const definitions = catalog.find((entry) => entry.key === chosenType)?.params ?? [];
          const typeParams = normalizeParamValues(definitions, readParamInputs(formElement, definitions), { keepUndeclared: false });
          const advanced = normalizeParamValues(MODULE_ADVANCED_PARAMS, readParamInputs(formElement, MODULE_ADVANCED_PARAMS), { keepUndeclared: false });
          const selectedState = field('state')?.value || 'published';
          const ordering = field('ordering')?.value;
          const input = {
            title: field('title')?.value ?? '', position: field('position')?.value ?? '', ordering: ordering === '' || ordering === undefined ? 0 : Number(ordering),
            showTitle: Boolean(field('showTitle')?.checked), enabled: selectedState === 'published', trashed: selectedState === 'trashed',
            note: field('note')?.value ?? '',
            assignment: field('assignment')?.value || 'all',
            assignmentTokens: Array.from(formElement.querySelectorAll?.('[name="assignmentToken"]') ?? []).filter((input) => input.checked).map((input) => input.value),
            settings: { ...settings, ...typeParams, ...advanced }
          };
          // Minute-only controls must not truncate persisted seconds/milliseconds
          // when unchanged. Only explicit edits convert local time to UTC.
          for (const name of ['publishUp', 'publishDown']) {
            const value = field(name)?.value;
            if (value === undefined || (!isNew && value === initialDates[name])) continue;
            input[name] = value ? new Date(value).toISOString() : null;
          }
          if (chosenType === 'mod_custom' && settings.title === undefined && !typeParams.title) input.settings.title = input.title;
          // R-01 aditivo: a escolha de Layout por instância vai na COLUNA
          // independente `moduleLayout` — só quando a capacidade está
          // confirmada (fail-closed). Sem capacidade, o campo NÃO é enviado:
          // o salvamento das demais alterações continua idêntico ao legado.
          if (layoutState.canWrite) input.moduleLayout = field('moduleLayout')?.value ?? '';
          if (legacyScope && !field('assignment')?.value) { delete input.assignment; delete input.assignmentTokens; }
          if (isNew) {
            if (!chosenType) { report('Escolha o tipo de módulo.'); return; }
            await adminService.moduleInstances.create({ ...input, extensionKey: chosenType });
          } else {
            await adminService.moduleInstances.update(record.id, input, { etag: record.etag });
          }
          report('Módulo salvo.'); await navigate(link('/moduleInstances', backParams));
        } catch (error) { report(extensionErrorMessage(error, 'Não foi possível salvar o módulo.')); }
      });
    };
    return { html, bind };
  }

  // ---------- Pré-visualização de posições (tp=1) ----------

  async function positionsPage(location) {
    const catalog = await adminService.moduleInstances.positions();
    const requested = location.params?.template;
    const positions = requested ? await adminService.moduleInstances.positions(requested) : catalog;
    const templates = (await adminService.templateStyles?.list?.())?.catalog ?? [{ key: positions.template, title: positions.template }];
    const modules = (await adminService.moduleInstances.list()).filter((row) => moduleState(row) !== 'trashed');
    /*
     * Linhas de colunas da pré-visualização: só as fora da lixeira, que
     * são as que publicam colunas; módulos das colunas seguem aparecendo
     * com o seu estado (publicado/despublicado), como nas caixas.
     */
    const layoutRows = modules
      .filter((row) => row.extensionKey === 'mod_layout_row' || row.extensionKey === 'layout-row')
      .map((row) => ({
        row,
        columns: layoutRowColumnsFromJson(row.settingsJson)
      }));
    const filters = `${filterBar('admin-positions-filter', [{ name: 'template', label: 'Template', value: positions.template, options: templates.map((template) => [template.key, template.title]) }], 'Mostrar')}${clearFiltersButton(hasListFilters(listParams(location)))}`;
    const html = page('templateStyles', `Posições do template: ${positions.template}`, [{ label: 'Estilos de template', href: backTo('/templates/styles', location) }, { label: 'Posições' }], `<p>Equivalente administrativo da visualização de posições (tp=1): mostra os módulos atribuídos a cada posição declarada pelo template.</p>${filters}${renderPositionsPreview(positions, modules, { link, layoutRows })}`);
    return { html, bind: () => { bindFilter(location, ['template']); bindClearFilters(location); } };
  }

  // ---------- Plugins (com_plugins) ----------

  async function pluginListPage(location) {
    const params = listParams(location);
    const rows = await (adminService.plugins.catalog ?? adminService.plugins.list)();
    const groups = [...new Set([...PLUGIN_GROUPS, ...adminService.plugins.groups(rows)])];
    const filtered = pluginFiltered(rows, params);
    const paged = paginate(filtered, params.page);
    const snapshots = (await Promise.all(paged.pageRows.map((row) => (row.virtual ? row : adminService.plugins.get(row.id).then((fresh) => fresh && row.native ? { ...fresh, description: fresh.description || row.description } : fresh))))).filter(Boolean);
    const etags = new Map(snapshots.map((row) => [String(row.id), row.etag]));
    const filters = `${filterBar('admin-plugins-filter', [
      { name: 'q', label: 'Buscar', type: 'search', value: params.q },
      { name: 'group', label: 'Grupo', value: params.group, options: [['', '— Grupo —'], ...groups.map((group) => [group, group])] },
      { name: 'enabled', label: 'Estado', value: params.enabled, options: [['', '— Estado —'], ['true', 'Habilitados'], ['false', 'Desabilitados']] }
    ])}${clearFiltersButton(hasListFilters(params))}`;
    const batch = `<div class="admin-batchbar" data-ext-batchbar role="region" aria-label="Ações em lote" hidden><span class="admin-batchbar-count" data-ext-batch-count aria-live="polite">0 selecionado(s)</span><button type="button" class="admin-btn admin-btn-success" data-ext-action="batch-enable">Habilitar selecionados</button><button type="button" class="admin-btn admin-btn-danger" data-ext-action="batch-disable">Desabilitar selecionados</button><button type="button" class="admin-btn admin-btn-ghost" data-ext-batch-clear>Limpar seleção</button></div>`;
    const table = renderPluginsTable(snapshots, {
      link,
      columnFormId: 'admin-plugins',
            columnFilters: columnFiltersFor('plugins', rows, params, pluginFiltered),
      returnParams: params
    });
    const toolbar = `<a class="admin-btn admin-btn-ghost" href="${esc(link('/installer'))}">${plusIcon()}Instalar</a>`;
    const html = page('plugins', 'Plugins', [{ label: 'Plugins' }], `${status}${filters}${batch}${table}${pagination(paged, (number) => link('/plugins', { ...location.params, page: String(number) }))}`, toolbar);
    const bind = () => {
      bindFilter(location, ['q', 'group', 'enabled', 'state', 'title', 'key']);
      bindClearFilters(location);
      bindColumnFilters({ location, link, navigate, scope: body(), domain: 'plugins', filters: columnFiltersFor('plugins', rows, params, pluginFiltered) });
      bindSelectAll();
      bindBatchBar();
            flushBatchStatus();
      const run = async (ids, action) => {
        if (!ids.length) { report('Selecione ao menos um plugin.'); return; }
              return runBatch((batchIds, batchAction) => adminService.plugins.batch(batchIds.map((id) => ({ id: String(id).startsWith('native:') ? id : Number(id), etag: etags.get(String(id)) })), batchAction), ids, action, undefined, location);
      };
      bindActions({
        toggle: (id) => { const row = snapshots.find((item) => String(item.id) === String(id)); return run([id], row?.enabled ? 'disable' : 'enable'); },
        'batch-enable': () => run(selectedIds(), 'enable'),
        'batch-disable': () => run(selectedIds(), 'disable')
      });
    };
    return { html, bind };
  }

  async function pluginEditPage(location, id) {
    const plugin = await adminService.plugins.get(Number(id));
    if (!plugin) return null;
      // Mesma razão de `moduleEditPage`: a gravação volta para a listagem com o
      // recorte que o usuário tinha, não com a lista inteira — e a CHEGADA sem
      // query é coberta pela memória da lista (`effectiveBackParams`).
      const backParams = effectiveBackParams('/plugins', location);
    const form = renderPluginForm(plugin, { link: listLinkFor(location, '/plugins') });
    const html = page('plugins', `Plugins: ${plugin.title}`, [{ label: 'Plugins', href: backTo('/plugins', location) }, { label: String(plugin.title) }], status + form);
    const bind = () => {
      const formElement = body().querySelector?.('[data-ext-form="plugin"]');
      bindParamPickers(formElement, plugin.definitions);
      bindSubmit(formElement, async () => {
        try {
          const ordering = formElement.querySelector?.('[name="ordering"]')?.value;
          const input = { enabled: Boolean(formElement.querySelector?.('[name="enabled"]')?.checked), ordering: ordering === '' || ordering === undefined ? 0 : Number(ordering) };
          if (plugin.definitions.length) input.params = readParamInputs(formElement, plugin.definitions);
          await adminService.plugins.update(plugin.id, input, { etag: plugin.etag }); await navigate(link('/plugins', backParams));
        } catch (error) { report(extensionErrorMessage(error, 'Não foi possível salvar o plugin.')); }
      });
    };
    return { html, bind };
  }

  // ---------- Estilos de template (com_templates) ----------

  async function styleListPage(location) {
    const params = listParams(location);
    const { etag, styles, catalog } = await adminService.templateStyles.list();
        // O menu de coluna grava as chaves canônicas (`template`, `style`) desde
        // que `listParams` passou a deixar a canônica prevalecer sobre o alias
        // `col_*`; filtrar por `col_template`/`col_style` deixava a lista vazia.
        // `template` ainda é compartilhada com a barra de filtros, que manda o
        // valor cru — `matchesColumn` cobre as duas formas.
    const templateTitle = new Map(catalog.map((template) => [String(template.key), template.title]));
    const filtered = styleFiltered(styles, params);
    const filters = `${filterBar('admin-styles-filter', [{ name: 'template', label: 'Template', value: params.template, options: [['', '— Template —'], ...catalog.map((template) => [template.key, template.title])] }])}${clearFiltersButton(hasListFilters(params))}`;
    const toolbar = `<a class="admin-btn admin-btn-ghost" href="${esc(link('/templates'))}">Templates registrados</a>`;
        // Estilo e Template têm menus INDEPENDENTES, no mesmo padrão das
        // demais listas: cada um filtra só a sua coluna e os dois podem
        // ficar ativos ao mesmo tempo. O rótulo do Template vem do
        // catálogo (o valor filtrado é a chave), senão o menu mostraria
                // a chave crua. A opção é um objeto `{ value, label }` — o painel
                // normaliza `[valor, rótulo]` para `{ value: [valor, rótulo] }`,
                // o que renderizava a linha com valor e rótulo indefinidos.
        const columnFilters = columnFiltersFor('styles', styles, params, styleFiltered).map((filter) => filter.key === 'template'
                  ? { ...filter, label: 'Template', options: catalog.map((template) => ({ value: String(template.key), label: String(template.title), count: styles.filter((style) => style.template === template.key).length })) }
          : { ...filter, label: 'Estilo' });
    const table = renderTemplateStylesTable(filtered, {
      link,
      columnFormId: 'admin-styles',
          columnFilters,
      returnParams: params
    });
    const html = page('templateStyles', 'Templates: Estilos (Site)', [{ label: 'Estilos de template' }], `${status}${filters}${table}`, toolbar);
    const bind = () => {
      bindFilter(location, ['template']);
      bindClearFilters(location);
          bindColumnFilters({ location, link, navigate, scope: body(), domain: 'styles', filters: columnFilters });
      bindActions({
        default: async (id) => { await adminService.templateStyles.setDefault(id, { etag }); await reload(location); },
        duplicate: async (id) => { const created = await adminService.templateStyles.duplicate(id, { etag }); await navigate(link(`/templates/styles/${encodeURIComponent(created)}`, params)); },
        remove: async (id) => { await adminService.templateStyles.remove(id, { etag }); await reload(location); }
      });
    };
    return { html, bind };
  }

  async function styleEditPage(location, id) {
    const style = await adminService.templateStyles.get(id);
    if (!style) return null;
      // Idem: o estilo salvo volta para a listagem filtrada, não para a lista
      // crua; sem query na chegada, o recorte vem da memória (`effectiveBackParams`).
      const backParams = effectiveBackParams('/templates/styles', location);
    const form = renderTemplateStyleForm(style, { link: listLinkFor(location, '/templates/styles') });
    const html = page('templateStyles', `Templates: Editar estilo — ${style.title}`, [{ label: 'Estilos de template', href: backTo('/templates/styles', location) }, { label: String(style.title) }], status + form);
    const bind = () => {
      const formElement = body().querySelector?.('[data-ext-form="style"]');
      bindParamPickers(formElement, style.definitions);
      bindSubmit(formElement, async () => {
        try {
          const input = { title: formElement.querySelector?.('[name="title"]')?.value ?? '' };
          if (style.definitions.length) input.params = readParamInputs(formElement, style.definitions);
          await adminService.templateStyles.save(style.id, input, { etag: style.etag }); await navigate(link('/templates/styles', backParams));
        } catch (error) { report(extensionErrorMessage(error, 'Não foi possível salvar o estilo.')); }
      });
    };
    return { html, bind };
  }

  // ---------- Opções de componente (com_config) ----------

  function optionsListPage() {
    return { html: page('componentOptions', 'Opções dos componentes', [{ label: 'Opções' }], renderComponentOptionsCatalog(adminService.componentOptions.list(), { link })) };
  }

  async function optionsEditPage(key) {
    if (!adminService.componentOptions.list().some((component) => component.key === key)) return null;
    const options = await adminService.componentOptions.get(key);
    if (options.available === false) {
      return { html: page('componentOptions', `Opções: ${options.title}`, [{ label: 'Opções', href: link('/options') }, { label: options.title }], renderComponentOptionsForm(options, { link })), bind: () => {
        body().querySelector?.('[data-ext-form="options"]')?.addEventListener?.('submit', (event) => { event?.preventDefault?.(); });
      } };
    }
    const form = renderComponentOptionsForm(options, { link });
    const html = page('componentOptions', `Opções: ${options.title}`, [{ label: 'Opções', href: link('/options') }, { label: options.title }], status + form);
    const bind = () => {
      const formElement = body().querySelector?.('[data-ext-form="options"]');
      bindParamPickers(formElement, options.definitions);
      bindSubmit(formElement, async () => {
        try {
          await adminService.componentOptions.save(options.key, readParamInputs(formElement, options.definitions), { etag: options.etag });
          await navigate(link('/options'));
        } catch (error) { report(extensionErrorMessage(error, 'Não foi possível salvar as opções.')); }
      });
    };
    return { html, bind };
  }

  // ---------- Instalador / gerenciador de extensões (com_installer) ----------

  async function configPage() {
    const record = await adminService.siteConfig.get();
    const templates = adminService.templates?.available === false ? [] : await adminService.templates?.list?.() ?? [];
    const choices = new Map(BUILTIN_TEMPLATES.map((key) => [key, { value: key, label: `${key} (integrado)` }]));
    templates.filter((template) => template.enabled && !choices.has(template.key)).forEach((template) => choices.set(template.key, { value: template.key, label: template.title }));
    if (record?.templateKey && !choices.has(record.templateKey)) choices.set(record.templateKey, { value: record.templateKey, label: `${record.templateKey} (atual - indisponível)` });
    const unavailable = ['metaDescription', 'metaKeywords', 'robots', 'sitenamePagetitles'];
    const fields = SITE_CONFIG_FIELDS.map((field) => unavailable.includes(field.name) ? { ...field, readOnly: true, label: `${field.label} — indisponível` } : field);
    const form = renderAdminForm({ formId: 'site-config', fields, values: { homeView: 'category', homeCategory: 'noticias', sitenamePagetitles: 'none', ...record, homeShowComponent: readHomeShowComponent(record?.componentParamsJson), templateKey: record?.templateKey || 'default' }, relationOptions: {
      templateKey: [...choices.values()],
      homeView: [{ value: 'category', label: 'Categoria (blog da categoria)' }, { value: 'featured', label: 'Artigos em destaque' }],
      robots: [{ value: record?.robots ?? '', label: record?.robots || 'Padrão do navegador' }],
      sitenamePagetitles: [{ value: record?.sitenamePagetitles || 'none', label: ({ none: 'Não', before: 'Antes', after: 'Depois' })[record?.sitenamePagetitles || 'none'] ?? record.sitenamePagetitles }]
    }, submitLabel: 'Salvar configuração', cancelHref: link('/') });
    // Mantém data-admin-form/ETag: app.js continua responsável pelo submit
    // e pelo ciclo de vida do editor atual do HTML personalizado.
    return { html: page('config', 'Configuração do site', [{ label: 'Configuração' }], `<p class="admin-help" role="note">Metadados e SEO indisponíveis: não há contrato para alterar os metadados globais do host. Os valores existentes serão preservados.</p><p role="status" aria-live="polite" aria-atomic="true" class="admin-form-status"></p>${form}`), etag: record?.etag };
  }

  async function installerPage(location) {
    const params = location.params ?? {};
    const rows = await adminService.installer.list();
    const term = String(params.q ?? '').trim().toLowerCase();
    const filtered = rows.filter((row) => (!params.kind || row.kind === params.kind) && (!term || `${row.title} ${row.key}`.toLowerCase().includes(term)));
    const paged = paginate(filtered, params.page);
    const snapshots = new Map((await Promise.all(paged.pageRows.filter((row) => !row.core).map(async (row) => [row.uid, await adminService[row.domain]?.get?.(row.id)]))).filter(([, record]) => record?.etag));
    const filters = `${filterBar('admin-installer-filter', [
      { name: 'q', label: 'Buscar', type: 'search', value: params.q },
      { name: 'kind', label: 'Tipo', value: params.kind, options: [['', '— Tipo —'], ...Object.entries(KIND_LABELS)] }
    ])}${clearFiltersButton(hasListFilters(params))}`;
    const table = renderInstalledExtensionsTable(paged.pageRows, { snapshots });
    const install = renderInstallForm(link);
    const html = page('installer', 'Extensões: Gerenciar', [{ label: 'Extensões' }], `${status}${install}<h2 class="admin-section-title">Extensões instaladas</h2>${filters}${table}${pagination(paged, (number) => link('/installer', { ...params, page: String(number) }))}`);
    const bind = () => {
      bindFilter(location, ['q', 'kind']);
      bindClearFilters(location);
      const formElement = body().querySelector?.('[data-ext-form="install"]');
      const manifest = () => formElement?.querySelector?.('[name="manifest"]')?.value ?? '';
      bindActions({
        toggle: async (uid) => {
          const row = rows.find((item) => item.uid === uid);
          const snapshot = snapshots.get(uid);
          if (!row || !snapshot) throw Object.assign(new Error('Registro sem ETag. Recarregue.'), { name: 'ValidationError' });
          await adminService[row.domain].update(row.id, { enabled: snapshot.enabled === false }, { etag: snapshot.etag });
          await reload(location);
        },
        preview: () => {
          const target = body().querySelector?.('[data-ext-preview]');
          const parsed = adminService.installer.preview(manifest());
          if (target) target.innerHTML = `<p>Manifesto válido: <strong>${esc(parsed.title)}</strong> — ${esc(KIND_LABELS[parsed.type] ?? parsed.type)} <code>${esc(parsed.key)}</code> versão ${esc(parsed.version)}.</p>`;
          report('Manifesto válido.');
        }
      });
      bindSubmit(formElement, async () => {
        try {
          const created = await adminService.installer.install(manifest());
          report(`Extensão "${created?.title ?? ''}" instalada (desabilitada).`);
          await navigate(link('/installer', params));
        } catch (error) { report(extensionErrorMessage(error, 'Não foi possível instalar a extensão.')); }
      });
    };
    return { html, bind };
  }

  // ---------- Componentes externos (Atum real, CONTRATO-COMPONENTES-EXTERNOS §4) ----------

  /*
   * Dados puros do envelope ManifestJson — nada importa entrypoint aqui.
   * As páginas administrativas DECLARADAS pelo pacote são montadas na
   * primeira visita ao caminho (app.js carrega o código do componente);
   * este catálogo só lista/roteia.
   */
  function readComponentEnvelope(row) {
    try {
      const manifest = parseJsonObject(row.manifestJson, { strict: true, field: 'manifestJson' });
      return {
        element: typeof manifest.element === 'string' ? manifest.element : '',
        routes: Array.isArray(manifest.routes) ? manifest.routes : [],
        adminPages: Array.isArray(manifest.adminPages) ? manifest.adminPages : [],
        services: Array.isArray(manifest.services) ? manifest.services : [],
        requires: Array.isArray(manifest.requires) ? manifest.requires : [],
        params: Array.isArray(manifest.params) ? manifest.params : []
      };
    } catch { return { element: '', routes: [], adminPages: [], services: [], requires: [], params: [] }; }
  }

  async function externalComponentsListPage() {
    const rows = (await adminService.extensions.list()).filter((row) => row.type === 'Component');
    const items = rows.map((row) => {
      const envelope = readComponentEnvelope(row);
      return `<tr><td>${esc(row.title)}</td><td><code>${esc(row.key)}</code></td><td><code>${esc(envelope.element || '—')}</code></td><td>${row.enabled === false ? 'Desabilitado' : 'Habilitado'}</td><td>${envelope.adminPages.length ? envelope.adminPages.map((pageEntry) => `<a href="${link(`/components/externos/${envelope.element}/${pageEntry.id}`)}">${esc(pageEntry.title || pageEntry.id)}</a>`).join(' · ') : '—'}</td><td><a class="admin-btn admin-btn-ghost" href="${link(`/components/externos/${envelope.element}`)}">Configurar</a></td></tr>`;
    }).join('');
    const html = page('externalComponents', 'Componentes externos', [{ label: 'Componentes externos' }],
      `<p class="admin-help" role="note">Componentes instalados por manifesto. As páginas administrativas declaradas pelo pacote abrem pelo próprio painel; o host não recria as regras de domínio do pacote.</p>
       <p role="status" aria-live="polite" aria-atomic="true" class="admin-form-status" data-ext-status></p>
       <table class="admin-table"><thead><tr><th>Título</th><th>Chave</th><th>Elemento</th><th>Estado</th><th>Páginas declaradas</th><th></th></tr></thead><tbody>${items || '<tr><td colspan="6" class="admin-empty" role="status">Nenhum componente externo registrado.</td></tr>'}</tbody></table>`);
    return { html };
  }

  async function externalComponentConfigPage(location, element) {
    const rows = (await adminService.extensions.list()).filter((row) => row.type === 'Component');
    const row = rows.find((item) => readComponentEnvelope(item).element === element);
    if (!row) return { html: page('externalComponents', 'Componente não encontrado', [{ label: 'Componentes externos', href: link('/components/externos') }, { label: element }], '<p class="admin-empty" role="status">Componente externo não registrado nesta composição.</p>') };
    const envelope = readComponentEnvelope(row);
    const definitions = normalizeParamDefinitions(envelope.params);
    const fields = definitions.map((param) => ({
      ...param,
      type: param.type,
      label: param.label ?? param.name,
      options: Array.isArray(param.options) ? param.options.map((option) => ({ value: option.value, label: option.label ?? option.value })) : undefined
    }));
    const storedValues = parseJsonObject(row.paramsJson, { strict: true, field: 'paramsJson' });
    const values = normalizeParamValues(definitions, storedValues, { keepUndeclared: true });
    const form = renderAdminForm({ formId: 'external-component-params', fields, values, submitLabel: 'Salvar parâmetros', cancelHref: link('/components/externos') });
    const servicesText = envelope.services.length ? envelope.services.map((service) => `<code>${esc(service.id)}</code> (api ${esc(String(service.api))})`).join(', ') : '—';
    const requiresText = envelope.requires.length ? envelope.requires.map((require) => `<code>${esc(require.service)}</code> (api ${esc(String(require.api))}${require.required ? ', obrigatória' : ', opcional'})`).join(', ') : '—';
    const routesText = envelope.routes.length ? envelope.routes.map((route) => `<code>/c/${esc(element)}/${esc(route.path)}</code> → view <code>${esc(route.view)}</code>${route.menu ? ' (menu)' : ''}`).join('<br>') : '—';
    const pagesText = envelope.adminPages.length ? envelope.adminPages.map((pageEntry) => `<a href="${link(`/components/externos/${element}/${pageEntry.id}`)}">${esc(pageEntry.title || pageEntry.id)}</a>`).join(' · ') : '—';
    const html = page('externalComponents', `Componente: ${row.title}`, [{ label: 'Componentes externos', href: link('/components/externos') }, { label: row.title }],
      `<p role="status" aria-live="polite" aria-atomic="true" class="admin-form-status" data-ext-status></p>
       <h2 class="admin-section-title">Parâmetros</h2>${form}
       <h2 class="admin-section-title">Rotas declaradas</h2><p>${routesText}</p>
       <h2 class="admin-section-title">Serviços fornecidos</h2><p>${servicesText}</p>
       <h2 class="admin-section-title">Dependências</h2><p>${requiresText}</p>
       <h2 class="admin-section-title">Páginas administrativas</h2><p>${pagesText}</p>`);
    const record = await adminService.extensions.get(row.id);
    const bind = () => {
      const formElement = body().querySelector?.('[data-admin-form="external-component-params"]');
      if (!formElement || !definitions.length) return;
      bindSubmit(formElement, async () => {
        try {
          const submitted = readAdminFormValues(formElement, fields);
          const normalized = normalizeParamValues(definitions, { ...storedValues, ...submitted }, { keepUndeclared: true });
          await adminService.extensions.update(row.id, { paramsJson: JSON.stringify(normalized) }, { etag: record?.etag });
          report('Parâmetros salvos.');
          await reload(location);
        } catch (error) {
          if (error?.code === 'concurrency-conflict') { report('O registro foi alterado por outra pessoa. Recarregue antes de salvar.'); return; }
          report(extensionErrorMessage(error, 'Não foi possível salvar os parâmetros.'));
        }
      });
    };
    return { html, bind };
  }

  async function renderPage(location) {
    const path = location.path;
    if (path === '/config') return configPage();
    const modules = adminService.moduleInstances?.catalog && adminService.moduleInstances?.batch;
    if (modules && path === '/moduleInstances') return moduleListPage(location);
    if (modules && path === '/moduleInstances/select') return moduleTypeSelectPage(location);
    const moduleMatch = path.match(/^\/moduleInstances\/(new|\d+)$/);
    if (modules && moduleMatch) return moduleEditPage(location, moduleMatch[1]);
    if (modules && path === '/templates/positions') return positionsPage(location);
    if (adminService.plugins?.list && adminService.plugins.available !== false) {
      if (path === '/plugins') return pluginListPage(location);
      const match = path.match(/^\/plugins\/(\d+)$/);
      if (match) return pluginEditPage(location, match[1]);
    }
    if (adminService.templateStyles?.list) {
      if (path === '/templates/styles') return styleListPage(location);
      const match = path.match(/^\/templates\/styles\/([a-z0-9][a-z0-9_-]{0,80})$/i);
      if (match) return styleEditPage(location, match[1]);
    }
    if (adminService.componentOptions?.list) {
      if (path === '/options') return optionsListPage();
      const match = path.match(/^\/options\/([a-z]+)$/);
      if (match) return optionsEditPage(match[1]);
    }
    if (adminService.installer?.list && path === '/installer') return installerPage(location);
    // Componentes externos (CONTRATO §4): catálogo/configuração por dados
    // puros; as páginas DECLARADAS pelo pacote são montadas pelo app.js
    // (import na primeira visita) no namespace /components/externos/....
    if (adminService.extensions?.list && path === '/components/externos') return externalComponentsListPage();
    const externalComponentConfig = path.match(/^\/components\/externos\/([^/]+)$/);
    if (adminService.extensions?.list && externalComponentConfig) return externalComponentConfigPage(location, externalComponentConfig[1]);
    return null;
  }

  async function render(location) {
    try { return await renderPage(location); }
    catch (error) {

      if (error?.name !== 'ValidationError') {
        return { html: page(null, 'Falha no carregamento', [{ label: 'Falha no carregamento' }], '<p role="alert">Não foi possível carregar os dados administrativos. Recarregue antes de tentar novamente.</p><p>Se você acabou de executar uma ação, verifique o registro após recarregar antes de repeti-la.</p>') };
      }
      return { html: page(null, 'Configuração inválida', [{ label: 'Configuração inválida' }], `<p role="alert">${esc(error.message)}</p><p>Repare a configuração persistida antes de tentar novamente. Nenhum dado foi alterado.</p>`) };
    }
  }

  return { render };
}

export const EXTENSION_OVERVIEW_ITEMS = Object.freeze([
  { key: 'plugins', label: 'Plugins', route: '/plugins', icon: pluginIcon, count: 'plugins' },
  { key: 'templateStyles', label: 'Estilos de template', route: '/templates/styles', icon: desktopIcon },
  { key: 'installer', label: 'Gerenciar extensões', route: '/installer', icon: moduleIcon },
  { key: 'componentOptions', label: 'Opções dos componentes', route: '/options', icon: configIcon }
]);
