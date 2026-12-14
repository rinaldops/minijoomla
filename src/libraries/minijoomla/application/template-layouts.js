/*
 * Layouts de template (R-01 — docs/PLANO-R-01.md §2, aprovado em 11/12/2026).
 *
 * Contrato comum PURO da fase 2 (seção 3, item 2 do plano): normalização e
 * limites de nomes/alvos/rótulos, leitura tolerante do export `layouts` do
 * entrypoint, catálogo declarativo `{ target, name, label }` (estrito na
 * gravação, tolerante na leitura), interseção catálogo×funções (somente
 * correspondências válidas são elegíveis) e a seleção/precedência de desenho
 * seguro com fallback. Compartilhado por site e painel; o site nunca importa
 * `src/administrator/`. Sem DOM, sem rede, sem `import()` — a importação e a
 * execução continuam nos pontos de runtime existentes (fase 3).
 *
 * FORMA DO EXPORT (PLANO-R-01 §2.1), vinda do entrypoint do template:
 *
 *   export const layouts = {
 *     'com_content.category': { default: renderCategoria, grade: renderGrade },
 *     'module:articles-latest': { default: renderUltimos, compacto: renderCompacto }
 *   };
 *
 * `default` substitui o desenho padrão do alvo; os demais nomes são
 * alternativas. Nome: `^[a-z][a-z0-9-]{0,39}$`. Alvo de view pertence à lista
 * fechada `VIEW_LAYOUT_TARGETS`; alvo de módulo é `module:` + chave
 * registrada do tipo. Máximo de 50 alvos e 50 layouts por alvo. Só propriedades
 * próprias de dados de objeto são lidas: propriedades herdadas/acessores são
 * ignorados/rejeitados SEM invocar getters (nunca executam código). Dados de
 * lista, nomes e rótulos nunca são avaliados como código.
 *
 * RESTRIÇÕES DE ALVO (PLANO-R-01 §2.2):
 *   - `module:menu` e `module:breadcrumbs` (embutidos no shell, inclusive nos
 *     escopos híbridos header/footer) aceitam APENAS o layout `default`;
 *   - `module:layout-row` é RECUSADO nesta versão: o teste de viabilidade da
 *     fase 2 concluiu que um módulo puro de dados não consegue garantir os
 *     requisitos de contrato do override da Linha de colunas (grade das
 *     células, composição de posições e proteção contra recursão — §2.2 e
 *     tabela de riscos §2.5: "bloquear suporte à linha se seu contrato não
 *     puder ser garantido").
 *
 * ASSINATURAS REAIS POR ALVO DE VIEW (PLANO-R-01 §2.2 — "exatamente os mesmos
 * argumentos posicionais que a função padrão correspondente recebe hoje",
 * confirmadas nos call sites de src/libraries/minijoomla/index.js):
 *   com_content.article    renderArticle(article, { link, categoryLink,
 *                                   timezone, componentParams, afterTitle })
 *   com_content.category   renderCategory(viewModel, { articleList, showFilter,
 *                                   children, categoryLink, filter, route, sort,
 *                                   direction, settings, link, listLink, articleLink,
 *                                   timezone, componentParams })
 *   com_content.categories  renderCategories(tree, { categoryLink })
 *   com_content.featured   renderFeatured(result, { siteName, siteDescription,
 *                                   settings, link, articleLink, timezone,
 *                                   componentParams })
 *   com_content.archive    renderArchive(result, { year, month, months, link,
 *                                   articleLink, timezone, componentParams })
 *   com_tags.tag           renderTag(viewModel, { settings, link, articleLink,
 *                                   timezone, componentParams })
 *   com_tags.tags          renderTagList(tags, { tagLink })
 *   com_finder.search      renderSearch(query, result, { link, articleLink,
 *                                   timezone, componentParams })
 *   module:<chave>         render(context) => string — o MESMO contexto e os
 *                           MESMOS parâmetros do módulo original; o invólucro,
 *                           título, posição, atribuição, CSS, bind e limpeza
 *                           continuam do núcleo/módulo original, e o layout
 *                           deve preservar os marcadores DOM exigidos por eles.
 * Preparação de conteúdo e plugins permanecem ANTES do desenho, como hoje: o
 * layout recebe o mesmo viewModel/contexto já preparado upstream.
 *
 * EXEMPLOS DE INTEGRAÇÃO PARA AS PRÓXIMAS FRENTES:
 *
 * 1) Site, view (fase 3 — em src/libraries/minijoomla/index.js, no ponto onde
 *    hoje se chama renderCategory/renderArticle/... via renderDeferred):
 *
 *    const index = buildTemplateLayoutIndex({ template: templateModule,
 *      catalog: metadata.layouts, registeredModuleKeys, onIssue: null });
 *    const ask = parseMenuPath(menuItemPath).viewLayout ?? '';
 *    const renderer = resolveLayoutRenderer({ index,
 *      target: VIEW_LAYOUT_TARGET_BY_ROUTE[location.route.name],
 *      requested: ask, original: renderCategory });
 *    // depois: renderDeferred = (prepare) => renderer(await prepare(vm), options);
 *    // mesma assinatura posicional de renderCategory — nenhum call site novo.
 *
 * 2) Site, módulo por instância (fase 3 — decisão da revisão adversarial:
 *    CAMPO INDEPENDENTE `moduleLayout` na LINHA de MiniJoomlaModuleInstances,
 *    camelCase do SharePoint `ModuleLayout`; `settingsJson` é parâmetro DA
 *    EXTENSÃO e chega INTEGRAL ao desenho — inclusive um `moduleLayout`
 *    legado DENTRO de settings é parâmetro LIVRE da extensão: nunca
 *    interpretado, nunca removido, sem adivinhar pelo catálogo e sem
 *    migração. `splitModuleLayoutSettings` e a antiga validação de colisão
 *    (`assertModuleLayoutSettingsKey`) NÃO participam deste caminho — a
 *    restrição de nomes reservados foi removida da instalação/revisão):
 *
 *    // resolveModuleEntries (dynamic-modules.js) propaga apenas string:
 *    const entry = { ..., moduleLayout: row.moduleLayout } // quando string
 *    // registry.js renderPosition empacota a escolha FORA do context:
 *    const renderer = resolveLayoutRenderer({ index,
 *      target: layoutTargetOfModuleKey(entry.name),
 *      requested: entry.moduleLayout ?? '', original: module.render });
 *    // renderer(context) — MESMA assinatura render(context) do módulo
 *    // original, com context.settings INTEGRAL; invólucro/chrome/bind
 *    // continuam do núcleo. Coluna ausente/'' = sem escolha → default do
 *    // template quando declarado → desenho original.
 *
 * 3) Menu/breadcrumbs do shell (fase 3, inclusive escopos híbridos): alvo
 *    'module:menu'/'module:breadcrumbs', sempre com requested '' ou 'default'.
 *
 * 4) Painel (fase 4): o seletor lista `readLayoutCatalog(catalog)` do template
 *    ativo; salvar usa `normalizeLayoutCatalog(values, { registeredModuleKeys })`
 *    (estrito; erros são ValidationError com mensagem própria) e grava
 *    `serializeLayoutCatalog(entries)` no envelope de metadados existente
 *    (template-metadata.js, fase 4) SEM truncar: o limite de 64 KiB do envelope
 *    é verificado aqui (`LAYOUT_WIRE_MAX_BYTES`) e a gravação excedente é
 *    recusada, nunca cortada. Valor órfão fora do catálogo é preservado na
 *    exibição e removido escolhendo o padrão (PLANO-R-01 §2.3).
 *
 * 5) Revisão de template (fase 4): cruzar o catálogo novo com o entrypoint novo
 *    antes do commit — `buildTemplateLayoutIndex({ template, catalog, onIssue })`
 *    devolve issues 'layout-function-missing' para declarações sem função
 *    correspondente; catálogo e entrypoint são atualizados no MESMO commit.
 *
 * PRECEDÊNCIA E FALLBACK (PLANO-R-01 §2.4), `resolveLayoutRenderer`:
 *   alternativa válida escolhida → `default` declarado pelo template → função
 *   original do núcleo/módulo. Valor ausente/inválido/removido tenta `default`
 *   e depois o original. Na execução, função que LANÇA ou RETORNA não-string é
 *   ignorada e o desenho ORIGINAL é usado naquela chamada, com aviso genérico
 *   fixo, sem dados de conteúdo; uma alternativa explicitamente escolhida que
 *   falha NÃO chama outro código de template: volta diretamente ao original.
 *   Erro do próprio desenho original não é engolido aqui: permanece o
 *   tratamento de falhas existente do runtime.
 */
