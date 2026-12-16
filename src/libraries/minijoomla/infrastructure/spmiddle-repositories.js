/*
 * Repositories SPMIDDLE reais do MINIJOOMLA (sem rede neste módulo).
 *
 * Cada repositório é construído com `createMapper` + `createRepository` do
 * pacote `data-core` do SPMIDDLE, satisfazendo o mesmo formato de
 * `findMany(query, options)` que `createSPMiddleAdapter` já exige
 * (src/libraries/minijoomla/infrastructure/spmiddle-adapter.js). Este módulo não decide
 * transporte, URL ou credencial — recebe um `listClient` já resolvido pelo
 * registro de data sources (src/libraries/minijoomla/infrastructure/spmiddle-data-sources.js) e
 * só traduz nomes de campo. Nenhuma função aqui faz requisição por si só;
 * toda chamada de rede acontece dentro do `listClient` injetado.
 *
 * O mapeamento de campos usa os mesmos nomes de domínio de
 * DEFAULT_FIELDS em spmiddle-adapter.js (id, title, alias, introtext,
 * fulltext, categoryId, state, featured, publishUp, publishDown, author,
 * tags para artigo; equivalentes para categoria/tag/menu), para que o
 * adapter continue funcionando sem qualquer alteração.
 */
import { createMapper, createRepository } from '../../../../../SPMIDDLE/packages/data-core/src/index.js';
import { MINIJOOMLA_SCHEMAS } from './spmiddle-schemas.js';
import { ValidationError } from '../core/contracts.js';
import { parseJsonObject } from '../application/declared-params.js';

/*
 * Toda lista SharePoint já tem `Author` (Created By, tipo User), que não
 * aceita o texto editorial. Listas existentes usam `Author0` (Text,
 * rótulo Author), nome antes obtido por colisão na criação. O schema agora
 * declara Author0 explicitamente: listas novas usam o mesmo contrato sem
 * depender de renomeação automática, e listas existentes não precisam de
 * migração de dados. `Title`, ao contrário, reutiliza o campo Text nativo;
 * eventuais Title0 legados não são lidos nem gravados por este mapper.
 */
const ARTICLE_MAPPING = {
  id: { internalName: 'Id', readOnly: true },
  title: { internalName: 'Title', required: true },
  alias: { internalName: 'Alias', required: true },
  introtext: 'Introtext',
  fulltext: 'Fulltext',
  categoryId: 'CategoryId',
  state: 'State',
  featured: 'Featured',
  publishUp: 'PublishUp',
  publishDown: 'PublishDown',
  author: 'Author0',
  authorAlias: 'AuthorAlias',
  language: 'Language',
  note: 'Note',
  versionNote: 'VersionNote',
  featuredUp: 'FeaturedUp',
  featuredDown: 'FeaturedDown',
  metaDescription: 'MetaDescription',
  metaKeywords: 'MetaKeywords',
  attribsJson: 'AttribsJson',
  tags: 'Tags',
  // Colunas de sistema do SharePoint: somente leitura (exibidas no formulário).
  created: { internalName: 'Created', readOnly: true },
  modified: { internalName: 'Modified', readOnly: true }
};

const CATEGORY_MAPPING = {
  id: { internalName: 'Id', readOnly: true },
  title: { internalName: 'Title', required: true },
  alias: { internalName: 'Alias', required: true },
  parentId: 'ParentId',
  description: 'Description',
  state: 'State'
};

const TAG_MAPPING = {
  id: { internalName: 'Id', readOnly: true },
  name: { internalName: 'Title', required: true },
  alias: 'Alias',
  state: 'State',
  description: 'Description',
  parentId: 'ParentId'
};

const MENU_MAPPING = {
  id: { internalName: 'Id', readOnly: true },
  title: { internalName: 'Title', required: true },
  path: { internalName: 'Path', required: true },
  parentId: 'ParentId',
  published: 'Published',
  ordering: 'Ordering'
};

