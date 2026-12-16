/*
 * Host do Modern Script Editor para o site público e o painel administrativo.
 * scripts/deploy-sharepoint.mjs injeta a configuração e publica este arquivo em
 * host/ de cada release imutável; a mesma release nunca é regravada.
 * O painel é escolhido pelo contêiner da página, nunca pela URL.
 */
import { resolveInstallationContext } from './installation-context.js';
import { prepareMseLayout, bindMseLayoutLifecycle } from './mse-layout.js';
import { createMountWindow, createSharedExtensionsReader, disableSpaInterception } from './roots-window.js';
import { createInstallationPreflight } from './installation-preflight.js';
const PRECONFIGURED = /* MINIJOOMLA_CONFIG */ null;
// Generic copied package has null; deployment may inject one explicit object.
let CONFIG = PRECONFIGURED ?? {};
let extensionRootsService;
const GENERIC_INSTALLATION = !PRECONFIGURED?.lists;
const SITE_ROOT = '[data-minijoomla-site]';
const ADMIN_ROOT = '[data-minijoomla-admin-root]';
const HOST_VISITS_WARNING = 'MINIJOOMLA: registro R-06 indisponível.';
const HOST_COMPONENT_PORTS_WARNING = 'MINIJOOMLA: adapters de componentes indisponíveis.';
const COMPONENT_PORT_FACTORY = 'MINIJOOMLA_COMPONENT_PORTS_FACTORY';
const COMPONENT_PORT_NAMES = new Set(['lists', 'files', 'rest', 'identity']);
const warnComponentPortsUnavailable = () => {
  try { console.warn(HOST_COMPONENT_PORTS_WARNING, 'unavailable'); } catch { /* Optional capabilities must not block mounting. */ }
};
const ownValue = (value, key) => {
  if (!value || typeof value !== 'object') return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
};

const STRONG_ETAG = /^"[\x21\x23-\x7e]*"$/;
const DEFINITE_DELETE_ERRORS = new Set([
  'etag-required', 'invalid-id', 'invalid-source', 'source-not-allowed',
  'capability-unavailable', 'not-found', 'access-denied', 'concurrency-conflict'
]);

function requireStrongEtag(etag) {
  if (typeof etag !== 'string' || !STRONG_ETAG.test(etag)) {
    throw Object.assign(new TypeError('Exclusão requer uma ETag forte e específica.'), { code: 'etag-required' });
  }
  return etag;
}

function uncertainDeleteError(error) {
  const status = Number.isSafeInteger(error?.status) ? error.status : null;
  if (error?.code === 'write-uncertain') return error;
  if (DEFINITE_DELETE_ERRORS.has(error?.code) || (status !== null && status >= 400 && status < 500)) return error;
  return Object.assign(new Error('Resultado da exclusão incerto; releia o registro antes de decidir nova tentativa.'), {
    code: 'write-uncertain',
    cause: error
  });
}

export function createHostIdentityPort(currentUser) {
  const id = ownValue(currentUser, 'Id');
  if (!Number.isSafeInteger(id) || id <= 0) return undefined;
  const identity = Object.freeze({ id });
  return Object.freeze({ getCurrentUser: async () => identity });
}

export function createHostComponentPorts({ lists, files, rest, identity } = {}) {
  const ports = {};
  if (lists !== undefined) {
    if (!lists || typeof lists.read !== 'function' || typeof lists.create !== 'function' || typeof lists.update !== 'function') throw new TypeError('componentPorts.lists requer read/create/update aprovados pelo host.');
    if (lists.delete !== undefined && typeof lists.delete !== 'function') throw new TypeError('componentPorts.lists.delete deve ser uma função aprovada pelo host.');
    const listPort = {
      read: (...args) => lists.read(...args),
      create: (...args) => lists.create(...args),
      update: (...args) => lists.update(...args)
    };
    if (typeof lists.delete === 'function') {
      listPort.delete = async (source, id, options = {}) => {
        const etag = requireStrongEtag(options?.etag);
        try {
          return await lists.delete(source, id, { etag, ...(options.signal !== undefined ? { signal: options.signal } : {}) });
        } catch (error) {
          throw uncertainDeleteError(error);
        }
      };
    }
    ports.lists = Object.freeze(listPort);
  }
  if (files !== undefined) {
    if (!files || typeof files.upload !== 'function') throw new TypeError('componentPorts.files requer upload aprovado pelo host.');
    ports.files = files;
  }
  if (rest !== undefined) {
    if (!rest || typeof rest.request !== 'function') throw new TypeError('componentPorts.rest requer request aprovado pelo host.');
    ports.rest = rest;
  }
  if (identity !== undefined) {
    if (!identity || typeof identity.getCurrentUser !== 'function') throw new TypeError('componentPorts.identity requer getCurrentUser aprovado pelo host.');
    ports.identity = Object.freeze({
      async getCurrentUser() {
        let current;
        try { current = await identity.getCurrentUser(); }
        catch (error) {
          throw Object.assign(new Error('Identidade do backend indisponível.'), { code: 'identity-unavailable', cause: error });
        }
        if (current === null || current === undefined) return null;
        const id = ownValue(current, 'id');
        if (!Number.isSafeInteger(id) || id <= 0) {
          throw Object.assign(new TypeError('Identidade do backend indisponível.'), { code: 'identity-unavailable' });
        }
        return Object.freeze({ id });
      }
    });
  }
  return Object.freeze(ports);
}