import { ValidationError } from '../core/contracts.js';
import { LAYOUT_ROW_KEY } from '../modules/layout-row.js';
import { canonicalModuleKey } from './module-keys.js';

export const LAYOUT_NAME_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
export const DEFAULT_LAYOUT_NAME = 'default';
export const LAYOUT_MAX_TARGETS = 50;
export const LAYOUT_MAX_PER_TARGET = 50;
export const LAYOUT_LABEL_MAX_CHARS = 100;
export const LAYOUT_WIRE_MAX_BYTES = 64 * 1024;
export const MODULE_TARGET_PREFIX = 'module:';

/** Lista fechada dos alvos de view (PLANO-R-01 §2.2). */
export const VIEW_LAYOUT_TARGETS = Object.freeze([
  'com_content.article', 'com_content.category', 'com_content.categories',
  'com_content.featured', 'com_content.archive', 'com_tags.tag',
  'com_tags.tags', 'com_finder.search'
]);

/** Rota do site → alvo de view (home é a view featured, como hoje no index.js). */
export const VIEW_LAYOUT_TARGET_BY_ROUTE = Object.freeze({
  home: 'com_content.featured',
  article: 'com_content.article',
  category: 'com_content.category',
  categories: 'com_content.categories',
  tag: 'com_tags.tag',
  tags: 'com_tags.tags',
  search: 'com_finder.search',
  archive: 'com_content.archive'
});

/** Módulos embutidos no shell: alvos válidos em qualquer escopo, só `default`.
 * Chave canônica (mod_*) e antiga (kebab) de menu/breadcrumbs são ambas
 * aceitas como alvo; a canonização em resolveLayoutTarget as une. */
export const SHELL_MODULE_TARGETS = Object.freeze(['module:mod_menu', 'module:mod_breadcrumbs', 'module:menu', 'module:breadcrumbs']);

/* (R-01 §2.3 — decisão final: campo independente e parâmetro LIVRE) A escolha
 * de layout por instância NÃO persiste em settingsJson: vive no CAMPO
 * INDEPENDENTE `moduleLayout` da linha de MiniJoomlaModuleInstances
 * (camelCase do SharePoint `ModuleLayout`), e o `settingsJson` chega INTEGRAL
 * ao desenho. Com a escolha na própria coluna, o campo `moduleLayout` dentro
 * de settingsJson é LIVRE: a restrição de colisão contra parâmetros
 * declarados foi REMOVIDA da instalação/revisão (pacotes novos podem
 * declará-lo como parâmetro próprio sem recusa) e o runtime do site nunca
 * lê nem remove esse campo de settingsJson (valor preexistente é parâmetro
 * legado da própria extensão, preservado por completo). Os nomes abaixo
 * permanecem listados apenas como memória do contrato anterior; nenhum fluxo
 * exige hoje sua reserva. */
