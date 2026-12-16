/*
 * Serviço de aplicação administrativo do MINIJOOMLA — CRUD de conteúdo,
 * configuração do site, extensões (módulos/plugins descobertos) e
 * instâncias de módulo, consumido por src/administrator/components/com_minijoomla/ (painel de administração).
 *
 * Opera diretamente sobre `app.repositories.*` (o mesmo objeto retornado
 * por createMiniJoomlaSharePointApp, src/libraries/minijoomla/composition/), nunca sobre o
 * `adapter` de leitura (que é somente leitura e aplica política de
 * visibilidade — ver docs/CONTRATOS.md#minijoomla--contrato-v1-congelado-dos-adapters-de-conteúdo regra 2). Cada operação
 * de escrita usa o mesmo padrão já validado no Marco D
 * (docs/ESTADO.md#gates-atuais-de-publicação-e-distribuição): create/update(id, input,
 * {etag})/delete(id, {etag}), nunca um atalho REST manual.
 *
 * Nenhuma função aqui decide ACL, autenticação ou sessão — isso permanece
 * fora de escopo do MINIJOOMLA (docs/ESTADO.md#escopo-do-produto,
 * "Proibições explícitas"). A única fronteira de segurança própria desta
 * camada é: toda entrada textual passa por validação de forma (tipo,
 * presença, enumeração), nunca por sanitização de exibição (isso é
 * responsabilidade de src/libraries/minijoomla/security/sanitize.js no momento de renderizar,
 * não de persistir).
 */
import { ValidationError, ownDataValue } from '../core/contracts.js';
import { createConfig } from '../core/config.js';
import {
  BUILTIN_MODULE_KEYS, NATIVE_PLUGIN_URLS, extensionKey, sameSiteModuleUrl, enabledValue, jsonObject,
  templatePositions, templateStyles, isWellFormedPositionName, NATIVE_COMPONENT_KEYS, COMPONENT_ELEMENT_PATTERN
} from './extension-input.js';
import { componentRoutes, componentServices, componentRequires } from './extension-manifest.js';
import { readServiceDeclarations, assertComponentDependencies } from './service-registry.js';
import { canonicalModuleKey, isLegacyModuleKey } from './module-keys.js';
import { normalizeAssignment, normalizeAssignmentTokens, normalizeDateTime } from './module-assignment.js';
import { validateTemplateStyles, BUILTIN_TEMPLATES } from './template-styles.js';
import { toSiteConfigOverrides } from './site-config-overrides.js';
import { MODULE_CLASS_PATTERN, moduleTypeCatalog, MODULE_ADVANCED_PARAMS } from './module-catalog.js';
import { normalizeParamDefinitions, normalizeParamValues, parseJsonObject } from './declared-params.js';
import { createExtensionAdministration, runBatch, optionalPluginGroup, MODULE_POSITIONS } from './admin-extensions-service.js';
import { readTemplateMetadata, packTemplateMetadata } from './template-metadata.js';
import { readHomeShowComponent, mergeHomeShowComponent } from './home-settings.js';
import { normalizeLayoutName } from './template-layouts.js';
import { packageBase } from './package-path.js';
import {
  LAYOUT_ROW_KEY, layoutRowColumns, layoutRowColumnsFromJson, layoutRowSettingsProblems
} from '../modules/layout-row.js';
/*
 * `parseMulti`/`buildColumnFacets` são o mesmo contrato de filtro de
 * coluna usado pela UI (src/administrator/.../column-filter.js). A
 * camada de serviço precisa da MESMA leitura dos parâmetros, senão o
 * painel mostraria uma coisa e o filtro aplicaria outra.
 */
import { parseMulti, buildColumnFacets } from './list-filter-params.js';
import { createArticleHistoryService } from './article-history-service.js';

/*
 * Dimensões de faceta das colunas de Artigos. `reads` extrai o valor
 * bruto da linha, que é o que o menu lista e filtra; a categoria usa o
 * par desambiguado (id canônico + rótulo do caminho) para não misturar
 * homônimas de ramos distintos.
 */
/*
 * `publishUp` (Adendo 3, 3.1): uma opção por MÊS presente, com valor
 * `AAAA-MM` e rótulo "novembro de 2026". O valor é derivado dos campos
 * de calendário da data, nunca de `new Date('AAAA-MM-DD')` — essa forma
 * é interpretada como UTC e, a oeste de Greenwich, devolve o dia
 * anterior.
 */
const ARTICLE_FACET_DIMENSIONS = [
  // `id` também é cabeçalho filtrável (coluna ID), então precisa de faceta:
  // sem ele o botão do menu abria sem nenhuma opção.
  { key: 'id', reads: (row) => String(row.id ?? '') },
  { key: 'state', reads: (row) => stateOf(row) },
  { key: 'title', reads: (row) => row.title },
  { key: 'alias', reads: (row) => row.alias },
  { key: 'categoryId', reads: (row) => String(row.categoryId ?? '') },
  { key: 'author', reads: (row) => row.author },
  { key: 'publishUp', reads: (row) => publishMonth(row.publishUp) },
  { key: 'featured', reads: (row) => (row.featured ? '1' : '0') }
];

function requireRepository(repositories, domain) {
  const repository = repositories?.[domain];
  if (!repository || typeof repository.findMany !== 'function') {
    throw new ValidationError(`Repositório "${domain}" não está disponível nesta composição.`);
  }
  return repository;
}

function requireText(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError(`${field} é obrigatório.`);
  return value.trim();
}

function optionalText(value) {
  return value === undefined || value === null ? '' : String(value);
}

function requireEtag(etag, label = 'etag') {
  if (typeof etag !== 'string' || !etag.trim() || etag.trim() === '*') throw new ValidationError(`${label} específico é obrigatório para alterar um registro existente.`);
}

async function listAll(repository) {
  const result = await repository.findMany({}, { maxPages: 100, maxItems: 10000 });
  if (result?.hasNextPage === true) throw new ValidationError('Leitura administrativa incompleta. Nenhum dado foi alterado.');
  if (!Array.isArray(result?.items)) throw new Error('Resposta inválida ao carregar registros administrativos.');
  return result.items;
}

/*
 * CRUD genérico por domínio, parametrizado só pela validação de forma
 * específica (`normalizeInput`) — evita repetir create/update/delete/list
 * sete vezes com o mesmo esqueleto. `normalizeInput(input, { partial })`
 * deve lançar ValidationError para entrada inválida e devolver o objeto já
 * normalizado para o mapper do domínio (nomes de campo de domínio, não
 * internalName do SharePoint — isso é responsabilidade do mapper/schema).
 */
function createDomainCrud(repositories, domain, normalizeInput) {
  const repository = () => requireRepository(repositories, domain);
  return {
    available: Boolean(repositories?.[domain]),
    list: async () => listAll(repository()),
    get: async (id) => repository().findById(id),
    create: async (input) => repository().create(normalizeInput(input, { partial: false })),
    update: async (id, input, { etag } = {}) => {
      requireEtag(etag);
      return repository().update(id, normalizeInput(input, { partial: true }), { etag });
    },
    remove: async (id, { etag } = {}) => {
      requireEtag(etag);
      return repository().delete(id, { etag });
    }
  };
}

const ARTICLE_STATES = ['Published', 'Draft', 'Archived', 'Trashed'];

/*
 * Alias automático (0.17.38) — mesma regra para os três domínios que têm
 * alias (artigos, categorias e tags). O slug segue o estilo stringURLSafe do
 * Joomla: NFD remove os acentos, minúsculas, toda sequência fora de [a-z0-9]
 * vira um único `-` e as pontas não ficam com `-`. Se não sobrar nada, a data
 * e hora LOCAL AAAA-MM-DD-HH-mm-ss assume (janela de resolução do save, no
 * relógio da chamada, nunca `toISOString`, que deslocaria a data).
 */
export function aliasSlug(text) {
  const slug = String(text ?? '').toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (slug) return slug;
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
}

/*
 * Resolver o alias (vazio -> gerar do título; preenchido -> validar
 * duplicidade case-insensitive) ANTES do normalize (de artigo/categoria/tag)
 * e do beforeSave dos plugins. `input.alias` decide o caminho: em patch
 * parcial sem a chave, nada é gerado nem validado (o alias não muda e
 * nenhuma leitura de duplicidade roda). A unicidade compara com TODOS os
 * registros do domínio, inclusive os da lixeira; na edição, o próprio
 * registro fica de fora.
 */
async function resolveAlias({ input, partial, id, titleField, existing, rows, entityLabel }) {
  if (partial && !Object.hasOwn(input, 'alias')) return input;
  const alias = String(input.alias ?? '').trim();
  const selfId = id === undefined ? null : Number(id);
  const taken = (value) => rows.some((row) => (selfId === null || row.id !== selfId) && lower(row.alias) === lower(value));
  const resolved = { ...input };
  if (alias) {
    if (taken(alias)) throw new ValidationError(`Já existe ${entityLabel} com o alias "${alias}". Informe outro ou deixe o campo vazio para gerá-lo automaticamente.`);
    resolved.alias = alias;
  } else {
    // Título que vai ser gravado: o enviado ou, sem ele, o já gravado.
    const title = input[titleField] !== undefined ? input[titleField] : existing?.[titleField];
    let candidate = aliasSlug(title);
    if (taken(candidate)) {
      let suffix = 2;
      while (taken(`${candidate}-${suffix}`)) suffix += 1;
      candidate = `${candidate}-${suffix}`;
    }
    resolved.alias = candidate;
  }
  return resolved;
}

function normalizeArticleInput(input = {}, { partial }) {
  const result = {};
  if (!partial || input.title !== undefined) result.title = requireText(input.title, 'title');
  if (!partial || input.alias !== undefined) result.alias = requireText(input.alias, 'alias');
  if (input.introtext !== undefined) result.introtext = optionalText(input.introtext);
  if (input.fulltext !== undefined) result.fulltext = optionalText(input.fulltext);
  if (input.categoryId !== undefined) result.categoryId = input.categoryId === null ? null : Number(input.categoryId);
  if (input.state !== undefined) result.state = oneOf(input.state, ARTICLE_STATES, 'state');
  if (input.featured !== undefined) result.featured = Boolean(input.featured);
  if (input.publishUp !== undefined) result.publishUp = input.publishUp || null;
  if (input.publishDown !== undefined) result.publishDown = input.publishDown || null;
  if (input.author !== undefined) result.author = optionalText(input.author);
  if (input.authorAlias !== undefined) result.authorAlias = optionalText(input.authorAlias);
  if (input.language !== undefined) result.language = optionalText(input.language);
  if (input.note !== undefined) result.note = optionalText(input.note);
  if (input.versionNote !== undefined) result.versionNote = optionalText(input.versionNote);
  if (input.featuredUp !== undefined) result.featuredUp = input.featuredUp || null;
  if (input.featuredDown !== undefined) result.featuredDown = input.featuredDown || null;
  if (input.metaDescription !== undefined) result.metaDescription = optionalText(input.metaDescription);
  if (input.metaKeywords !== undefined) result.metaKeywords = optionalText(input.metaKeywords);
  if (input.attribsJson !== undefined) {
    if (input.attribsJson === null || input.attribsJson === '') {
      result.attribsJson = '';
    } else if (typeof input.attribsJson === 'object') {
      result.attribsJson = JSON.stringify(input.attribsJson);
    } else {
      const raw = String(input.attribsJson).trim();
      if (!raw) result.attribsJson = '';
      else {
        let parsed;
        try { parsed = JSON.parse(raw); } catch (error) { throw new ValidationError('attribsJson deve ser um JSON válido.'); }
        if (parsed === null || typeof parsed !== 'object') throw new ValidationError('attribsJson deve ser um objeto JSON.');
        result.attribsJson = JSON.stringify(parsed);
      }
    }
  }

  if (input.tags !== undefined) result.tags = Array.isArray(input.tags) ? input.tags.join(', ') : optionalText(input.tags);
  return result;
}

const TAXONOMY_STATES = ['Published', 'Unpublished', 'Trashed'];

function oneOf(value, allowed, field) {
  const text = requireText(value, field);
  if (!allowed.includes(text)) throw new ValidationError(`${field} deve ser um de: ${allowed.join(', ')}.`);
  return text;
}

function normalizeCategoryInput(input = {}, { partial }) {
  const result = {};
  if (!partial || input.title !== undefined) result.title = requireText(input.title, 'title');
  if (!partial || input.alias !== undefined) result.alias = requireText(input.alias, 'alias');
  if (input.parentId !== undefined) result.parentId = input.parentId === null || input.parentId === '' ? null : Number(input.parentId);
  if (input.description !== undefined) result.description = optionalText(input.description);
  if (input.state !== undefined) result.state = oneOf(input.state, TAXONOMY_STATES, 'state');
  return result;
}

function normalizeTagInput(input = {}, { partial }) {
  const result = {};
  if (!partial || input.name !== undefined) result.name = requireText(input.name, 'name');
  if (input.alias !== undefined) result.alias = optionalText(input.alias);
  if (input.state !== undefined) result.state = oneOf(input.state, TAXONOMY_STATES, 'state');
  if (input.description !== undefined) result.description = optionalText(input.description);
  if (input.parentId !== undefined) result.parentId = input.parentId === null || input.parentId === '' ? null : Number(input.parentId);
  return result;
}

function normalizeMenuInput(input = {}, { partial }) {
  const result = {};
  if (!partial || input.title !== undefined) result.title = requireText(input.title, 'title');
  if (!partial || input.path !== undefined) result.path = requireText(input.path, 'path');
  if (input.parentId !== undefined) result.parentId = input.parentId === null || input.parentId === '' ? null : Number(input.parentId);
  if (input.published !== undefined) result.published = requireText(input.published, 'published');
  if (input.ordering !== undefined) result.ordering = input.ordering === null || input.ordering === '' ? null : Number(input.ordering);
  return result;
}

const EXTENSION_TYPES = new Set(['Module', 'Plugin', 'Component']);

