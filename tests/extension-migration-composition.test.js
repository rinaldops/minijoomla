import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createMiniJoomlaAdminApp } from '../src/libraries/minijoomla/composition/createMiniJoomlaAdminApp.js';
import { createAdminApplication } from '../src/administrator/components/com_minijoomla/app.js';
import { createSharePointExtensionMigrationJournal } from '../src/libraries/minijoomla/infrastructure/sharepoint-extension-migration-journal.js';

/*
 * Composição real da migração assistida (rodada c, achados 1-4 e 6-7 da
 * revisão): createMiniJoomlaAdminApp com repositories SPiddle reais
 * (mapper/repositório do SPMIDDLE, transporte REST em memória), journal
 * sharepoint-extension-migration-journal real sobre o mesmo transporte e o
 * createAdminApplication/Router reais navegando entre descoberta, prévia,
 * aplicação, releitura e reversão. Nada de injeção direta de dependência na
 * tela: o teste exerce exatamente o caminho que o host.js instalado usa
 * (repositories -> createAdminApplication -> rota /installer/migrate).
 * Não é prova de tenant/API/LIVE nem de atomicidade entre listas.
 */
const WEB = '/teams/migration-composition';
const LIBRARY = `${WEB}/SiteAssets/minijoomla`;
const BASE = `${LIBRARY}/extensions/example-v3-hero/0.2.0`;
const KEY = 'example-v3-hero';
const MODULE = 'mod_example_v3_hero';
const JOURNAL_PATH = `${LIBRARY}/extension-migrations/${KEY}.json`;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const encode = value => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const clone = value => structuredClone(value);

const HERO_XML = '<?xml version="1.0" encoding="utf-8"?>\n'
  + `<extension type="module" method="upgrade" xmlns:mini="urn:minijoomla:runtime:1" mini:key="${KEY}">\n`
  + '  <name>Example V3 Hero</name>\n'
  + '  <description>Fixture sanitizado de módulo hero com CSS próprio.</description>\n'
  + '  <version>0.2.0</version>\n'
  + '  <files>\n'
  + `    <filename module="${MODULE}">module.js</filename>\n`
  + '  </files>\n'
  + `  <media destination="${MODULE}">\n`
  + '    <filename>css/hero.css</filename>\n'
  + '  </media>\n'
  + '  <config>\n'
  + '    <fields name="params">\n'
  + '      <field name="kicker" type="text" default="" />\n'
  + '      <field name="title" type="text" default="" />\n'
  + '      <field name="lead" type="textarea" default="" />\n'
  + '      <field name="actionLabel" type="text" default="" />\n'
  + '      <field name="actionUrl" type="url" default="" />\n'
  + '      <field name="actionIcon" type="text" default="ARROW_TOKEN" />\n'
  + '    </fields>\n'
  + '  </config>\n'
  + '</extension>';

const LEGACY_MANIFEST = { version: '0.1.0', params: [
  { name: 'kicker', type: 'text', default: '' },
  { name: 'title', type: 'text', default: '' },
  { name: 'lead', type: 'textarea', default: '' },
  { name: 'actionLabel', type: 'text', default: '' },
  { name: 'actionUrl', type: 'url', default: '' }
] };

function buildPackage() {
  const files = new Map();
  files.set(`modules/${MODULE}/${MODULE}.xml`, encode(HERO_XML));
  files.set(`modules/${MODULE}/module.js`, encode('export default { name: "hero", settings: {}, render: () => "<section></section>" };'));
  files.set(`media/${MODULE}/css/hero.css`, encode('.example-v3-hero{color:red}'));
  const inventory = { format: 'minijoomla-joomla-package-v1', version: '0.2.0',
    moduleKeys: { [MODULE]: KEY }, moduleStyles: { [KEY]: [`media/${MODULE}/css/hero.css`] },
    files: [...files].map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: hash(bytes) })) };
  const inventoryBytes = encode(inventory);
  files.set('MANIFEST-SHA256.json', inventoryBytes);
  return { files, inventory, inventoryHash: hash(inventoryBytes) };
}

/*
 * Transporte em memória multi-lista com o contrato request() do transporte
 * REST real, mais os endpoints de arquivo usados pelo journal real
 * (GetFileByServerRelativePath, GetFolderByServerRelativePath,
 * folders/addusingpath). O journal nunca é dopado.
 */