function readComponentPortRecord(value) {
  if (value === undefined || value === null) return Object.create(null);
  if (typeof value !== 'object' || Array.isArray(value)) throw new TypeError('componentPorts deve ser um objeto.');
  const ports = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !COMPONENT_PORT_NAMES.has(key)) throw new TypeError('componentPorts contém uma capacidade desconhecida.');
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError('componentPorts não aceita propriedades dinâmicas.');
    ports[key] = descriptor.value;
  }
  return ports;
}

async function createMountedComponentPorts({ surface, currentUser } = {}) {
  let configuredPorts;
  try { configuredPorts = readComponentPortRecord(ownValue(CONFIG, 'componentPorts')); }
  catch { configuredPorts = Object.create(null); warnComponentPortsUnavailable(); }

  const factoryDescriptor = Object.getOwnPropertyDescriptor(globalThis, COMPONENT_PORT_FACTORY);
  if (factoryDescriptor) {
    if (!Object.hasOwn(factoryDescriptor, 'value') || typeof factoryDescriptor.value !== 'function') {
      warnComponentPortsUnavailable();
    } else {
      try {
        const supplied = readComponentPortRecord(await factoryDescriptor.value(Object.freeze({
          surface,
          webUrl: typeof CONFIG.webUrl === 'string' ? CONFIG.webUrl : undefined,
          libraryPath: typeof CONFIG.libraryPath === 'string' ? CONFIG.libraryPath : undefined
        })));
        for (const key of Object.keys(supplied)) {
          if (Object.hasOwn(configuredPorts, key)) {
            warnComponentPortsUnavailable();
            continue;
          }
          configuredPorts[key] = supplied[key];
        }
      } catch {
        warnComponentPortsUnavailable();
      }
    }
  }

  const identity = configuredPorts.identity ?? createHostIdentityPort(currentUser);
  try { return createHostComponentPorts({ ...configuredPorts, identity }); }
  catch {
    warnComponentPortsUnavailable();
    return createHostComponentPorts({ identity: createHostIdentityPort(currentUser) });
  }
}

export function createHostVisitsHook(visits, warn = (...args) => globalThis.console?.warn?.(...args)) {
  const reportFailure = () => { try { warn(HOST_VISITS_WARNING); } catch { /* R-06 must never interrupt site navigation. */ } };
  return ({ route, session } = {}) => {
    if (!visits || typeof visits.onPageRendered !== 'function') return;
    const id = ownValue(session, 'id');
    const name = ownValue(session, 'name');
    if (!Number.isSafeInteger(id) || id <= 0 || typeof name !== 'string' || !name.trim() || name.length > 255) return;
    try {
      void Promise.resolve(visits.onPageRendered({ route, session: { name, id } })).catch(reportFailure);
    } catch { reportFailure(); }
  };
}

export function createConfiguredHostVisits({ config, createVisits, webUrl, transportFactory, warn } = {}) {
  const visitsConfig = ownValue(config, 'visits');
  if (!visitsConfig || typeof visitsConfig !== 'object' || ownValue(visitsConfig, 'enabled') !== true
    || typeof createVisits !== 'function') return undefined;
  try {
    return createVisits({
      config: { visits: visitsConfig }, webUrl,
      listRefs: ownValue(visitsConfig, 'listRefs'),
      capabilities: ownValue(visitsConfig, 'capabilities'), transportFactory, warn
    });
  } catch { try { warn?.(HOST_VISITS_WARNING); } catch { /* Optional R-06 diagnostics are fail-open. */ } return undefined; }
}