function normalizeExtensionInput(input = {}, { partial, type: effectiveType }) {
  const result = {};
  if (!partial || input.title !== undefined) result.title = requireText(input.title, 'title');
  if (!partial || input.key !== undefined) result.key = extensionKey(input.key);
  if (!partial || input.type !== undefined) {
    const type = requireText(input.type, 'type');
    if (!EXTENSION_TYPES.has(type)) throw new ValidationError('type deve ser "Module", "Plugin" ou "Component".');
    result.type = type;
  }
  if (!partial || input.entryPointUrl !== undefined) result.entryPointUrl = sameSiteModuleUrl(input.entryPointUrl);
  if (input.discoveredFrom !== undefined) result.discoveredFrom = optionalText(input.discoveredFrom);
  if (input.enabled !== undefined) result.enabled = enabledValue(input.enabled);
  if (input.ordering !== undefined) result.ordering = integerValue(input.ordering, 'ordering');
  if (input.folder !== undefined) {
    result.folder = optionalPluginGroup(input.folder, 'folder');
  }
  if (input.params !== undefined) result.paramsJson = input.params === null ? '' : jsonObject(input.params, 'params');
  if (input.paramsJson !== undefined && input.params === undefined) {
    const params = parseJsonObject(input.paramsJson, { strict: true, field: 'paramsJson' });
    result.paramsJson = input.paramsJson === '' ? '' : partial && typeof input.paramsJson === 'string' ? input.paramsJson : JSON.stringify(params);
  }
  if (input.manifestJson !== undefined) {
    const manifest = parseJsonObject(input.manifestJson, { strict: true, field: 'manifestJson' });
    if ((result.type ?? effectiveType) === 'Plugin') optionalPluginGroup(manifest.group, 'manifest.group');
    result.manifestJson = input.manifestJson === '' ? '' : partial && typeof input.manifestJson === 'string' ? input.manifestJson : JSON.stringify(manifest);
  }
  return result;
}

function updateManifestPatch(normalized, record) {
  if (record.type !== 'Plugin') return normalized;
  const manifest = parseJsonObject(record.manifestJson, { strict: true, field: 'manifestJson' });
  const folder = optionalPluginGroup(record.folder, 'folder');
  const manifestGroup = optionalPluginGroup(manifest.group, 'manifest.group');
  if (!Object.hasOwn(normalized, 'folder')) return normalized;
  if (normalized.folder === '') { const { folder: _folder, ...patch } = normalized; return patch; }
  if (normalized.folder === (folder || manifestGroup) && !Object.hasOwn(normalized, 'manifestJson')) {
    const { folder: _folder, ...patch } = normalized;
    return patch;
  }
  const next = Object.hasOwn(normalized, 'manifestJson')
    ? parseJsonObject(normalized.manifestJson, { strict: true, field: 'manifestJson' }) : manifest;
  const group = normalized.folder;
  // Estado/ordem/parâmetros nunca passam aqui. Mesmo folder reenviado não
  // deve reserializar o manifesto se a metadata já expressa o mesmo grupo.
  return { ...normalized, manifestJson: optionalPluginGroup(next.group, 'manifest.group') === group
    ? normalized.manifestJson ?? record.manifestJson
    : JSON.stringify({ ...next, group }) };
}

/*
 * Component (CONTRATO-COMPONENTES-EXTERNOS §§1/2/5/6): validações de
 * envelope/dependências usadas por extensions create/update/remove. Dados
 * puros — nada importa entrypoint aqui.
 */
