/*
 * Carregamento dinâmico de módulos/plugins descobertos — extensões já
 * REGISTRADAS em MiniJoomlaExtensions (nunca lê a pasta de descoberta
 * diretamente; isso é extension-discovery-service.js, usado só pelo
 * painel administrativo). Equivalente de runtime ao fato de uma extensão
 * Joomla já instalada/ativada ser carregada ao montar a página.
 *
 * Cada par extensionKey/entryPointUrl é importado no máximo uma vez por
 * loader (cache em memória via `attempted`), inclusive após reativação.
 * Plugins gerenciados são reconciliados a cada navegação; falhas de import
 * ou contrato são isoladas (módulos resolvem `false`, plugins são omitidos):
 * o slot correspondente não é renderizado, sem interromper a
 * navegação (mesmo princípio de `modules/registry.js` render(): um módulo
 * com defeito não pode derrubar o resto do shell).
 */
import { moduleAssignmentMatches } from '../application/module-assignment.js';
import { isWellFormedPositionName, templatePositions } from '../application/extension-input.js';
import { isCssColor } from '../application/declared-params.js';
import { canonicalModuleKey } from '../application/module-keys.js';
import { LAYOUT_ROW_KEY, layoutRowColumnCount, layoutRowColumns } from './layout-row.js';

export const DEFAULT_IMPORT = (url) => import(url);

function canonicalParams(value) {
  if (Array.isArray(value)) return value.map(canonicalParams);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalParams(value[key])]));
  return value;
}

function pluginOrdering(value) {
  try { const number = Number(value); return Number.isFinite(number) ? number : 0; } catch { return 0; }
}

function pluginConfigurations(extensions) {
  const entries = (Array.isArray(extensions) ? extensions : []).filter((extension) => extension?.type === 'Plugin' && extension.enabled !== false
    && typeof extension.key === 'string' && extension.key.trim() && typeof extension.entryPointUrl === 'string' && extension.entryPointUrl.trim());
  const ordered = entries.map((extension) => {
    const params = canonicalParams(safeParseSettings(extension.paramsJson) ?? {});
    const ordering = pluginOrdering(extension.ordering);
    return { key: extension.key, entryPointUrl: extension.entryPointUrl, params, ordering,
      signature: JSON.stringify([extension.key, extension.entryPointUrl, params, ordering]) };
  }).sort((left, right) => left.ordering - right.ordering || left.key.localeCompare(right.key) || left.signature.localeCompare(right.signature));
  // Dados públicos corrompidos não passam pelo parser admin: ignora linhas
  // inválidas e mantém só a última assinatura na ordenação acima por key.
  return [...new Map(ordered.map((entry) => [entry.key, entry])).values()].sort((left, right) => left.ordering - right.ordering || left.key.localeCompare(right.key));
}

function extensionByKey(extensions, key, type) {
  return (Array.isArray(extensions) ? extensions : []).find((extension) => extension.key === key && extension.type === type && extension.enabled !== false);
}