const EXTENSION_MAPPING = {
  id: { internalName: 'Id', readOnly: true },
  title: { internalName: 'Title', required: true },
  key: { internalName: 'Key', required: true },
  type: { internalName: 'Type', required: true },
  entryPointUrl: { internalName: 'EntryPointUrl', required: true },
  discoveredFrom: 'DiscoveredFrom',
  enabled: 'Enabled',
  ordering: 'Ordering',
  folder: 'Folder',
  paramsJson: 'ParamsJson',
  manifestJson: 'ManifestJson'
};

const TEMPLATE_MAPPING = {
  id: { internalName: 'Id', readOnly: true }, title: { internalName: 'Title', required: true },
  key: { internalName: 'Key', required: true }, version: { internalName: 'Version', required: true },
  entryPointUrl: { internalName: 'EntryPointUrl', required: true }, styles: 'Styles',
  positionsJson: 'PositionsJson', paramDefinitionsJson: 'ParamDefinitionsJson', discoveredFrom: 'DiscoveredFrom', enabled: 'Enabled'
};

const MODULE_INSTANCE_MAPPING = {
  id: { internalName: 'Id', readOnly: true },
  title: { internalName: 'Title', required: true },
  extensionKey: { internalName: 'ExtensionKey', required: true },
  position: { internalName: 'Position', required: true },
  ordering: 'Ordering',
  settingsJson: 'SettingsJson',
  enabled: 'Enabled',
  scopeKind: 'ScopeKind',
  scopeRoute: 'ScopeRoute',
  scopeCategoryAlias: 'ScopeCategoryAlias',
  showTitle: 'ShowTitle',
  publishUp: 'PublishUp',
  publishDown: 'PublishDown',
  trashed: 'Trashed',
  assignment: 'Assignment',
  assignmentJson: 'AssignmentJson',
  note: 'Note',
  /* Aditivo R-01: escolha de layout da instância em coluna dedicada
   * (PLANO-R-01 §"Aditivo"). O campo é OPCIONAL na lista, mas só pode ser
   * gravado quando a composição apresentar a PROVA EXPLÍCITA de readback
   * compatível (opção `moduleLayoutColumn` de
   * createMiniJoomlaSPMiddleRepositories, confirmada por
   * probeModuleLayoutColumn de sharepoint-installation.js); sem a prova, o
   * wrapper moduleLayoutWriteGuard descarta `moduleLayout` de qualquer
   * POST/MERGE — a escolha fica indisponível em vez de falhar alto
   * ("The property 'ModuleLayout' does not exist"). */
  moduleLayout: 'ModuleLayout'
};

const SITE_CONFIG_MAPPING = {
  id: { internalName: 'Id', readOnly: true },
  title: { internalName: 'Title', required: true },
  siteName: 'SiteName', templateKey: 'TemplateKey',
  siteDescription: 'SiteDescription',
  language: 'Language',
  timezone: 'Timezone',
  basePath: 'BasePath',
  pageSize: 'PageSize',
  customHtmlTitle: 'CustomHtmlTitle',
  customHtmlBody: 'CustomHtmlBody',
  offline: 'Offline',
  offlineMessage: 'OfflineMessage',
  metaDescription: 'MetaDescription',
  metaKeywords: 'MetaKeywords',
  robots: 'Robots',
  sitenamePagetitles: 'SitenamePagetitles',
  homeView: 'HomeView',
  homeCategory: 'HomeCategory',
  templateStylesJson: 'TemplateStylesJson',
  componentParamsJson: 'ComponentParamsJson'
};

const MAPPINGS = Object.freeze({
  articles: ARTICLE_MAPPING,
  categories: CATEGORY_MAPPING,
  tags: TAG_MAPPING,
  menu: MENU_MAPPING,
  extensions: EXTENSION_MAPPING,
  templates: TEMPLATE_MAPPING,
  moduleInstances: MODULE_INSTANCE_MAPPING,
  siteConfig: SITE_CONFIG_MAPPING
});