function createCompositionTransport() {
  const lists = new Map(['MiniJoomlaArticles', 'MiniJoomlaCategories', 'MiniJoomlaExtensions', 'MiniJoomlaModuleInstances', 'MiniJoomlaSiteConfig', 'MiniJoomlaTemplates', 'MiniJoomlaTags', 'MiniJoomlaMenu']
    .map(title => [title, { items: new Map(), nextId: 1, nextVersion: 1 }]));
  const files = new Map();
  const folders = new Set([LIBRARY]);
  const journalFolder = `${LIBRARY}/extension-migrations`;
  const listRoot = title => `${WEB}/_api/web/lists/getbytitle('${title}')`;
  const itemsRoot = title => `${listRoot(title)}/items`;
  const titleFromPath = path => /lists\/getbytitle\('([^']+)'\)/.exec(path)?.[1] ?? null;
  const response = (data, status = 200, etag = null) => ({ data: clone(data), status, etag });
  const notFound = () => Object.assign(new Error('not found'), { status: 404 });
  const conflict = () => Object.assign(new Error('conflict'), { status: 412, code: 'concurrency-conflict' });
  const trace = [];
  const request = async (path, options = {}) => {
    const method = String(options.method ?? 'GET').toUpperCase();

    const decoded = decodeURIComponent(/decodedurl='([^']+)'/.exec(path)?.[1] ?? '').replace(/''/g, "'");
    if (/Files\/AddUsingPath/.test(path) && method === 'POST') {
      const parent = decodeURIComponent(/GetFolderByServerRelativePath\(decodedurl='([^']+)'\)/.exec(path)?.[1] ?? '').replace(/''/g, "'");
      const name = /AddUsingPath\(decodedurl='([^']+)'/.exec(path)?.[1];
      const filePath = `${parent}/${name}`;
      if (files.has(filePath)) return response(null, 409);
      files.set(filePath, { bytes: options.body, etag: '"journal-1"', revision: 1 });
      return response(null, 201);
    }
    if (/GetFolderByServerRelativePath/.test(path)) return response({ Exists: folders.has(decoded) });
    if (/folders\/addusingpath/.test(path)) { folders.add(decoded); return response(null, 201); }
    if (/GetFileByServerRelativePath/.test(path)) {
      if (path.endsWith('/$value')) {
        const entry = files.get(decoded);
        if (!entry) throw notFound();
        if (method === 'GET') return { data: entry.bytes, status: 200, etag: entry.etag };
        if (method === 'POST') {
          const sent = options.headers?.['If-Match'] ?? options.headers?.['IF-MATCH'] ?? options.etag;
          if (sent !== entry.etag) throw conflict();
          entry.bytes = options.body;
          entry.revision += 1;
          entry.etag = `"journal-${entry.revision}"`;
          return response(null, 204);
        }
      }
      if (/Files\/AddUsingPath/.test(path) && method === 'POST') {
        const filePath = `${journalFolder}/${/decodedurl='([^']+)'/.exec(path)?.[1]}`;
        if (files.has(filePath)) return response(null, 409);
        files.set(filePath, { bytes: options.body, etag: '"journal-1"', revision: 1 });
        return response(null, 201);
      }
      if (method === 'GET') {
        const entry = files.get(decoded);
        if (!entry) throw notFound();
        return response({ Exists: true, ServerRelativeUrl: decoded, ETag: entry.etag });
      }
      if (method === 'DELETE') {
        const entry = files.get(decoded);
        if (!entry) throw notFound();
        const sent = options.headers?.['If-Match'] ?? options.headers?.['IF-MATCH'] ?? options.etag;
        if (sent !== entry.etag) throw conflict();
        files.delete(decoded);
        return response(null, 204);
      }
    }
    const title = titleFromPath(path);
    const state = title ? lists.get(title) : null;
    if (!state) throw new Error(`Unexpected ${method} ${path}`);
    const itemsPath = itemsRoot(title);
    if (method === 'GET' && (path === itemsPath || path.startsWith(`${itemsPath}?`))) {
      return response({ value: [...state.items.values()].map(clone) });
    }
    if (path.startsWith(`${itemsPath}(`)) {
      const id = Number(/items\((\d+)\)/.exec(path)?.[1]);
      const item = state.items.get(id);
      if (!item) throw notFound();
      if (method === 'GET') return response(item, 200, item.__etag);
      if (options.etag !== item.__etag) throw conflict();
      if (method === 'MERGE') {
        Object.assign(item, clone(options.body));
        state.nextVersion += 1;
        item.__etag = `"v${state.nextVersion}"`;
        return response(item, 200, item.__etag);
      }
    }
    if (method === 'POST' && path === itemsPath) {
      const id = state.nextId++;
      state.nextVersion += 1;
      const etag = `"v${state.nextVersion}"`;
      const item = { Id: id, ...clone(options.body), __etag: etag };
      state.items.set(id, item);
      return response(item, 201, etag);
    }
    throw new Error(`Unexpected ${method} ${path}`);
  };
  return { webUrl: WEB, lists, files, folders, request };
}