export function disposeVisitsWhenPageLeaves(visits, target = globalThis) {
  if (!visits || typeof target?.addEventListener !== 'function') return () => {};
  let disposed = false;
  const onPageHide = event => {
    if (event?.persisted || disposed) return;
    disposed = true;
    target.removeEventListener?.('pagehide', onPageHide);
    try { visits.dispose(); } catch { /* Cleanup cannot block page exit. */ }
  };
  target.addEventListener('pagehide', onPageHide);
  return () => target.removeEventListener?.('pagehide', onPageHide);
}

async function readInstalledExtensions({ writable = false } = {}) {
  const fallback = {
    joomlaDiscoveryRoots: CONFIG.joomlaDiscoveryRoots ?? [],
    moduleStyles: CONFIG.moduleStyles ?? {},
    moduleStyleRevisions: CONFIG.moduleStyleRevisions ?? {}
  };
  const prefix = 'MINIJOOMLA: configuração de extensões indisponível; usando a configuração da publicação.';
  const controller = new AbortController();
  let service;
  let timer;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => {
      controller.abort();
      try { console.warn(prefix, 'timeout'); } catch { /* The deadline must always release the mount. */ }
      resolve({ service: service ?? null, configuration: fallback, source: 'fallback' });
    }, 4000);
  });
  const work = (async () => {
    try {
      const [rootsModule, serviceModule, restModule, filesModule, mediaModule, helperModule] = await Promise.all([
        import('../libraries/minijoomla/infrastructure/sharepoint-extension-roots.js'),
        import('../libraries/minijoomla/application/extension-roots-service.js'),
        import('../libraries/vendor/spmiddle/sharepoint-rest-browser/src/index.js'),
        import('../libraries/vendor/spmiddle/sharepoint-files/src/files.js'),
        import('../libraries/minijoomla/infrastructure/sharepoint-media-folder.js'),
        import('../libraries/minijoomla/application/installed-extension-configuration.js')
      ]);
      const { createSharePointRestClient } = restModule;
      const transport = createSharePointRestClient({ webUrl: CONFIG.webUrl || '/' });
      if (controller.signal.aborted) return { service: null, configuration: fallback, source: 'fallback' };
      const port = rootsModule.createSharePointExtensionRootsPort({ webUrl: CONFIG.webUrl, libraryPath: CONFIG.libraryPath, transport,
        mutationTransportFactory: writable ? guard => createSharePointRestClient({ webUrl: CONFIG.webUrl, fetchImpl: (url, init) => { guard(); return fetch(url, init); } }) : undefined,
        fileClientFactory: ({ webUrl, root }) => {
          const client = filesModule.createSharePointFileClient({ transport: mediaModule.toSharePointFileTransport(createSharePointRestClient({ webUrl: webUrl || '/' })), libraryPath: root.baseUrl });
          return { listFolders: client.listFoldersAll, downloadFile: client.downloadFile };
        }
      });
      service = serviceModule.createExtensionRootsService({ port });
      if (controller.signal.aborted) return { service, configuration: fallback, source: 'fallback' };
      return await helperModule.loadInstalledExtensionConfiguration({ service, webUrl: CONFIG.webUrl, fallback, signal: controller.signal });
    } catch {
      if (!controller.signal.aborted) { try { console.warn(prefix, 'read-error'); } catch { /* Diagnostics cannot interrupt startup. */ } }
      return { service: controller.signal.aborted ? service ?? null : null, configuration: fallback, source: 'fallback' };
    }
  })();
  try { return await Promise.race([work, deadline]); }
  finally { clearTimeout(timer); }
}

// Leitura das extensões instaladas: uma vez por página, compartilhada por todas
// as raízes (full/header/footer e painel); ver createSharedExtensionsReader.
const extensionsForRoot = createSharedExtensionsReader({ read: readInstalledExtensions, adminSelector: ADMIN_ROOT });