/*
 * Aditivo R-01 (PLANO-R-01 §"Aditivo — armazenamento seguro do layout de
 * módulo"): FAIL-CLOSED de ESCRITA da coluna `ModuleLayout`. A coluna é
 * OPCIONAL na lista (provisionada de forma aditiva pelo deploy); enquanto a
 * composição não apresentar a PROVA EXPLÍCITA de readback compatível
 * (opção `moduleLayoutColumn: true`, que deve ser confirmada por leitura
 * estrita do nome interno/tipo/não obrigatoriedade — ver
 * probeModuleLayoutColumn em sharepoint-installation.js), qualquer
 * `moduleLayout` em create/update é DESCARTADO do corpo enviado ao
 * SharePoint ANTES do POST/MERGE. Assim um site SEM a coluna (0.21.0 não
 * provisionada) nunca falha alto com "The property 'ModuleLayout' does not
 * exist": as DEMAIS edições salvam normalmente e a escolha simplesmente não
 * persiste ("publicação sem coluna não deve permitir persistir"). A LEITURA
 * (mapItem) NÃO é tocada: valor pré-existente/órfão permanece visível e
 * preservado; o drop é só de escrita, nunca destrutivo.
 */
function moduleLayoutWriteGuard(mapper) {
  const stripModuleLayout = (input) => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.hasOwn(input, 'moduleLayout')) return input;
    const patch = { ...input };
    delete patch.moduleLayout;
    return patch;
  };
  return Object.freeze({
    ...mapper,
    mapCreate: (input) => mapper.mapCreate(stripModuleLayout(input)),
    mapUpdate: (input) => mapper.mapUpdate(stripModuleLayout(input)),
    mapInput: (input, options = {}) => mapper.mapInput(stripModuleLayout(input), options)
  });
}

function storedGroup(value, field) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(value.trim())) throw new ValidationError(`${field} (grupo de plugin) inválido. Nenhum dado foi alterado.`);
  return value.trim();
}

const LEGACY_FOLDER = Symbol('legacyFolder');

/* Folder é uma navegação SP.Folder no REST, mesmo quando a lista possui
 * FolderText. Mantenha o mapping legado para leitura; nunca envie Folder.
 * O grupo lógico usa ManifestJson, sem nova coluna nem migração implícita.
 * Um patch de folder exige manifesto explícito: só o serviço tem a linha
 * atual + ETag para mesclá-lo sem substituir metadados por um objeto novo.
 */