function seedFixture(transport) {
  const extensions = transport.lists.get('MiniJoomlaExtensions');
  const instances = transport.lists.get('MiniJoomlaModuleInstances');
  extensions.items.set(11, { Id: 11, Title: 'Example V3 Hero', Key: KEY, Type: 'Module',
    EntryPointUrl: `${LIBRARY}/legacy/hero.js`, Enabled: true, DiscoveredFrom: `${LIBRARY}/legacy/hero.js`,
    Folder: null, Ordering: 0, ManifestJson: JSON.stringify(LEGACY_MANIFEST), __etag: '"ext-1"' });
  const seedInstance = id => ({ Id: id, Title: `Hero ${id}`, ExtensionKey: KEY, Position: id === 21 ? 'hero' : 'footer',
    Ordering: 0, Enabled: true, Trashed: id === 22, ShowTitle: true, ScopeKind: 'All', ScopeRoute: null, ScopeCategoryAlias: null,
    Assignment: 'all', AssignmentJson: null,
    SettingsJson: JSON.stringify({ kicker: 'CAMAP-AGP', title: 'Título salvo', actionLabel: 'Nossa estrutura',
      actionUrl: `${WEB}/SitePages/Example.aspx`, moduleClass: 'custom-hero', unknown: 'keep me' }),
    __etag: `"inst-${id}-1"` });
  instances.items.set(21, seedInstance(21));
  instances.items.set(22, seedInstance(22));
}

/* DOM mínimo: interpreta os controles que a tela de migração emite. */
function migrationDocument() {
  const SELECTORS = {
    '[data-migration-select]': /data-migration-select/,
    '[data-migration-status]': /data-migration-status/,
    '[data-migration-rollback]': /data-migration-rollback/,
    '[data-migration-result]': /data-migration-result/,
    '[name="confirmed"]': /name="confirmed"/
  };
  const decode = value => String(value ?? '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const make = tag => {
    const element = { tag, disabled: false, hidden: false, checked: false, value: '', textContent: '', innerHTML: '', dataset: {}, returnValue: undefined };
    const handlers = new Map();
    element.addEventListener = (type, handler) => { if (!handlers.has(type)) handlers.set(type, []); handlers.get(type).push(handler); };
    element.fire = async (type, payload = {}) => {
      const results = [];
      for (const handler of handlers.get(type) ?? []) {
        // Contrato do DOM nativo: Event.currentTarget vale somente durante a
        // execução síncrona do listener; depois do primeiro await é null.
        const event = { preventDefault() {}, target: element, ...payload };
        Object.defineProperty(event, 'currentTarget', { configurable: true, get() { return event.__listenerActive ? element : null; } });
        event.__listenerActive = true;
        queueMicrotask(() => { event.__listenerActive = false; });
        results.push(handler(event));
      }
      await Promise.all(results);
    };
    element.appendChild = child => { element.child = child; };
    element.append = child => { element.child = child; };
    element.showModal = () => {
      element.open = true;
      // O handler real registra o listener de close na linha seguinte a
      // showModal; agenda a resposta para depois, como um operador que
      // responde ao diálogo.
      const response = element.__dialogReturnValue ?? 'confirm';
      queueMicrotask(() => element.close(response));
    };
    element.close = (value = '') => {
      element.returnValue = value;
      element.open = false;
      for (const handler of handlers.get('close') ?? []) handler({ target: element });
    };
    element.remove = () => {};
    element.querySelectorAll = selector => element.child && (selector === 'button' || element.child.dataset.selector === selector) ? [element.child] : [];
    element.querySelector = selector => element.querySelectorAll(selector)[0] ?? null;
    return element;
  };
  const document = { body: make('body'), documentElement: { id: 'root' }, title: 'Panel', nextDialogReturnValue: undefined,
    createElement: tag => { const element = make(tag); element.__dialogReturnValue = document.nextDialogReturnValue; return element; } };
  let latestHtml = '';
  const elements = [];
  const parse = value => {
    elements.length = 0;
    for (const [, tag, attrs] of value.matchAll(/<(input|button|form|select|p|section|dialog)\b([^>]*)>/g)) {
      const element = make(tag);
      for (const [selector, pattern] of Object.entries(SELECTORS)) if (pattern.test(attrs)) element.dataset.selector = selector;
      element.name = /name="([^"]*)"/.exec(attrs)?.[1];
      element.type = /type="([^"]*)"/.exec(attrs)?.[1];
      elements.push(element);
    }
    const statusMatch = /<p[^>]*data-migration-status[^>]*>([^<]*)<\/p>/.exec(value);
    if (statusMatch) {
      const status = make('p');
      status.dataset.selector = '[data-migration-status]';
      status.textContent = decode(statusMatch[1]);
      elements.push(status);
    }
    // O form tem o botão submit como filho: o handler real usa
    // currentTarget.querySelector('button').
    const form = elements.find(element => element.tag === 'form');
    const submit = form && elements.find(element => element.tag === 'button' && element.type === 'submit');
    if (form) { if (submit) form.child = submit; }
  };
  Object.defineProperty(document.body, 'innerHTML', {
    get() { return latestHtml; },
    set(value) { latestHtml = value; parse(value); }
  });
  document.body.querySelectorAll = selector => elements.filter(element =>
    selector === 'button[type="submit"]' ? element.tag === 'button' && element.type === 'submit'
      : selector === '[data-migration-apply]' ? element.tag === 'form'
      : selector === 'button' ? element.tag === 'button'
      : element.dataset.selector === selector);
  document.body.querySelector = selector => document.body.querySelectorAll(selector)[0] ?? null;
  document.body.appendChild = child => { document.body.child = child; };
  document.body.innerHTML = '';
  return { document,
    control(selector) { return elements.filter(element => element.dataset.selector === selector)[0] ?? null; },
    form() { return elements.find(element => element.tag === 'form') ?? null; },
    confirm() { return elements.find(element => element.dataset.selector === '[name="confirmed"]') ?? null; },
    source: () => latestHtml };
}