export function createExtensionLoader({ importModule = DEFAULT_IMPORT, onError = ({ key }) => console.warn(`MINIJOOMLA: falha ao carregar extensão "${key}".`) } = {}) {
  const attempted = new Map();
  const moduleStates = new WeakMap();
  const pluginStates = new WeakMap();
  let pluginRevision = 0;

  /* Invalida trabalho pendente sem remover/finalizar registros; o stop do host cuida do lifecycle existente. */
  function cancelPendingPlugins() { pluginRevision += 1; }

  function once(key, run) {
    if (!attempted.has(key)) attempted.set(key, Promise.resolve().then(run));
    return attempted.get(key);
  }

  /*
   * Garante que `extensionKey` esteja registrado em `moduleRegistry` antes
   * de renderizar — nunca toca módulos nativos (já registrados em
   * createApplication, `moduleRegistry.has(extensionKey)` já é `true`
   * para eles, então esta função não faz nada e devolve `true`
   * imediatamente, sem nenhum import).
   */
  async function ensureModuleRegistered(moduleRegistry, extensionKey, extensions) {
    if (!moduleStates.has(moduleRegistry)) moduleStates.set(moduleRegistry, { managed: new Map(), revisions: new Map() });
    const state = moduleStates.get(moduleRegistry);
    const revision = (state.revisions.get(extensionKey) ?? 0) + 1;
    state.revisions.set(extensionKey, revision);
    const pendingRevision = pluginRevision;
    // F1a: um registro de extensão gravado com a chave antiga (`articles-latest`)
    // continua desligando o nativo canônico (`mod_articles_latest`) quando enabled:false.
    const records = Array.isArray(extensions) ? extensions : [];
    const legacyFeaturedOwned = records.some((extension) => extension.type === 'Module' && extension.key === 'articles-featured');
    const record = records.find((extension) => extension.type === 'Module' && (extension.key === extensionKey ||
      (!(legacyFeaturedOwned && (extension.key === 'articles-featured' || extensionKey === 'articles-featured')) && canonicalModuleKey(extension.key) === canonicalModuleKey(extensionKey))));
    if (record?.enabled === false) return false;
    // Only static/native registrations are outside this loader's ownership.
    if (moduleRegistry.has(extensionKey) && !state.managed.has(extensionKey)) return true;
    const extension = extensionByKey(extensions, extensionKey, 'Module');
    if (!extension) {
      onError({ key: extensionKey, phase: 'module-registration' });
      return false;
    }
    if (moduleRegistry.has(extensionKey) && state.managed.get(extensionKey) === extension.entryPointUrl) return true;
    const loaded = await once(`module:${extensionKey}:${extension.entryPointUrl}`, async () => {
      try {
        return await importModule(extension.entryPointUrl);
      } catch (error) {
        onError({ key: extensionKey, phase: 'module-import', error });
        return null;
      }
    });
    if (!loaded || state.revisions.get(extensionKey) !== revision || pendingRevision !== pluginRevision) return false;
    try {
      moduleRegistry.register(extensionKey, loaded.default ?? loaded);
      state.managed.set(extensionKey, extension.entryPointUrl);
      return true;
    } catch (error) {
      onError({ key: extensionKey, phase: 'module-registration', error });
      return false;
    }
  }

  /*
   * Reconcilia somente plugins registrados por este loader. A assinatura
   * key/url/params/ordering evita finalize/init em navegações sem mudança.
   * Mudanças e remoções finalizam o registro anterior antes de substituí-lo;
   * novos registros inicializam via callbacks do host. Imports são concorrentes
   * e cacheados, mas commits/lifecycle são serializados por manager, com revisão
   * latest-wins. Uma remoção já iniciada termina mesmo se ficar obsoleta, para
   * não deixar um registro finalizado ser reutilizado pela revisão seguinte.
   * O manager mantém finalize idempotente por registro enquanto onRemove aguarda,
   * compartilhando essa finalização com stop sem perder os params antigos.
   * Plugins estáticos nunca são importados, removidos ou reinicializados aqui.
   */
  async function ensurePluginsRegistered(pluginManager, extensions, { onRegister, onRemove } = {}) {
    if (!pluginStates.has(pluginManager)) pluginStates.set(pluginManager, { managed: new Map(), revision: 0, queue: Promise.resolve() });
    const state = pluginStates.get(pluginManager);
    const revision = ++state.revision;
    const pendingRevision = pluginRevision;
    const isCurrent = () => revision === state.revision && pendingRevision === pluginRevision;
    const ordered = pluginConfigurations(extensions);
    function report(key, phase, error) {
      try { onError({ key, phase, error }); } catch { /* um observador também não pode derrubar a navegação */ }
    }
    async function notify(callback, key, phase) {
      try { await callback?.(key); } catch (error) { report(key, phase, error); }
    }
    // Também consulta o cache dos inalterados: uma revisão anterior pode estar
    // finalizando esse registro enquanto esta chamada espera a fila de commit.
    const toLoad = ordered.filter((extension) => !pluginManager.has(extension.key) || state.managed.has(extension.key));
    const loaded = await Promise.all(toLoad.map(async (extension) => {
      try {
        const module = await once(JSON.stringify(['plugin', extension.key, extension.entryPointUrl]), () => importModule(extension.entryPointUrl));
        return { extension, module };
      } catch (error) {
        report(extension.key, 'plugin-import', error);
        return { extension, module: null };
      }
    }));
    if (!isCurrent()) return;
    const byKey = new Map(loaded.map((entry) => [entry.extension.key, entry.module]));
    const desired = new Map(ordered.map((extension) => [extension.key, extension]));
    const reorder = () => pluginManager.reorder?.(ordered.filter((extension) => state.managed.has(extension.key)).map((extension) => extension.key));
    const commit = state.queue.then(async () => {
      if (!isCurrent()) return;
      for (const [key, active] of state.managed) {
        if (desired.get(key)?.signature === active.signature && pluginManager.has(key)) continue;
        if (pluginManager.has(key)) {
          await notify(onRemove, key, 'plugin-finalize');
          pluginManager.unregister(key);
        }
        state.managed.delete(key);
        if (!isCurrent()) return;
      }
      for (const extension of ordered) {
        if (!isCurrent()) return;
        if (pluginManager.has(extension.key)) continue;
        const loadedModule = byKey.get(extension.key);
        if (!loadedModule) continue;
        try {
          pluginManager.register({ ...(loadedModule?.default ?? loadedModule), name: extension.key, params: extension.params });
        } catch (error) { report(extension.key, 'plugin-registration', error); continue; }
        state.managed.set(extension.key, extension);
        reorder();
        await notify(onRegister, extension.key, 'plugin-init');
      }
      if (isCurrent()) reorder();
    });
    state.queue = commit.catch(() => {});
    await commit;
  }

  return Object.freeze({ ensureModuleRegistered, ensurePluginsRegistered, cancelPendingPlugins });
}