export const MODULE_LAYOUT_SETTINGS_KEY = 'moduleLayout';
export const MODULE_LAYOUT_SETTINGS_RESERVED_KEYS = Object.freeze([
  'moduleLayout', 'mjModuleLayout', 'mjModuleLayoutSelection', 'mjModuleLayoutChoice',
  'mjModuleLayoutOption', 'mjModuleLayoutStyle', 'mjModuleLayoutName',
  'mjModuleLayoutSetting', 'mjModuleLayoutOverride', 'mjModuleLayoutFinal'
]);

/*
 * (OBSOLETA no fluxo de R-01 final — mantida por compatibilidade de API.)
 * Com a decisão do campo independente (coluna `moduleLayout` da linha) e a
 * remoção da restrição de colisão pela frente do painel, `moduleLayout` em
 * settingsJson é parâmetro LIVRE da extensão: NENHUM fluxo de
 * instalação/revisão/seleção chama mais esta validação ou recusa pacotes
 * por declarar nomes da lista reservada. A função permanece pura e sem efeito
 * colateral para eventuais consumidores antigos do contrato; devolve
 * `{ key: MODULE_LAYOUT_SETTINGS_KEY }` quando nenhum nome conflita e
 * `{ conflict, message }` quando conflita — decisão de recusa pertence
 * inteiramente ao chamador. Pura, sem I/O.
 */
export function assertModuleLayoutSettingsKey(declaredParamNames) {
  const declared = new Set();
  const source = typeof declaredParamNames === 'string' ? [declaredParamNames] : declaredParamNames;
  if (source != null && typeof source[Symbol.iterator] === 'function') {
    for (const name of source) if (typeof name === 'string') declared.add(name);
  }
  const conflict = MODULE_LAYOUT_SETTINGS_RESERVED_KEYS.find((name) => declared.has(name));
  if (conflict !== undefined) {
    return { conflict, message: `O parâmetro "${conflict}" é reservado para a escolha de layout por instância; renomeie o parâmetro da extensão.` };
  }
  return { key: MODULE_LAYOUT_SETTINGS_KEY };
}

const VIEW_TARGETS = new Set(VIEW_LAYOUT_TARGETS);
const SHELL_MODULE_KEYS = new Set(['mod_menu', 'mod_breadcrumbs']);
const encoder = new TextEncoder();
const LAYOUT_ISSUE_WARN_MESSAGE = 'MINIJOOMLA: layout de template indisponível; usando o desenho padrão.';

/** Aviso genérico fixo usado por padrão em runtime: nunca dados de conteúdo. */
export function genericLayoutIssueWarn() {
  try { globalThis.console?.warn?.(LAYOUT_ISSUE_WARN_MESSAGE); } catch { /* o aviso não pode derrubar o desenho */ }
}

/** Nome de layout válido (`^[a-z][a-z0-9-]{0,39}$`) ou '' quando ausente/inválido. */
export function normalizeLayoutName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return LAYOUT_NAME_PATTERN.test(name) ? name : '';
}

/** Alvo `module:<chave>` a partir da chave do tipo; null quando vazia/não-string. */
export function layoutTargetOfModuleKey(key) {
  return typeof key === 'string' && key ? MODULE_TARGET_PREFIX + canonicalModuleKey(key) : null;
}

function registeredKeySet(registeredModuleKeys) {
  const set = new Set();
  const source = typeof registeredModuleKeys === 'string' ? [registeredModuleKeys] : registeredModuleKeys;
  if (source == null) return set;
  const symbolsOk = source; // Set/array/iterável; string foi embrulhada acima
  if (typeof symbolsOk[Symbol.iterator] !== 'function') return set;
  for (const key of symbolsOk) if (typeof key === 'string') set.add(key);
  return set;
}

/*
 * Resolve um alvo. Retorna descriptor `{ kind: 'view' }`,
 * `{ kind: 'module', moduleKey, embedded?, refused? }`, ou null quando o alvo
 * não é uma view da lista fechada nem `module:<chave registrada>`.
 * `module:mod_menu`/`module:mod_breadcrumbs` são sempre válidos (embutidos
 * no shell), inclusive escritos com a chave antiga (`module:menu`/
 * `module:breadcrumbs`); `module:mod_layout_row` é recusado nesta versão
 * (viabilidade da fase 2). Chave antiga de módulo nativo no alvo
 * (`module:articles-latest`) resolve como a canônica — o alvo devolvido é
 * sempre o canônico, para o template-runtime cruzar catálogo×funções.
 */
export function resolveLayoutTarget(target, { registeredModuleKeys = [] } = {}) {
  if (typeof target !== 'string') return null;
  if (VIEW_TARGETS.has(target)) return { kind: 'view' };
  if (!target.startsWith(MODULE_TARGET_PREFIX)) return null;
  const moduleKey = canonicalModuleKey(target.slice(MODULE_TARGET_PREFIX.length));
  if (!moduleKey || typeof moduleKey !== 'string') return null;
  if (SHELL_MODULE_KEYS.has(moduleKey)) return { kind: 'module', moduleKey, embedded: true };
  if (moduleKey === LAYOUT_ROW_KEY) return { kind: 'module', moduleKey, refused: true };
  return registeredKeySet(registeredModuleKeys).has(moduleKey) ? { kind: 'module', moduleKey } : null;
}

/* Objetos de dados: protótipo Object.prototype ou null, nunca lista.
 * Reflexão tolerante (R-01): objetos Proxy hostis podem lançar em qualquer
 * trap (getOwnPropertyDescriptor, getPrototypeOf, ownKeys...); toda reflexão
 * do scan passa pelos helpers `safe*` abaixo — exceção vira "não é dado" com
 * issue fixo, nunca uma exceção vazando do contrato de leitura. */
const REFLECTION_HOSTILE = Symbol('reflection-hostile');

function safeReflect(fn) {
  try { return { value: fn() }; } catch { return { hostile: REFLECTION_HOSTILE }; }
}

function plainData(value) {
  const proto = safeReflect(() => Object.getPrototypeOf(value));
  if (proto.hostile === REFLECTION_HOSTILE) return REFLECTION_HOSTILE;
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(proto.value);
}