function requireComponentManifestShape(record) {
  const manifest = parseJsonObject(record.manifestJson, { strict: true, field: 'manifestJson' });
  if (typeof manifest.element !== 'string' || !COMPONENT_ELEMENT_PATTERN.test(manifest.element)) {
    throw new ValidationError('Componente requer element com_<nome> válido no manifesto. Nenhum dado foi alterado.');
  }
  if (NATIVE_COMPONENT_KEYS.includes(record.key)) throw new ValidationError('Key colide com um componente nativo. Nenhum dado foi alterado.');
  componentRoutes(manifest.routes);
  const services = componentServices(manifest.services);
  const requires = componentRequires(manifest.requires, services);
  if (manifest.styles !== undefined && manifest.miniJoomla?.styles !== undefined
    && JSON.stringify(manifest.styles) !== JSON.stringify(manifest.miniJoomla.styles)) {
    throw new ValidationError('Listas de estilos do componente divergem. Nenhum dado foi alterado.');
  }
  const styles = manifest.miniJoomla?.styles ?? manifest.styles ?? [];
  if (!Array.isArray(styles) || styles.length > 50 || styles.some((style) => typeof style !== 'string'
    || !style.startsWith('/') || style.startsWith('//') || !style.toLowerCase().endsWith('.css')
    || /[\\?#\u0000-\u0020\u007f]/.test(style) || style.split('/').some((part) => part === '.' || part === '..'))) {
    throw new ValidationError('Estilos do componente devem ser caminhos CSS server-relative aprovados. Nenhum dado foi alterado.');
  }
  if (manifest.miniJoomla?.profile === 'joomla-xml-v1' && styles.length) {
    let root;
    try { root = packageBase(manifest.miniJoomla.baseUrl); }
    catch { throw new ValidationError('Componente XML requer raiz de pacote server-relative válida. Nenhum dado foi alterado.'); }
    if (styles.some((style) => !style.startsWith(root))) {
      throw new ValidationError('Estilo do componente XML está fora da raiz aprovada do pacote. Nenhum dado foi alterado.');
    }
  }
  for (const require of requires) {
    if (require.required && services.some((service) => service.id === require.service)) {
      throw new ValidationError('Dependência não pode apontar serviço fornecido pelo próprio pacote. Nenhum dado foi alterado.');
    }
  }
  return { manifest, params: normalizeParamDefinitions(manifest.params), services, requires };
}

function normalizeComponentParams(manifest, value) {
    const stored = value === undefined || value === null || value === ''
      ? {}
      : parseJsonObject(value, { strict: true, field: 'paramsJson' });
    return JSON.stringify(normalizeParamValues(normalizeParamDefinitions(manifest.params), stored, { keepUndeclared: true }));
  }

function componentIdentity(manifest) {
    return manifest?.miniJoomla?.identity || (typeof manifest?.element === 'string' ? `component:site::${manifest.element}` : '');
  }

function assertComponentIdentityStable(current, nextManifest) {
    const previous = parseJsonObject(current.manifestJson, { strict: true, field: 'manifestJson' });
    if (previous.element !== nextManifest.element || (componentIdentity(previous) && componentIdentity(nextManifest) !== componentIdentity(previous))) {
      throw new ValidationError('A identidade e o elemento de um componente instalado são imutáveis. Nenhum dado foi alterado.');
    }
  }

function assertComponentIdentityUnique(key, manifest, rows) {
    const identity = componentIdentity(manifest);
    if (!identity) throw new ValidationError('Componente requer identidade válida no manifesto.');
    for (const row of rows) {
      if (!row || row.type !== 'Component' || row.key === key) continue;
      let existing;
      try { existing = parseJsonObject(row.manifestJson, { strict: true, field: 'manifestJson' }); } catch { continue; }
      if (componentIdentity(existing) === identity || existing.element === manifest.element) {
        throw new ValidationError(`Identidade de componente já registrada pela chave "${row.key}". Nenhum dado foi alterado.`);
      }
    }
  }

function assertNoServiceIdConflicts(rows) {
    const declarations = readServiceDeclarations(rows);
    for (const [serviceId, declared] of declarations.providersByService) {
      const active = declared.filter((provider) => declarations.byKey.get(provider.key)?.row?.enabled !== false);
      if (active.length > 1) {
        throw new ValidationError(`O serviço "${serviceId}" é fornecido por mais de um componente habilitado (${active.map((provider) => provider.key).sort().join(', ')}). Resolva a colisão antes de habilitar ou atualizar. Nenhuma alteração foi feita.`);
      }
    }
    return declarations;
  }

function assertNoDuplicateServiceDeclarations(rows) {
    const declarations = readServiceDeclarations(rows);
    for (const [serviceId, providers] of declarations.providersByService) {
      if (new Set(providers.map((provider) => provider.key)).size > 1) {
        throw new ValidationError(`O serviço "${serviceId}" já foi declarado por outro componente. Nenhuma alteração foi feita.`);
      }
    }
  }

function assertActiveDependentsCompatible(rows) {
    const declarations = readServiceDeclarations(rows);
    const activeRows = rows.filter((row) => row?.type === 'Component' && row.enabled !== false);
    for (const dependent of activeRows) {
      const requirements = declarations.requiresByExtension.get(dependent.key) ?? [];
      for (const requirement of requirements.filter((item) => item.required)) {
        const providers = (declarations.providersByService.get(requirement.service) ?? [])
          .filter((provider) => declarations.byKey.get(provider.key)?.row?.enabled !== false);
        if (!providers.some((provider) => provider.key !== dependent.key && provider.api === requirement.api)) {
          throw new ValidationError(`O componente ativo "${dependent.key}" exige "${requirement.service}" (api ${requirement.api}), mas a alteração deixaria esse serviço ausente ou incompatível. Nenhuma alteração foi feita.`);
        }
      }
    }
  }

async function assertNoActiveDependents(providerKey, rows) {
  // Provedor desabilitado: dependente obrigatório ATIVO precisa ser informado
  // nomeadamente (§5 — nunca invalida silenciosamente).
  const declarations = readServiceDeclarations(rows);
  const provider = rows.find((row) => row.key === providerKey);
  if (!provider || provider.type !== 'Component') return;
  let manifest = null;
  try { manifest = parseJsonObject(provider.manifestJson, { strict: true, field: 'manifestJson' }); } catch { return; }
  const provided = Array.isArray(manifest.services) ? manifest.services.map((service) => service.id) : [];
  for (const [dependentKey, requiresList] of declarations.requiresByExtension) {
    if (dependentKey === providerKey) continue;
    const dependentRow = declarations.byKey.get(dependentKey)?.row;
    if (!dependentRow || dependentRow.enabled === false) continue;
    const consuming = requiresList.filter((require) => require.required && provided.includes(require.service));
    if (consuming.length) {
      throw new ValidationError(`O componente "${dependentKey}" depende obrigatoriamente do serviço fornecido por esta extensão. Desabilite ou reconfigure o dependente antes. Nenhum dado foi alterado.`);
    }
  }
}

async function assertProviderRemovable(record, rows) {
  await assertNoActiveDependents(record.key, rows);
}

async function assertNoComponentMenuReferences(record, { listRows, menuAvailable }) {
  // Itens de menu canônicos /c/<element>/...: o administrador decide antes.
  let manifest = null;
  try { manifest = parseJsonObject(record.manifestJson, { strict: true, field: 'manifestJson' }); } catch { return; }
  const element = typeof manifest.element === 'string' ? manifest.element : '';
  if (!element || !menuAvailable) return;
  const menuRows = await listRows();
  const referencing = menuRows.filter((row) => typeof row.path === 'string' && row.path.startsWith(`/c/${element}/`));
  if (referencing.length) {
    throw new ValidationError(`Existem ${referencing.length} itens de menu apontando este componente. Remova ou edite os itens de menu antes de excluir o registro. Dados de domínio não são afetados.`);
  }
}

function integerValue(value, field) {
  const number = Number(value);
  if (value === '' || value === null || !Number.isSafeInteger(number)) throw new ValidationError(`${field} deve ser um inteiro finito.`);
  return number;
}

/*
 * Colunas adicionadas no schemaVersion 2 (ver spmiddle-schemas.js) só são
 * enviadas quando diferem do padrão ou quando o registro já as possui —
 * listas SharePoint ainda não reprovisionadas continuam aceitando as
 * gravações das telas existentes.
 */
function dropUnprovisionedDefaults(normalized, record, defaults) {
  const result = { ...normalized };
  for (const [field, fallback] of Object.entries(defaults)) {
    if (!(field in result) || (record && record[field] !== undefined && record[field] !== null)) continue;
    const value = result[field];
    if (value === fallback || value === '' || value === null || (fallback === false && value === false)) delete result[field];
  }
  return result;
}

const EXTENSION_V2_DEFAULTS = Object.freeze({ ordering: 0, folder: '', paramsJson: '', manifestJson: '' });
const MODULE_V2_DEFAULTS = Object.freeze({ showTitle: true, publishUp: null, publishDown: null, trashed: false, assignment: 'all', assignmentJson: '[]', note: '' });
const SITE_CONFIG_V2_DEFAULTS = Object.freeze({ offline: false, offlineMessage: '', metaDescription: '', metaKeywords: '', robots: '', sitenamePagetitles: 'none', homeView: 'category', homeCategory: 'noticias', templateStylesJson: '', componentParamsJson: '' });

function positionData(input, field) {
  const descriptor = input && Object.getOwnPropertyDescriptor(input, field);
  if (descriptor && !Object.hasOwn(descriptor, 'value')) throw new ValidationError(`${field} deve ser uma propriedade de dados.`);
  return descriptor?.value;
}

/*
 * R-01 (PLANO-R-01 §2.1): `layoutCatalog` é o catálogo declarativo de layouts
 * `{ target, name, label }` vindos do manifesto (JSON/XML/descoberta). Dados
 * puros — o painel nunca executa o entrypoint para montá-lo. `undefined`
 * preserva o catálogo já presente no envelope (`existingStyles`); `[]` remove
 * a chave do envelope (estado legado); lista substitui. A validação de forma/limites/duplicatas/64 KiB
 * acontece dentro do packTemplateMetadata (template-metadata.js). Caminhos de
 * update parcial sem `layoutCatalog` permanecem idênticos aos de antes.
 * `layoutCatalog` também é aceito com o alias `layouts` (mesma forma do campo
 * do manifesto), mas o nome canônico na fronteira do serviço é `layoutCatalog`.
 */
function layoutCatalogInput(input) {
  const catalog = ownDataValue(input, 'layoutCatalog');
  const alias = ownDataValue(input, 'layouts');
  if (catalog !== undefined && alias !== undefined) throw new ValidationError('Use layoutCatalog ou layouts, nunca os dois.');
  return catalog !== undefined ? catalog : alias;
}

function normalizeTemplateInput(input = {}, { partial, existingStyles }) {
  const result = {};
  if (!partial || input.title !== undefined) result.title = requireText(input.title, 'title');
  if (!partial || input.key !== undefined) result.key = extensionKey(input.key);
  if (!partial || input.version !== undefined) result.version = requireText(input.version, 'version');
  if (!partial || input.entryPointUrl !== undefined) result.entryPointUrl = sameSiteModuleUrl(input.entryPointUrl);
  const styles = ownDataValue(input, 'styles');
  const paramDefinitions = ownDataValue(input, 'paramDefinitions');
  const paramDefinitionsJson = ownDataValue(input, 'paramDefinitionsJson');
  const layoutCatalog = layoutCatalogInput(input);
  const declarations = paramDefinitions !== undefined ? paramDefinitions : paramDefinitionsJson;
  if (paramDefinitions !== undefined || paramDefinitionsJson !== undefined || layoutCatalog !== undefined) {
    const list = typeof declarations === 'string' ? parseStrictJson(declarations, 'paramDefinitions') : declarations;
    if (declarations !== undefined && !Array.isArray(list)) throw new ValidationError('paramDefinitions deve ser uma lista JSON.');
    result.styles = packTemplateMetadata(styles, declarations === undefined ? undefined : normalizeParamDefinitions(list), existingStyles ?? styles, layoutCatalog);
  } else if (styles !== undefined) {
    const supplied = readTemplateMetadata({ styles });
    const existing = existingStyles === undefined ? supplied : readTemplateMetadata({ styles: existingStyles });
    if (supplied.metadataPresent && existingStyles === undefined && typeof styles === 'string' && layoutCatalog === undefined) result.styles = styles;
    else result.styles = supplied.metadataPresent || existing.metadataPresent
      ? packTemplateMetadata(styles, supplied.metadataPresent ? supplied.definitions : existing.definitions, existingStyles ?? styles, layoutCatalog)
      : // CSS puro legado sem envelope: o catálogo exige envelope — recusa em
        // vez de descartar silenciosamente (mesma regra da revisão).
        (layoutCatalog === undefined ? templateStyles(styles) : (() => { throw new ValidationError('Catálogo de layouts requer envelope de metadados; registre o template com paramDefinitions antes de declarar layouts.'); })());
  }
  const positions = positionData(input, 'positions');
  const positionsJson = positionData(input, 'positionsJson');
  if (positions !== undefined) {
    result.positionsJson = templatePositions(positions);
  }
  if (positionsJson !== undefined && positions === undefined) result.positionsJson = templatePositions(positionsJson);
  if (!partial && result.positionsJson === undefined) throw new ValidationError('positions é obrigatório.');
  if (input.discoveredFrom !== undefined) result.discoveredFrom = optionalText(input.discoveredFrom);
  if (input.enabled !== undefined) result.enabled = enabledValue(input.enabled);
  return result;
}

const SCOPE_KINDS = new Set(['All', 'Route']);
const SCOPE_ROUTES = new Set(['home', 'category', 'article', 'search', 'archive']);

/*
 * `settings` chega como objeto (vindo do formulário admin) e é serializado
 * para `settingsJson` (texto) aqui, na fronteira de persistência — o
 * mapper/schema SharePoint não tem um tipo de campo "objeto arbitrário".
 * Desserialização equivalente acontece em src/index.js ao montar
 * `sidebarModules` a partir das instâncias cadastradas.
 */
function normalizeModuleInstanceInput(input = {}, { partial }) {
  const result = {};
  if (!partial || input.title !== undefined) result.title = requireText(input.title, 'title');
  if (!partial || input.extensionKey !== undefined) result.extensionKey = requireText(input.extensionKey, 'extensionKey');
  const position = positionData(input, 'position');
  if (!partial || position !== undefined) {
    result.position = requireText(position, 'position');
    // Forma síncrona; declarações do catálogo são verificadas antes da escrita.
    if (result.position === 'component' || (!MODULE_POSITIONS.includes(result.position) && !isWellFormedPositionName(result.position))) throw new ValidationError('position deve ser uma posição de módulo suportada.');
  }
  if (input.ordering !== undefined) {
    const ordering = Number(input.ordering);
    if (!Number.isSafeInteger(ordering)) throw new ValidationError('ordering deve ser um inteiro finito.');
    result.ordering = ordering;
  }
  if (input.settings !== undefined) {
    if (input.settings !== null && (typeof input.settings !== 'object' || Array.isArray(input.settings))) throw new ValidationError('settings deve ser um objeto JSON.');
    result.settingsJson = input.settings === null ? '' : jsonObject(input.settings);
  }
  if (input.settingsJson !== undefined && input.settings === undefined) result.settingsJson = input.settingsJson === '' || input.settingsJson === null ? '' : jsonObject(input.settingsJson, 'settingsJson');
  if (input.enabled !== undefined) result.enabled = enabledValue(input.enabled);
  if (input.scopeKind !== undefined) {
    const scopeKind = requireText(input.scopeKind, 'scopeKind');
    if (!SCOPE_KINDS.has(scopeKind)) throw new ValidationError('scopeKind deve ser "All" ou "Route".');
    result.scopeKind = scopeKind;
  }
  if (input.scopeRoute !== undefined) {
    const scopeRoute = optionalText(input.scopeRoute);
    if (scopeRoute && !SCOPE_ROUTES.has(scopeRoute)) throw new ValidationError(`scopeRoute desconhecida: ${scopeRoute}.`);
    result.scopeRoute = scopeRoute;
  }
  if (input.scopeCategoryAlias !== undefined) result.scopeCategoryAlias = optionalText(input.scopeCategoryAlias);
  // Boolean opcional nunca gravado chega do SharePoint como null: equivale a ausente.
  if (input.showTitle !== undefined && input.showTitle !== null) result.showTitle = enabledValue(input.showTitle, 'showTitle');
  if (input.trashed !== undefined && input.trashed !== null) result.trashed = enabledValue(input.trashed, 'trashed');
  const publishUp = normalizeDateTime(input.publishUp, 'publishUp');
  const publishDown = normalizeDateTime(input.publishDown, 'publishDown');
  if (publishUp !== undefined) result.publishUp = publishUp;
  if (publishDown !== undefined) result.publishDown = publishDown;
  if (publishUp && publishDown && publishDown <= publishUp) throw new ValidationError('publishDown deve ser posterior a publishUp.');
  if (input.assignment !== undefined) result.assignment = normalizeAssignment(input.assignment);
  if (input.assignmentTokens !== undefined) result.assignmentJson = JSON.stringify(normalizeAssignmentTokens(input.assignmentTokens));
  else if (input.assignmentJson !== undefined) result.assignmentJson = JSON.stringify(normalizeAssignmentTokens(input.assignmentJson));
  if (input.note !== undefined) result.note = optionalText(input.note).slice(0, 255);
  /*
   * R-01 aditivo (PLANO-R-01 "Aditivo — armazenamento seguro do layout de
   * módulo", aprovado em 11/12/2026): a escolha de layout por instância vive
   * na COLUNA INDEPENDENTE `ModuleLayout` (mapeada para row.moduleLayout),
   * NUNCA em settingsJson — um parâmetro `moduleLayout` dentro das
   * Configurações pertence à extensão e permanece íntegro (ver
   * requireModuleConfiguration: só `settings` são validadas contra as
   * definições; esta coluna não entra lá). `undefined` preserva o valor
   * gravado (órfão incluso, para template trocado/catálogo removido);
   * `''` remove a escolha (volta ao padrão); valor novo exige nome canônico
   * `^[a-z][a-z0-9-]{0,39}$` — a EXISTÊNCIA no catálogo do alvo é garantida
   * pelo seletor do painel (que só oferece catálogo + órfão atual); o
   * serviço valida apenas a FORMA (gravação estrita, leitura tolerante).
   * A coluna inexistente na lista não chega aqui: o painel só envia o
   * campo após evidência de capacidade (fail-closed, ver com_modules), e
   * composições legadas continuam gravando os demais campos normalmente.
   */
  const moduleLayout = ownDataValue(input, 'moduleLayout');
  if (moduleLayout !== undefined) {
    if (moduleLayout === null) throw new ValidationError('moduleLayout deve ser um nome de layout ou vazio, nunca null.');
    if (typeof moduleLayout !== 'string') throw new ValidationError('moduleLayout deve ser um texto com o nome do layout.');
    if (moduleLayout !== '' && normalizeLayoutName(moduleLayout) !== moduleLayout.trim()) throw new ValidationError('Layout da instância inválido.');
    result.moduleLayout = moduleLayout.trim();
  }
  return result;
}

const SITE_CONFIG_TITLE = 'MiniJoomlaSiteConfig';
const INITIAL_SITE_FIELDS = Object.freeze(['siteName', 'siteDescription', 'timezone', 'language', 'pageSize', 'templateKey', 'homeView', 'homeCategory', 'offline', 'offlineMessage']);
const initialSiteFields = (input) => Object.fromEntries(INITIAL_SITE_FIELDS.map((field) => [field, ownDataValue(input, field)]).filter(([, value]) => value !== undefined));

function normalizeSiteConfigInput(input = {}, { homeView, definitionsByKey } = {}) {
  const result = { title: SITE_CONFIG_TITLE };
  if (input.siteName !== undefined) result.siteName = optionalText(input.siteName);
  if (input.templateKey !== undefined) result.templateKey = optionalText(input.templateKey);
  if (input.siteDescription !== undefined) result.siteDescription = optionalText(input.siteDescription);
  if (input.language !== undefined) result.language = optionalText(input.language);
  if (input.timezone !== undefined) result.timezone = optionalText(input.timezone);
  if (input.basePath !== undefined) result.basePath = optionalText(input.basePath);
  if (input.pageSize !== undefined) { const pageSize = Number(input.pageSize); if (!Number.isFinite(pageSize) || pageSize < 1 || pageSize > 50) throw new ValidationError('pageSize deve ser um número entre 1 e 50.'); result.pageSize = pageSize; }
  if (input.customHtmlTitle !== undefined) result.customHtmlTitle = optionalText(input.customHtmlTitle);
  if (input.customHtmlBody !== undefined) result.customHtmlBody = optionalText(input.customHtmlBody);
  if (input.offline !== undefined) result.offline = enabledValue(input.offline);
  if (input.offlineMessage !== undefined) result.offlineMessage = optionalText(input.offlineMessage);
  if (input.metaDescription !== undefined) result.metaDescription = optionalText(input.metaDescription).slice(0, 500);
  if (input.metaKeywords !== undefined) result.metaKeywords = optionalText(input.metaKeywords).slice(0, 500);
  if (input.robots !== undefined) {
    result.robots = optionalText(input.robots);
    if (!ROBOTS.includes(result.robots)) throw new ValidationError('robots inválido.');
  }
  if (input.sitenamePagetitles !== undefined) {
    result.sitenamePagetitles = optionalText(input.sitenamePagetitles) || 'none';
    if (!['none', 'before', 'after'].includes(result.sitenamePagetitles)) throw new ValidationError('sitenamePagetitles deve ser none, before ou after.');
  }
  if (input.homeView !== undefined) {
    result.homeView = optionalText(input.homeView) || 'category';
    if (!['category', 'featured'].includes(result.homeView)) throw new ValidationError('homeView deve ser category ou featured.');
  }
  if (input.homeCategory !== undefined) {
    result.homeCategory = optionalText(input.homeCategory).trim();
    if (!result.homeCategory && (result.homeView ?? homeView) !== 'featured') result.homeCategory = 'noticias';
    if (result.homeCategory && !/^[a-z0-9][a-z0-9_-]{0,99}$/.test(result.homeCategory)) throw new ValidationError('homeCategory deve ser um alias de categoria.');
  }
  if (input.templateStylesJson !== undefined) {
    if(input.templateStylesJson==='')result.templateStylesJson='';
    else {
      const text=typeof input.templateStylesJson==='string';
      const validated=validateTemplateStyles(text?parseStrictJson(input.templateStylesJson,'templateStylesJson'):input.templateStylesJson,definitionsByKey,{preserveValues:text});
      result.templateStylesJson=text?input.templateStylesJson:validated;
    }
  }
  if (input.componentParamsJson !== undefined) result.componentParamsJson = input.componentParamsJson === '' ? '' : jsonObject(input.componentParamsJson, 'componentParamsJson');
  return result;
}

const ROBOTS = Object.freeze(['', 'index, follow', 'noindex, follow', 'index, nofollow', 'noindex, nofollow']);

function parseStrictJson(value, field) {
  try { return JSON.parse(value); } catch { throw new ValidationError(`${field} deve ser JSON válido.`); }
}


/* ---------- Conteúdo estilo Joomla: filtros, árvore, lote, duplicar ---------- */

const lower = (value) => String(value ?? '').toLocaleLowerCase();
const tagNames = (value) => String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
const stateOf = (row) => row?.state || 'Published';
const PAGE_LIMITS = [10, 20, 50, 100];
const ARTICLE_SORTS = ['title', 'category', 'author', 'publishUp', 'featured', 'state', 'id'];
const ARTICLE_BATCH_PATCHES = Object.freeze({
  publish: { state: 'Published' }, unpublish: { state: 'Draft' }, archive: { state: 'Archived' }, trash: { state: 'Trashed' },
  // Joomla restaura da lixeira como "não publicado".
  restore: { state: 'Draft' }, feature: { featured: true }, unfeature: { featured: false }
});
const TAXONOMY_BATCH_PATCHES = Object.freeze({ publish: { state: 'Published' }, unpublish: { state: 'Unpublished' }, trash: { state: 'Trashed' }, restore: { state: 'Unpublished' } });
// Colunas novas: omitidas enquanto a lista SharePoint não foi reprovisionada (valor padrão + registro legado).
const TAXONOMY_V2_DEFAULTS = Object.freeze({ categories: { state: 'Published' }, tags: { description: '', parentId: null } });

/** Ids de todos os descendentes de `id`, imune a ciclos persistidos. */
export function descendantIds(rows, id) {
  const found = new Set();
  const stack = [Number(id)];
  while (stack.length) {
    const current = stack.pop();
    for (const row of rows) {
      if (row.parentId !== null && row.parentId !== undefined && Number(row.parentId) === current && !found.has(row.id)) { found.add(row.id); stack.push(row.id); }
    }
  }
  return found;
}

/*
 * Visibilidade por estado, a partir do parâmetro CRU (Adendo 2, item 1):
 * sem parâmetro, tudo menos a lixeira; `*`, tudo; valor simples, só aquele
 * estado; `~m:`, exatamente o conjunto — a lixeira entra se (e só se)
 * estiver no conjunto. Sem isto, `state=~m:Published,Draft` comparava a
 * string inteira contra o estado da linha e escondia TODAS as linhas.
 */
export function stateVisible(row, raw) {
  const text = String(raw ?? '').trim();
  if (!text) return stateOf(row) !== 'Trashed';
  if (text === '*') return true;
  const selected = parseMulti(text);
  if (!selected.length) return stateOf(row) !== 'Trashed';
  if (selected.includes('*')) return true;
  return selected.includes(stateOf(row));
}

/*
 * Escopo de categoria: valor simples = o ID e TODOS os descendentes
 * (formato antigo dos links `categoryId=13`); `~m:` = o conjunto EXATO de
 * IDs, sem descendentes (é o que o menu de coluna grava, porque o usuário
 * escolheu categorias nominais). `Number('~m:13')` era `NaN` e escondia
 * todas as linhas.
 */
export function categoryScopeFor(rows, raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  if (text.startsWith('~m:')) {
    const ids = parseMulti(text).map((value) => Number(value)).filter((value) => Number.isFinite(value));
    return new Set(ids);
  }
  const id = Number(text);
  if (!Number.isFinite(id)) return null;
  return new Set([id, ...descendantIds(rows, id)]);
}

/*
 * Valor de filtro da coluna Data: `AAAA-MM` derivado dos componentes de
 * CALENDÁRIO (Adendo 3, 3.1). `new Date('2026-11-01')` é interpretado
 * como meia-noite UTC e, a oeste de Greenwich, cai em 31/10 — o filtro
 * cairia no mês errado. Datas vazias viram '' (a opção "(Vazias)").
 */
export function publishMonth(value) {
  if (value === undefined || value === null || value === '') return '';
  /*
   * Datas ISO puras (`AAAA-MM-DD`) são lidas componente a componente, sem
   * passar por `new Date(...)`: a forma curta é interpretada como UTC e, a
   * oeste de Greenwich, devolve o dia anterior — o filtro cairia no mês
   * errado. Só valores com data/hora explícita (ou um `Date`) usam o
   * construtor, porque aí o instante é inequívoco.
   */
  const isoDate = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(String(value).trim());
  if (isoDate) return `${isoDate[1]}-${isoDate[2]}`;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/*
 * Rótulo canônico de uma categoria, independente da árvore de artigos:
 * devolve o caminho "Pai › Filho" (raiz primeiro), de modo que
 * homônimas em ramos distintos fiquem distinguíveis. Usado só como
 * RÓTULO no menu de filtro — o valor do filtro continua sendo o ID.
 */
export function categoryPathLabel(rows, id, labelField = 'title') {
  const byId = new Map(rows.map((row) => [Number(row.id), row]));
  const chain = [];
  const seen = new Set();
  let current = byId.get(Number(id));
  while (current && !seen.has(Number(current.id))) {
    seen.add(Number(current.id));
    chain.unshift(String(current[labelField] ?? '').trim() || `Item ${current.id}`);
    current = current.parentId === null || current.parentId === undefined ? null : byId.get(Number(current.parentId));
  }
  return chain.join(' › ');
}

/*
 * Rótulo de categoria para o menu de Artigos (Adendo 2, item 5): o caminho
 * de títulos por si só NÃO separa irmãs homônimas — duas "Notícias" sob pais
 * diferentes, ou duas filhas de mesmo título no MESMO pai, produziriam duas
 * linhas idênticas e indistinguíveis no menu. Desempate: o caminho completo,
 * e quando ainda assim houver repetição nos rótulos oferecidos, acrescenta
 * o ALIAS da categoria (identificador legível) e, se o alias também não
 * separar, o `#id`, que é único por definição. O valor do filtro continua
 * sendo o ID; isto é puramente apresentação.
 */
export function categoryFacetLabels(categories, ids) {
  const base = new Map(ids.map((id) => [String(id), categoryPathLabel(categories, id, 'title')]));
  const counts = new Map();
  for (const label of base.values()) counts.set(label, (counts.get(label) ?? 0) + 1);
  const byId = new Map(categories.map((row) => [Number(row.id), row]));
  const result = {};
  for (const [value, label] of base) {
    if ((counts.get(label) ?? 0) < 2) { result[value] = label; continue; }
    const row = byId.get(Number(value)) ?? {};
    const alias = String(row.alias ?? '').trim();
    result[value] = alias ? `${label} (${alias}) · #${value}` : `${label} · #${value}`;
  }
  return result;
}

/** Ordena em árvore (pai antes dos filhos, irmãos por título) devolvendo { row, depth }. */
export function treeOrder(rows, labelField = 'title') {
  const ids = new Set(rows.map((row) => row.id));
  const children = new Map();
  for (const row of rows) {
    const parent = row.parentId !== null && row.parentId !== undefined && ids.has(Number(row.parentId)) && Number(row.parentId) !== row.id ? Number(row.parentId) : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(row);
  }
  const seen = new Set();
  const ordered = [];
  const walk = (parent, depth) => {
    for (const row of (children.get(parent) ?? []).sort((a, b) => String(a[labelField] ?? '').localeCompare(String(b[labelField] ?? '')))) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      ordered.push({ row, depth });
      walk(row.id, depth + 1);
    }
  };
  walk(null, 0);
  // Ciclos persistidos nunca escondem registros: aparecem como raízes.
  for (const row of rows) if (!seen.has(row.id)) { seen.add(row.id); ordered.push({ row, depth: 0 }); walk(row.id, 1); }
  return ordered;
}

/** Próximo título "X (2)" e alias "x-2" ainda livres (Joomla: generateNewTitle). */
export function nextCopyNames(rows, record, titleField, aliasField) {
  const bump = (value, pattern, make) => { const match = String(value).match(pattern); return match ? make(value.slice(0, match.index), Number(match[1]) + 1) : make(value, 2); };
  const titles = new Set(rows.map((row) => lower(row[titleField])));
  const aliases = new Set(rows.map((row) => lower(row[aliasField])).filter(Boolean));
  let title = String(record[titleField] ?? '');
  let alias = String(record[aliasField] ?? '');
  do {
    title = bump(title, /\s\((\d+)\)$/, (base, n) => `${base} (${n})`);
    if (alias) alias = bump(alias, /-(\d+)$/, (base, n) => `${base}-${n}`);
  } while (titles.has(lower(title)) || (alias && aliases.has(lower(alias))));
  return { title, alias };
}

function matchesSearch(row, term, fields) {
  if (!term) return true;
  if (/^id:\d+$/i.test(term)) return row.id === Number(term.slice(3));
  return fields.some((field) => lower(row[field]).includes(lower(term)));
}

function copyFields(record) {
  const { id: _id, etag: _etag, created: _created, modified: _modified, ...copy } = record;
  for (const field of Object.keys(copy)) if (copy[field] === undefined || copy[field] === null) delete copy[field];
  return copy;
}

// Exclusão definitiva (unitária ou em lote): só da lixeira e depois das guardas do domínio.
function trashedRemove(crud, canDelete) {
  return async (id, options = {}) => {
    requireEtag(options.etag);
    const record = await crud.get(id);
    if (stateOf(record) !== 'Trashed') throw new ValidationError('Envie para a lixeira antes de excluir definitivamente.');
    await canDelete?.(record);
    return crud.remove(id, options);
  };
}

function createBatch(crud, { patches, extra = {} }) {
  return async (items, action, options = {}) => {
    if (action !== 'delete' && !Object.hasOwn(patches, action) && !Object.hasOwn(extra, action)) throw new ValidationError(`Ação em lote desconhecida: ${String(action)}.`);
    const prepared = await extra[action]?.prepare?.(options);
    return runBatch(items, async ({ id, etag }) => {
      if (action === 'delete') return crud.remove(id, { etag });
      return crud.update(id, extra[action] ? extra[action].patch(prepared) : patches[action], { etag });
    });
  };
}

async function snapshots(crud, rows) {
  // findMany omite ETag; ações da tela precisam do ETag do momento da renderização.
  // Sem ele toda ação falharia depois, então a falha aparece agora (sem detalhe interno). Concorrência limitada a 6.
  const failure = () => new Error('Não foi possível carregar os registros com a versão atual. Recarregue a página.');
  const result = new Array(rows.length);
  let next = 0;
  const worker = async () => {
    while (next < rows.length) {
      const index = next++;
      try { result[index] = await crud.get(rows[index].id); } catch { throw failure(); }
      if (!result[index]) throw failure();
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, rows.length) }, worker));
  return result;
}