// TEMPLATE_MODULE_POSITIONS lista as posições ESTRUTURAIS compartilhadas por
// TODOS os templates embutidos (ver tests/site-runtime.test.js, que itera
// esta lista exigindo que `cassiopeia` renderize cada uma). Um
// template INSTALADO (manifesto `<key>.manifest.json`, ver
// docs/TEMPLATES.md#contrato-de-template-instalado-mecanismo-genérico) pode declarar posições adicionais fora
// desta lista; `resolveModuleEntries()` abaixo aceita um parâmetro opcional
// com as posições do template ATIVO (quando ele é um template instalado,
// lidas de `positionsJson` da linha do catálogo) e passa a rotear módulos
// atribuídos a elas sem cair no fallback `sidebar`. Builtins (sem linha de
// catálogo) continuam cobertos só por TEMPLATE_MODULE_POSITIONS, comportamento
// inalterado.
export const TEMPLATE_MODULE_POSITIONS = Object.freeze(['topbar', 'below-top', 'menu', 'search', 'banner', 'breadcrumbs', 'top-a', 'top-b', 'main-top', 'sidebar-left', 'sidebar-right', 'main-bottom', 'bottom-a', 'bottom-b', 'footer']);
const KNOWN_POSITIONS = new Set(['sidebar', 'content', ...TEMPLATE_MODULE_POSITIONS]);
const HEADER_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'span', 'p']);

function modulePositions(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) throw new TypeError('As posições do template devem ser um array de dados.');
  const positions = value.length === 0 && Reflect.ownKeys(value).length === 1 ? [] : JSON.parse(templatePositions(value));
  if (positions.some((position) => position === 'component' || !isWellFormedPositionName(position))) throw new TypeError('Posição de módulo inválida.');
  return positions;
}

function safeParseSettings(settingsJson) {
  if (!settingsJson) return undefined;
  try { const value = JSON.parse(settingsJson); return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined; } catch { return undefined; }
}

function matchesScope(row, { route, categoryAlias } = {}) {
  if ((row.scopeKind ?? 'All') !== 'Route') return true;
  if (row.scopeRoute && row.scopeRoute !== route) return false;
  if (route === 'category' && row.scopeRoute === 'category' && row.scopeCategoryAlias) return row.scopeCategoryAlias === categoryAlias;
  return true;
}

/*
 * Publicação efetiva de uma linha para o runtime: desabilitada, na
 * lixeira ou fora da janela publishUp/publishDown nunca é resolvida —
 * mesma regra de `isModulePublished` (module-assignment.js), reaplicada
 * aqui para não importar o módulo admin inteiro no runtime público (só
 * `moduleAssignmentMatches` é importada, abaixo, por já ser puramente
 * funcional e sem dependências do painel).
 */