function buildComposition(transport, pkg, documentRef, guardCalls) {
  const journalFactory = (key) => createSharePointExtensionMigrationJournal({
    transport, webUrl: WEB, libraryPath: LIBRARY, key,
    mutationTransportFactory: guard => ({ request: (url, options) => { guard(); return transport.request(url, options); } })
  });
  const filePorts = {
    listFolders: async ({ folderPath }) => ({ data: { value: folderPath === 'modules' ? [{ Name: MODULE }] : folderPath === `${BASE}/modules` ? [{ Name: MODULE }] : [] } }),
    listFiles: async () => ({ data: { value: [...pkg.files.keys()] } }),
    downloadFile: async ({ folderPath, fileName }) => {
      const path = [folderPath, fileName].filter(Boolean).join('/');
      const bytes = pkg.files.get(folderPath === `${BASE}/modules` ? `modules/${MODULE}/${fileName}` : path);
      if (!bytes) throw new Error(`missing package asset ${path}`);
      return { data: bytes };
    }
  };
  const app = createMiniJoomlaAdminApp({
    webUrl: WEB,
    transportFactory: () => transport,
    repositoryMutationTransportFactory: guard => ({ webUrl: WEB, request: (url, options) => { guard(); return transport.request(url, options); } }),
    lists: Object.fromEntries([
      ['articles', { listPath: "lists/getbytitle('MiniJoomlaArticles')" }],
      ['categories', { listPath: "lists/getbytitle('MiniJoomlaCategories')" }],
      ['extensions', { listPath: "lists/getbytitle('MiniJoomlaExtensions')" }],
      ['moduleInstances', { listPath: "lists/getbytitle('MiniJoomlaModuleInstances')" }],
      ['templates', { listPath: "lists/getbytitle('MiniJoomlaTemplates')" }],
      ['siteConfig', { listPath: "lists/getbytitle('MiniJoomlaSiteConfig')" }],
      ['tags', { listPath: "lists/getbytitle('MiniJoomlaTags')" }],
      ['menu', { listPath: "lists/getbytitle('MiniJoomlaMenu')" }]
    ]),
    joomlaDiscoveryRoots: [{ id: 'hero-root', baseUrl: BASE, inventoryHash: pkg.inventoryHash, immutable: true, discover: true }],
    joomlaFileClientFactory: () => filePorts,
    extensionMigrationJournalFactory: journalFactory
  });
  // Wrapper mutável: os testes podem degradar somente o scanReport (d1)
  // sem tocar no discovery real congelado da composição.
  const discoveryService = { ...app.discovery, scanReport: (...args) => app.discovery.scanReport(...args) };
  const application = createAdminApplication({
    adminService: app.admin, discoveryService,
    extensionMigrationJournalFactory: app.extensionMigrationJournalFactory,
    repositories: app.repositories,
    documentRef, autoStart: false
  });
  return { app, application, discoveryService, filePorts };
}