async function mountSite(root, extensions) {
  const [{ mountMiniJoomlaSite }, { createSharePointRestClient }] = await Promise.all([
    import('../libraries/minijoomla/composition/mountMiniJoomlaSite.js'),
    import('../libraries/vendor/spmiddle/sharepoint-rest-browser/src/index.js')
  ]);
  // Sem autenticação própria: a sessão exibida pelo módulo de login é a do SharePoint.
  const user = await fetch(`${CONFIG.webUrl === '/' ? '' : CONFIG.webUrl}/_api/web/currentuser?$select=Id,Title`, { headers: { accept: 'application/json;odata=nometadata' } })
    .then((response) => (response.ok ? response.json() : null)).catch(() => null);
  const userId = Number.isSafeInteger(user?.Id) && user.Id > 0 ? user.Id : undefined;
  const publicSession = userId !== undefined && typeof user?.Title === 'string' && user.Title.trim()
    ? { name: user.Title, id: userId } : undefined;
  const installed = extensions ? await extensions : null;
  const maps = installed?.configuration ?? CONFIG;
  const siteConfig = CONFIG.initialSite ?? {};
  let visits;
  if (siteConfig.visits?.enabled === true) {
    try {
      const { createMiniJoomlaVisits } = await import('../libraries/minijoomla/composition/createMiniJoomlaVisits.js');
      visits = createConfiguredHostVisits({ config: siteConfig, createVisits: createMiniJoomlaVisits,
        webUrl: CONFIG.webUrl, transportFactory: ({ webUrl }) => createSharePointRestClient({ webUrl: webUrl || '/' }),
        warn: () => { try { console.warn(HOST_VISITS_WARNING); } catch { /* Diagnostics cannot interrupt rendering. */ } } });
    } catch { try { console.warn(HOST_VISITS_WARNING); } catch { /* R-06 is optional. */ } }
  }
  const onPageRendered = createHostVisitsHook(visits);
  const componentPorts = await createMountedComponentPorts({ surface: 'site', currentUser: user });
  try {
    await mountMiniJoomlaSite({ root, moduleStyles: maps.moduleStyles ?? {}, moduleStyleRevisions: maps.moduleStyleRevisions ?? {},
      config: { ...siteConfig, session: publicSession }, onPageRendered,
      componentPorts, componentServiceConfig: CONFIG.componentServiceConfig ?? {},
      webUrl: CONFIG.webUrl, lists: CONFIG.lists, cacheMs: 5000,
      transportFactory: ({ webUrl }) => createSharePointRestClient({ webUrl: webUrl || '/' }) });
    disposeVisitsWhenPageLeaves(visits);
  } catch (error) {
    try { visits?.dispose(); } catch { /* Optional service cleanup cannot replace the mount error. */ }
    throw error;
  }
}