function isPublishedRow(row, now) {
  if (row.enabled === false || row.trashed === true) return false;
  const time = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const up = row.publishUp ? new Date(row.publishUp).getTime() : NaN;
  const down = row.publishDown ? new Date(row.publishDown).getTime() : NaN;
  if (Number.isFinite(up) && time < up) return false;
  if (Number.isFinite(down) && time >= down) return false;
  return true;
}

/*
 * Atribuição efetiva: `assignment`/`assignmentJson` (novo) tem prioridade
 * quando declarado; registros legados (sem `assignment`) continuam
 * usando o escopo antigo `scopeKind`/`scopeRoute`/`scopeCategoryAlias`
 * (matchesScope) — nunca perder a atribuição de um registro já existente
 * só porque o schema novo foi adicionado.
 */
function isAssignedRow(row, scope) {
  const assigned = moduleAssignmentMatches(row, scope);
  if (assigned !== undefined) return assigned;
  return matchesScope(row, scope);
}

const MODULE_ALIGN_KEYS = new Set(['left', 'center', 'right']);
const MARGIN_RE = /^-?\d+(?:\.\d+)?$/;
/*
 * Grupo "Botões" (0.22.0, seção 4.2 do plano): cada parâmetro preenchido
 * vira uma variável CSS no invólucro, na ordem da tabela. Peso e caixa têm
 * enumeração fechada; raio e tamanho são inteiros dentro da faixa. Valores
 * gravados por fora do painel que não passam são ignorados aqui (o HTML não
 * quebra); o painel recusa no save.
 */
const MODULE_BUTTON_VARS = Object.freeze([
  ['moduleButtonBackground', '--mj-button-bg', 'color'],
  ['moduleButtonText', '--mj-button-color', 'color'],
  ['moduleButtonHoverBackground', '--mj-button-hover-bg', 'color'],
  ['moduleButtonHoverText', '--mj-button-hover-color', 'color'],
  ['moduleButtonActiveBackground', '--mj-button-active-bg', 'color'],
  ['moduleButtonActiveText', '--mj-button-active-color', 'color'],
  ['moduleButtonBorderColor', '--mj-button-border-color', 'color'],
  ['moduleButtonRadius', '--mj-button-radius', 'range'],
  ['moduleButtonFontSize', '--mj-button-font-size', 'range'],
  ['moduleButtonFontWeight', '--mj-button-font-weight', 'weight'],
  ['moduleButtonTextTransform', '--mj-button-text-transform', 'transform']
]);

/* Variáveis do grupo "Botões": só as preenchidas e válidas entram, sempre com
 * valor gerado (número inteiro + "px", peso numérico, enumeração fechada),
 * nunca o texto cru do painel no `style`. */
function buttonVarDeclarations(chrome = {}) {
  const declarations = [];
  for (const [name, token, kind] of MODULE_BUTTON_VARS) {
    const value = chrome[name];
    if (value === undefined || value === null || value === '') continue;
    if (kind === 'color') {
      if (typeof value !== 'string' || !isCssColor(value)) continue;
      declarations.push(`${token}:${value}`);
      continue;
    }
    if (kind === 'range') {
      const bounds = name === 'moduleButtonRadius' ? [0, 40] : [10, 32];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < bounds[0] || value > bounds[1]) continue;
      declarations.push(`${token}:${value}px`);
      continue;
    }
    if (kind === 'weight') {
      if (value === 'normal') declarations.push(`${token}:400`);
      else if (value === 'bold') declarations.push(`${token}:700`);
      continue;
    }
    if (value === 'none' || value === 'uppercase') declarations.push(`${token}:${value}`);
  }
  return declarations;
}

/*
 * Estilo inline do invólucro de posicionamento (0.20.0). String gerada —
 * só números validados e enumeração fechada, nunca texto do painel no
 * `style`. Regra de soma (documentada em docs/CONTRATOS.md, seção
 * "Posicionamento do módulo"): margens superior/inferior em px sempre
 * somam ao que a posição já dá; o alinhamento lateral SOBREPÕE as margens
 * laterais em px — centralizado usa `margin-left:auto;margin-right:auto`
 * (margens laterais em px ignoradas), direita usa `margin-left:auto` e
 * mantém a margem direita em px, esquerda/padrão mantém as duas em px.
 * Os nomes moduleMargin* (com prefixo) são deliberadamente distintos dos
 * marginTop…marginLeft que extensões como a Missão/feature-band declaram
 * como parâmetros próprios: o invólucro do host lê apenas os nomes module*.
 */