/* Valor de propriedade PRÓPRIA, enumerável e de dados; símbolo ACCESSOR marca
 * modo recusado (getter/setter NUNCA invocados); HOSTILE marca trap que lança
 * (Proxy com getOwnPropertyDescriptor throw, por exemplo); demais = undefined. */
const ACCESSOR = Symbol('accessor');
function ownDataField(owner, key) {
  if (owner === null || typeof owner !== 'object' || typeof key !== 'string') return undefined;
  const descriptor = safeReflect(() => Object.getOwnPropertyDescriptor(owner, key));
  if (descriptor.hostile === REFLECTION_HOSTILE) return REFLECTION_HOSTILE;
  if (!descriptor.value) return undefined;
  const found = descriptor.value;
  if (!('value' in found)) return ACCESSOR;
  return found.enumerable ? found.value : undefined;
}

/* Nomes/símbolos próprios; hosts com trap ownKeys lançando devolve null. */
function ownNames(value) {
  const names = safeReflect(() => Object.getOwnPropertyNames(value));
  if (names.hostile === REFLECTION_HOSTILE) return null;
  return names.value;
}
function ownSymbols(value) {
  const symbols = safeReflect(() => Object.getOwnPropertySymbols(value));
  if (symbols.hostile === REFLECTION_HOSTILE) return null;
  return symbols.value;
}