export async function runExtensionMigrationCompositionTests() {
  let passed = 0;
  const test = async (name, run) => { await run(); passed += 1; console.log(`ok - migration composition: ${name}`); };

  await test('aplicação real pela composição: descoberta, prévia completa, progresso, journal, pins e reversão', async () => {
    const transport = createCompositionTransport();
    seedFixture(transport);
    const pkg = buildPackage();
    const dom = migrationDocument();
    const { application } = buildComposition(transport, pkg, dom.document, []);
    await application.start();

    // Achado 2: a entrada pela descoberta navega pela rota real da composição.
    await application.router.navigate(application.router.link('/extensions/discover'));
    assert.match(dom.source(), /Migrar para XML/, 'a descoberta oferece a ação de migração');
    await application.router.navigate(application.router.link('/installer/migrate', { key: KEY }));

    // Achado 3 (prévia): instâncias habilitada, desabilitada e na lixeira listadas.
    const html = dom.source();
    assert.match(html, /0\.1\.0 → 0\.2\.0/);
    assert.match(html, /na lixeira/, 'instância na lixeira aparece na prévia');
    assert.match(html, /desabilitada|habilitada/, 'estado da instância aparece na prévia');
    assert.match(html, /actionIcon/);
    assert.match(html, /default será materializado e gravado/, 'prévia declara que o default novo será gravado');

    // Achado 1 (submit na composição real): o executor precisa estar
    // disponível com os repositories reais, sem injeção direta na tela.
    const form = dom.form();
    assert.ok(form, 'formulário de aplicação renderizado');
    dom.confirm().checked = true;
    await form.fire('submit');

    const extensionRow = transport.lists.get('MiniJoomlaExtensions').items.get(11);
    assert.equal(extensionRow.EntryPointUrl, `${BASE}/modules/${MODULE}/module.js`, 'entry point migrado');
    const instance = transport.lists.get('MiniJoomlaModuleInstances').items.get(21);
    const settings = JSON.parse(instance.SettingsJson);
    assert.equal(settings.actionIcon, 'ARROW_TOKEN', 'default novo materializado (decisão: não é defeito)');
    assert.equal(settings.actionLabel, 'Nossa estrutura', 'parametro existente preservado');
    assert.equal(settings.unknown, 'keep me', 'valor desconhecido preservado');

    // Achado 4: pins de revisão XML gravados na metadata do registro migrado.
    const metadata = JSON.parse(extensionRow.ManifestJson);
    assert.equal(metadata.miniJoomla.rootId, 'hero-root', 'pin rootId registrado');
    assert.equal(metadata.miniJoomla.inventoryHash, pkg.inventoryHash, 'pin inventoryHash registrado');
    assert.equal(metadata.miniJoomla.fingerprint, hash(encode(HERO_XML)), 'pin fingerprint registrado');
    assert.equal(metadata.miniJoomla.profile, 'joomla-xml-v1', 'perfil XML registrado');

    // Achado 7: o progresso por item chega ao status da tela.
    const statusAfterApply = dom.control('[data-migration-status]').textContent;
    assert.match(statusAfterApply, /Migração aplicada e verificada/, 'resultado done exibido');

    // Achado 3 (releitura após apply): reabrir a rota mantém o item listado
    // com o journal done; o botão Reverter fica disponível (não some).
    await application.router.navigate(application.router.link('/installer/migrate', { key: KEY }));
    const afterHtml = dom.source();
    assert.match(afterHtml, /Migração concluída/, 'releitura mostra journal done');
    assert.doesNotMatch(afterHtml, /disabled>Reverter/, 'reverter não fica desabilitado após done');
    const journalEntry = transport.files.get(JOURNAL_PATH);
    assert.ok(journalEntry, 'journal durável gravado no transporte de arquivo');
    const journal = JSON.parse(new TextDecoder().decode(journalEntry.bytes));
    assert.equal(journal.stage, 'done', 'journal no estágio done após apply');

    // Achado 6: rollback pelo diálogo real da composição (createElement).
    // O dialog double confirma no próximo microtask (o listener de close da
    // tela registra sincronamente antes), como um operador que confirma.
    const rollbackButton = dom.control('[data-migration-rollback]');
    assert.ok(rollbackButton, 'botão de reversão presente após done');
    dom.document.nextDialogReturnValue = 'confirm';
    await rollbackButton.fire('click');
    await new Promise(resolve => setTimeout(resolve, 5));

    const restored = transport.lists.get('MiniJoomlaExtensions').items.get(11);
    assert.equal(restored.EntryPointUrl, `${LIBRARY}/legacy/hero.js`, 'entry point restaurado no rollback');
    const restoredSettings = JSON.parse(transport.lists.get('MiniJoomlaModuleInstances').items.get(21).SettingsJson);
    assert.equal(restoredSettings.actionIcon, undefined, 'default materializado é removido no rollback');
    assert.equal(restoredSettings.actionLabel, 'Nossa estrutura', ' rollback preserva valores salvos');
    assert.equal(transport.files.has(JOURNAL_PATH), false, 'journal removido após rollback');
  });

  await test('retomada parcial sobrevive à releitura da rota com o plano original do journal', async () => {
    const transport = createCompositionTransport();
    seedFixture(transport);
    const pkg = buildPackage();
    const dom = migrationDocument();
    const { application } = buildComposition(transport, pkg, dom.document, []);
    await application.start();
    await application.router.navigate(application.router.link('/installer/migrate', { key: KEY }));
    const form = dom.form();
    dom.confirm().checked = true;

    // Quebra a aplicação na primeira instância: o update da instância falha
    // uma vez e o journal fica parcial (stage instances, pending instance).
    const instances = transport.lists.get('MiniJoomlaModuleInstances');
    const realRequest = transport.request;
    let failNextInstanceMerge = true;
    transport.request = async (path, options = {}) => {
      const method = String(options.method ?? 'GET').toUpperCase();
      if (method === 'MERGE' && failNextInstanceMerge && /MiniJoomlaModuleInstances/.test(path)) {
        failNextInstanceMerge = false;
        throw Object.assign(new Error('simulated transport failure'), { code: 'network' });
      }
      return realRequest(path, options);
    };
    await form.fire('submit');
    transport.request = realRequest;
    const journalEntry = transport.files.get(JOURNAL_PATH);
    assert.ok(journalEntry, 'journal gravado mesmo na falha parcial');
    const partial = JSON.parse(new TextDecoder().decode(journalEntry.bytes));
    assert.equal(partial.stage, 'instances', 'journal parcial no estágio instances');
    assert.ok(partial.approvedPlanInput, 'journal guarda o plano aprovado original (achado 3)');

    // Reabrir a rota NÃO pode descartar o item migrado: o registro já tem
    // profile XML, e a retomada usa os snapshots/ETags do plano do journal.
    await application.router.navigate(application.router.link('/installer/migrate', { key: KEY }));
    const resumeHtml = dom.source();
    assert.match(resumeHtml, /Retomar migração|Aplicar migração/, 'retomada oferecida após releitura');
    assert.match(resumeHtml, /exemplo|example-v3-hero/, 'item permanece listado após o registro ter profile XML');

    const resumeForm = dom.form();
    dom.confirm().checked = true;
    await resumeForm.fire('submit');
    const extensionRow = transport.lists.get('MiniJoomlaExtensions').items.get(11);
    assert.equal(extensionRow.EntryPointUrl, `${BASE}/modules/${MODULE}/module.js`, 'migração concluída na retomada');
    const journalDone = JSON.parse(new TextDecoder().decode(transport.files.get(JOURNAL_PATH).bytes));
    assert.equal(journalDone.stage, 'done', 'journal done após retomada');
    const instance = transport.lists.get('MiniJoomlaModuleInstances').items.get(21);
    assert.equal(JSON.parse(instance.SettingsJson).actionIcon, 'ARROW_TOKEN', 'instância concluída na retomada sem repetir a primeira');
  });

  await test('edição concorrente bloqueia a retomada pela composição sem atalho', async () => {
    const transport = createCompositionTransport();
    seedFixture(transport);
    const pkg = buildPackage();
    const dom = migrationDocument();
    const { application } = buildComposition(transport, pkg, dom.document, []);
    await application.start();
    await application.router.navigate(application.router.link('/installer/migrate', { key: KEY }));

    // Simula journal parcial pré-existente com pending e edição concorrente
    // da instância: a retomada deve bloquear antes de qualquer escrita.
    const form = dom.form();
    dom.confirm().checked = true;
    const instances = transport.lists.get('MiniJoomlaModuleInstances');
    const realRequest = transport.request;
    let failOnce = true;
    transport.request = async (path, options = {}) => {
      if (String(options.method ?? 'GET').toUpperCase() === 'MERGE' && failOnce && /MiniJoomlaModuleInstances/.test(path)) {
        failOnce = false;
        throw Object.assign(new Error('simulated failure'), { code: 'network' });
      }
      return realRequest(path, options);
    };
    await form.fire('submit');
    transport.request = realRequest;
    const instance = instances.items.get(21);
    instance.Title = 'Edited concurrently';
    instances.nextVersion += 1;
    instance.__etag = '"inst-21-edited"';

    await application.router.navigate(application.router.link('/installer/migrate', { key: KEY }));
    const resumeHtml = dom.source();
    assert.match(resumeHtml, /Retomar migração|Aplicar migração/, 'retomada oferecida com journal parcial');
    // Submete a retomada: o executor revalida contra a leitura fresca e o
    // etag divergente da instância editada bloqueia sem nenhuma escrita.
    dom.confirm().checked = true;
    await dom.form().fire('submit');
    const statusAfterBlocked = dom.control('[data-migration-status]').textContent;
    assert.match(statusAfterBlocked, /alterada por outra pessoa/, 'bloqueio instance-changed exibido');
    const edited = instances.items.get(21);
    const settings = JSON.parse(edited.SettingsJson);
    assert.equal(settings.actionIcon, undefined, 'nenhuma escrita forçada na instância editada');
    assert.equal(edited.Title, 'Edited concurrently', 'edição concorrente preservada');
  });

  await test('journal corrompido é fail-closed na composição real', async () => {
    const transport = createCompositionTransport();
    seedFixture(transport);
    const pkg = buildPackage();
    const dom = migrationDocument();
    const { application } = buildComposition(transport, pkg, dom.document, []);
    await application.start();
    await application.router.navigate(application.router.link('/installer/migrate', { key: KEY }));
    const form = dom.form();
    dom.confirm().checked = true;
    await form.fire('submit');
    assert.ok(transport.files.has(JOURNAL_PATH), 'journal gravado');

    // Corrompe o journal no armazenamento de arquivo: a rota não pode
    // assumir nada; falha fechada na releitura.
    transport.files.set(JOURNAL_PATH, { bytes: encode('{broken'), etag: '"journal-x"', revision: 99 });
    await application.router.navigate(application.router.link('/installer/migrate', { key: KEY }));
    const corruptedHtml = dom.source();
    assert.match(corruptedHtml, /Não foi possível reler|fallback| role="alert"/, 'mensagem de erro na tela com journal corrompido');
  });

  // c1 + observacao 2: rollback com Event.currentTarget nativo (nulo após o
  // listener retornar) e mensagem de bloqueio que sobrevive sem re-render.
  const rollbackBlockedScenario = async (name, mutateTarget) => {
    const transport = createCompositionTransport();
    seedFixture(transport);
    const pkg = buildPackage();
    const dom = migrationDocument();
    const { application, filePorts } = buildComposition(transport, pkg, dom.document, []);
    await application.start();
    await application.router.navigate(application.router.link('/installer/migrate', { key: KEY }));
    dom.confirm().checked = true;
    await dom.form().fire('submit');
    assert.ok(transport.files.has(JOURNAL_PATH), 'journal gravado após apply');
    try {
      await mutateTarget(transport, pkg, filePorts);

      // Edita a instancia depois da migracao: o rollback deve ser bloqueado
      // com instance-changed E o motivo precisa permanecer na tela.
      const instances = transport.lists.get('MiniJoomlaModuleInstances');
      const instance = instances.items.get(21);
      instance.Title = 'Edited after migration';
      instances.nextVersion += 1;
      instance.__etag = '"inst-21-edited"';

      await application.router.navigate(application.router.link('/installer/migrate', { key: KEY }));
      const htmlBeforeRollback = dom.source();
      const rollbackButton = dom.control('[data-migration-rollback]');
      assert.ok(rollbackButton, `${name}: botão Reverter disponível`);
      assert.doesNotMatch(htmlBeforeRollback, /hidden>Reverter/, `${name}: Reverter não pode ficar oculto com journal válido`);
      assert.match(htmlBeforeRollback, /não está verificável|não pôde ser verificado|reversão permanece|reversão do journal permanece/, `${name}: a tela explica que o pacote alvo não está verificável e a reversão continua disponível`);
      dom.document.nextDialogReturnValue = 'confirm';
      await rollbackButton.fire('click');
      await new Promise(resolve => setTimeout(resolve, 5));
      // Observacao 2: a re-renderizacao da rota so acontece quando NAO ha
      // bloqueio; com blocked, o resultado permanece no proprio DOM da tela.
      const resultNode = dom.control('[data-migration-result]');
      const blockedMessage = resultNode?.innerHTML ?? '';
      assert.match(blockedMessage, /instance-changed|alterada por outra pessoa/, `${name}: motivo do bloqueio persiste na tela após o rollback bloqueado`);
      assert.match(blockedMessage, /role="alert"/, `${name}: mensagem de bloqueio com role=alert permanece`);
      assert.equal(dom.source(), htmlBeforeRollback, `${name}: nenhuma re-renderização da rota após o bloqueio`);
      // O journal continua presente: nada foi revertido nem re-renderizado.
      assert.ok(transport.files.has(JOURNAL_PATH), `${name}: journal preservado no bloqueio`);
      const edited = transport.lists.get('MiniJoomlaModuleInstances').items.get(21);
      assert.equal(edited.Title, 'Edited after migration', `${name}: edição concorrente não foi sobrescrita`);
    } finally {
      await application.stop?.();
    }
  };

  await test('c2/c1: Reverter disponível e mensagem de bloqueio persiste com JS alvo adulterado', () =>
    rollbackBlockedScenario('js-adulterado', async (transport, pkg) => {
      pkg.files.set(`modules/${MODULE}/module.js`, encode('export default { render: () => "<tampered>" }; // mutated'));
    }));

  await test('c2: Reverter disponível com asset alvo removido (verify falha)', () =>
    rollbackBlockedScenario('asset-removido', async (transport, pkg) => {
      pkg.files.delete(`media/${MODULE}/css/hero.css`);
    }));

  await test('c2: Reverter disponível com descoberta incompleta (manifesto alvo removido)', () =>
    rollbackBlockedScenario('raiz-oculta', async (transport, pkg) => {
      // Sem o manifesto, o scan da raiz falha e a descoberta fica incompleta;
      // o journal válido precisa continuar revertível mesmo assim.
      pkg.files.delete(`modules/${MODULE}/${MODULE}.xml`);
    }));

  await test('d1: scanReport rejeitado não esconde o Reverter; rollback segue efetivo até rolled-back', async () => {
    const transport = createCompositionTransport();
    seedFixture(transport);
    const pkg = buildPackage();
    const dom = migrationDocument();
    const built = buildComposition(transport, pkg, dom.document, []);
    await built.application.start();
    await built.application.router.navigate(built.application.router.link('/installer/migrate', { key: KEY }));
    dom.confirm().checked = true;
    await dom.form().fire('submit');
    assert.ok(transport.files.has(JOURNAL_PATH), 'journal done gravado após apply');

    // Descoberta passa a rejeitar (timeout/erro de raiz) — a leitura do
    // journal e do registro continua valendo e o Reverter precisa existir.
    const originalScanReport = built.discoveryService.scanReport;
    built.discoveryService.scanReport = async () => { throw new Error('discovery timeout'); };
    await built.application.router.navigate(built.application.router.link('/installer/migrate', { key: KEY }));
    const failedScanHtml = dom.source();
    assert.match(failedScanHtml, /descoberta de extensões falhou/, 'aviso explícito de descoberta falhada na tela');
    assert.doesNotMatch(failedScanHtml, /Não foi possível reler extensões/, 'a tela não pode cair no fallback geral');
    const rollbackButton = dom.control('[data-migration-rollback]');
    assert.ok(rollbackButton, 'Reverter visível com scanReport rejeitado e journal válido');
    assert.doesNotMatch(failedScanHtml, /hidden>Reverter/, 'Reverter não oculto com journal válido');

    // Rollback efetivo: confirma o diálogo e exige rolled-back + journal limpo.
    dom.document.nextDialogReturnValue = 'confirm';
    await rollbackButton.fire('click');
    await new Promise(resolve => setTimeout(resolve, 5));
    const restored = transport.lists.get('MiniJoomlaExtensions').items.get(11);
    assert.equal(restored.EntryPointUrl, `${LIBRARY}/legacy/hero.js`, 'entry point restaurado com descoberta fora do ar');
    const restoredSettings = JSON.parse(transport.lists.get('MiniJoomlaModuleInstances').items.get(21).SettingsJson);
    assert.equal(restoredSettings.actionIcon, undefined, 'default materializado removido no rollback');
    assert.equal(transport.files.has(JOURNAL_PATH), false, 'journal removido após rolled-back com descoberta falhada');

    // Sem journal e com descoberta falhada, a rota é fail-closed sem Reverter.
    await built.application.router.navigate(built.application.router.link('/installer/migrate', { key: KEY }));
    const noJournalHtml = dom.source();
    assert.match(noJournalHtml, /descoberta de extensões falhou|nenhum journal de migração válido/, 'sem journal e sem descoberta a tela avisa e não oferece reversão');
    assert.doesNotMatch(noJournalHtml, /data-migration-rollback(?![^>]*hidden)/, 'Reverter não pode ficar disponível sem journal');
    built.discoveryService.scanReport = originalScanReport;
    await built.application.stop?.();
  });

  console.log(`migration composition: ${passed} cenários aprovados`);
}