export function moduleBoxStyle({ moduleMarginTop, moduleMarginRight, moduleMarginBottom, moduleMarginLeft, moduleAlign, moduleWidth, ...buttonChrome } = {}) {
  const margin = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 400 ? value : (typeof value === 'string' && MARGIN_RE.test(value) && Number(value) >= 0 && Number(value) <= 400 ? Number(value) : null);
  const top = margin(moduleMarginTop), right = margin(moduleMarginRight), bottom = margin(moduleMarginBottom), left = margin(moduleMarginLeft);
  const widthNumber = typeof moduleWidth === 'number' ? moduleWidth : (typeof moduleWidth === 'string' && /^\d+(?:\.\d+)?$/.test(moduleWidth) ? Number(moduleWidth) : NaN);
  const width = Number.isFinite(widthNumber) && widthNumber >= 10 && widthNumber <= 100 ? widthNumber : null;
  const align = MODULE_ALIGN_KEYS.has(moduleAlign) ? moduleAlign : '';
  const declarations = [];
  /* 0.20.1 (decisão do usuário, 11/12): com largura em % e alinhamento padrão/esquerda, os módulos ficam LADO A LADO,
   * como colunas, enquanto couberem (50% + 50%, 33% ×3…), e quebram para a linha seguinte quando não couberem. As
   * margens laterais entram na conta: a largura útil é N% menos as margens, então 50% com 20 px à direita ocupa
   * exatamente meia posição. Centralizado/direita continuam sozinhos na linha (bloco). */
  const sideBySide = width !== null && (align === '' || align === 'left');
  if (width !== null) {
    const lateral = sideBySide ? (left ?? 0) + (right ?? 0) : 0;
    declarations.push(lateral ? `width:calc(${width}% - ${lateral}px)` : `width:${width}%`, 'max-width:100%', 'box-sizing:border-box');
    if (sideBySide) declarations.push('display:inline-block', 'vertical-align:top');
  }
  if (top !== null) declarations.push(`margin-top:${top}px`);
  if (bottom !== null) declarations.push(`margin-bottom:${bottom}px`);
  if (align === 'center') declarations.push('margin-left:auto', 'margin-right:auto');
  else if (align === 'right') {
    declarations.push('margin-left:auto');
    if (right !== null) declarations.push(`margin-right:${right}px`);
  } else {
    if (right !== null) declarations.push(`margin-right:${right}px`);
    if (left !== null) declarations.push(`margin-left:${left}px`);
  }
  /* Grupo "Botões" (0.22.0): as variáveis entram depois das declarações de
   * posicionamento, na ordem da tabela, só com valor validado. */
  declarations.push(...buttonVarDeclarations(buttonChrome));
  return declarations.join(';');
}

/* Extrai os avançados (chrome de apresentação) de settingsJson, sem alterar os demais parâmetros do tipo de módulo. */
function chromeAndSettings(settingsJson) {
  const parsed = safeParseSettings(settingsJson);
  if (!parsed) return { showTitle: true, moduleClass: '', headerTag: 'h2', headerClass: '', moduleBoxStyle: '', settings: undefined };
  const buttonKeys = Object.freeze(MODULE_BUTTON_VARS.map(([name]) => name));
  const { moduleClass, headerTag, headerClass, moduleMarginTop, moduleMarginRight, moduleMarginBottom, moduleMarginLeft, moduleAlign, moduleWidth, ...buttonValues } = parsed;
  const buttonChrome = {};
  for (const key of buttonKeys) if (buttonValues[key] !== undefined) buttonChrome[key] = buttonValues[key];
  const remaining = { ...buttonValues };
  for (const key of buttonKeys) delete remaining[key];
  return {
    moduleClass: typeof moduleClass === 'string' ? moduleClass : '',
    headerTag: HEADER_TAGS.has(headerTag) ? headerTag : 'h2',
    headerClass: typeof headerClass === 'string' ? headerClass : '',
    moduleBoxStyle: moduleBoxStyle({ moduleMarginTop, moduleMarginRight, moduleMarginBottom, moduleMarginLeft, moduleAlign, moduleWidth, ...buttonChrome }),
    settings: Object.keys(remaining).length ? remaining : undefined
  };
}