function defineData(target, key, value) {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

function frozenTargets(map) {
  for (const key of Object.getOwnPropertyNames(map)) Object.freeze(ownDataField(map, key));
  return Object.freeze(map);
}

/* Coletor de issues: objetos de dados congelados `{ code, target?, name? }`,
 * códigos fixos, payloads apenas com identificadores do pacote (nunca o valor
 * ESCOLHIDO nem conteúdo). `sink` opcional; nunca derruba a leitura. */
function issueSink(onIssue, fallback = null) {
  const issues = [];
  const report = (issue) => {
    const frozen = Object.freeze({ ...issue });
    issues.push(frozen);
    const sink = typeof onIssue === 'function' ? onIssue : onIssue === null ? null : fallback;
    if (!sink) return;
    try { sink(frozen); } catch { /* observador não pode derrubar o desenho */ }
  };
  return { issues, report };
}

/* `constructor.name` para recusar async/generator/async-generator: leitura
 * tolerante — Proxy com trap em `constructor` é tratado como função comum
 * (o runtime segura a execução; classificação abortada sem lançar). */
function functionKind(value) {
  const kind = safeReflect(() => value?.constructor?.name);
  return kind.hostile === REFLECTION_HOSTILE ? undefined : kind.value;
}

/* Leitura tolerante do export `layouts`: devolve mapa alvo→(nome→função) com
 * protótipo nulo (sem poluição), aplicando limites e restrições de alvo/nome.
 * Nunca lança, nunca invoca acessores, nunca chama as funções lidas; objetos
 * Proxy hostis (traps lançando) geram issues `layout-entry-hostile` e são
 * pulados — a leitura continua. */
function scanTemplateLayoutFunctions(template, registeredModuleKeys, report) {
  const targets = Object.create(null);
  if (!template || typeof template !== 'object') return targets;
  const exportDescriptor = safeReflect(() => Object.getOwnPropertyDescriptor(template, 'layouts'));
  if (exportDescriptor.hostile === REFLECTION_HOSTILE) { report({ code: 'layout-entry-hostile' }); return targets; }
  if (!exportDescriptor.value) return targets;
  if (!('value' in exportDescriptor.value)) { report({ code: 'layout-export-not-data' }); return targets; }
  const layouts = exportDescriptor.value.value;
  if (layouts === undefined || layouts === null) return targets;
  const layoutsShape = plainData(layouts);
  if (layoutsShape === REFLECTION_HOSTILE) { report({ code: 'layout-entry-hostile' }); return targets; }
  if (!layoutsShape) { report({ code: 'layouts-not-object' }); return targets; }
  const symbols = ownSymbols(layouts);
  if (symbols === null) { report({ code: 'layout-entry-hostile' }); return targets; }
  if (symbols.length) report({ code: 'layout-symbol-key' });
  const targetNames = ownNames(layouts);
  if (targetNames === null) { report({ code: 'layout-entry-hostile' }); return targets; }

  let targetCount = 0;
  let targetsLimitReported = false;
  for (const rawTarget of targetNames) {
    const descriptor = ownDataField(layouts, rawTarget);
    if (descriptor === REFLECTION_HOSTILE) { report({ code: 'layout-entry-hostile', target: rawTarget }); continue; }
    if (descriptor === ACCESSOR || descriptor === undefined) {
      report({ code: 'layout-entry-not-data', target: rawTarget });
      continue;
    }
    const info = resolveLayoutTarget(rawTarget, { registeredModuleKeys });
    if (info === null) { report({ code: 'layout-target-invalid', target: rawTarget }); continue; }
    if (info.refused === true) { report({ code: 'layout-target-refused', target: rawTarget }); continue; }
    // Aliases do mesmo módulo compartilham um único alvo e seus limites.
    const indexedTarget = info.kind === 'module' ? MODULE_TARGET_PREFIX + info.moduleKey : info.kind === 'view' ? rawTarget : null;
    if (indexedTarget === null) continue;
    const previous = ownDataField(targets, indexedTarget);
    if (!previous && targetCount >= LAYOUT_MAX_TARGETS) {
      if (!targetsLimitReported) { report({ code: 'layout-targets-limit' }); targetsLimitReported = true; }
      continue;
    }
    const map = descriptor;
    const mapShape = plainData(map);
    if (mapShape === REFLECTION_HOSTILE) { report({ code: 'layout-entry-hostile', target: rawTarget }); continue; }
    if (!mapShape) { report({ code: 'layout-map-not-object', target: rawTarget }); continue; }

    const nameKeys = ownNames(map);
    if (nameKeys === null) { report({ code: 'layout-entry-hostile', target: rawTarget }); continue; }
    const names = Object.assign(Object.create(null), previous ?? {});
    let nameCount = Object.getOwnPropertyNames(names).length;
    let added = 0;
    let namesLimitReported = false;
    for (const rawName of nameKeys) {
      const nameDescriptor = ownDataField(map, rawName);
      if (nameDescriptor === REFLECTION_HOSTILE) { report({ code: 'layout-entry-hostile', target: rawTarget, name: typeof rawName === 'string' ? rawName : undefined }); continue; }
      if (nameDescriptor === ACCESSOR || nameDescriptor === undefined) {
        report({ code: 'layout-entry-not-data', target: rawTarget, name: typeof rawName === 'string' ? rawName : undefined });
        continue;
      }
      const name = normalizeLayoutName(rawName);
      if (!name) { report({ code: 'layout-name-invalid', target: rawTarget, name: rawName }); continue; }
      if (info.embedded === true && name !== DEFAULT_LAYOUT_NAME) {
        report({ code: 'layout-shell-alternative', target: rawTarget, name });
        continue;
      }
      if (Object.hasOwn(names, name)) { report({ code: 'layout-name-duplicate', target: rawTarget, name }); continue; }
      if (nameCount >= LAYOUT_MAX_PER_TARGET) {
        if (!namesLimitReported) { report({ code: 'layout-names-limit', target: rawTarget }); namesLimitReported = true; }
        continue;
      }
      const fn = nameDescriptor;
      if (typeof fn !== 'function') { report({ code: 'layout-not-function', target: rawTarget, name }); continue; }
      const kind = functionKind(fn);
      if (kind === 'AsyncFunction' || kind === 'GeneratorFunction' || kind === 'AsyncGeneratorFunction') {
        report({ code: 'layout-not-synchronous', target: rawTarget, name });
        continue;
      }
      defineData(names, name, fn);
      nameCount += 1;
      added += 1;
    }
    if (added) {
      Object.freeze(names);
      // Alvo canonizado: manifesto/entrypoint escritos com chave antiga
      // (`module:articles-latest`) indexam pela canônica, a MESMA forma que
      // layoutTargetOfModuleKey(name) usa para procurar em runtime. Alvos de
      // VIEW não têm moduleKey e permanecem como gravados.
      defineData(targets, indexedTarget, names);
      if (!previous) targetCount += 1;
    }
  }
  return targets;
}

/*
 * Export `layouts` do entrypoint, normalizado com leitura tolerante. Sem
 * inconsistências de pacote e sem código avaliado; issues agrupam códigos fixos
 * (`layout-export-not-data`, `layouts-not-object`, `layout-target-invalid`,
 * `layout-target-refused`, `layout-shell-alternative`, `layout-name-invalid`,
 * `layout-name-duplicate`, `layout-not-function`, `layout-not-synchronous`,
 * `layout-map-not-object`, `layout-entry-not-data`, `layout-symbol-key`,
 * `layout-targets-limit`, `layout-names-limit`, `layout-entry-hostile` — Proxy
 * hostil/trap lançando, pulado sem interromper a leitura). Pacote sem
 * `layouts` é o caso normal: alvos vazios, nenhum issue.
 */
export function readTemplateLayouts(template, { registeredModuleKeys = [], onIssue = null } = {}) {
  const { issues, report } = issueSink(onIssue);
  const targets = scanTemplateLayoutFunctions(template, registeredModuleKeys, report);
  return Object.freeze({ targets: frozenTargets(targets), issues: Object.freeze(issues) });
}

/* Valida uma entrada de catálogo. Sem issues; retorna { entry } ou { problem }
 * com código fixo e mensagem de ValidationError para a gravação estrita.
 * Reflection-hostile (Proxy com trap lançando) recusa a entrada com o mesmo
 * código da gravação estrita, sem propagar a exceção do trap. */
function checkCatalogEntry(raw, registeredModuleKeys) {
  const shape = plainData(raw);
  if (shape === REFLECTION_HOSTILE) return { problem: { code: 'layout-entry-hostile', message: 'Declaração de layout não pode ser lida com segurança (objeto hostil).' } };
  if (!shape) return { problem: { code: 'layout-catalog-entry-invalid', message: 'Declaração de layout deve ser um objeto com target, name e label.' } };
  const symbols = ownSymbols(raw);
  if (symbols === null) return { problem: { code: 'layout-entry-hostile', message: 'Declaração de layout não pode ser lida com segurança (objeto hostil).' } };
  if (symbols.length) return { problem: { code: 'layout-symbol-key', message: 'Declaração de layout não deve conter chaves simbolizadas.' } };

  const rawTarget = ownDataField(raw, 'target');
  if (rawTarget === REFLECTION_HOSTILE) return { problem: { code: 'layout-entry-hostile', message: 'Declaração de layout não pode ser lida com segurança (objeto hostil).' } };
  if (rawTarget === ACCESSOR) return { problem: { code: 'layout-entry-not-data', message: 'target deve ser uma propriedade de dados.' } };
  if (typeof rawTarget !== 'string') return { problem: { code: 'layout-target-invalid', message: 'target deve ser um identificador de layout válido (view da lista fechada ou module:<tipo registrado>).' } };
  const info = resolveLayoutTarget(rawTarget, { registeredModuleKeys });
  if (info === null) return { problem: { code: 'layout-catalog-target-invalid', message: `target desconhecido ou não registrado: ${rawTarget}.` } };
  if (info.refused === true) return { problem: { code: 'layout-target-refused', message: 'O alvo module:layout-row não é suportado nesta versão.' } };

  const rawName = ownDataField(raw, 'name');
  if (rawName === REFLECTION_HOSTILE) return { problem: { code: 'layout-entry-hostile', message: 'Declaração de layout não pode ser lida com segurança (objeto hostil).' } };
  if (rawName === ACCESSOR) return { problem: { code: 'layout-entry-not-data', message: 'name deve ser uma propriedade de dados.' } };
  const name = normalizeLayoutName(rawName);
  if (!name) return { problem: { code: 'layout-name-invalid', message: 'name deve ter de 1 a 40 caracteres minúsculos, começando com letra (letras, dígitos e hífen).' } };
  if (info.embedded === true && name !== DEFAULT_LAYOUT_NAME) {
    return { problem: { code: 'layout-shell-alternative', message: 'Módulos embutidos no shell (menu, breadcrumbs) só aceitam o layout default.' } };
  }

  const rawLabel = ownDataField(raw, 'label');
  if (rawLabel === REFLECTION_HOSTILE) return { problem: { code: 'layout-entry-hostile', message: 'Declaração de layout não pode ser lida com segurança (objeto hostil).' } };
  if (rawLabel === ACCESSOR) return { problem: { code: 'layout-entry-not-data', message: 'label deve ser uma propriedade de dados.' } };
  if (typeof rawLabel !== 'string') return { problem: { code: 'layout-label-invalid', message: 'label deve ser um texto de 1 a 100 caracteres.' } };
  const label = rawLabel.trim();
  if (!label || label.length > LAYOUT_LABEL_MAX_CHARS) {
    return { problem: { code: 'layout-label-invalid', message: 'label deve ser um texto de 1 a 100 caracteres.' } };
  }
  // Catálogo também canoniza o alvo de módulo: a mesma forma que o índice
  // do scan usa; alvos de view permanecem exatamente como gravados.
  const catalogTarget = info.kind === 'module' ? MODULE_TARGET_PREFIX + info.moduleKey : rawTarget;
  return { entry: Object.freeze({ target: catalogTarget, name, label }) };
}

function parseCatalogShape(value) {
  if (value === undefined || value === null || value === '') return { list: [] };
  if (typeof value === 'string') {
    try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? { list: parsed } : { problem: { code: 'layout-catalog-not-list', message: 'layouts deve ser uma lista JSON de { target, name, label }.' } }; }
    catch { return { problem: { code: 'layout-catalog-json', message: 'layouts deve ser uma lista JSON válida.' } }; }
  }
  if (Array.isArray(value)) return { list: value };
  return { problem: { code: 'layout-catalog-not-list', message: 'layouts deve ser uma lista JSON de { target, name, label }.' } };
}