async function mountAdmin(root, extensions) {
  const [{ createMiniJoomlaAdminApp }, { createAdminApplication }, { attachRichTextEditor }, { createSharePointFileClient }, { createSharePointRestClient }, { createAtomicExtensionKeyGuard }, { toSharePointFileTransport, withSharePointMediaFolder }, { configureListMemoryScope }, { createSharePointTemplateRevisionFiles }, { probeModuleLayoutColumn, probeExtensionTypeColumn }] = await Promise.all([
    import('../libraries/minijoomla/composition/createMiniJoomlaAdminApp.js'),
    import('../administrator/components/com_minijoomla/app.js'),
    import('../administrator/components/com_minijoomla/editor.js'),
    import('../libraries/vendor/spmiddle/sharepoint-files/src/files.js'),
    import('../libraries/vendor/spmiddle/sharepoint-rest-browser/src/index.js'),
    import('../libraries/minijoomla/infrastructure/spmiddle-extension-guard.js'),
    import('../libraries/minijoomla/infrastructure/sharepoint-media-folder.js'),
    import('../administrator/components/com_minijoomla/list-memory.js'),
    import('../libraries/minijoomla/infrastructure/sharepoint-template-revision-files.js'),
    import('../libraries/minijoomla/infrastructure/sharepoint-installation.js')
  ]);
  // Escopo da memória de filtros: o site é obrigatório (todos os sites do
  // tenant dividem a mesma origem do sessionStorage) e o usuário entra por
  // um id NUMÉRICO opaco do SharePoint — nunca e-mail/login, que seriam
  // dado pessoal gravado no índice do storage. Sem rede, o id fica ausente
  // e a memória segue por site, que é o comportamento seguro.
  const memoryUser = await fetch(`${CONFIG.webUrl === '/' ? '' : CONFIG.webUrl}/_api/web/currentuser?$select=Id`, { headers: { accept: 'application/json;odata=nometadata' } })
    .then((response) => (response.ok ? response.json() : null)).catch(() => null);
  const installed = extensions ? await extensions : null;
  const maps = installed?.configuration ?? CONFIG;
  const componentPorts = await createMountedComponentPorts({ surface: 'admin', currentUser: memoryUser });
  if (installed?.service) extensionRootsService = installed.service;
  configureListMemoryScope({ site: CONFIG.webUrl, user: memoryUser?.Id !== undefined ? String(memoryUser.Id) : '' });
  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = new URL('./admin.scoped.css', import.meta.url).href;
  document.head.append(stylesheet);
  const fileClient = ({ webUrl }) => {
    const transport = createSharePointRestClient({ webUrl: webUrl || '/' });
    const client = createSharePointFileClient({ transport: toSharePointFileTransport(transport), libraryPath: CONFIG.libraryPath });
    return {
      ...client,
      // O cliente do SPMIDDLE não exclui arquivos; recycle() mantém a exclusão recuperável pela lixeira.
      deleteFile: ({ folderPath, fileName }) => transport.request(`${webUrl === '/' ? '' : webUrl}/_api/web/GetFileByServerRelativeUrl('${CONFIG.libraryPath}/${folderPath}/${encodeURIComponent(fileName).replaceAll("'", "''")}')/recycle()`, { method: 'POST' })
    };
  };
  const [{ loadJoomlaBlogPackage }, { createSampleDataJournal }, { createSharePointExtensionMigrationJournal }] = await Promise.all([
    import('../plugins/sampledata/blog/blog.js'),
    import('../libraries/minijoomla/infrastructure/sample-data-journal.js'),
    import('../libraries/minijoomla/infrastructure/sharepoint-extension-migration-journal.js')
  ]);
  let sampleDataJournalStore;
  try { sampleDataJournalStore = createSampleDataJournal({ storage: globalThis.localStorage, key: `minijoomla:sampledata:${CONFIG.webUrl}:joomla-blog`, locks: globalThis.navigator?.locks }); }
  catch { /* A missing durable journal disables installation, not the editor. */ }
  const releaseBase = new URL('../', import.meta.url).pathname;
  const sampleDataPackageLoader = async () => loadJoomlaBlogPackage({ releaseBase: CONFIG.sampleData?.releaseBase ?? releaseBase,
    mediaBase: CONFIG.sampleData?.mediaBase ?? `${releaseBase}media/sampledata/joomla-blog` });
  const migrationJournalFactory = (key, isCurrent) => createSharePointExtensionMigrationJournal({
    transport: createSharePointRestClient({ webUrl: CONFIG.webUrl || '/' }), webUrl: CONFIG.webUrl, libraryPath: CONFIG.libraryPath, key,
    mutationTransportFactory: guard => createSharePointRestClient({ webUrl: CONFIG.webUrl || '/', fetchImpl: (url, init) => { guard(); return fetch(url, init); } })
  });
  // A escolha de módulo só pode ser persistida depois de um readback estrito
  // da coluna. Erros e incompatibilidades mantêm o painel funcional, mas sem
  // essa capacidade; nunca inferimos o schema pela forma de uma linha.
  let moduleLayoutColumn;
  try {
    const probe = await probeModuleLayoutColumn({
      transport: createSharePointRestClient({ webUrl: CONFIG.webUrl || '/' }),
      webUrl: CONFIG.webUrl || '/'
    });
    if (probe.reason === 'compatible') moduleLayoutColumn = true;
  } catch {
    try { console.warn('MINIJOOMLA: schema da coluna ModuleLayout não pôde ser confirmado; seletor de layout de módulo desabilitado.'); } catch { /* O diagnóstico não deve interromper a montagem. */ }
  }
  // Componentes externos (CONTRATO §1): a gravação de Type=Component exige a
  // prova de readback da coluna Type com a opção Component. Sem probe
  // compatível, o painel funciona normalmente e o registro de componente é
  // recusado com erro claro (fail-closed) — módulos/plugins seguem.
  let extensionTypeColumn;
  try {
    const probe = await probeExtensionTypeColumn({
      transport: createSharePointRestClient({ webUrl: CONFIG.webUrl || '/' }),
      webUrl: CONFIG.webUrl || '/'
    });
    if (probe.reason === 'compatible') extensionTypeColumn = true;
  } catch {
    try { console.warn('MINIJOOMLA: schema da coluna Type não pôde ser confirmado; registro de componentes externos desabilitado.'); } catch { /* O diagnóstico não deve interromper a montagem. */ }
  }
  const webUrl = CONFIG.webUrl || '/';
  const assertAtomicExtensionKey = createAtomicExtensionKeyGuard({ transport: createSharePointRestClient({ webUrl }), webUrl, listId: CONFIG.lists.extensions?.listId });
  const joomlaFileClientFactory = ({ webUrl, root }) => {
    const client = createSharePointFileClient({ transport: toSharePointFileTransport(createSharePointRestClient({ webUrl: webUrl || '/' })), libraryPath: root.baseUrl });
    return { listFolders: client.listFoldersAll, listFiles: client.listFilesAll, downloadFile: client.downloadFile };
  };
  const app = createMiniJoomlaAdminApp({
    webUrl: CONFIG.webUrl,
    transportFactory: ({ webUrl }) => createSharePointRestClient({ webUrl: webUrl || '/' }),
    repositoryMutationTransportFactory: guard => createSharePointRestClient({ webUrl: CONFIG.webUrl || '/', fetchImpl: (url, init) => { guard(); return fetch(url, init); } }),
    extensionsFileClientFactory: GENERIC_INSTALLATION ? undefined : fileClient,
    templateRevisionFileClientFactory: ({ webUrl }) => createSharePointTemplateRevisionFiles({ webUrl: webUrl || '/',
      fileClient: createSharePointFileClient({ transport: toSharePointFileTransport(createSharePointRestClient({ webUrl: webUrl || '/' })), libraryPath: webUrl || '/' }) }),
    joomlaDiscoveryRoots: maps.joomlaDiscoveryRoots ?? [],
    approvedPackageAssets: GENERIC_INSTALLATION ? {moduleStyles:CONFIG.moduleStyles,moduleStyleRevisions:CONFIG.moduleStyleRevisions} : undefined,
    joomlaFileClientFactory,
    assertAtomicExtensionKey,
    mediaFileClientFactory: ({webUrl}) => withSharePointMediaFolder({fileClient:fileClient({webUrl}),transport:createSharePointRestClient({webUrl:webUrl || '/'}),libraryPath:CONFIG.libraryPath}),
    lists: CONFIG.lists,
    ...(moduleLayoutColumn === true ? { moduleLayoutColumn: true } : {}),
    ...(extensionTypeColumn === true ? { extensionTypeColumn: true } : {}),
    componentPorts,
    componentServiceConfig: CONFIG.componentServiceConfig ?? {},
    sampleDataPackageLoader, sampleDataJournalStore,
    extensionMigrationJournalFactory: migrationJournalFactory,
    config: CONFIG.initialSite
  });
  let extensionImportService;
  // The first persisted overlay must not hide roots configured by a legacy
  // bootstrap. Those installations can keep using the existing roots flow.
  if (extensionRootsService && !(installed?.source === 'fallback' && maps.joomlaDiscoveryRoots?.length)) {
    const [{ createExtensionImportService }, { createSharePointExtensionImportStorage }] = await Promise.all([
      import('../libraries/minijoomla/application/extension-import-service.js'),
      import('../libraries/minijoomla/infrastructure/sharepoint-extension-import.js')
    ]);
    const libraryPath = CONFIG.libraryPath;
    const storage = createSharePointExtensionImportStorage({ webUrl, libraryPath,
      transport: createSharePointRestClient({ webUrl }),
      mutationTransportFactory: guard => createSharePointRestClient({ webUrl, fetchImpl: (url, init) => { guard(); return fetch(url, init); } }),
      fileClient: root => joomlaFileClientFactory({ webUrl, root })
    });
    extensionImportService = createExtensionImportService({ libraryPath, roots: extensionRootsService, storage,
      admin: app.admin, repositories: app.repositories, assertAtomicKey: assertAtomicExtensionKey, supportsComponents: extensionTypeColumn === true });
  }
  const application = createAdminApplication({
    adminService: app.admin,
    pluginRuntime: app.adminPlugins,
    autoStart: false,
    discoveryService: app.discovery,
    templateRevisionService: app.templateRevision,
    mediaService: app.media,
    sampleDataService: app.sampleData,
    extensionRootsService,
    extensionImportService,
    extensionMigrationJournalFactory: app.extensionMigrationJournalFactory,
    repositories: app.repositories,
    componentPorts,
    componentServiceConfig: app.componentServiceConfig,
    importModule: url => import(url),
    documentRef: { body: root, documentElement: document.documentElement, title: document.title, createElement: tag => document.createElement(tag) },
    richTextEditorFactory: (elementId, options) => attachRichTextEditor(elementId, {
      vendorBaseUrl: new URL('../media/vendor/tinymce', import.meta.url).pathname,
      documentRef: document,
      uploadImage: app.media?.uploadImage,
      ...options
    })
  });
  await application.start();
}