/*
 * Converte linhas de MiniJoomlaModuleInstances (cada uma potencialmente
 * com várias instâncias do MESMO extensionKey, ex.: "artigos recentes"
 * duas vezes com `limit` diferente) em entradas prontas para
 * `moduleRegistry.renderPosition(posição, entradas, contexto)`, agrupadas
 * pela posição declarada, incluindo as posições dos templates. `sidebar`
 * e `content` permanecem aliases legados; posições desconhecidas usam
 * `sidebar`. Linhas despublicadas (desabilitadas, na lixeira ou fora da
 * janela de publicação) ou fora da atribuição/escopo da rota/categoria
 * atual são omitidas. `now` (default: momento da chamada) existe só para
 * permitir testes determinísticos da janela de publicação. Posições extras
 * pertencem apenas ao template ativo; uma lista inválida é rejeitada.
 *
 * F1a (docs/PLANO-PADRONIZACAO-NOMES.md §4.4): cada `extensionKey` é
 * canonizado (`mod_*`) no início da linha, antes de qualquer comparação —
 * instância gravada com chave antiga desenha exatamente como a canônica.
 * `extensionModuleKeys` (opcional, chaves de extensões Module REGISTRADAS
 * no host) devolve a posse: uma chave antiga que É de extensão instalada
 * (caso legado de `articles-featured`, extensão registrada antes de virar
 * nativo) NÃO é canonizada — a instância pertence à extensão.
 *
 * Linha de colunas (0.21.0): cada instância de Linha de colunas não
 * excluída (mesmo despublicada ou na lixeira) publica os seus nomes de
 * coluna como posições dinâmicas desta página. Apenas as colunas de linhas
 * ativas (publicadas e atribuídas, em posição de template conhecida)
 * recebem os módulos; um módulo cuja posição é nome de coluna de qualquer
 * linha existente, mas não de uma coluna ativa, não aparece (não cai na
 * sidebar).
 */