/* Meta do problema de uma entrada bruta, para issue: só identificadores do
 * pacote, nunca valores de conteúdo; getters nunca são invocados. */
function catalogProblem(raw, result, index) {
  const issue = { code: result.problem.code };
  if (Number.isSafeInteger(index)) issue.index = index;
  if (plainData(raw)) {
    const target = ownDataField(raw, 'target');
    const name = ownDataField(raw, 'name');
    if (typeof target === 'string') issue.target = target;
    if (typeof name === 'string') issue.name = name;
  }
  return issue;
}

/* Leitura tolerante do catálogo declarado (runtime/painel): entradas inválidas
 * são puladas com issue por código; duplicatas e limites mantêm a primeira e
 * registram o problema; nunca lança — inclusive com listas/entradas Proxy
 * hostis (`layout-entry-hostile`, puladas sem interromper). */
function scanCatalogEntries(catalog, registeredModuleKeys, report) {
  const shape = parseCatalogShape(catalog);
  if (shape.problem) { const { message, ...issue } = shape.problem; report(issue); return []; }
  const entries = [];
  const seen = new Set();
  const perTarget = Object.create(null);
  let targetsLimitReported = false;
  const namesLimitReported = new Set();
  const length = safeReflect(() => shape.list.length);
  if (length.hostile === REFLECTION_HOSTILE) { report({ code: 'layout-entry-hostile' }); return entries; }
  for (let index = 0; index < length.value; index += 1) {
    const raw = ownDataField(shape.list, String(index));
    if (raw === REFLECTION_HOSTILE) { report({ code: 'layout-entry-hostile', index }); continue; }
    if (raw === ACCESSOR) { report({ code: 'layout-entry-not-data', index }); continue; }
    const checked = raw === undefined
      ? { problem: { code: 'layout-catalog-entry-invalid' } }
      : checkCatalogEntry(raw, registeredModuleKeys);
    if (checked.problem) { report(catalogProblem(raw, checked, index)); continue; }
    const entry = checked.entry;
    const pairKey = `${entry.target}\u0000${entry.name}`;
    if (seen.has(pairKey)) { report({ code: 'layout-catalog-duplicate', target: entry.target, name: entry.name }); continue; }
    const targetCount = ownDataField(perTarget, entry.target);
    if (!Object.hasOwn(perTarget, entry.target) && Object.getOwnPropertyNames(perTarget).length >= LAYOUT_MAX_TARGETS) {
      if (!targetsLimitReported) { report({ code: 'layout-targets-limit' }); targetsLimitReported = true; }
      continue;
    }
    if (targetCount !== undefined && targetCount >= LAYOUT_MAX_PER_TARGET) {
      if (!namesLimitReported.has(entry.target)) { report({ code: 'layout-names-limit', target: entry.target }); namesLimitReported.add(entry.target); }
      continue;
    }
    seen.add(pairKey);
    defineData(perTarget, entry.target, (targetCount ?? 0) + 1);
    entries.push(entry);
  }
  return entries;
}

/* Catálogo declarado em forma tolerante, com issues por código fixo
 * (`layout-catalog-json`, `layout-catalog-not-list`, `layout-catalog-entry-invalid`,
 * `layout-catalog-target-invalid`, `layout-target-refused`, `layout-shell-alternative`,
 * `layout-name-invalid`, `layout-label-invalid`, `layout-entry-not-data`,
 * `layout-symbol-key`, `layout-catalog-duplicate`, `layout-targets-limit`,
 * `layout-names-limit`, `layout-entry-hostile`). Pacote sem catálogo é o caso
 * normal: lista vazia, nenhum issue. */