function extensionStorageMapper(mapper, { componentTypeProof = false } = {}) {
  function mapWrite(input, partial) {
    // Preserve as validações reais de campos desconhecidos/readOnly/required.
    // JSON objeto cru não passa pelo clone do mapper (setter __proto__).
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('input deve ser um objeto.');
    const safe = { ...input };
    // Component NÃO é plugin: nunca herda a semântica de grupo de folder
    // (fallthrough C2 da auditoria — o ramo é EXCLUSIVO de Plugin). A
    // gravação de Type=Component é FAIL-CLOSED: exige a prova explícita
    // `extensionTypeColumn` da composição. O guard do mapper só consome a
    // asserção; a prova operacional é responsabilidade do host-adapter.
    if (safe.type === 'Component' && componentTypeProof !== true) {
      throw new ValidationError('Componente externo exige a opção Component na coluna Type (schemaVersion 3). Execute o provisionamento/deploy; nenhum dado foi alterado.');
    }
    if (safe.type === 'Plugin') {
      if (safe.folder !== undefined) storedGroup(safe.folder, 'folder');
    } else if (safe.type !== undefined && safe.folder !== undefined && safe.folder !== '') {
      throw new ValidationError('Apenas plugins possuem grupo (folder). Nenhum dado foi alterado.');
    }
    if (safe.paramsJson && typeof safe.paramsJson === 'object') safe.paramsJson = JSON.stringify(parseJsonObject(safe.paramsJson, { strict: true, field: 'paramsJson' }));
    if (safe.manifestJson !== undefined && safe.manifestJson !== null && safe.manifestJson !== '') {
      const manifest = parseJsonObject(safe.manifestJson, { strict: true, field: 'manifestJson' });
      if (safe.type === 'Plugin') storedGroup(manifest.group, 'manifest.group');
      if (typeof safe.manifestJson !== 'string') safe.manifestJson = JSON.stringify(manifest);
    }
    const wire = partial ? mapper.mapUpdate(safe) : mapper.mapCreate(safe);
    if (Object.hasOwn(wire, 'Folder')) {
      const folder = storedGroup(wire.Folder, 'folder');
      if (partial && !Object.hasOwn(wire, 'ManifestJson')) throw new ValidationError('Alterar folder exige o manifesto atual mesclado e ETag; use extensions.update do serviço administrativo.');
      const manifest = parseJsonObject(wire.ManifestJson, { strict: true, field: 'manifestJson' });
      // Empty folder means no override: use the declared manifest group.
      // Clearing an installed group requires an explicit manifest.group change.
      if (safe.type !== 'Module' && safe.type !== 'Component' && folder && storedGroup(manifest.group, 'manifest.group') !== folder) wire.ManifestJson = JSON.stringify({ ...manifest, group: folder });
      delete wire.Folder;
    }
    return wire;
  }

  return Object.freeze({
    ...mapper,
    mapCreate: (input) => mapWrite(input, false),
    mapUpdate: (input) => mapWrite(input, true),
    mapInput: (input, options = {}) => mapWrite(input, options.partial === true),
    mapItem(raw) {
      const item = raw?.d?.results ?? raw?.d ?? raw;
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError('item deve ser um objeto.');
      const safe = { ...item };
      const manifest = parseJsonObject(safe.ManifestJson, { strict: true, field: 'manifestJson' });
      const group = safe.Type === 'Plugin' ? storedGroup(manifest.group, 'manifest.group') : '';
      // Navegação não é grupo. Um Folder string legado, inclusive inválido,
      // continua visível para validação e tem precedência sobre o manifesto.
      if (safe.Folder && typeof safe.Folder === 'object' && !Array.isArray(safe.Folder)) delete safe.Folder;
      storedGroup(safe.Folder, 'folder');
      if (safe.ManifestJson && typeof safe.ManifestJson === 'object') safe.ManifestJson = JSON.stringify(manifest);
      if (safe.ParamsJson && typeof safe.ParamsJson === 'object') safe.ParamsJson = JSON.stringify(parseJsonObject(safe.ParamsJson, { strict: true, field: 'paramsJson' }));
      const row = mapper.mapItem(safe);
      if (typeof safe.Folder === 'string' && safe.Folder.trim()) Object.defineProperty(row, LEGACY_FOLDER, { value: safe.Folder.trim() });
      if ((row.folder === undefined || row.folder === null || row.folder === '') && group) row.folder = group;
      return row;
    }
  });
}

/*
 * `dataSources` é o objeto retornado por `createMiniJoomlaDataSources`
 * (spmiddle-data-sources.js). Apenas domínios presentes em
 * `dataSources.domains` recebem um repositório; os demais ficam de fora do
 * resultado (o chamador decide se isso é aceitável — por exemplo, o adapter
 * trata `tagRepository`/`menuRepository` ausentes como opcionais).
 */