async function mountGenericInstallation(root, layoutControllerRef) {
    const releaseUrl=new URL('../',import.meta.url).href;
    const context = resolveInstallationContext({configured:CONFIG,pageContext:globalThis._spPageContextInfo,locationRef:location,releaseUrl});
    const preflight=createInstallationPreflight({context,releaseUrl});
    // Show a disabled installer when a copied vendor module is missing. Native
    // imports cannot be aborted: bound waiting and offer an explicit retry.
    root.innerHTML=`<section class="minijoomla-loading" aria-label="MINIJOOMLA" aria-busy="true"><p role="status" aria-live="polite">${root.matches(SITE_ROOT)?'Carregando o site…':'Carregando o painel…'}</p></section>`;
    let dependencies, importTimer;
    try {
    dependencies=await Promise.race([Promise.all([
       import('../libraries/vendor/spmiddle/sharepoint-rest-browser/src/index.js'),
       import('../libraries/minijoomla/infrastructure/sharepoint-installation.js'),
       import('../libraries/minijoomla/application/installation-service.js'),
       import('../libraries/minijoomla/infrastructure/installation-journal.js'),
       import('../installation/template.js')
    ]),new Promise((_,reject)=>{importTimer=setTimeout(()=>reject(new TypeError('Tempo limite ao importar a infraestrutura.')),8000);})]);
    const names=['createSharePointRestClient','createSharePointInstallationPort','createInstallationService','createInstallationJournal','mountInstallationPage'];
    if(dependencies.some((module,index)=>typeof module[names[index]]!=='function'))throw new TypeError('Contrato de instalação incompatível.');
    } catch {
      root.innerHTML='<section class="minijoomla-installation" role="alert"><h1>Instalação desabilitada</h1><p>Não foi possível importar os módulos obrigatórios da release, incluindo o SPMIDDLE vendorizado. Copie o ZIP genérico completo para a mesma pasta de release, incluindo libraries/vendor/spmiddle; não é necessária uma instalação separada em SiteAssets/spmiddle. Nenhuma lista ou intenção de instalação foi criada nesta tentativa. Após corrigir os recursos, verifique novamente; se o navegador mantiver uma falha de importação, recarregue a página.</p><button type="button" data-install-recheck>Verificar novamente</button></section>';
      root.querySelector?.('[data-install-recheck]')?.addEventListener('click',()=>{
        if(root.isConnected!==false)mountGenericInstallation(root).catch(()=>{
          root.textContent='Contexto de instalação indisponível. Recarregue a página no web atual; nenhuma instalação foi autorizada.';
          root.setAttribute('role','alert');
        });
      });
      layoutControllerRef?.refresh?.();
      return;
    } finally { clearTimeout(importTimer); }
    const [{createSharePointRestClient},{createSharePointInstallationPort},{createInstallationService},{createInstallationJournal},{mountInstallationPage}]=dependencies;
    const transport=createSharePointRestClient({webUrl:context.webUrl});
    let journalStore;
    try { journalStore=createInstallationJournal({storage:globalThis.localStorage,key:`minijoomla:installation:${context.webUrl}`}); }
    catch { /* Absence must fail closed in the service; no journal-free writes. */ }
    const port=createSharePointInstallationPort({...context,transport,mutationTransportFactory:guard=>createSharePointRestClient({webUrl:context.webUrl,fetchImpl:(url,init)=>{guard();return fetch(url,init);}})});
     const locks=globalThis.navigator?.locks?.request ? {withLock:operation=>navigator.locks.request(`minijoomla:installation:${context.webUrl}`,{mode:'exclusive'},operation)} : undefined;
     const service=createInstallationService({port,journalStore,preflight,locks});
    const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('../media/installation/installation.css',import.meta.url).href;document.head.append(style);
    await mountInstallationPage({root,service,publicView:root.matches(SITE_ROOT),onInstalled:async configuration=>{
      try {
      CONFIG=configuration;
      const [{createSharePointExtensionRootsPort},{createExtensionRootsService}]=await Promise.all([
        import('../libraries/minijoomla/infrastructure/sharepoint-extension-roots.js'),
        import('../libraries/minijoomla/application/extension-roots-service.js')
      ]);
      const [{createSharePointFileClient},{toSharePointFileTransport}]=await Promise.all([
        import('../libraries/vendor/spmiddle/sharepoint-files/src/files.js'),
        import('../libraries/minijoomla/infrastructure/sharepoint-media-folder.js')
      ]);
      const rootsPort=createSharePointExtensionRootsPort({...context,transport,
        mutationTransportFactory:guard=>createSharePointRestClient({webUrl:context.webUrl,fetchImpl:(url,init)=>{guard();return fetch(url,init);}}),
        fileClientFactory:({webUrl,root})=>{
          const client=createSharePointFileClient({transport:toSharePointFileTransport(createSharePointRestClient({webUrl:webUrl || '/'})),libraryPath:root.baseUrl});
          return {listFolders:client.listFoldersAll,downloadFile:client.downloadFile};
        }
      });
      extensionRootsService=createExtensionRootsService({port:rootsPort});
      const extensions=await extensionRootsService.inspect();
      if(extensions.status!=='ready')throw new TypeError('Configuração de extensões não pôde ser verificada.');
      const approved=extensions.configuration;
      CONFIG={...configuration,joomlaDiscoveryRoots:approved.joomlaDiscoveryRoots,moduleStyles:approved.moduleStyles,moduleStyleRevisions:approved.moduleStyleRevisions};
      style.remove();
      await (root.matches(ADMIN_ROOT)?mountAdmin(root):mountSite(root));
      layoutControllerRef?.refresh?.();
      } catch(error){if(layoutControllerRef){const index = layoutControllers.indexOf(layoutControllerRef);if(index>=0)layoutControllers.splice(index,1);layoutControllerRef.dispose?.();}throw error;}
    }});
}