export function readLayoutCatalog(catalog, { registeredModuleKeys = [], onIssue = null } = {}) {
  const { issues, report } = issueSink(onIssue);
  const entries = scanCatalogEntries(catalog, registeredModuleKeys, report);
  return Object.freeze({ entries: Object.freeze(entries), issues: Object.freeze(issues) });
}

/** Serialização canônica do catálogo normalizado (para o envelope de metadados). */
export function serializeLayoutCatalog(entries) {
  if (!Array.isArray(entries)) throw new TypeError('Catálogo de layouts deve ser uma lista de entradas normalizadas.');
  return JSON.stringify(entries.map((entry) => {
    const target = ownDataField(entry, 'target');
    const name = ownDataField(entry, 'name');
    const label = ownDataField(entry, 'label');
    if (typeof target !== 'string' || typeof name !== 'string' || typeof label !== 'string') {
      throw new TypeError('Catálogo de layouts deve conter somente entradas normalizadas.');
    }
    return { target, name, label };
  }));
}

/*
 * Validação ESTRITA da gravação (descoberta/revisão/painel, PLANO-R-01 §2.5:
 * "Leitura tolerante, validação estrita na gravação"). Aceita lista ou JSON;
 * rejeita duplicatas, alvos não registrados, module:layout-row, alternativas
 * em módulos embutidos, rótulos fora de 1–100 e limites de contagem. O limite
 * de 64 KiB do envelope é verificado no catálogo serializado: recusa, nunca
 * trunca. Erros são ValidationError com mensagem própria, sem dados de
 * conteúdo. Entradas resultantes: objetos congelados { target, name, label }.
 */
export function normalizeLayoutCatalog(catalog, { registeredModuleKeys = [] } = {}) {
  const shape = parseCatalogShape(catalog);
  if (shape.problem) throw new ValidationError(shape.problem.message);
  const entries = [];
  const seen = new Set();
  const perTarget = Object.create(null);
  const length = safeReflect(() => shape.list.length);
  if (length.hostile === REFLECTION_HOSTILE) throw new ValidationError('Catálogo de layouts não pode ser lido com segurança (lista hostil).');
  for (let index = 0; index < length.value; index += 1) {
    const raw = ownDataField(shape.list, String(index));
    if (raw === REFLECTION_HOSTILE) throw new ValidationError(`Declaração de layout não pode ser lida com segurança (índice ${index}).`);
    if (raw === ACCESSOR) throw new ValidationError('target, name e label devem ser propriedades de dados.');
    const checked = raw === undefined ? { problem: { code: 'layout-catalog-entry-invalid', message: `Declaração de layout ausente no índice ${index}.` } } : checkCatalogEntry(raw, registeredModuleKeys);
    if (checked.problem) throw new ValidationError(checked.problem.message);
    const entry = checked.entry;
    const pairKey = `${entry.target}\u0000${entry.name}`;
    if (seen.has(pairKey)) throw new ValidationError(`Layout duplicado no catálogo: ${entry.target}/${entry.name}.`);
    const targetCount = ownDataField(perTarget, entry.target);
    const perTargetNames = ownNames(perTarget);
    if (targetCount === undefined && perTargetNames === null) throw new ValidationError('Catálogo de layouts não pode ser lido com segurança (lista hostil).');
    if (targetCount === undefined && perTargetNames.length >= LAYOUT_MAX_TARGETS) {
      throw new ValidationError('Catálogo de layouts aceita no máximo 50 alvos.');
    }
    if (targetCount !== undefined && targetCount >= LAYOUT_MAX_PER_TARGET) {
      throw new ValidationError(`Catálogo de layouts aceita no máximo 50 layouts por alvo: ${entry.target}.`);
    }
    seen.add(pairKey);
    defineData(perTarget, entry.target, (targetCount ?? 0) + 1);
    entries.push(entry);
  }
  const wire = serializeLayoutCatalog(entries);
  if (encoder.encode(wire).length > LAYOUT_WIRE_MAX_BYTES) {
    throw new ValidationError('Catálogo de layouts excede o envelope de 64 KiB; reduza as declarações.');
  }
  return Object.freeze(entries);
}

/*
 * Interseção declarada × real (PLANO-R-01 §2.1 e §2.4): cruza o export
 * `layouts` do entrypoint com o catálogo declarado. SOMENTE correspondências
 * válidas (alvo+nome com função presente nos dois lados) são elegíveis; ausência
 * ou inconsistência fica fora do índice e gera issue para aviso genérico
 * (`layout-function-missing`, `layout-catalog-missing`). Em runtime, o padrão
 * de aviso é o genérico fixo (console.warn), sobrescreva com `onIssue` ou
 * silencie com `onIssue: null`.
 */
export function buildTemplateLayoutIndex({ template, catalog, registeredModuleKeys = [], onIssue } = {}) {
  const { issues, report } = issueSink(onIssue, genericLayoutIssueWarn);
  const functions = scanTemplateLayoutFunctions(template, registeredModuleKeys, report);
  const entries = scanCatalogEntries(catalog, registeredModuleKeys, report);

  const targets = Object.create(null);
  let matches = 0;
  for (const entry of entries) {
    const byTarget = ownDataField(functions, entry.target);
    const render = ownDataField(byTarget, entry.name);
    if (typeof render !== 'function') {
      report({ code: 'layout-function-missing', target: entry.target, name: entry.name });
      continue;
    }
    let map = ownDataField(targets, entry.target);
    if (!map) { map = Object.create(null); defineData(targets, entry.target, map); }
    defineData(map, entry.name, Object.freeze({ render, label: entry.label }));
    matches += 1;
  }
  const functionNames = ownNames(functions);
  if (functionNames === null) report({ code: 'layout-entry-hostile' });
  else if (!matches && functionNames.length) {
    report({ code: 'layout-catalog-missing' });
  }
  return Object.freeze({ targets: frozenTargets(targets), issues: Object.freeze(issues) });
}