export function resolveModuleEntries(moduleInstances, scope = {}, now = new Date(), activeTemplatePositions = [], extensionModuleKeys = null) {
  const rows = Array.isArray(moduleInstances) ? moduleInstances : [];
  const extensionOwned = new Set((extensionModuleKeys && typeof extensionModuleKeys[Symbol.iterator] === 'function' ? extensionModuleKeys : []).filter((key) => typeof key === 'string'));
  const canonical = (key) => {
    const canonicalKey = canonicalModuleKey(key);
    // Chave de extensão instalada legada com o mesmo nome da antiga nativa:
    // a extensão é a dona do tipo (featuredOwnership) e a chave segue como está.
    return extensionOwned.has(key) ? key : canonicalKey;
  };
  // A chave canônica (`mod_*`) é a única que trafega DEPOIS daqui; instâncias
  // gravadas com a chave antiga kebab são canonizadas aqui, antes de
  // qualquer comparação, e seguem idênticas às gravadas com a canônica
  // (mesma entrada, mesmo HTML).
  const sourceRows = rows.map((row) => (row && typeof row === 'object'
    && row.extensionKey !== undefined && canonical(row.extensionKey) !== row.extensionKey
    ? { ...row, extensionKey: canonical(row.extensionKey) } : row));
  const extraPositions = modulePositions(activeTemplatePositions).filter((position) => !KNOWN_POSITIONS.has(position));
  const knownForThisRender = extraPositions.length ? new Set([...KNOWN_POSITIONS, ...extraPositions]) : KNOWN_POSITIONS;
  const byPosition = { sidebar: [], content: [] };
  for (const position of TEMPLATE_MODULE_POSITIONS) byPosition[position] = [];
  for (const position of extraPositions) byPosition[position] = [];
  // Primeiro passe sobre as Linhas de colunas: nomes válidos de TODAS as
  // linhas existentes no registro (mesmo despublicadas ou na lixeira),
  // menos os que já são posições conhecidas — um nome de coluna nunca
  // pode esconder módulos de uma posição de template.
  const allColumnNames = new Set();
  for (const row of sourceRows) {
    if (row?.extensionKey !== LAYOUT_ROW_KEY) continue;
    const { settings } = chromeAndSettings(row.settingsJson);
    if (!layoutRowColumnCount(settings)) continue;
    for (const name of layoutRowColumns(settings)) if (name && !knownForThisRender.has(name)) allColumnNames.add(name);
  }
  // Linhas ativas: publicadas, atribuídas à página, numa posição de
  // template conhecida (nunca outra coluna). Cada nome válido ainda sem
  // dono vira uma coluna ativa desta linha; os demais viram null. A
  // disputa por um nome repetido fica com a primeira por ordering e id.
  const activeRows = sourceRows
    .filter((row) => row?.extensionKey === LAYOUT_ROW_KEY
      && isPublishedRow(row, now) && isAssignedRow(row, scope)
      && knownForThisRender.has(row.position) && !allColumnNames.has(row.position))
    .sort((left, right) => (Number(left.ordering) || 0) - (Number(right.ordering) || 0) || (Number(left.id) || 0) - (Number(right.id) || 0));
  const columnOwner = new Map();
  const rowColumns = new Map();
  for (const row of activeRows) {
    const { settings } = chromeAndSettings(row.settingsJson);
    const count = layoutRowColumnCount(settings);
    const cells = layoutRowColumns(settings).map((name) => {
      if (!name || columnOwner.has(name) || knownForThisRender.has(name)) return null;
      columnOwner.set(name, row);
      return name;
    });
    rowColumns.set(row, count ? cells : []);
  }
  for (const name of columnOwner.keys()) if (!(name in byPosition)) byPosition[name] = [];
  for (const row of sourceRows) {
    if (!isPublishedRow(row, now) || !isAssignedRow(row, scope)) continue;
    const columns = rowColumns.get(row);
    if (row.extensionKey === LAYOUT_ROW_KEY) {
      // Linha ativa entra com as suas colunas; linha publicada numa coluna
      // (posição de outra linha) é ignorada — proteção contra recursão.
      if (columns === undefined) continue;
    } else if (allColumnNames.has(row.position) && !columnOwner.has(row.position)) {
      // Módulo numa coluna existente que não está ativa nesta página: não aparece.
      continue;
    }
    // Colunas ativas são posições desta renderização; as demais posições
    // seguem o comportamento antigo: conhecida entra na própria posição,
    // desconhecida cai na sidebar.
    const position = knownForThisRender.has(row.position) || columnOwner.has(row.position) ? row.position : 'sidebar';
    const { showTitle } = row;
    const { moduleClass, headerTag, headerClass, moduleBoxStyle, settings } = chromeAndSettings(row.settingsJson);
    /*
     * R-01 (PLANO-R-01 §2.3, decisão da revisão — campo independente): a
     * escolha de layout por instância vem do CAMPO `moduleLayout` da linha de
     * MiniJoomlaModuleInstances (camelCase do SharePoint `ModuleLayout`),
     * NUNCA de settingsJson — parâmetros de extensão, inclusive um valor
     * legado `moduleLayout` dentro de settings, pertencem à extensão e
     * seguem INTEGRAIS para o desenho. A coluna ausente em sites 0.21 não
     * provisionados devolve undefined = sem escolha (default do template).
     * Só string é propagada; lixo (número/objeto) é ignorado sem aviso de
     * conteúdo — a validação de nome/catálogo continua no resolvedor.
     */
    const moduleLayout = typeof row.moduleLayout === 'string' ? row.moduleLayout : undefined;
    byPosition[position].push({
      name: row.extensionKey, title: row.title, position, order: Number(row.ordering) || 0, settings,
      showTitle: showTitle === false ? false : true, moduleClass, headerTag, headerClass, ...(moduleBoxStyle ? { moduleBoxStyle } : {}),
      ...(moduleLayout !== undefined ? { moduleLayout } : {}),
      ...(columns ? { layoutRowCells: columns } : {})
    });
  }
  return byPosition;
}