const layoutControllers = [];

// Monta uma raiz com o próprio prepareMseLayout e a própria montagem; a falha
// isolada em uma raiz não impede as outras.
async function mountRoot(root) {
  let layoutController = null;
  try {
    if (!root) throw new TypeError('Contêiner do MINIJOOMLA ausente.');
    // Links para outras páginas fazem carga completa: na navegação SPA do
    // SharePoint as raízes da página nova não seriam montadas.
    disableSpaInterception({ root });
    layoutController = await prepareMseLayout({ root, documentRef: document });
    // Voltar pelo navegador restaura a página do cache (bfcache): o layout não é
    // desfeito ao sair para o cache e é remedido ao voltar (bindMseLayoutLifecycle).
    if (layoutController) { layoutControllers.push(layoutController); bindMseLayoutLifecycle(globalThis, layoutControllers); }
    if (!CONFIG.lists) {
      await mountGenericInstallation(root, layoutController);
    } else {
      const extensions = extensionsForRoot(root);
      await (root.matches?.(ADMIN_ROOT) ? mountAdmin(root, extensions) : mountSite(root, extensions));
    }
    layoutController?.refresh();
  } catch (error) {
    if (layoutController) { const index = layoutControllers.indexOf(layoutController); if (index >= 0) layoutControllers.splice(index, 1); layoutController.dispose?.(); layoutController = null; }
    throw error;
  }
}

// Janela de montagem (8 s): toda raiz [data-minijoomla-site] da página recebe a
// própria montagem — inclusive as que aparecem depois — e a raiz do painel
// continua única. A falha de uma raiz nunca impede as outras.
const { run: runMountWindow } = createMountWindow({ documentRef: globalThis.document, timeoutMs: 8000 });
if (globalThis.document) await runMountWindow(mountRoot);