/*
 * Seleção e precedência de desenho seguro (PLANO-R-01 §2.4).
 *
 * Devolve a função de desenho a chamar com a MESMA assinatura posicional do
 * original: (1) alternativa válida escolhida; (2) `default` declarado pelo
 * template; (3) a própria função original (devolvida sem envólucro quando não
 * há candidato — identidade preservada). Quando há candidato, a função
 * devolvida isola cada chamada: candidato que lança ou retorna não-string é
 * ignorado e o ORIGINAL é usado naquela chamada (aviso genérico fixo via
 * `warn`; `warn: null` silencia; padrão: console.warn). Alternativa escolhida
 * que falha NÃO tenta o `default` do template: volta diretamente ao original.
 * Erros do original NÃO são capturados: permanece o tratamento existente.
 */
export function resolveLayoutRenderer({ index, target, requested, original, warn } = {}) {
  if (typeof original !== 'function') throw new TypeError('Desenho original obrigatório como fallback do alvo.');
  // F1a: alvo escrito com a chave antiga (`module:articles-latest`) resolve
  // como o canônico (`module:mod_articles_latest`), a mesma canonização do
  // índice — chaves antigas continuam selecionáveis em runtime.
  const canonicalTarget = typeof target === 'string' && target.startsWith(MODULE_TARGET_PREFIX)
    ? MODULE_TARGET_PREFIX + canonicalModuleKey(target.slice(MODULE_TARGET_PREFIX.length))
    : target;
  const fetchEntry = (name) => {
    if (typeof canonicalTarget !== 'string' || typeof name !== 'string') return undefined;
    const byTarget = ownDataField(index, 'targets');
    const map = ownDataField(byTarget, canonicalTarget);
    const entry = ownDataField(map, name);
    return entry && typeof entry === 'object' ? entry : undefined;
  };
  const requestedName = normalizeLayoutName(requested);
  let candidate;
  const chosenRender = ownDataField(fetchEntry(requestedName), 'render');
  if (typeof chosenRender === 'function') candidate = chosenRender;
  if (candidate === undefined) {
    const defaultRender = ownDataField(fetchEntry(DEFAULT_LAYOUT_NAME), 'render');
    if (typeof defaultRender === 'function') candidate = defaultRender;
  }
  if (candidate === undefined) return original;
  const notify = (code) => {
    const sink = typeof warn === 'function' ? warn : warn === null ? null : genericLayoutIssueWarn;
    if (!sink) return;
    try { sink(Object.freeze({ code })); } catch { /* o aviso não pode derrubar o desenho */ }
  };
  return function drawWithLayout(...args) {
    let html;
    try { html = candidate(...args); } catch { notify('layout-draw-failed'); return original(...args); }
    if (typeof html !== 'string') { notify('layout-draw-invalid'); return original(...args); }
    return html;
  };
}

/*
 * (R-01 §2.3 — decisão da revisão adversarial: campo independente) Este
 * helper é SEM USO no caminho de instância do runtime do site: a escolha
 * de layout por instância vem do campo `moduleLayout` da LINHA de
 * MiniJoomlaModuleInstances, e o `settingsJson` chega INTEGRAL ao desenho.
 * Mantido como utilidade pura DOCUMENTADA para consumidores do contrato
 * (ex.: painel exibindo valores de envelope antigos em telas de auditoria):
 * devolve `settings` SEM a chave indicada (cópia própria de dados,
 * preservando chaves como `__proto__` como dados, acessores nunca
 * invocados) e `moduleLayout` com o valor bruto ('' quando ausente).
 * A validação de nome acontece na resolução, não aqui; chave não-string é
 * erro de contrato (TypeError), não no-op silencioso.
 */
export function splitModuleLayoutSettings(settings, key = MODULE_LAYOUT_SETTINGS_KEY) {
  if (typeof key !== 'string' || !key) throw new TypeError('A chave reservada de moduleLayout deve ser uma string não vazia.');
  const settingsShape = plainData(settings);
  if (settingsShape !== true) return Object.freeze({ settings, moduleLayout: '' });
  const rest = {};
  let moduleLayout = '';
  const names = ownNames(settings);
  if (names === null) return Object.freeze({ settings: rest, moduleLayout: '' });
  for (const name of names) {
    const descriptor = safeReflect(() => Object.getOwnPropertyDescriptor(settings, name));
    if (descriptor.hostile === REFLECTION_HOSTILE) continue;
    const found = descriptor.value;
    if (!found || !('value' in found) || !found.enumerable) continue;
    if (name === key) { moduleLayout = found.value; continue; }
    defineData(rest, name, found.value);
  }
  return Object.freeze({ settings: rest, moduleLayout });
}

/*
 * (Removido em R-01, decisão da revisão adversarial): a chave NUNCA mais é
 * escolhida dinamicamente por leitura. `selectModuleLayoutSettingsKey` quebrava
 * a estabilidade site×painel (conjuntos de nomes divergentes) e, com nomes
 * persistidos na varredura, fazia a chave "fugir" a cada adoção — escolhas
 * salvas viravam parâmetros de extensão (roubo) e módulos liam `''`
 * (fallback silencioso). No lugar veio primeiro `assertModuleLayoutSettingsKey`,
 * com recusa de pacote conflitante na instalação/revisão. (Estado FINAL de R-01:
 * com a escolha na COLUNA `moduleLayout` da linha e o campo em settingsJson
 * LIVRE como parâmetro de extensão, essa recusa também foi removida —
 * `assertModuleLayoutSettingsKey` ficou obsoleta, documentada acima, e o
 * runtime do site não lê nem remove `moduleLayout` de settingsJson.)
 */