export function createAdminService(repositories, { pluginManager, initialSiteConfig, moduleLayoutColumn, articleVersionsPort } = {}) {
  if (pluginManager && (typeof pluginManager.beforeSave !== 'function' || typeof pluginManager.afterSave !== 'function')) {
    throw new TypeError('pluginManager deve expor beforeSave e afterSave.');
  }
  /*
   * R-01 aditivo (PLANO-R-01 "Aditivo — armazenamento seguro do layout de
   * módulo"): `moduleLayoutColumn === true` é a PROVA EXPLÍCITA de readback
   * compatível da coluna ModuleLayout (nome interno, tipo texto, não
   * obrigatória), confirmada pela MONTAGEM após inspeção/readback — nunca
   * deduzida de leituras de linhas (presença da propriedade não prova tipo/
   * Required). Contrato da frente schema/provisionamento para a composição;
   * sem a prova, o seletor do painel permanece desabilitado e nenhum envio
   * de formulário transporta o campo (fail-closed), sem afetar outros dados
   * — `moduleInstances.layoutColumn` apenas EXPÕE a prova ao painel.
   *
   * Simetria com `createMiniJoomlaSPMiddleRepositories` (mesma frente
   * schema): a opção é exatamente um BOOLEAN — `true` apresenta a prova;
   * `false` e a omissão são o MESMO estado fail-closed (a composição pode
   * encadear `moduleLayoutColumn: probe.reason === 'compatible'` sem erro,
   * desabilitando o seletor quando a coluna não é comprovada). Valores
   * não-booleanos continuam recusados: a prova nunca é "meio verdadeira".
   */
  const layoutColumnProven = moduleLayoutColumn === true;
  if (moduleLayoutColumn !== undefined && typeof moduleLayoutColumn !== 'boolean') {
    throw new ValidationError('moduleLayoutColumn deve ser um boolean: true apresenta a prova explícita de readback compatível; false/omissão é o estado fail-closed.');
  }
  // Pure host metadata: never a row, never an ETag, never a write on mount.
  const initialDefaults = initialSiteConfig === undefined ? undefined : Object.freeze(initialSiteFields(normalizeSiteConfigInput(
    initialSiteFields(createConfig({ offline: false, offlineMessage: '', ...initialSiteFields(initialSiteConfig) }))
  )));
  const articleRows = async () => (repositories.articles ? listAll(requireRepository(repositories, 'articles')) : []);
  const categoryRows = async () => (repositories.categories ? listAll(requireRepository(repositories, 'categories')) : []);

  /*
   * Lista de artigos filtrada/ordenada/paginada no CLIENTE sobre o conjunto
   * completo (listAll).
   * ponytail: teto de 10000 itens/100 páginas do listAll e uma releitura
   * findById por linha da página (ETag); acima disso, mover filtro/ordem
   * para $filter/$orderby do SharePoint.
   */
  async function queryArticles(params = {}) {
    const [rows, categoryList] = await Promise.all([articleRows(), categoryRows()]);
    const titles = new Map(categoryList.map((row) => [row.id, row.title]));
    /*
     * G1: a ordenação e o filtro por categoria usam o ID CANÔNICO, nunca
     * o título. Duas categorias homônimas em ramos distintos têm o
     * mesmo título, então ordenar por título misturava os dois ramos e
     * não havia como distinguir a qual delas uma linha pertencia.
     * `categoryPaths` dá o rótulo desambiguado ("Pai › Filho") usado no
     * menu de filtro da coluna Categoria.
     */
    const categoryPaths = categoryFacetLabels(categoryList, categoryList.map((row) => String(row.id)));
    /*
     * Rótulo e profundidade da coluna Categoria (Adendo 3, 3.1/3.4): o menu
     * mostra "Pai › Filho" no lugar do ID, e a profundidade deixa o binder
     * reconstruir a árvore do markup plano. `treeOrder` já resolve a
     * hierarquia e tolera ciclos.
     */
    const categoryDepths = new Map(treeOrder(categoryList, 'title').map(({ row, depth }) => [String(row.id), depth]));
    const categoryScope = categoryScopeFor(categoryList, params.categoryId);
    const term = String(params.q ?? '').trim();
    /*
     * Filtros por COLUNA (menu tipo Excel). Cada chave aceita um valor
     * literal (formato antigo dos links `col_*`, até com vírgulas) ou a
     * lista multi-valor `~m:a,b` — dentro de uma coluna os valores são
     * OU (basta casar um), e entre COLUNAS diferentes são E, exatamente
     * como o AutoFiltro: escolher "Publicado" e "Arquivado" mostra as
     * duas situações, mas combinado com Autor só mostra as linhas que
     * satisfazem as duas colunas.
     */
    const columnValues = (key) => parseMulti(params[key] ?? '');
    const lowerOr = (value) => String(value ?? '').toLocaleLowerCase();
    const anyOf = (selected, value) => selected.some((wanted) => (wanted === '' ? String(value ?? '') === '' : lower(wanted) === lower(value)));
    const matchesSearchTerm = (row) => matchesSearch(row, term, ['title', 'alias', 'note']);
    /*
     * `skip` deixa uma coluna de fora do teste. Sem isso, não haveria
     * como contar as facetas: o menu de uma coluna precisa continuar
     * oferecendo os valores que o filtro ATIVO dessa mesma coluna
     * escondeu, senão a seleção vira uma armadilha (só dá para
     * restringir, nunca ampliar).
     */
    const matchesColumns = (row, skip) => {
      /*
       * Visibilidade padrão do domínio: sem `state` explícito a lixeira
       * fica oculta; `state=*` mostra tudo. Isto não é um filtro de
       * coluna, mas precisa entrar aqui para que a contagem das facetas
       * e o total da página concordem com a lista renderizada.
       *
       * Com a coluna Estado EXCLUÍDA (`skip === 'state'`) vale o padrão
       * SEM filtro (`undefined`), nunca o estado selecionado: o menu de
       * Estado precisa oferecer os valores que o próprio filtro escondeu
       * — inclusive a lixeira, que o padrão oculta. Reaplicar
       * `params.state` aqui prendia a seleção ao valor atual e tornava
       * impossível ampliar ou trocar o recorte.
       */
      if (!stateVisible(row, skip === 'state' ? undefined : params.state)) return false;
      if (skip !== 'state') {
        const selected = columnValues('state');
        if (selected.length && !selected.some((wanted) => (wanted === '*' ? true : stateOf(row) === wanted))) return false;
      }
      /*
       * `categoryId` segue a mesma regra (e é o mesmo motivo): o menu da
       * coluna Categoria precisa listar as categorias que o filtro ativo
       * escondeu, senão não há como trocar de recorte sem limpar tudo.
       */
      if (skip !== 'categoryId' && categoryScope && !categoryScope.has(Number(row.categoryId))) return false;
      if (skip !== 'featured') {
        const selected = columnValues('featured');
        if (selected.length && !selected.some((wanted) => Boolean(row.featured) === (wanted === '1'))) return false;
      }
      if (skip !== 'author') {
        const selected = columnValues('author');
        if (selected.length && !anyOf(selected, row.author)) return false;
      }
      if (skip !== 'publishUp') {
        const selected = columnValues('publishUp');
        if (selected.length && !selected.some((wanted) => (wanted === '' ? publishMonth(row.publishUp) === '' : publishMonth(row.publishUp) === wanted))) return false;
      }
      if (params.language && row.language !== params.language) return false;
      if (params.tag && !tagNames(row.tags).some((name) => lower(name) === lower(params.tag))) return false;
      if (skip !== 'title') {
        const selected = columnValues('title');
        if (selected.length && !anyOf(selected, row.title)) return false;
      }
      if (skip !== 'alias') {
        const selected = columnValues('alias');
        if (selected.length && !anyOf(selected, row.alias)) return false;
      }
      // ID é cabeçalho filtrável: sem este teste o menu oferecia os IDs mas
      // escolher um não reduzia a lista.
      if (skip !== 'id') {
        const selected = columnValues('id');
        if (selected.length && !selected.some((wanted) => String(row.id ?? '') === String(wanted))) return false;
      }
      return true;
    };
    const filtered = rows.filter((row) => matchesColumns(row, null) && matchesSearchTerm(row));
    const sort = ARTICLE_SORTS.includes(params.sort) ? params.sort : 'id';
    const direction = (params.dir ?? (sort === 'id' ? 'desc' : 'asc')) === 'desc' ? -1 : 1;
    /*
     * G1 — ordenação por categoria por ID canônico (nunca pelo título, que
     * mistura homônimas de ramos distintos). O desempate por título fica
     * ACIMA da direção para que a categoria nunca seja partida ao meio e
     * `asc`/`desc` produzam estritamente a ordem inversa. Sem isso, `desc`
     * intercalava ramos.
     */
    const key = (row) => sort === 'category' ? Number(row.categoryId) || 0 : sort === 'state' ? stateOf(row) : sort === 'featured' ? (row.featured ? 1 : 0) : sort === 'publishUp' ? (row.publishUp ? new Date(row.publishUp).getTime() || 0 : 0) : sort === 'id' ? row.id : lower(row[sort]);
    const tier = (row) => sort === 'category' ? lower(titles.get(Number(row.categoryId)) ?? '') : '';
    filtered.sort((a, b) => tier(a).localeCompare(tier(b))
      || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * direction
      || a.id - b.id);
    const limit = PAGE_LIMITS.includes(Number(params.limit)) ? Number(params.limit) : 20;
    const pageCount = Math.max(1, Math.ceil(filtered.length / limit));
    const page = Math.min(pageCount, Math.max(1, Number.parseInt(params.page, 10) || 1));
    const pageRows = await snapshots(articleCrud, filtered.slice((page - 1) * limit, page * limit));
    /*
     * `totalBase` é o total que a barra de filtros ativos usa para
     * comparar: mantém a busca `q` e ignora TODOS os filtros de coluna,
     * inclusive Estado. Usar `params.state` aqui contradizia o Adendo 2:
     * o denominador tem de ser o conjunto sem filtro de coluna, senão
     * "N de M" não mede quanto o filtro esconde.
     */
    const totalBase = rows.filter((row) => stateVisible(row, undefined) && matchesSearchTerm(row)).length;
    const columnFacets = buildColumnFacets(rows, ARTICLE_FACET_DIMENSIONS, params, {
      /*
       * O MESMO predicado da listagem (Adendo 3, 3.2), com a coluna da
       * vez excluída. Substitui a comparação exata que este módulo fazia
       * por conta própria e que fazia a soma das contagens não fechar com
       * o total da lista (autor com caixa diferente, `categoryId` com
       * descendentes, `tag` ativa).
       */
      passes: (row, key) => matchesColumns(row, key) && matchesSearchTerm(row),
      labels: { categoryId: categoryPaths },
      depths: { categoryId: categoryDepths }
    });
    /*
     * A faceta de Estado precisa oferecer TODOS os estados canônicos, não só
     * os que sobraram na listagem. O recorte padrão esconde a lixeira, então
     * `stateOf` nunca produzia "Trashed": o menu de Estado abria sem "Na
     * lixeira" e era impossível filtrar PARA dentro da lixeira a partir da
     * listagem padrão — só era possível sair dela depois de chegar por outro
     * caminho. As contagens continuam vindo do recorte real (com 0 para o
     * que está escondido), que é justamente o que o menu deve mostrar.
     */
    const stateCounts = new Map(columnFacets.state.map((option) => [option.value, option]));
    columnFacets.state = ARTICLE_STATES.map((state) => stateCounts.get(state) ?? { value: state, label: state, count: 0, empty: false });
    /*
     * A lixeira é medida SEM o recorte padrão de visibilidade: `stateVisible`
     * esconderia justamente as linhas que o usuário recebe ao escolher "Na
     * lixeira", e o menu anunciaria 0 para um estado que tem artigos — o
     * mesmo defeito do item anterior, só na contagem. Os demais estados já
     * são contados sobre o recorte real.
     */
    const trashedOption = columnFacets.state.find((option) => option.value === 'Trashed');
    if (trashedOption) {
      trashedOption.count = rows.filter((row) => stateOf(row) === 'Trashed').length;
    }
    return {
      rows: pageRows.map((row) => ({ ...row, etag: row.etag, categoryTitle: titles.get(row.categoryId) ?? '', categoryPath: categoryPaths[String(row.categoryId)] ?? '' })), total: filtered.length, totalBase, page, pageCount, limit,
      columnFacets,
      facets: { authors: [...new Set(rows.map((row) => row.author).filter(Boolean))].sort(), languages: [...new Set(rows.map((row) => row.language).filter(Boolean))].sort() }
    };
  }

  async function categoryExists(id) {
    if (!(await categoryRows()).some((row) => row.id === Number(id))) throw new ValidationError('A categoria escolhida não existe.');
  }

  const articleRepository = () => requireRepository(repositories, 'articles');
  async function saveArticle(input, { partial, id, etag, action }) {
    /*
     * Alias resolvido (0.17.38) ANTES do normalize e do beforeSave: os
     * plugins vêem o alias final. Em patch parcial sem `alias`, nada roda
     * (sem leitura do registro e sem leitura de duplicidade); com a chave,
     * a unicidade é validada contra TODOS os registros, e vazio gera a
     * partir do título que vai ser gravado (o enviado ou, sem ele, o já
     * gravado — por isso a leitura do registro atual).
     */
    const aliasInput = partial && !Object.hasOwn(input, 'alias') ? null : input;
    const existingRecord = aliasInput && partial ? await articleRepository().findById(id) : undefined;
    const resolved = aliasInput
      ? await resolveAlias({ input, partial, id, titleField: 'title', existing: existingRecord, rows: await articleRows(), entityLabel: 'um artigo' })
      : input;
    const normalized = normalizeArticleInput(resolved, { partial });
    if (!pluginManager) return partial ? articleRepository().update(id, normalized, { etag }) : articleRepository().create(normalized);
    // Optional per-write handle pins handlers/params across async persistence,
    // refresh and out-of-order completions. Legacy injected managers retain
    // their beforeSave/afterSave contract without implicit wrapping or imports.
    const savePlugins = typeof pluginManager.captureSaveOperation === 'function'
      ? await pluginManager.captureSaveOperation() : pluginManager;
    if (!savePlugins || typeof savePlugins.beforeSave !== 'function' || typeof savePlugins.afterSave !== 'function') throw new TypeError('Handle de plugins de gravação inválido.');
    const writeGuard = Object.getOwnPropertyDescriptor(savePlugins, 'assertBeforeWrite');
    if (writeGuard && (!Object.hasOwn(writeGuard, 'value') || typeof writeGuard.value !== 'function')) throw new TypeError('Guard de gravação deve ser uma função síncrona de dados.');
    const value = await savePlugins.beforeSave({ ...normalized }, { id, action });
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('onContentBeforeSave deve retornar um objeto de artigo.');
    const transformed = normalizeArticleInput(value, { partial });
    const repository = articleRepository();
    // No await between this optional synchronous operation guard and invoking
    // persistence. Legacy injected managers without a guard remain supported.
    if (writeGuard) {
      const result = writeGuard.value.call(savePlugins);
      if (result !== undefined) {
        // Invalid async guards still block the write immediately. Observe a
        // genuine Promise rejection without awaiting it or invoking thenables.
        try { Reflect.apply(Promise.prototype.then, result, [undefined, () => {}]); }
        catch { /* A non-Promise return is rejected by the same contract below. */ }
        throw new TypeError('Guard de gravação deve ser síncrono e não retornar valor.');
      }
    }
    const saved = partial
      ? await repository.update(id, transformed, { etag })
      : await repository.create(transformed);
    try {
      // SPMIDDLE update may return null after a successful MERGE 204. Read the
      // persisted record (including its current ETag) ONLY for observation;
      // never fabricate a full article from a partial patch or reuse old ETag.
      // This is not an atomic write snapshot: another editor may update the
      // record before this read. Failure here must not retry/mask the write.
      const persisted = partial && (saved === null || saved === undefined)
        ? await articleRepository().findById(id) : saved;
      if (persisted && typeof persisted === 'object' && !Array.isArray(persisted)) {
        const observed = structuredClone(persisted);
        if (persisted.etag !== undefined) Object.defineProperty(observed, 'etag', { value: persisted.etag, enumerable: false, configurable: true });
        await savePlugins.afterSave(observed, { id: persisted.id, action });
      }
    } catch { /* observacional: nunca mascara a gravação concluída */ }
    return saved;
  }
  const articleCrud = {
    ...createDomainCrud(repositories, 'articles', normalizeArticleInput),
    create: (input) => saveArticle(input, { partial: false, action: 'create' }),
    update: async (id, input, { etag } = {}) => {
      requireEtag(etag);
      return saveArticle(input, { partial: true, id, etag, action: 'update' });
    }
  };
  const articleRemove = trashedRemove(articleCrud);
  const articleBatch = createBatch({ ...articleCrud, remove: articleRemove }, {
    patches: ARTICLE_BATCH_PATCHES,
    extra: {
      move: { prepare: async ({ categoryId } = {}) => { if (!categoryId || !Number.isSafeInteger(Number(categoryId))) throw new ValidationError('Escolha a categoria de destino.'); await categoryExists(categoryId); return Number(categoryId); }, patch: (categoryId) => ({ categoryId }) }
    }
  });
  const articles = {
    ...articleCrud,
    remove: articleRemove,
    query: queryArticles,
    // "duplicate" em lote não usa o ETag da origem (a origem não é alterada).
    batch: (items, action, options) => action === 'duplicate'
      ? runBatch((Array.isArray(items) ? items : []).map((item) => ({ ...item, etag: item.etag || '"-"' })), ({ id }) => articles.duplicate(id))
      : articleBatch(items, action, options),
    async duplicate(id) {
      const record = await articleCrud.get(id);
      if (!record) throw new ValidationError('Artigo não encontrado.');
      const names = nextCopyNames(await articleRows(), record, 'title', 'alias');
      // attribsJson e demais chaves seguem intactos; a cópia nasce não publicada e sem destaque.
      return articleCrud.create({ ...copyFields(record), title: names.title, alias: names.alias, state: 'Draft', featured: false });
    }
  };
  if (articleVersionsPort) {
    const history = createArticleHistoryService({
      articles,
      versions: articleVersionsPort,
      normalizeArticleInput
    });
    articles.versions = history.versions;
    articles.compare = history.compare;
    articles.restore = history.restore;
  }

  function createTaxonomy(domain, base, normalize, { titleField, aliasField, deletionGuard, countsFor }) {
    const rowsOf = async () => (repositories[domain] ? listAll(requireRepository(repositories, domain)) : []);
    async function guardParent(id, parentId) {
      if (parentId === null || parentId === undefined) return;
      const rows = await rowsOf();
      if (!rows.some((row) => row.id === parentId)) throw new ValidationError('O item pai escolhido não existe.');
      if (id !== undefined && (parentId === Number(id) || descendantIds(rows, id).has(parentId))) throw new ValidationError('O item pai não pode ser o próprio item nem um de seus descendentes.');
    }
    const taxonomy = {
      ...base,
      async create(input) {
        const resolved = await resolveAlias({ input, partial: false, titleField, existing: undefined, rows: await rowsOf(), entityLabel: domain === 'categories' ? 'uma categoria' : 'uma tag' });
        const normalized = normalize(resolved, { partial: false });
        await guardParent(undefined, normalized.parentId);
        return requireRepository(repositories, domain).create(dropUnprovisionedDefaults(normalized, null, TAXONOMY_V2_DEFAULTS[domain]));
      },
      async update(id, input, { etag } = {}) {
        requireEtag(etag);
        const record = await base.get(id);
        const resolved = await resolveAlias({ input, partial: true, id, titleField, existing: record, rows: Object.hasOwn(input, 'alias') ? await rowsOf() : [], entityLabel: domain === 'categories' ? 'uma categoria' : 'uma tag' });
        const normalized = normalize(resolved, { partial: true });
        await guardParent(id, normalized.parentId);
        return requireRepository(repositories, domain).update(id, dropUnprovisionedDefaults(normalized, record, TAXONOMY_V2_DEFAULTS[domain]), { etag });
      },
      /** Linhas em ordem de árvore com profundidade e contagens; lixeira oculta por padrão. */
      async query(params = {}) {
        const [rows, articleList] = await Promise.all([rowsOf(), articleRows()]);
        const term = String(params.q ?? '').trim();
        const dimensions = [
          { key: 'state', reads: (row) => stateOf(row) },
          { key: titleField, reads: (row) => row[titleField] },
          { key: aliasField, reads: (row) => row[aliasField] }
        ];
        /*
         * Filtro por coluna (menu tipo Excel): cada coluna tem seu próprio
         * parâmetro e aceita VÁRIOS valores no formato múltiplo — `q`
         * continua sendo a busca textual ampla. Sem isto, a única forma de
         * filtrar uma coluna seria reusar `q`, que cruzaria título e alias.
         */
        const selectedFor = (name) => parseMulti(params[name] ?? '');
        const matchesValue = (name, value) => {
          const selected = selectedFor(name);
          return !selected.length || selected.some((wanted) => (wanted === '' ? value === '' : lower(value) === lower(wanted)));
        };
        const hasState = (row, raw = params.state) => stateVisible(row, raw);
        const matchesColumns = (row, skip) => (skip === 'state' || matchesValue('state', stateOf(row)))
          && (skip === titleField || matchesValue(titleField, row[titleField]))
          && (skip === aliasField || matchesValue(aliasField, row[aliasField]));
        const matchesTerm = (row) => matchesSearch(row, term, [titleField, aliasField]);
        const visible = treeOrder(rows, titleField).filter(({ row }) => hasState(row) && matchesTerm(row) && matchesColumns(row, null));
        const fresh = await snapshots(base, visible.map(({ row }) => row));
        /*
         * Facetas agregadas ANTES da paginação, sobre o conjunto completo:
         * a árvore inteira é devolvida (não há página), mas as contagens
         * precisam sair do conjunto não filtrado pela própria coluna.
         * `hasState` já é o critério da listagem; `matchesColumns` e
         * `matchesTerm` entram pelo MESMO predicado (Adendo 3, 3.2).
         *
         * Ao EXCLUIR a coluna Estado, a visibilidade volta ao padrão SEM
         * filtro: senão a faceta de Estado só ofereceria o valor já
         * selecionado e a lixeira nunca apareceria (mesmo defeito
         * corrigido na listagem de artigos).
         */
        const columnFacets = buildColumnFacets(rows, dimensions, params, {
          passes: (row, key) => stateVisible(row, key === 'state' ? undefined : params.state) && matchesTerm(row) && matchesColumns(row, key)
        });
        /*
         * Mesmo defeito e mesma correção da listagem de artigos: a faceta de
         * Estado precisa oferecer a lista canônica inteira da taxonomia
         * (incluindo "Na lixeira", que o recorte padrão esconde) e nunca o
         * curinga `state=*` como se fosse um valor com contagem.
         */
        const stateCounts = new Map(columnFacets.state.map((option) => [option.value, option]));
        columnFacets.state = TAXONOMY_STATES.map((state) => stateCounts.get(state) ?? { value: state, label: state, count: 0, empty: false });
        // Mesma regra da listagem de artigos: a lixeira é contada sobre o
        // conjunto real, não sobre o recorte padrão que a esconde.
        const trashedOption = columnFacets.state.find((option) => option.value === 'Trashed');
        if (trashedOption) {
          trashedOption.count = rows.filter((row) => stateVisible(row, 'Trashed')).length;
        }
        const totalBase = rows.filter((row) => stateVisible(row, undefined) && matchesTerm(row)).length;
        const result = visible.map(({ depth }, index) => ({ ...fresh[index], etag: fresh[index].etag, depth, counts: countsFor(fresh[index], articleList) }));
        /*
         * A taxonomia devolve a árvore inteira (sem página) e expõe as
         * facetas como propriedade NÃO enumerável para preservar a
         * compatibilidade de `query()` com quem já itera o array de
         * linhas diretamente; `total`/`totalBase` seguem o mesmo caminho.
         */
        Object.defineProperty(result, 'columnFacets', { value: columnFacets, enumerable: false });
        Object.defineProperty(result, 'total', { value: visible.length, enumerable: false });
        Object.defineProperty(result, 'totalBase', { value: totalBase, enumerable: false });
        return result;
      },
      /** Opções de pai indentadas, sem o item e seus descendentes (impede ciclos) nem itens na lixeira. */
      async treeOptions({ excludeId, current } = {}) {
        const rows = await rowsOf();
        const blocked = excludeId === undefined ? new Set() : new Set([Number(excludeId), ...descendantIds(rows, excludeId)]);
        const paths = new Map(rows.map((row) => [Number(row.id), categoryPathLabel(rows, row.id, titleField)]));
        const counts = new Map();
        for (const path of paths.values()) counts.set(path, (counts.get(path) ?? 0) + 1);
        return treeOrder(rows, titleField)
          .filter(({ row }) => !blocked.has(row.id) && (stateOf(row) !== 'Trashed' || row.id === Number(current)))
          /*
           * G1: homônimas em ramos distintos produziam rótulos idênticos
           * ("Avisos" e "Avisos"), impossíveis de distinguir no dropdown.
           * O rótulo vira o caminho completo ("Pai › Avisos") SÓ quando
           * existe mais de uma categoria com o mesmo caminho textual —
           * caso contrário mantém a indentação simples e legível do
           * Joomla real. Quando nem o caminho desambigua (irmãs de mesmo
           * título sob o mesmo pai), o alias entra como sufixo, porque é
           * ele que o usuário vê e que o serviço usa para filtrar.
           */
          .map(({ row, depth }) => {
            const path = paths.get(Number(row.id)) ?? String(row[titleField] ?? '');
            const label = (counts.get(path) ?? 0) > 1 ? path : row[titleField];
            const alias = String(row[aliasField] ?? '').trim();
            const collides = counts.get(label) > 1 || (label === path && (counts.get(path) ?? 0) > 1);
            const text = collides && alias && !label.endsWith(`(${alias})`) ? `${label} (${alias})` : label;
            return { value: row.id, label: `${'— '.repeat(depth)}${text}` };
          });
      },
      async duplicate(id) {
        const record = await base.get(id);
        if (!record) throw new ValidationError('Registro não encontrado.');
        const names = nextCopyNames(await rowsOf(), record, titleField, aliasField);
        return taxonomy.create({ ...copyFields(record), [titleField]: names.title, [aliasField]: names.alias, state: 'Unpublished' });
      }
    };
    taxonomy.remove = trashedRemove(base, async (record) => {
      if ((await rowsOf()).some((row) => row.parentId === record.id)) throw new ValidationError('Remova ou mova os itens filhos antes de excluir.');
      await deletionGuard(record, await articleRows());
    });
    const runTaxonomyBatch = createBatch(taxonomy, { patches: TAXONOMY_BATCH_PATCHES });
    // "duplicate" em lote não usa o ETag da origem (a origem não é alterada).
    taxonomy.batch = (items, action, options) => action === 'duplicate'
      ? runBatch((Array.isArray(items) ? items : []).map((item) => ({ ...item, etag: item.etag || '"-"' })), ({ id }) => taxonomy.duplicate(id))
      : runTaxonomyBatch(items, action, options);
    return taxonomy;
  }

  const countStates = (row, articleList) => articleList.filter((article) => article.categoryId === row.id).reduce((total, article) => ({ ...total, [stateOf(article)]: (total[stateOf(article)] ?? 0) + 1 }), { Published: 0, Draft: 0, Archived: 0, Trashed: 0 });
  const categories = createTaxonomy('categories', createDomainCrud(repositories, 'categories', normalizeCategoryInput), normalizeCategoryInput, {
    titleField: 'title', aliasField: 'alias', countsFor: countStates,
    deletionGuard: (record, articleList) => { if (articleList.some((article) => article.categoryId === record.id)) throw new ValidationError('A categoria ainda possui artigos; mova-os ou exclua-os antes.'); }
  });
  const tags = createTaxonomy('tags', createDomainCrud(repositories, 'tags', normalizeTagInput), normalizeTagInput, {
    titleField: 'name', aliasField: 'alias', deletionGuard: () => {},
    countsFor: (row, articleList) => ({ count: articleList.filter((article) => stateOf(article) !== 'Trashed' && tagNames(article.tags).some((name) => lower(name) === lower(row.name))).length })
  });
  const menu = createDomainCrud(repositories, 'menu', normalizeMenuInput);
  const extensionCrud = createDomainCrud(repositories, 'extensions', normalizeExtensionInput);
  const templateCrud = createDomainCrud(repositories, 'templates', normalizeTemplateInput);
  const moduleCrud = createDomainCrud(repositories, 'moduleInstances', normalizeModuleInstanceInput);

  async function currentConfig() {
    if (!repositories.siteConfig) return null;
    const repository = requireRepository(repositories, 'siteConfig');
    const rows = await listAll(repository);
    if (rows.length > 1) throw new ValidationError('Há configurações de site duplicadas. Nenhum registro foi escolhido ou alterado.');
    return rows.length ? repository.findById(rows[0].id) : null;
  }

  async function requireUniqueKey(domain, key, id) {
    const rows = await listAll(requireRepository(repositories, domain));
    if (rows.some((row) => row.key === key && row.id !== id)) throw new ValidationError('Já existe um registro com esta chave.');
  }

  async function validatePosition(position) {
    if (MODULE_POSITIONS.includes(position)) return;
    const rows = repositories.templates ? await listAll(requireRepository(repositories, 'templates')) : [];
    // Valide todo o catálogo antes de aceitar uma declaração, mesmo quando
    // outro template já contém a posição. Ausência legada não é corrupção.
    const declared = rows.filter((row) => !BUILTIN_TEMPLATES.includes(row.key)).map((row) => {
      const value = positionData(row, 'positionsJson');
      return value === undefined || value === null || value === '' ? [] : JSON.parse(templatePositions(value));
    });
    if (declared.some((positions) => positions.includes(position))) return;
    /*
     * Linha de colunas (0.21.0): os nomes de coluna de linhas FORA da
     * lixeira também são posições válidas (publicadas ou não), porque o
     * módulo nelas continua administrável — só deixa de ser exibido
     * enquanto a linha não estiver publicada na página. Linhas na lixeira
     * não publicam coluna: aceitar a posição de uma linha descartada
     * criaria módulo que nenhuma renderização encontra.
     */
    const instanceRows = repositories.moduleInstances ? await listAll(requireRepository(repositories, 'moduleInstances')) : [];
    const columnNames = instanceRows.filter((row) => isLayoutRow(row) && row.trashed !== true)
      .flatMap((row) => layoutRowColumnsFromJson(row.settingsJson));
    if (columnNames.includes(position)) return;
    throw new ValidationError('position deve ser declarada por um template registrado.');
  }

  /*
   * Linha de colunas (0.21.0) — visão de serviço sobre as instâncias.
   * `_rowsOfModuleInstances` carrega TODAS as linhas uma única vez por
   * operação (inclusive despublicadas e na lixeira) porque as regras de
   * unicidade de nome e de proteção contra órfãos valem em qualquer estado.
   */
  async function _rowsOfModuleInstances() {
    return repositories.moduleInstances ? listAll(requireRepository(repositories, 'moduleInstances')) : [];
  }

  const isLayoutRow = (row) => row?.extensionKey === LAYOUT_ROW_KEY;
  const _isTrashedRow = (row) => row?.trashed === true;

  /*
   * Colunas de uma linha, com `null` filtrado: só nomes válidos entram
   * nas regras de colisão/atribuição.
   */
  const _rowColumnNames = (row) => layoutRowColumns(parseJsonObject(row?.settingsJson, { strict: true, field: 'settingsJson' })).filter((name) => name !== null);

  /*
   * Todas as linhas (inclusive despublicadas ou na lixeira) com as suas
   * colunas computadas: base de unicidade, de `positions().columns` e das
   * proteções contra órfãos.
   */
  async function _layoutRowsWithColumns() {
    const rows = await _rowsOfModuleInstances();
    return rows.filter(isLayoutRow).map((row) => ({
      row,
      // Outras linhas: leitura tolerante (corrompida = sem colunas).
      columns: layoutRowColumnsFromJson(row.settingsJson)
    }));
  }

  function _moduleTitleWithTrashSuffix(row) {
    return _isTrashedRow(row) ? `${String(row?.title ?? '')} (na lixeira)` : String(row?.title ?? '');
  }

  /*
   * Regras de gravação de uma Linha de colunas (create e update do painel).
   * `recordBefore` é o registro atual quando existe (update).
   *
   * 1. `layoutRowSettingsProblems` contra templatePositions + colunas de
   *    todas as OUTRAS linhas (inclusive despublicadas e na lixeira).
   * 2. A posição da linha não pode ser coluna de nenhuma linha (recursão).
   * 3. Renomear ou reduzir colunas com módulos: recusa listando os módulos.
   */
  async function _validateLayoutRowRecord({ resultingRecord, recordBefore = null }) {
    const resultingSettings = parseJsonObject(resultingRecord.settingsJson, { strict: true, field: 'settingsJson' });
    const rowsWithColumns = await _layoutRowsWithColumns();
    const selfId = Number(resultingRecord.id ?? 0);
    const otherRowNames = rowsWithColumns
      .filter(({ row }) => Number(row.id) !== selfId)
      .flatMap(({ columns }) => columns);
    const templatePositionsForValidation = [
      ...MODULE_POSITIONS,
      ...(await _allTemplatePositions())
    ];
    const problems = layoutRowSettingsProblems(resultingSettings, {
      templatePositions: templatePositionsForValidation,
      otherRowNames
    });
    if (problems.length) throw new ValidationError(problems.join(' '));
    const resultingColumns = layoutRowColumns(resultingSettings).filter((name) => name !== null);
    if (rowsWithColumns.some(({ columns }) => columns.includes(resultingRecord.position))) {
      throw new ValidationError('Uma Linha de colunas não pode ficar dentro de uma coluna.');
    }
    if (recordBefore) {
      await _guardColumnRenameOrphans(recordBefore, resultingColumns, rowsWithColumns);
    }
  }

  async function _allTemplatePositions() {
    const rows = repositories.templates ? await listAll(requireRepository(repositories, 'templates')) : [];
    return rows.filter((row) => !BUILTIN_TEMPLATES.includes(row.key)).flatMap((row) => {
      const value = positionData(row, 'positionsJson');
      return value === undefined || value === null || value === '' ? [] : JSON.parse(templatePositions(value));
    });
  }

  /*
   * Gravação de linha que retira nomes antigos (renomear ou reduzir): se um
   * nome que sai tem módulos, recusa com a mensagem que lista os títulos.
   */
  async function _guardColumnRenameOrphans(recordBefore, resultingColumns, rowsWithColumns) {
    const beforeColumns = _rowColumnNames(recordBefore).filter((name) => name !== null);
    const removed = beforeColumns.filter((name) => !resultingColumns.includes(name));
    if (!removed.length) return;
    const all = await _rowsOfModuleInstances();
    for (const name of removed) {
      const orphans = all.filter((row) => row.position === name && Number(row.id) !== Number(recordBefore.id));
      if (orphans.length) {
        throw new ValidationError(`A coluna "${name}" ainda tem módulos: ${orphans.map((row) => `"${_moduleTitleWithTrashSuffix(row)}"`).join(', ')}. Mova-os ou exclua-os antes de renomear ou remover a coluna.`);
      }
    }
  }

  /*
   * Enviar para a lixeira (ou excluir) uma linha com módulos nas colunas:
   * recusa com a mensagem que lista módulo e coluna de cada um.
   */
  async function _guardRowTrashOrRemove(recordBefore) {
    const columns = _rowColumnNames(recordBefore).filter((name) => name !== null);
    if (!columns.length) return;
    const all = await _rowsOfModuleInstances();
    const orphansByColumn = columns.map((name) => ({
      name,
      orphans: all.filter((row) => row.position === name && Number(row.id) !== Number(recordBefore.id))
    })).filter(({ orphans }) => orphans.length);
    if (orphansByColumn.length) {
      throw new ValidationError(`A Linha de colunas "${String(recordBefore.title ?? '')}" ainda tem módulos nas colunas: ${orphansByColumn.flatMap(({ name, orphans }) => orphans.map((row) => `"${_moduleTitleWithTrashSuffix(row)}" (${name})`)).join(', ')}. Mova-os ou exclua-os antes.`);
    }
  }

  async function requireModuleConfiguration(input) {
    const normalized = normalizeModuleInstanceInput(input, { partial: false });
    const kind = input.scopeKind || 'All';
    const route = input.scopeRoute || '';
    if (kind === 'Route' && !route) throw new ValidationError('scopeRoute é obrigatório quando scopeKind é Route.');
    if (kind !== 'Route' && (route || input.scopeCategoryAlias)) throw new ValidationError('Rota e categoria exigem escopo Route.');
    if (input.scopeCategoryAlias && route !== 'category') throw new ValidationError('scopeCategoryAlias só se aplica à rota category.');
    if (['only', 'except'].includes(normalized.assignment) && !normalizeAssignmentTokens(normalized.assignmentJson).length) throw new ValidationError('Selecione ao menos uma página para a atribuição escolhida.');
    const settings = normalized.settingsJson ? JSON.parse(normalized.settingsJson) : {};
    for (const field of ['moduleClass', 'headerClass']) {
      if (settings[field] !== undefined && (typeof settings[field] !== 'string' || !MODULE_CLASS_PATTERN.test(settings[field]))) throw new ValidationError(`${field} aceita apenas letras, números, espaço, hífen e underscore.`);
    }
    if (settings.headerTag !== undefined && !['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'span', 'p'].includes(settings.headerTag)) throw new ValidationError('headerTag inválida.');
    /*
     * F1a (§4.4b): o painel aceita a chave ANTIGA (kebab) e a canônica
     * (`mod_*`); grava sempre a CANÔNICA. A exceção de posse continua a do
     * aumento anterior: quando uma extensão REGISTRADA tem a chave antiga
     * (legado `articles-featured`, extensão instalada antes de o tipo virar
     * nativo), a instância pertence à extensão e a chave gravada é a da
     * extensão. `normalized` carrega o que veio do formulário; o valor
     * efetivamente persistido é devolvido em `extensionKey`.
     */
    const submitted = normalized.extensionKey;
    const canonical = canonicalModuleKey(submitted);
    let rows = [];
    if (!BUILTIN_MODULE_KEYS.includes(canonical) || isLegacyModuleKey(submitted)) {
      rows = repositories.extensions ? await listAll(requireRepository(repositories, 'extensions')) : [];
    }
    // Só o legado articles-featured conserva a posse de uma chave nativa;
    // os demais registros antigos podem apenas desabilitar o módulo nativo.
    const extensionOwned = (!BUILTIN_MODULE_KEYS.includes(canonical) || submitted === 'articles-featured')
      && rows.some((row) => row.key === submitted && row.type === 'Module');
    const effectiveKey = extensionOwned ? submitted : canonical;
    normalized.extensionKey = effectiveKey;
    if (!extensionOwned && !BUILTIN_MODULE_KEYS.includes(effectiveKey)) {
      if (!rows.some((row) => row.key === effectiveKey && row.type === 'Module')) throw new ValidationError('extensionKey deve identificar um módulo nativo ou Module registrado.');
    }
    // Definições e ETag da MESMA resposta findById (0.17.29e, achado 2 da
    // confirmação 2): o catálogo (findMany) só localiza o id; se a extensão
    // trocar entre as duas leituras, manifestar/ETag divergiriam e o
    // snapshot validaria num schema com o ETag do outro. Repositórios sem
    // findById (fixtures legadas) mantêm o comportamento anterior, com as
    // definições do catálogo e sem conferência de troca.
    const catalogRow = rows.find((row) => row.key === normalized.extensionKey && row.type === 'Module');
    let extensionRow = null;
    if (catalogRow && repositories.extensions && typeof repositories.extensions.findById === 'function') {
      extensionRow = await repositories.extensions.findById(catalogRow.id);
      if (!extensionRow || extensionRow.key !== normalized.extensionKey) throw new ValidationError('Extensão do módulo mudou durante a validação; repita a operação.');
    }
    const definitionSource = extensionRow ? moduleTypeCatalog([...rows.filter((row) => row.key !== normalized.extensionKey), extensionRow]) : moduleTypeCatalog(rows);
    const type = definitionSource.find((entry) => entry.key === normalized.extensionKey);
    if (extensionRow && !type) throw new ValidationError('Extensão do módulo mudou durante a validação; repita a operação.');
    const definitions = [...(type?.params ?? []), ...MODULE_ADVANCED_PARAMS];
    normalizeParamValues(definitions, settings);
    const tracked = Boolean(extensionRow?.etag);
    return { extensionKey: normalized.extensionKey, tracked, extensionEtag: extensionRow?.etag ?? null, definitions };
  }

  const extensions = {
    ...extensionCrud,
    async create(input) {
      const normalized = normalizeExtensionInput(input, { partial: false });
      await requireUniqueKey('extensions', normalized.key);
      // Component (CONTRATO-COMPONENTES-EXTERNOS §1): envelope validado à
      // entrada; a gravação efetiva de Type=Component depende da prova de
      // schema na camada do repositório (extensionTypeColumn, fail-closed).
      if (normalized.type === 'Component') {
        const { manifest } = requireComponentManifestShape(normalized);
        normalized.paramsJson = normalizeComponentParams(manifest, normalized.paramsJson);
        const rows = await listAll(requireRepository(repositories, 'extensions'));
        assertComponentIdentityUnique(normalized.key, manifest, rows);
        const projected = [...rows, { ...normalized, enabled: normalized.enabled !== false }];
        assertNoDuplicateServiceDeclarations(projected);
        assertNoServiceIdConflicts(projected);
        assertActiveDependentsCompatible(projected);
      }
      return requireRepository(repositories, 'extensions').create(dropUnprovisionedDefaults({ enabled: true, ...normalized }, null, EXTENSION_V2_DEFAULTS));
    },
    async update(id, input, options = {}) {
      requireEtag(options.etag);
      const record = await extensionCrud.get(id);
      if (!record) throw new ValidationError('Extensão não encontrada.');
      for (const field of ['key', 'type', 'entryPointUrl']) {
        if (input[field] !== undefined && input[field] !== record[field]
          && !(field === 'entryPointUrl' && options.revisionSwap === true && ['Component', 'Module', 'Plugin'].includes(record.type))) {
          throw new ValidationError(`${field} pertence ao manifesto registrado e não pode ser alterado.`);
        }
      }
      const normalized = updateManifestPatch(normalizeExtensionInput(input, { partial: true, type: record.type }), record);
      // Component: habilitar/desabilitar avalia dependências (§§5/6 do
      // contrato); atualizar envelope revalida requires contra provides.
      if (record.type === 'Component') {
        const rows = await listAll(requireRepository(repositories, 'extensions'));
        const proposedManifestJson = normalized.manifestJson ?? record.manifestJson;
        const { manifest } = requireComponentManifestShape({ ...record, ...normalized, manifestJson: proposedManifestJson });
        assertComponentIdentityStable(record, manifest);
        const proposedParams = normalized.paramsJson ?? record.paramsJson;
        normalized.paramsJson = normalizeComponentParams(manifest, proposedParams);
        const projected = rows.map((row) => row.id === id ? { ...row, ...normalized, enabled: normalized.enabled ?? row.enabled } : row);
        assertComponentIdentityUnique(record.key, manifest, rows);
        if (normalized.manifestJson !== undefined && normalized.manifestJson !== record.manifestJson) assertNoDuplicateServiceDeclarations(projected);
        if (input.enabled === true) assertComponentDependencies(record.key, projected);
        if (input.enabled === false) await assertNoActiveDependents(record.key, projected);
        assertNoServiceIdConflicts(projected);
        assertActiveDependentsCompatible(projected);
      }
      return requireRepository(repositories, 'extensions').update(id, dropUnprovisionedDefaults(normalized, record, EXTENSION_V2_DEFAULTS), { etag: options.etag });
    },
    async remove(id, options) {
      const record = await extensionCrud.get(id);
      if (record.type === 'Plugin' && NATIVE_PLUGIN_URLS.includes(record.entryPointUrl)) throw new ValidationError('Plugins nativos não podem ser excluídos; desabilite-os.');
      if (record.type === 'Module' && repositories.moduleInstances) {
        const instances = await listAll(requireRepository(repositories, 'moduleInstances'));
        if (instances.some((row) => row.extensionKey === record.key)) throw new ValidationError('Remova ou reatribua as instâncias antes de excluir o registro do módulo.');
      }
      // Component (§6): remoção avalia DEPENDENTES ATIVOS e itens de menu
      // canônicos; dados de domínio e arquivos NUNCA são apagados pelo núcleo.
      if (record.type === 'Component') {
        const rows = await listAll(requireRepository(repositories, 'extensions'));
        await assertProviderRemovable(record, rows);
        await assertNoComponentMenuReferences(record, {
          menuAvailable: Boolean(repositories.menu),
          listRows: () => listAll(requireRepository(repositories, 'menu'))
        });
      }
      return extensionCrud.remove(id, options);
    }
  };
  const templates = {
    ...templateCrud,
    available: Boolean(repositories.templates),
    async create(input) {
      const normalized = normalizeTemplateInput(input, { partial: false });
      await requireUniqueKey('templates', normalized.key);
      return templateCrud.create({ enabled: true, ...normalized });
    },
    async update(id, input, options = {}) {
      requireEtag(options.etag);
      const record = await templateCrud.get(id);
      if (!record) throw new ValidationError('Template não encontrado.');
      for (const field of ['key', 'entryPointUrl']) {
        if (input[field] !== undefined && input[field] !== record[field]) throw new ValidationError(`${field} pertence ao manifesto registrado e não pode ser alterado.`);
      }
      const config = await currentConfig();
      if (record.key === (config?.templateKey || 'default') && input.enabled === false) throw new ValidationError('Escolha outro template padrão antes de desativar este template.');
      const normalized = normalizeTemplateInput(input, { partial: true, existingStyles: ownDataValue(record, 'styles') });
      return requireRepository(repositories, 'templates').update(id, normalized, { etag: options.etag });
    },
    async remove(id, options) {
      const record = await templateCrud.get(id);
      const config = await currentConfig();
      if (record.key === (config?.templateKey || 'default')) throw new ValidationError('Escolha outro template padrão antes de excluir este registro.');
      return templateCrud.remove(id, options);
    },
    async setDefault(id, { etag, configEtag } = {}) {
      requireEtag(etag, 'etag do template');
      const record = await templateCrud.get(id);
      if (record.etag !== etag) throw Object.assign(new Error('Template alterado por outra pessoa.'), { code: 'concurrency-conflict' });
      if (!record.enabled) throw new ValidationError('Habilite o template antes de torná-lo padrão.');
      const repository = requireRepository(repositories, 'siteConfig');
      const config = await currentConfig();
      if (!config) return siteConfig.save({ templateKey: record.key });
      requireEtag(configEtag, 'etag da configuração');
      return repository.update(config.id, { templateKey: record.key }, { etag: configEtag });
    }
  };
  const moduleInstances = {
    ...moduleCrud,
    /** R-01 aditivo: prova explícita de readback compatível da coluna ModuleLayout (fail-closed no painel). */
    ...(layoutColumnProven ? { layoutColumn: true } : {}),
    async create(input) {
      // F1a §4.4b: grava a canônica devolvida pela validação do snapshot
      // (posse de extensão legada mantida por requireModuleConfiguration).
      const snapshot = await requireModuleConfiguration(input);
      const normalized = normalizeModuleInstanceInput({ enabled: true, ordering: 0, scopeKind: 'All', ...input, ...(snapshot.extensionKey !== input.extensionKey ? { extensionKey: snapshot.extensionKey } : {}) }, { partial: false });
      await validatePosition(normalized.position);
      if (normalized.extensionKey === LAYOUT_ROW_KEY) {
        await _validateLayoutRowRecord({ resultingRecord: normalized });
      }
      const created = await requireRepository(repositories, 'moduleInstances').create(dropUnprovisionedDefaults(normalized, null, MODULE_V2_DEFAULTS));
      await revalidateModuleSchemaSwap(snapshot, created, null, null, null);
      return created;
    },
    async update(id, input, options = {}) {
      requireEtag(options.etag);
      const patch = normalizeModuleInstanceInput(input, { partial: true });
      const record = await moduleCrud.get(id);
      if (!record) throw new ValidationError('Módulo não encontrado.');
      // Não permita que um formulário substitua configurações corrompidas
      // por defaults, mesmo quando o patch já contém settings válidos.
      parseJsonObject(record.settingsJson, { strict: true, field: 'settingsJson' });
      normalizeAssignmentTokens(record.assignmentJson);
      const snapshot = await requireModuleConfiguration({ ...record, ...input });
      // F1a §4.4b: o salvamento grava a canônica — instância com chave antiga
      // é convertida agora (posse de extensão legada mantida pelo snapshot).
      if (snapshot.extensionKey !== record.extensionKey && (!patch.extensionKey || patch.extensionKey === input.extensionKey || patch.extensionKey === record.extensionKey)) patch.extensionKey = snapshot.extensionKey;
      // Patches sem mudança de posição preservam módulos cujo template foi
      // removido/desativado. Criar/duplicar ou mover exige uma declaração atual.
      if (patch.position !== undefined && patch.position !== record.position) await validatePosition(patch.position);
      const resultingRecord = { ...record, ...patch };
      if (resultingRecord.extensionKey === LAYOUT_ROW_KEY) {
        // Enviar linha para a lixeira com módulos nas colunas: recusado.
        // Despublicar (`enabled: false`) é permitido porque é temporário.
        if (patch.trashed === true && record.trashed !== true) {
          await _guardRowTrashOrRemove(resultingRecord);
        }
        await _validateLayoutRowRecord({ resultingRecord, recordBefore: record });
      }
      const normalized = dropUnprovisionedDefaults(patch, record, MODULE_V2_DEFAULTS);
      const updated = await requireRepository(repositories, 'moduleInstances').update(id, normalized, { etag: options.etag, ...(typeof options.writeGuard === 'function' ? { writeGuard: options.writeGuard } : {}) });
      await revalidateModuleSchemaSwap(snapshot, updated, record, repositories.moduleInstances);
      return updated;
    },
    async remove(id, options = {}) {
      // A linha só sai definitivamente da lixeira; a mesma regra de órfãos
      // da lixeira protege a exclusão (seção 4.5 do plano).
      const record = await moduleCrud.get(id);
      if (isLayoutRow(record)) {
        await _guardRowTrashOrRemove(record);
      }
      return moduleCrud.remove(id, options);
    }
  };

  /*
   * Concorrência da troca de schema (0.17.29d/29e): o
   * requireModuleConfiguration valida ANTES de a escrita partir, e uma
   * escrita de instância pode persistir depois de o upgrade()/rollback()
   * do instalador já ter trocado a extensão e concluído a própria
   * revalidação pós-troca. O fechamento é nos DOIS lados, sem lock, porque
   * leitura e escrita de item são linearizáveis por item no SharePoint:
   * - se a escrita (W) persistiu antes da releitura das instâncias (R),
   *   o instalador a vê na revalidação pós-troca;
   * - se W persistiu depois, então a troca (S) veio antes de R, que veio
   *   antes de W, e a releitura da extensão feita AQUI, depois de W, vê o
   *   ETag novo e revalida os settings gravados. O snapshot inicial só é
   *   coerente porque definições e ETag vêm da MESMA resposta findById
   *   (0.17.29e) — manifesto de uma leitura com ETag de outra permitiria
   *   validar no schema antigo e registrar o ETag novo como se fosse o
   *   snapshot validado.
   * Desfazer (0.17.29e): o ETag autorizador é SOMENTE o devolvido pela
   * própria escrita (`persistedRow?.etag`) — a releitura por findById serve
   * para validação/diagnóstico, nunca como recibo; sem recibo próprio, é
   * revisão manual, sem nova escrita. Com recibo próprio e uma edição
   * posterior de outra pessoa, o desfazer conflita (412) e preserva a
   * edição. Custo: um GET da extensão a mais por gravação de instância de
   * extensão, e um findById da instância quando o update não devolve corpo.
   */
  async function revalidateModuleSchemaSwap(snapshot, persistedRow, previousRecord, instanceRepository) {
    if (!snapshot?.tracked || !repositories.extensions) return;
    const extensionRepository = requireRepository(repositories, 'extensions');
    if (typeof extensionRepository.findById !== 'function') return; // legado sem prova de ETag
    const rows = await listAll(extensionRepository);
    const catalogRow = rows.find((row) => row.key === snapshot.extensionKey);
    if (!catalogRow) throw new ValidationError('Extensão do módulo deixou de existir durante a gravação; verifique o catálogo.');
    // Definições e ETag da MESMA resposta findById (0.17.29e, achado 2).
    const extensionRow = await extensionRepository.findById(catalogRow.id);
    if (!extensionRow || extensionRow.key !== snapshot.extensionKey) throw new ValidationError('Extensão do módulo mudou durante a gravação; verifique o catálogo.');
    const extensionEtag = extensionRow.etag ?? null;
    const moved = Boolean(extensionEtag) && extensionEtag !== snapshot.extensionEtag;
    if (!moved) return;
    const definitions = moduleTypeCatalog([...rows.filter((row) => row.key !== snapshot.extensionKey), extensionRow]).find((entry) => entry.key === snapshot.extensionKey)?.params ?? [];
    const all = [...definitions, ...MODULE_ADVANCED_PARAMS];
    const instanceId = persistedRow?.id ?? previousRecord?.id;
    const instanceRepository2 = instanceRepository ?? requireRepository(repositories, 'moduleInstances');
    // MERGE 204 sem corpo (SPMIDDLE): o update devolve null; os settings
    // efetivamente gravados são relidos por id para VALIDAÇÃO — mas a
    // releitura nunca fornece o ETag do desfazer (0.17.29e, achado 1).
    const persisted = (typeof instanceRepository2.findById === 'function' ? await instanceRepository2.findById(instanceId) : null) ?? persistedRow ?? previousRecord;
    const settings = parseJsonObject(persisted?.settingsJson, { strict: true, field: 'settingsJson' });
    try {
      normalizeParamValues(all, settings);
    } catch (error) {
      // Recibo próprio: somente o ETag devolvido pela própria escrita.
      const undoEtag = persistedRow?.etag ?? null;
      if (!undoEtag) throw new ValidationError(`Revisao manual necessaria: os settings gravados ficaram invalidos para a revisao atual da extensao (${error.message}) e o armazenamento nao devolveu recibo (ETag) da propria escrita, sem o qual um desfazer seguro nao e possivel.`);
      try {
        if (previousRecord) {
          await instanceRepository2.update(previousRecord.id, { settingsJson: previousRecord.settingsJson }, { etag: undoEtag });
        } else {
          // create: desfaz levando a linha recem-criada para a lixeira com o
          // mesmo mecanismo de escrita do servico (update por ETag).
          await instanceRepository2.update(persistedRow.id, { trashed: true, enabled: false }, { etag: undoEtag });
        }
      } catch (undoError) {
        if (undoError?.code === 'concurrency-conflict') throw new ValidationError(`Revisao manual necessaria: ${error.message}; a instancia foi editada por outra pessoa depois desta gravacao, e o desfazer conflitou preservando essa edicao.`);
        throw undoError;
      }
      throw new ValidationError(`A extensao mudou de revisao durante a gravacao e os settings gravados ficaram invalidos (${error.message}); a gravacao foi desfeita com o recibo da propria escrita.`);
    }
  }

  const siteConfig = {
      defaults: initialDefaults,
      /*
       * Achado real (validado contra o tenant real): o
       * `createRepository.findMany()` do SPMIDDLE (data-core) nunca anexa
       * `etag` aos itens — só `findById`/`create`/`update` fazem isso
       * (ver result() em packages/data-core/src/repository.js). Por isso
       * esta função localiza a linha única via findMany() (que só serve
       * para achar o id, já que a lista nunca tem mais de uma linha por
       * convenção), mas relê o etag confiável via findById() antes de
       * devolver — nunca confia no etag (inexistente) do item de
       * findMany(). Sem essa releitura, qualquer update() subsequente
       * falharia com "etag é obrigatório" ou, peor, um etag indefinido
       * seria silenciosamente aceito como string vazia.
       */
      async get() {
        const repository = requireRepository(repositories, 'siteConfig');
        const rows = await listAll(repository);
        if (rows.length > 1) throw new ValidationError('Há configurações de site duplicadas. Nenhum registro foi escolhido ou alterado.');
        if (!rows.length) return null;
        return repository.findById(rows[0].id);
      },
      /* Upsert por linha única: cria se a lista estiver vazia, senão exige etag e atualiza a linha existente (mesma exigência de concorrência otimista do resto do painel). */
      async save(input, { etag } = {}) {
        const repository = requireRepository(repositories, 'siteConfig');
        const operationalInput = { ...input };
        for (const field of ['metaDescription', 'metaKeywords', 'robots', 'sitenamePagetitles']) delete operationalInput[field];
        const rows = await listAll(repository);
        if (rows.length > 1) throw new ValidationError('Há configurações de site duplicadas. Nenhum registro foi escolhido ou alterado.');
        if (rows.length) requireEtag(etag, 'etag da configuração');
        const record = rows.length ? await repository.findById(rows[0].id) : null;
        readHomeShowComponent(record?.componentParamsJson);
        if (input.homeShowComponent !== undefined) {
          const currentJson = input.componentParamsJson !== undefined ? input.componentParamsJson : record?.componentParamsJson;
          const nextJson = mergeHomeShowComponent(currentJson, input.homeShowComponent);
          if (nextJson !== currentJson) operationalInput.componentParamsJson = nextJson;
        }
        if (operationalInput.componentParamsJson !== undefined) readHomeShowComponent(operationalInput.componentParamsJson);
        const definitionsByKey = input.templateStylesJson === undefined ? undefined : Object.fromEntries((repositories.templates
          ? await listAll(requireRepository(repositories, 'templates')) : []).filter((row) => !BUILTIN_TEMPLATES.includes(row.key))
          .map((row) => [row.key, readTemplateMetadata(row).definitions]));
        const normalized = { ...(!record ? initialDefaults : undefined), ...normalizeSiteConfigInput(operationalInput, { homeView: record?.homeView ?? initialDefaults?.homeView, definitionsByKey }) };
        if (input.homeView !== undefined || input.homeCategory !== undefined) createConfig({
          homeView: normalized.homeView ?? record?.homeView ?? initialDefaults?.homeView,
          homeCategory: normalized.homeCategory ?? record?.homeCategory ?? initialDefaults?.homeCategory
        });
        if (normalized.templateKey && !BUILTIN_TEMPLATES.includes(normalized.templateKey)) {
          const templates = repositories.templates ? await listAll(requireRepository(repositories, 'templates')) : [];
          if (!templates.some((row) => row.key === normalized.templateKey && row.enabled)) throw new ValidationError('templateKey deve identificar um template integrado ou habilitado.');
        }
        for (const field of ['metaDescription', 'metaKeywords', 'robots', 'sitenamePagetitles']) {
          const existing = field === 'sitenamePagetitles' ? record?.[field] || 'none' : record?.[field] ?? '';
          if (input[field] !== undefined && optionalText(input[field]) !== existing) throw new ValidationError('Metadados e SEO indisponíveis: não há contrato para alterar os metadados globais do host. Os valores existentes foram preservados.');
        }
        if (!rows.length) return repository.create({ ...dropUnprovisionedDefaults(normalized, null, SITE_CONFIG_V2_DEFAULTS), ...(initialDefaults ? initialSiteFields(normalized) : undefined) });
        return repository.update(rows[0].id, dropUnprovisionedDefaults(normalized, record, SITE_CONFIG_V2_DEFAULTS), { etag });
      },
      toConfigOverrides: toSiteConfigOverrides
    };
  const administration = createExtensionAdministration({ repositories, extensions, moduleInstances, templates, siteConfig, listAll, requireRepository });
  Object.assign(moduleInstances, administration.modules);

  return Object.freeze({
    articles, categories, tags, menu, extensions, templates, moduleInstances, siteConfig,
    plugins: administration.plugins, templateStyles: administration.templateStyles, componentOptions: administration.componentOptions, installer: administration.installer,
    async overview() {
      const [articleRows, categoryRows, tagRows, menuRows, extensionRows, templateRows, instanceRows] = await Promise.all([
        listAll(requireRepository(repositories, 'articles')),
        listAll(requireRepository(repositories, 'categories')),
        listAll(requireRepository(repositories, 'tags')),
        listAll(requireRepository(repositories, 'menu')),
        listAll(requireRepository(repositories, 'extensions')),
        repositories.templates ? listAll(requireRepository(repositories, 'templates')) : Promise.resolve([]),
        listAll(requireRepository(repositories, 'moduleInstances'))
      ]);
      return {
        articles: articleRows.length, categories: categoryRows.length, tags: tagRows.length,
        menu: menuRows.length, extensions: extensionRows.length, templates: templateRows.length, moduleInstances: instanceRows.length,
        ...(await administration.overviewExtras())
      };
    }
  });
}