export function createMiniJoomlaSPMiddleRepositories(dataSources, { mutationTransportFactory, moduleLayoutColumn, extensionTypeColumn } = {}) {
  if (!dataSources || typeof dataSources.getListClient !== 'function') {
    throw new TypeError('dataSources deve ser o resultado de createMiniJoomlaDataSources.');
  }
  /*
   * R-01 aditivo: `moduleLayoutColumn` é a PROVA EXPLÍCITA de readback
   * compatível da coluna ModuleLayout (nome interno, tipo Text, não
   * obrigatória, sem índice nem valor padrão — ver
   * probeModuleLayoutColumn em sharepoint-installation.js). Só a
   * composição que LEU e CONFIRMOU a coluna deve passar `true`; o default
   * (omisso) é FAIL-CLOSED: o wrapper moduleLayoutWriteGuard descarta o
   * campo de toda escrita, preservando as demais edições em sites sem a
   * coluna (0.21.0). Nunca é deduzido da presença da propriedade em uma
   * linha lida (isso não prova tipo/Required).
   */
  if (moduleLayoutColumn !== undefined && typeof moduleLayoutColumn !== 'boolean') {
    throw new TypeError('moduleLayoutColumn deve ser um boolean (prova explícita de readback da coluna ModuleLayout).');
  }
  /*
   * Componentes externos (CONTRATO §1): `extensionTypeColumn` é uma
   * ASSERÇÃO DA COMPOSIÇÃO, não uma prova independente do tenant. O host
   * deve fornecê-la somente após `probeExtensionTypeColumn` e readback real;
   * passar true diretamente (por exemplo, em composição de teste) não
   * certifica o SharePoint. Default
   * FAIL-CLOSED: SEM a prova, toda gravação de type:'Component' é
   * recusada com erro claro; Module/Plugin seguem gravando normalmente
   * em qualquer schema — o guard NÃO afeta os tipos existentes.
   */
  if (extensionTypeColumn !== undefined && typeof extensionTypeColumn !== 'boolean') {
    throw new TypeError('extensionTypeColumn deve ser um boolean (prova explícita de readback da coluna Type com Component).');
  }
  const extensionTypeProof = extensionTypeColumn === true;
  const repositories = {};
  for (const domain of dataSources.domains) {
    const client = dataSources.getListClient(domain);
    if (!client) continue;
    const baseMapper = createMapper({ mapping: MAPPINGS[domain] });
    const mapper = domain === 'extensions'
      ? extensionStorageMapper(baseMapper, { componentTypeProof: extensionTypeProof })
      : domain === 'moduleInstances' && moduleLayoutColumn !== true
        ? moduleLayoutWriteGuard(baseMapper)
        : baseMapper;
    const repository = createRepository({ source: domain, schema: MINIJOOMLA_SCHEMAS[domain], mapper, client });
    repositories[domain] = ['extensions', 'moduleInstances'].includes(domain) ? Object.freeze({
      ...repository,
      async update(id, input, options = {}) {
        if (domain === 'extensions') {
          if (typeof options.etag !== 'string' || !options.etag.trim() || options.etag.trim() === '*') throw new ValidationError('etag específico é obrigatório para atualizar uma extensão.');
          mapper.mapUpdate(input);
          const current = await repository.findById(id);
          if (!current) throw new ValidationError('Extensão não encontrada.');
          if (current.etag !== options.etag) throw Object.assign(new Error('Extensão alterada por outra pessoa.'), { code: 'concurrency-conflict', status: 412 });
          if (current.type === 'Component' && !extensionTypeProof) {
            throw new ValidationError('Atualização de componente externo bloqueada: a coluna Type com Component não foi confirmada por readback. Nenhum dado foi alterado.');
          }
        }
        if (options.writeGuard) {
          if (typeof mutationTransportFactory !== 'function') throw new ValidationError('Transporte de migração com guarda de despacho indisponível.');
          const guardedClient = dataSources.getListClient(domain, mutationTransportFactory(options.writeGuard));
          const guardedRepository = createRepository({ source: domain, schema: MINIJOOMLA_SCHEMAS[domain], mapper, client: guardedClient });
          return guardedRepository.update(id, input, options);
        }
        if (Object.hasOwn(input, 'folder') && input.folder !== undefined) {
          // Valide o patch antes de qualquer I/O. A releitura só verifica a
          // precedência legada; o ETag original nunca é trocado pelo atual.
          if (typeof options.etag !== 'string' || !options.etag.trim() || options.etag.trim() === '*') throw new ValidationError('etag específico é obrigatório.');
          mapper.mapUpdate(input);
          const current = await repository.findById(id);
          if (current[LEGACY_FOLDER] && current[LEGACY_FOLDER] !== storedGroup(input.folder, 'folder')) throw new ValidationError('folder textual legado tem precedência e não pode ser alterado pela propriedade REST reservada Folder. Nenhum dado foi alterado.');
        }
        return repository.update(id, input, options);
      }
    }) : repository;
  }
  return Object.freeze(repositories);
}

export const MINIJOOMLA_FIELD_MAPPINGS = MAPPINGS;
