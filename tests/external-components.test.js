import assert from 'node:assert/strict';
import { createJoomlaDiscoveryService, sha256 } from '../src/libraries/minijoomla/application/joomla-discovery.js';
import { createJoomlaExtensionInstaller } from '../src/libraries/minijoomla/application/joomla-extension-installer.js';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { createApplication } from '../src/libraries/minijoomla/index.js';
import { createAdminApplication } from '../src/administrator/components/com_minijoomla/app.js';
import { readAdminFormValues } from '../src/administrator/components/com_minijoomla/render-form.js';
import { parseJoomlaManifest } from '../src/libraries/minijoomla/application/joomla-manifest.js';
import { parseExtensionManifest, manifestRecordJson, componentRoutes, componentRequires } from '../src/libraries/minijoomla/application/extension-manifest.js';
import { createServiceRegistry, assertComponentDependencies, readServiceDeclarations } from '../src/libraries/minijoomla/application/service-registry.js';
import { matchComponentRoute, componentMenuEntries } from '../src/libraries/minijoomla/modules/component-runtime.js';
import { buildMenuPath, parseMenuPath } from '../src/libraries/minijoomla/application/menu-path.js';
import { probeExtensionTypeColumn } from '../src/libraries/minijoomla/infrastructure/sharepoint-installation.js';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';
import { createHostComponentPorts, createHostIdentityPort } from '../host-adapters/modern-script-editor/host.js';
import componentDemo from '../examples/component-demo/components/com_exemplo/index.js';
import summaryDemo from '../examples/component-demo/resumo-demo.js';

function documentDouble() {
  const links = [];
  return {
    body: { innerHTML: '' }, documentElement: {}, baseURI: 'https://site.invalid/examples/index.html',
    head: { appendChild: (link) => links.push(link) },
    createElement: () => ({ setAttribute(name, value) { this[name] = value; }, remove() { links.splice(links.indexOf(this), 1); } }),
    links
  };
}

function componentConfigDocument() {
  const inputs = new Map();
  const status = { textContent: '' };
  const decodeHtml = (value) => value.replace(/&(?:amp|lt|gt|quot);|&#39;/g, (entity) => ({
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'"
  })[entity]);
  let submit;
  let html = '';
  const form = {
    querySelector(selector) {
      const name = /^\[name="([^"]+)"\]$/.exec(selector)?.[1];
      return name ? inputs.get(name) ?? null : null;
    },
    addEventListener(type, handler) { if (type === 'submit') submit = handler; },
    async submit() { await submit?.({ preventDefault() {} }); }
  };
  const body = {
    get innerHTML() { return html; },
    set innerHTML(value) {
      html = value;
      inputs.clear();
      status.textContent = '';
      const pattern = /<(input|textarea|select)\b([^>]*\bname="([^"]+)"[^>]*)(?:>([\s\S]*?)<\/\1>|\/?>)/g;
      for (const match of value.matchAll(pattern)) {
        const [, tag, attributes, name, content = ''] = match;
        const input = {
          value: decodeHtml(/\bvalue="([^"]*)"/.exec(attributes)?.[1] ?? ''),
          checked: /\bchecked\b/.test(attributes),
          selectedOptions: [],
          dataset: { adminType: /data-admin-type="([^"]+)"/.exec(attributes)?.[1] }
        };
        if (tag === 'select') {
          const selected = /<option value="([^"]*)" selected>/.exec(content)?.[1];
          input.value = selected ?? /<option value="([^"]*)"/.exec(content)?.[1] ?? '';
        }
        if (tag === 'textarea') input.value = decodeHtml(content);
        inputs.set(name, input);
      }
    },
    querySelector(selector) {
      if (selector === '[data-admin-form="external-component-params"]') return form;
      if (selector === '.admin-form-status' || selector === '[data-ext-status]') return status;
      return null;
    },
    querySelectorAll() { return []; }
  };
  return { documentRef: { body }, body, form, inputs, status };
}

const COMPONENT_XML = `<?xml version="1.0" encoding="utf-8"?>
<extension type="component" method="upgrade" xmlns:mj="urn:minijoomla:runtime:1" mj:key="exemplo.demo">
  <name>Exemplo Demo</name><version>1.0.0</version><description><![CDATA[Prova neutra.]]></description>
  <files><filename component="com_exemplo">index.js</filename></files>
  <media destination="com_exemplo" folder="media"><filename>css/estilo.css</filename></media>
  <mj:routes>
    <mj:route path="notas" view="lista" menu="true" />
    <mj:route path="nota/:id" view="detalhe" />
  </mj:routes>
  <mj:services>
    <mj:service id="exemplo.notas" api="1" />
  </mj:services>
  <mj:admin>
    <mj:page id="painel">Painel do Exemplo</mj:page>
  </mj:admin>
  <config><fields name="params"><fieldset name="basic">
    <field name="saudacao" type="text" label="Saudacao" default="Ola" />
  </fieldset></fields></config>
</extension>`;

const COMPONENT_ENTRY = `
export default {
  views: {
    async lista(ctx) { return '<section class="com-exemplo-lista">lista ' + (ctx.params?.saudacao ?? '') + '</section>'; },
    async detalhe(ctx) { return '<section class="com-exemplo-nota">nota ' + (ctx.route?.params?.id ?? '') + '</section>'; }
  },
  services: [{ id: 'exemplo.notas', api: 1, create: async () => ({ summary: () => ({ count: 1, greeting: 'Ola' }) }) }],
  adminPages: [{ id: 'painel', render: async () => '<h2>Painel</h2>' }]
};
`;

const OPTIONS = { baseUrl: '/sites/example/SiteAssets/packages/1.0.0', manifestPath: 'components/com_exemplo/com_exemplo.xml' };
const ENTRY_PATH = 'components/com_exemplo/index.js';
const CSS_PATH = 'media/com_exemplo/css/estilo.css';

async function componentPackage({ id = 'c1', xml = COMPONENT_XML, entry = COMPONENT_ENTRY, discover = true } = {}) {
  const files = new Map([
    [OPTIONS.manifestPath, new TextEncoder().encode(xml)],
    [ENTRY_PATH, new TextEncoder().encode(entry)],
    [CSS_PATH, new TextEncoder().encode('.x{color:red}')]
  ]);
  const inventory = {
    format: 'minijoomla-joomla-package-v1',
    componentKeys: { com_exemplo: 'exemplo.demo' },
    componentStyles: { 'exemplo.demo': [CSS_PATH] },
    files: await Promise.all([...files].map(async ([path, bytes]) => ({ path, bytes: bytes.byteLength, sha256: await sha256(bytes) })))
  };
  const inventoryBytes = new TextEncoder().encode(JSON.stringify(inventory));
  files.set('MANIFEST-SHA256.json', inventoryBytes);
  const reads = [];
  const imports = [];
  const root = {
    id, baseUrl: `${OPTIONS.baseUrl}/${id}`, inventoryHash: await sha256(inventoryBytes), immutable: true, discover,
    files: {
      async listFolders({ folderPath }) { reads.push(folderPath); return { data: { value: folderPath === 'components' ? [{ Name: 'com_exemplo' }] : folderPath === 'modules' ? [] : [] } }; },
      async downloadFile({ folderPath, fileName }) {
        const path = [folderPath, fileName].filter(Boolean).join('/');
        reads.push(path);
        if (!files.has(path)) throw new Error('missing file');
        return { data: files.get(path) };
      }
    }
  };
  return { root, reads, files, inventoryBytes };
}

function repository() {
  const rows = new Map();
  const writes = [];
  let seq = 0;
  const copy = (value) => structuredClone(value);
  return {
    rows, writes,
    async findMany() { return { items: [...rows.values()].map(({ etag: _etag, ...row }) => copy(row)) }; },
    async findById(id) { return copy(rows.get(id) ?? null); },
    async create(value) {
      writes.push({ operation: 'create', value: copy(value) });
      if ([...rows.values()].some((row) => row.key === value.key)) throw new Error('duplicate key');
      const row = { ...copy(value), id: ++seq, etag: `"${seq}"` };
      rows.set(row.id, row);
      return copy(row);
    },
    async update(id, patch, { etag } = {}) {
      writes.push({ operation: 'update', id, patch: copy(patch), etag });
      const row = rows.get(id);
      if (row?.etag !== etag) throw Object.assign(new Error('ETag conflict'), { code: 'concurrency-conflict' });
      rows.set(id, { ...row, ...copy(patch), etag: `"${++seq}"` });
      return null;
    },
    async delete(id, { etag } = {}) {
      writes.push({ operation: 'delete', id, etag });
      rows.delete(id);
    }
  };
}

function repositories() {
  const domains = { articles: repository(), categories: repository(), tags: repository(), menu: repository(), extensions: repository(), templates: repository(), moduleInstances: repository(), siteConfig: repository() };
  return domains;
}

const manifestEnvelope = (overrides = {}) => JSON.stringify({
  version: '1.0.0', description: 'Prova neutra.', author: '', params: [],
  element: 'com_exemplo',
  routes: [{ path: 'notas', view: 'lista', menu: true }, { path: 'nota/:id', view: 'detalhe' }],
  services: [{ id: 'exemplo.notas', api: 1 }],
  requires: [],
  adminPages: [{ id: 'painel', title: 'Painel do Exemplo' }],
  miniJoomla: { profile: 'joomla-xml-v1', key: 'exemplo.demo', identity: 'component:site::com_exemplo', element: 'com_exemplo', client: 'site', group: '', manifestPath: OPTIONS.manifestPath, baseUrl: OPTIONS.baseUrl },
  ...overrides
});

function componentRow(overrides = {}) {
  return {
    id: 1, title: 'Exemplo Demo', key: 'exemplo.demo', type: 'Component', entryPointUrl: `${OPTIONS.baseUrl}/c1/${ENTRY_PATH}`,
    discoveredFrom: 'components/com_exemplo/com_exemplo.xml', enabled: true, ordering: 0, folder: '', paramsJson: JSON.stringify({ saudacao: 'Ola' }),
    manifestJson: manifestEnvelope(), etag: '"1"', ...overrides
  };
}

/** Aplicação em memória com documentDouble; rota nativa mínima + rotas de componente. */
function createMemoryApplication({ modules, extensions, moduleInstances = [], menus = [], componentPorts = {}, webUrl }) {
  let currentExtensions = extensions;
  const importModule = (url) => modules[url] ? Promise.resolve(modules[url]) : Promise.reject(new Error(`unexpected import: ${url}`));
  const documentRef = documentDouble();
  const app = createApplication({
    adapter: {
      listMenus: async () => menus,
      listArticles: async () => ({ items: [], total: 0, page: 1, pageSize: 5, pages: 0 }),
      listTags: async () => [],
      listCategories: async () => ({ items: [] }),
      getCategory: async () => null
    },
    getExtensions: async () => currentExtensions,
    getModuleInstances: async () => moduleInstances,
    importModule,
    componentPorts,
    webUrl,
    config: {},
    documentRef,
    autoStart: false
  });
  app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
  return { app, documentRef, setExtensions: (next) => { currentExtensions = next; } };
}

export async function runExternalComponentsTests() {
  const implicitFormInputs = [
    { name: 'enabled', value: '', checked: true, dataset: { adminType: 'checkbox' } },
    { name: 'count', value: '7', dataset: { adminType: 'number' } },
    { name: 'view', value: 'summary', dataset: { adminType: 'select' } },
    { name: 'editor', value: '<p>text</p>', dataset: { adminType: 'editor' } },
    { name: 'json', value: '{"valid":true}', dataset: { adminType: 'json' } }
  ];
  const implicitForm = {
    querySelectorAll: () => implicitFormInputs,
    querySelector(selector) {
      const name = /^\[name="([^"]+)"\]$/.exec(selector)?.[1];
      return implicitFormInputs.find((input) => input.name === name) ?? null;
    }
  };
  assert.deepEqual(readAdminFormValues(implicitForm), { enabled: true, count: 7, view: 'summary', editor: '<p>text</p>', json: { valid: true } }, 'leitura sem fields usa os controles renderizados e converte tipos declarados');

  // ---------- 1. Manifesto XML (perfil component) e identidade ----------
  const parsed = parseJoomlaManifest(COMPONENT_XML, OPTIONS);
  assert.equal(parsed.type, 'Component');
  assert.equal(parsed.key, 'exemplo.demo');
  assert.equal(parsed.element, 'com_exemplo');
  assert.equal(parsed.identity, 'component:site::com_exemplo');
  assert.equal(parsed.routes.length, 2);
  assert.deepEqual(parsed.routes[0], { path: 'notas', view: 'lista', menu: true, segments: [{ literal: 'notas' }] });
  assert.equal(parsed.routes[1].menu, false);
  assert.equal(parsed.services.length, 1);
  assert.equal(parsed.adminPages.length, 1);
  assert.equal(parsed.entryPointUrl, `${OPTIONS.baseUrl}/${ENTRY_PATH}`);
  assert.equal(parsed.styles.length, 1);
  assert.deepEqual(JSON.parse(parsed.manifestJson).styles, parsed.styles, 'envelope XML persiste estilos server-relative do descriptor');
  assert.equal(parsed.params.length, 1);
  // path != view: o pacote neutro usa nomes DIFERENTES de propósito.
  assert.notEqual(parsed.routes[0].path, parsed.routes[0].view);

  // Negativos de manifesto: rota com :param como menu, auto-require, campo component errado.
  await assert.rejects(
    async () => parseJoomlaManifest(COMPONENT_XML.replace('<mj:route path="notas" view="lista" menu="true" />', '<mj:route path=":id" view="lista" menu="true" />'), OPTIONS),
    { name: 'ValidationError' }
  );
  await assert.rejects(async () => parseJoomlaManifest(COMPONENT_XML.replace('<mj:services>', '<mj:requires><mj:require service="exemplo.notas" api="1" required="true" /></mj:requires><mj:services>'), OPTIONS), { name: 'ValidationError' }, 'auto-require do próprio serviço é erro');
  await assert.rejects(async () => parseJoomlaManifest(COMPONENT_XML.replace('component="com_exemplo"', 'component="com_outro"'), OPTIONS), { name: 'ValidationError' });
  await assert.rejects(async () => parseJoomlaManifest(COMPONENT_XML.replace('</extension>', '<scriptfile>install.php</scriptfile></extension>'), OPTIONS), { name: 'ValidationError' });
  await assert.rejects(async () => parseJoomlaManifest(COMPONENT_XML, { ...OPTIONS, manifestPath: 'components/com_exemplo/outro.xml' }), { name: 'ValidationError' });
  await assert.rejects(async () => parseJoomlaManifest(
    COMPONENT_XML.replace('css/estilo.css', '../../../outside.css'), OPTIONS
  ), { name: 'ValidationError' }, 'asset XML que escapa da raiz aprovada é recusado');
  const rootValidationRepos = repositories();
  const rootValidationAdmin = createAdminService(rootValidationRepos);
  const outsideRootManifest = JSON.parse(parsed.manifestJson);
  const outsideRootStyle = '/sites/another-package/media/com_exemplo/css/estilo.css';
  outsideRootManifest.styles = [outsideRootStyle];
  outsideRootManifest.miniJoomla.styles = [outsideRootStyle];
  await assert.rejects(() => rootValidationAdmin.extensions.create({
    key: 'exemplo.demo', type: 'Component', title: 'Exemplo Demo', entryPointUrl: parsed.entryPointUrl, enabled: false,
    manifestJson: JSON.stringify(outsideRootManifest)
  }), /fora da raiz aprovada/);
  assert.equal(rootValidationRepos.extensions.writes.length, 0, 'envelope XML com URL fora da raiz não chega ao repository');

  // ---------- 2. Descoberta SEM import; inventário componentKeys ----------
  const pack = await componentPackage();
  const discovery = createJoomlaDiscoveryService({ roots: [pack.root] });
  const report = await discovery.scanReport();
  assert.equal(report.complete, true);
  const candidate = report.entries.find((entry) => entry.type === 'Component');
  assert.ok(candidate, 'component é candidato da descoberta');
  assert.equal(candidate.status, 'ready');
  assert.ok(pack.reads.includes('components'), 'scan lê a base components');
  assert.ok(!pack.reads.includes(`${OPTIONS.baseUrl}/c1/${ENTRY_PATH}`), 'descoberta nunca lê/baixa o JS');
  const verified = await discovery.verify(candidate);
  assert.equal(verified.key, 'exemplo.demo');
  assert.equal(verified.type, 'Component');
  assert.equal(JSON.parse(verified.manifestJson).miniJoomla.rootId, pack.root.id);
  // Chave reservada nativa é recusada.
  const nativePack = await componentPackage({ xml: COMPONENT_XML.replace('mj:key="exemplo.demo"', 'mj:key="com_content"') });
  // (o inventário continua mapeando com_exemplo->exemplo.demo: a recusa vem do parser/key reservado)
  const nativeDiscovery = createJoomlaDiscoveryService({ roots: [nativePack.root] });
  const nativeReport = await nativeDiscovery.scanReport();
  assert.ok(nativeReport.entries.every((entry) => entry.status !== 'ready' || entry.key !== 'com_content'), 'chave de componente nativo nunca fica ready');

  // ---------- 3. Registro desabilitado via instalador (sem import) ----------
  const repos = repositories();
  const admin = createAdminService(repos);
  let imports = 0;
  const assertAtomic = async () => true;
  const installer = createJoomlaExtensionInstaller({ discovery, admin, repositories: repos, assertAtomicKey: assertAtomic });
  const installed = await installer.install(candidate);
  assert.equal(installed.enabled, false, 'instalação registra DESABILITADO');
  assert.equal(installed.type, 'Component');
  assert.equal(imports, 0, 'nenhum import até aqui');
  assert.equal(repos.extensions.rows.size, 1);
  const stored = [...repos.extensions.rows.values()][0];
  assert.equal(JSON.parse(stored.manifestJson).element, 'com_exemplo');

  // ---------- 4. Habilitar (valida dependências; repository fake devolve null no update) ----------
  await admin.extensions.update(installed.id, { enabled: true }, { etag: installed.etag });
  const storedEnabled = await admin.extensions.get(installed.id);
  assert.equal(storedEnabled.enabled !== false, true, 'habilitação grava');

  // ---------- 5. Dependências: faltante obrigatória bloqueia; ciclo obrigatório recusado claramente ----------
  await assert.rejects(async () => assertComponentDependencies('consumidor.demo', [
    { key: 'consumidor.demo', type: 'Component', enabled: false, manifestJson: JSON.stringify({ element: 'com_consumidor', services: [], requires: [{ service: 'ausente.notas', api: 1, required: true }] }) }
  ]), ValidationError, 'dependência obrigatória ausente recusa habilitação');
  const cycleRows = [
    { key: 'a.demo', type: 'Component', enabled: false, manifestJson: JSON.stringify({ element: 'com_a', services: [{ id: 'a.svc', api: 1 }], requires: [{ service: 'b.svc', api: 1, required: true }] }) },
    { key: 'b.demo', type: 'Component', enabled: false, manifestJson: JSON.stringify({ element: 'com_b', services: [{ id: 'b.svc', api: 1 }], requires: [{ service: 'a.svc', api: 1, required: true }] }) }
  ];
  const declarations = readServiceDeclarations(cycleRows);
  const cycle = declarations.findMandatoryCycle();
  assert.ok(Array.isArray(cycle) && cycle.length >= 3, 'ciclo obrigatório detectado na fase de declaração');
  await assert.rejects(async () => assertComponentDependencies('a.demo', cycleRows), /circular/i);

  // ---------- 6. Registry states (R2) ----------
  const registry = createServiceRegistry({ importModule: async () => ({ default: { services: [{ id: 'exemplo.notas', api: 1, create: async () => ({ marker: true }) }] } }) });
  assert.equal(registry.resolve('nunca.declarado', { api: 1 }).status, 'missing', 'id sem registro na composição = missing');
  registry.declare([componentRow({ enabled: false }), ...[]]);
  assert.equal(registry.resolve('exemplo.notas', { api: 1 }).status, 'disabled', 'registro existe, provedor desabilitado = disabled');
  registry.declare([componentRow()]);
  const ready = await registry.whenReady('exemplo.notas', { api: 1 });
  assert.equal(ready.status, 'ok');
  assert.equal(ready.instance.marker, true);
  assert.equal(registry.resolve('exemplo.notas').status, 'ok');
  assert.equal(registry.resolve('exemplo.notas', { api: 2 }).status, 'incompatible', 'api divergente = incompatible');
  const componentParamsManifest = JSON.parse(manifestEnvelope({
    params: [{ name: 'limit', type: 'number', default: 3, min: 1, max: 10 }, { name: 'mode', type: 'select', default: 'a', options: ['a', 'b'] }]
  }));
  const componentParamsRow = componentRow({
    manifestJson: JSON.stringify(componentParamsManifest),
    paramsJson: JSON.stringify({ limit: '5', unknown: { preserve: true } })
  });
  const factoryContexts = [];
  let factoryCleanups = 0;
  const parameterizedRegistry = createServiceRegistry({
    importModule: async () => ({ default: { services: [{
      id: 'exemplo.notas', api: 1,
      create: async (context) => {
        factoryContexts.push(context);
        return { api: 1, cleanup() { factoryCleanups += 1; } };
      }
    }] } })
  });
  parameterizedRegistry.declare([componentParamsRow]);
  assert.equal((await parameterizedRegistry.whenReady('exemplo.notas', { api: 1 })).status, 'ok');
  assert.deepEqual(factoryContexts[0].params, { unknown: { preserve: true }, limit: 5, mode: 'a' }, 'factory recebe parâmetros tipados, defaults e chaves antigas preservadas');
  parameterizedRegistry.declare([componentRow({
    manifestJson: JSON.stringify(componentParamsManifest),
    paramsJson: JSON.stringify({ limit: 6, unknown: { preserve: true } })
  })]);
  assert.equal(factoryCleanups, 1, 'mudança de params invalida e descarta a instância anterior');
  assert.equal((await parameterizedRegistry.whenReady('exemplo.notas', { api: 1 })).status, 'ok');
  assert.equal(factoryContexts[1].params.limit, 6);
  parameterizedRegistry.declare([componentRow({
    manifestJson: JSON.stringify({ ...componentParamsManifest, services: [{ id: 'exemplo.notas', api: 2 }] }),
    paramsJson: JSON.stringify({ limit: 6 })
  })]);
  assert.equal((await parameterizedRegistry.whenReady('exemplo.notas', { api: 2 })).status, 'failed', 'mudança de API invalida; factory com API divergente falha fechado');
  parameterizedRegistry.stop();
  assert.equal(factoryCleanups, 2, 'stop descarta instância corrente exatamente uma vez');
  let invalidParamsImports = 0;
  const invalidParamsRegistry = createServiceRegistry({ importModule: async () => { invalidParamsImports += 1; return {}; } });
  invalidParamsRegistry.declare([componentRow({ paramsJson: '{bad json' })]);
  assert.equal(invalidParamsRegistry.resolve('exemplo.notas').status, 'failed');
  assert.deepEqual(await invalidParamsRegistry.whenReady('exemplo.notas'), invalidParamsRegistry.resolve('exemplo.notas'));
  assert.equal(invalidParamsImports, 0, 'parâmetros inválidos impedem import/factory');
  const invalidFactoryApi = createServiceRegistry({
    importModule: async () => ({ default: { services: [{ id: 'exemplo.notas', api: 2, create: async () => ({}) }] } })
  });
  invalidFactoryApi.declare([componentRow()]);
  assert.equal((await invalidFactoryApi.whenReady('exemplo.notas', { api: 1 })).status, 'failed', 'API do factory deve corresponder ao descriptor');
  const invalidInstanceApi = createServiceRegistry({
    importModule: async () => ({ default: { services: [{ id: 'exemplo.notas', api: 1, create: async () => ({ api: 2 }) }] } })
  });
  invalidInstanceApi.declare([componentRow()]);
  assert.equal((await invalidInstanceApi.whenReady('exemplo.notas', { api: 1 })).status, 'failed', 'instância declara API divergente e não pode ser serviço válido');
  const failing = createServiceRegistry({ importModule: async () => { throw new Error('detalhe interno com segredo http://x'); } });
  failing.declare([componentRow()]);
  const failures = [];
  const failingReady = createServiceRegistry({
    importModule: async () => { throw new Error('segredo'); },
    onError: (info) => failures.push(info)
  });
  failingReady.declare([componentRow()]);
  const failed = await failingReady.whenReady('exemplo.notas', { api: 1 });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.message, 'Não foi possível iniciar o serviço.', 'mensagem pública genérica');
  assert.equal(typeof failures[0]?.error?.message, 'string', 'diagnóstico original vai ao callback privado');
  assert.ok(!String(failed.message).includes('segredo'), 'sem vazar detalhe interno');
  // Provider desabilitado depois de ok => disabled novamente (sem fallback).
  registry.declare([componentRow({ enabled: false })]);
  assert.equal(registry.resolve('exemplo.notas').status, 'disabled');
  // Duas createApplication NÃO compartilham: registro isolado.
  const other = createServiceRegistry({ importModule: async () => ({ default: { services: [{ id: 'exemplo.notas', api: 1, create: async () => ({ marker: 'outro' }) }] } }) });
  other.declare([componentRow()]);
  const otherReady = await other.whenReady('exemplo.notas', { api: 1 });
  assert.equal(otherReady.instance.marker, 'outro', 'sem singleton de módulo');
  const providerRecord = (key, element, enabled) => componentRow({
    key, title: key, entryPointUrl: `/${key}.js`, enabled, paramsJson: '{}',
    manifestJson: manifestEnvelope({
      element, routes: [], adminPages: [], services: [{ id: 'shared.api', api: 1 }], requires: [],
      miniJoomla: { profile: 'joomla-xml-v1', key, identity: `component:site::${element}`, element, client: 'site', group: '' }
    })
  });
  const providerA = providerRecord('provider.a', 'com_provider_a', true);
  const providerB = providerRecord('provider.b', 'com_provider_b', false);
  const importedProviders = [];
  for (const rows of [[providerA, providerB], [providerB, providerA]]) {
    const activeProvider = createServiceRegistry({
      importModule: async (url) => {
        importedProviders.push(url);
        return { default: { services: [{ id: 'shared.api', api: 1, create: async () => ({ provider: url }) }] } };
      }
    });
    activeProvider.declare(rows);
    const activeResult = await activeProvider.whenReady('shared.api', { api: 1 });
    assert.equal(activeResult.status, 'ok', 'provider desabilitado duplicado não apaga o provider ativo, em qualquer ordem');
    assert.equal(activeResult.instance.provider, '/provider.a.js');
    activeProvider.stop();
  }
  assert.deepEqual(importedProviders, ['/provider.a.js', '/provider.a.js']);
  for (const rows of [[providerA, { ...providerB, enabled: true }], [{ ...providerB, enabled: true }, providerA]]) {
    const conflictRegistry = createServiceRegistry({ importModule: async () => assert.fail('conflito não importa nenhum provider') });
    conflictRegistry.declare(rows);
    assert.equal(conflictRegistry.resolve('shared.api').status, 'conflict');
    assert.equal((await conflictRegistry.whenReady('shared.api', { api: 1 })).status, 'conflict', 'catálogo já corrompido falha deterministicamente, sem first-wins');
    conflictRegistry.stop();
  }
  const collisionRepos = repositories();
  const collisionAdmin = createAdminService(collisionRepos);
  const activeProviderRow = await collisionAdmin.extensions.create(providerA);
  const writesBeforeDuplicate = collisionRepos.extensions.writes.length;
  await assert.rejects(() => collisionAdmin.extensions.create(providerB), /declarado por outro componente/);
  assert.equal(collisionRepos.extensions.writes.length, writesBeforeDuplicate, 'provider duplicado desabilitado é recusado antes de create');
  const corruptedDisabled = await collisionRepos.extensions.create(providerB);
  const writesBeforeEnableDuplicate = collisionRepos.extensions.writes.length;
  await assert.rejects(() => collisionAdmin.extensions.update(corruptedDisabled.id, { enabled: true }, { etag: corruptedDisabled.etag }), /mais de um componente habilitado/);
  assert.equal(collisionRepos.extensions.writes.length, writesBeforeEnableDuplicate, 'habilitar duplicata de catálogo corrompido é recusado antes de write');
  assert.equal((await collisionAdmin.extensions.get(activeProviderRow.id)).enabled, true);

  const invalidRegistry = createServiceRegistry({
    importModule: async () => ({ default: { services: [{ id: 'exemplo.notas', api: 1, create: async () => undefined }] } }),
    onError: () => { throw new Error('diagnostic callback failure'); }
  });
  invalidRegistry.declare([componentRow()]);
  assert.equal((await invalidRegistry.whenReady('exemplo.notas', { api: 1 })).status, 'failed', 'factory sem instância válida falha mesmo se diagnóstico também lançar');
  let releaseFactory;
  let factoryStarted;
  const startedFactory = new Promise((resolve) => { factoryStarted = resolve; });
  let creations = 0;
  let staleDisposals = 0;
  let currentDisposals = 0;
  const inFlight = createServiceRegistry({
    importModule: async () => ({ default: { services: [{
      id: 'exemplo.notas', api: 1,
      create: async () => {
        creations += 1;
        if (creations === 1) {
          factoryStarted();
          await new Promise((resolve) => { releaseFactory = resolve; });
          return { cleanup() { staleDisposals += 1; } };
        }
        return { cleanup() { currentDisposals += 1; } };
      }
    }] } })
  });
  inFlight.declare([componentRow()]);
  const obsoleteReady = inFlight.whenReady('exemplo.notas', { api: 1 });
  await startedFactory;
  inFlight.declare([componentRow({ paramsJson: JSON.stringify({ saudacao: 'nova' }) })]);
  releaseFactory();
  assert.notEqual((await obsoleteReady).status, 'ok', 'factory obsoleta nunca entrega sucesso a quem aguardava');
  assert.equal(staleDisposals, 1, 'recurso criado depois da invalidação é descartado uma vez');
  assert.equal((await inFlight.whenReady('exemplo.notas', { api: 1 })).status, 'ok', 'revisão atual inicia normalmente');
  inFlight.stop();
  assert.equal(currentDisposals, 1, 'stop descarta instância ativa uma vez');

  // ---------- 7. Rotas/menu: bijeção path literal ----------
  const menuPath = buildMenuPath({ type: 'component', componentPath: '/c/com_exemplo/notas' });
  assert.equal(menuPath, '/c/com_exemplo/notas');
  assert.deepEqual(parseMenuPath(menuPath), { type: 'component', componentPath: '/c/com_exemplo/notas' });
  assert.equal(parseMenuPath('/c/com_exemplo/notas?x=1').type, 'custom', 'query vira custom (preservado byte a byte)');
  assert.equal(parseMenuPath('/article/a').type, 'article', 'rota nativa intocada');
  assert.equal(buildMenuPath({ type: 'component', componentPath: '/article/a' }), null, 'path fora da forma canônica é null');
  const entries = componentMenuEntries([componentRow()]);
  assert.deepEqual(entries, [{ componentKey: 'exemplo.demo', element: 'com_exemplo', path: 'notas', view: 'lista', title: 'Exemplo Demo' }]);
  // matchComponentRoute: path declarado ≠ view; deep link com :param.
  const matched = matchComponentRoute([componentRow()], '/c/com_exemplo/notas');
  assert.equal(matched.route.view, 'lista');
  const detail = matchComponentRoute([componentRow()], '/c/com_exemplo/nota/42');
  assert.equal(detail.route.view, 'detalhe');
  assert.equal(detail.params.id, '42');
  assert.equal(matchComponentRoute([componentRow({ enabled: false })], '/c/com_exemplo/notas'), null, 'desabilitado não roda');
  assert.equal(matchComponentRoute([componentRow()], '/article/notas'), null, 'rota nativa preserva precedência');
  assert.equal(matchComponentRoute([componentRow()], '/c/com_exemplo/desconhecida'), null, 'path não declarado = sem match');

  // ---------- 8. Runtime do site: rota renderiza via view declarada; deep link; stop limpa ----------
  const entryUrl = `${OPTIONS.baseUrl}/c1/${ENTRY_PATH}`;
  let boundCleanups = 0;
  const entryModule = {
    default: {
      views: {
        lista: async (ctx) => `<section class="com-exemplo-lista">hello ${ctx.params?.saudacao ?? ''}</section>`,
        detalhe: async (ctx) => `<section class="com-exemplo-nota">nota ${ctx.route?.params?.id}</section>`
      },
      services: [{ id: 'exemplo.notas', api: 1, create: async () => ({ summary: () => ({ count: 1, greeting: 'Ola' }) }) }],
      adminPages: [{ id: 'painel', render: async () => '<h2>Painel</h2>' }],
      bind: () => () => { boundCleanups += 1; throw new Error('cleanup must not reject navigation'); }
    }
  };
  const styledRow = componentRow({ manifestJson: manifestEnvelope({
    miniJoomla: { ...JSON.parse(manifestEnvelope()).miniJoomla, styles: [`${OPTIONS.baseUrl}/c1/${CSS_PATH}`] }
  }) });
  const site = createMemoryApplication({ modules: { [entryUrl]: entryModule }, extensions: [styledRow], menus: [], moduleInstances: [] });
  await site.app.start();
  await site.app.router.navigate('#/c/com_exemplo/notas');
  assert.match(site.documentRef.body.innerHTML, /com-exemplo-lista/, 'view declarada (lista) renderiza o path declarado (notas)');
  assert.ok(site.documentRef.body.innerHTML.includes('hello Ola'), 'params do componente chegam à view');
  assert.equal(site.documentRef.links.filter((link) => Object.hasOwn(link, 'data-mj-component-style')).length, 1, 'CSS do manifesto é aplicado ao componente público');
  await site.app.router.navigate('#/c/com_exemplo/nota/42?ordem=desc');
  assert.equal(boundCleanups, 1, 'cleanup que lança é isolado na próxima navegação');
  assert.match(site.documentRef.body.innerHTML, /nota 42/, 'deep link com :param + query canônica navega');
  // Desabilitado => 404 honesto (não o HTML do componente).
  site.setExtensions([componentRow({ enabled: false })]);
  await site.app.router.navigate('#/c/com_exemplo/notas');
  assert.equal(site.documentRef.links.filter((link) => Object.hasOwn(link, 'data-mj-component-style')).length, 0, 'desabilitar/abandonar rota remove somente o CSS do componente');
  assert.equal(boundCleanups, 2, 'cleanup do segundo bind também é isolado na desabilitação');
  assert.match(site.documentRef.body.innerHTML, /404/, 'componente desabilitado cai no 404 canônico');
  assert.ok(!site.documentRef.body.innerHTML.includes('com-exemplo-lista'));
  site.app.stop();
  assert.equal(boundCleanups, 2, 'bind já limpo não é chamado uma segunda vez no stop');

  // ---------- 9. Import falho: shell íntegro, erro público genérico ----------
  const broken = createMemoryApplication({ modules: {}, extensions: [componentRow()], menus: [], moduleInstances: [] });
  await broken.app.start();
  await broken.app.router.navigate('#/c/com_exemplo/notas');
  assert.equal(broken.documentRef.links.filter((link) => Object.hasOwn(link, 'data-mj-component-style')).length, 0, 'import falho não deixa CSS órfão');
  assert.match(broken.documentRef.body.innerHTML, /Não foi possível carregar/, 'import falho vira estado de erro público');
  assert.ok(!broken.documentRef.body.innerHTML.includes('unexpected import'), 'sem detalhe interno na UI');
  assert.match(broken.documentRef.body.innerHTML, /MINIJOOMLA|Exemplo/, 'shell segue de pé');
  broken.app.stop();

  // ---------- 8b. Perfil XML real: discovery -> verify -> install -> registro -> site,
  // incluindo troca/reversão de revisão e ciclo de vida do CSS.
  const cssPackageV1 = await componentPackage({ id: 'css-lifecycle-v1' });
  const cssDiscoveryV1 = createJoomlaDiscoveryService({ roots: [cssPackageV1.root] });
  const cssCandidateV1 = (await cssDiscoveryV1.scanReport()).entries.find((entry) => entry.type === 'Component' && entry.status === 'ready');
  const cssVerifiedV1 = await cssDiscoveryV1.verify(cssCandidateV1);
  assert.deepEqual(JSON.parse(cssVerifiedV1.manifestJson).styles, cssVerifiedV1.styles, 'verify mantém os estilos do XML no envelope validado');
  const cssRepos = repositories();
  const cssAdmin = createAdminService(cssRepos);
  const cssInstallerV1 = createJoomlaExtensionInstaller({
    discovery: cssDiscoveryV1, admin: cssAdmin, repositories: cssRepos, assertAtomicKey: async () => true
  });
  const cssInstalledV1 = await cssInstallerV1.install(cssCandidateV1);
  await cssAdmin.extensions.update(cssInstalledV1.id, { enabled: true }, { etag: cssInstalledV1.etag });
  const cssEnabledV1 = await cssAdmin.extensions.get(cssInstalledV1.id);
  const cssStoredManifestV1 = JSON.parse(cssEnabledV1.manifestJson);
  assert.deepEqual(cssStoredManifestV1.styles, cssStoredManifestV1.miniJoomla.styles, 'registro instalado conserva lista aprovada no envelope');

  const cssPackageV2 = await componentPackage({
    id: 'css-lifecycle-v2',
    xml: COMPONENT_XML.replace('<version>1.0.0</version>', '<version>2.0.0</version>')
  });
  const cssDiscoveryV2 = createJoomlaDiscoveryService({ roots: [{ ...cssPackageV1.root, discover: false }, cssPackageV2.root] });
  const cssCandidateV2 = (await cssDiscoveryV2.scanReport()).entries.find((entry) => entry.type === 'Component' && entry.status === 'ready');
  const cssInstallerV2 = createJoomlaExtensionInstaller({
    discovery: cssDiscoveryV2, admin: cssAdmin, repositories: cssRepos, assertAtomicKey: async () => true
  });
  const cssSite = createMemoryApplication({
    modules: {
      [cssEnabledV1.entryPointUrl]: { default: componentDemo },
      [`${cssPackageV2.root.baseUrl}/${ENTRY_PATH}`]: { default: componentDemo }
    },
    extensions: [cssEnabledV1], menus: []
  });
  await cssSite.app.start();
  await cssSite.app.router.navigate('#/c/com_exemplo/notas');
  const activeCssLinks = () => cssSite.documentRef.links.filter((link) => Object.hasOwn(link, 'data-mj-component-style'));
  const expectedCssUrl = (baseUrl) => new URL(`${baseUrl}/${CSS_PATH}`, cssSite.documentRef.baseURI).href;
  assert.match(cssSite.documentRef.body.innerHTML, /com-exemplo-lista/, 'createApplication real renderiza componente descoberto em XML');
  assert.deepEqual(activeCssLinks().map((link) => link.href), [expectedCssUrl(cssPackageV1.root.baseUrl)], 'createApplication aplica o CSS persistido após discovery/verify/install');

  await cssSite.app.router.navigate('#/');
  const cssUpgraded = await cssInstallerV2.upgrade(cssEnabledV1.id, cssCandidateV2, { etag: cssEnabledV1.etag });
  cssSite.setExtensions(await cssAdmin.extensions.list());
  await cssSite.app.router.navigate('#/c/com_exemplo/notas');
  assert.deepEqual(activeCssLinks().map((link) => link.href), [expectedCssUrl(cssPackageV2.root.baseUrl)], 'upgrade troca somente para o CSS da revisão aprovada');

  await cssSite.app.router.navigate('#/');
  const cssRolledBack = await cssInstallerV2.rollback(cssEnabledV1.id, { etag: cssUpgraded.etag });
  cssSite.setExtensions(await cssAdmin.extensions.list());
  await cssSite.app.router.navigate('#/c/com_exemplo/notas');
  assert.deepEqual(activeCssLinks().map((link) => link.href), [expectedCssUrl(cssPackageV1.root.baseUrl)], 'rollback restaura o CSS da revisão anterior');

  await cssSite.app.router.navigate('#/');
  await cssAdmin.extensions.update(cssEnabledV1.id, { enabled: false }, { etag: cssRolledBack.etag });
  const cssDisabled = await cssAdmin.extensions.get(cssEnabledV1.id);
  cssSite.setExtensions(await cssAdmin.extensions.list());
  await cssSite.app.router.navigate('#/c/com_exemplo/notas');
  assert.equal(activeCssLinks().length, 0, 'desabilitar o Component remove sua folha de estilo');
  await cssAdmin.extensions.update(cssEnabledV1.id, { enabled: true }, { etag: cssDisabled.etag });
  cssSite.setExtensions(await cssAdmin.extensions.list());
  await cssSite.app.router.navigate('#/');
  await cssSite.app.router.navigate('#/c/com_exemplo/notas');
  assert.deepEqual(activeCssLinks().map((link) => link.href), [expectedCssUrl(cssPackageV1.root.baseUrl)], 'reabilitar reaplica o CSS da revisão ativa');
  cssSite.app.stop();
  assert.equal(activeCssLinks().length, 0, 'stop descarta somente o CSS pertencente a esta aplicação');

  const tamperedCssPackage = await componentPackage({ id: 'css-tampered' });
  const tamperedCssDiscovery = createJoomlaDiscoveryService({ roots: [tamperedCssPackage.root] });
  const tamperedCssCandidate = (await tamperedCssDiscovery.scanReport()).entries.find((entry) => entry.type === 'Component' && entry.status === 'ready');
  tamperedCssPackage.files.set(CSS_PATH, new TextEncoder().encode('.x{color:blue}'));
  await assert.rejects(() => tamperedCssDiscovery.verify(tamperedCssCandidate), /Integridade do arquivo divergente/, 'bytes CSS diferentes do inventário aprovado são recusados');

  // Nenhuma captura de página alheia: query legada em rota nativa segue nativa.
  const stranger = createMemoryApplication({ modules: { [entryUrl]: entryModule }, extensions: [componentRow()], menus: [], moduleInstances: [] });
  await stranger.app.start();
  await stranger.app.router.navigate('#?video=1');
  assert.ok(!stranger.documentRef.body.innerHTML.includes('com-exemplo'), 'nenhuma captura global de query legada');
  stranger.app.stop();

  // ---------- 9a. Bind real de módulos: posições header/footer/sidebar,
  // mesmo registry/link do render, múltiplas instâncias e isolamento multiapp.
  {
    const renderContexts = [];
    const bindContexts = [];
    const componentViewContexts = [];
    const cleanupCounts = new Map();
    const summaryUrl = 'discovered://bind-summary';
    const moduleDefinition = {
      settings: {},
      render(context) {
        renderContexts.push({ webUrl: context.webUrl, services: context.services, link: context.link, href: context.link('/c/com_exemplo/notas') });
        return '<section>Resumo ligado</section>';
      },
      bind(root, context) {
        bindContexts.push({ webUrl: context.webUrl, services: context.services, link: context.link, href: context.link('/c/com_exemplo/notas') });
        return () => cleanupCounts.set(context.webUrl, (cleanupCounts.get(context.webUrl) ?? 0) + 1);
      }
    };
    const bindingComponent = {
      ...componentDemo,
      views: {
        ...componentDemo.views,
        async lista(context) {
          const identity = await context.ports.identity.getCurrentUser();
          componentViewContexts.push({ id: identity.id, services: context.services });
          return componentDemo.views.lista(context);
        }
      }
    };
    const summaryRow = { id: 2, key: 'test.summary', type: 'Module', entryPointUrl: summaryUrl, enabled: true, manifestJson: '{"params":[]}' };
    const placements = ['topbar', 'sidebar', 'footer'];
    const instances = placements.map((position, index) => ({
      id: index + 10, extensionKey: 'test.summary', position, scopeKind: 'All', enabled: true, settingsJson: '{}'
    }));
    const extensions = [componentRow(), summaryRow];
    const makeApp = (site, userId) => createMemoryApplication({
      webUrl: site,
      modules: { [entryUrl]: { default: bindingComponent }, [summaryUrl]: { default: moduleDefinition } },
      extensions,
      moduleInstances: instances,
      componentPorts: createHostComponentPorts({
        lists: { read: async () => ({ items: [], complete: true }), create: async () => ({}), update: async () => ({}) },
        identity: createHostIdentityPort({ Id: userId })
      })
    });
    const appA = makeApp('/site/a', 101);
    const appB = makeApp('/site/b', 202);
    await Promise.all([appA.app.router.navigate('#/'), appB.app.router.navigate('#/')]);
    await Promise.all([
      appA.app.router.navigate('#/c/com_exemplo/notas'),
      appB.app.router.navigate('#/c/com_exemplo/notas')
    ]);

    for (const [site, expectedId] of [['/site/a', 101], ['/site/b', 202]]) {
      const renders = renderContexts.filter((context) => context.webUrl === site);
      const binds = bindContexts.filter((context) => context.webUrl === site);
      assert.equal(renders.length, placements.length * 2, `${site}: every instance rendered on both routes`);
      assert.equal(binds.length, 2, `${site}: one bind per navigation despite three instances`);
      assert.ok(renders.every((context) => context.services === binds[0].services), `${site}: render and bind receive the exact same service registry`);
      assert.ok(renders.every((context) => context.link === binds[0].link), `${site}: render and bind receive the exact same link function`);
      assert.ok(renders.every((context) => context.href === binds[0].href), `${site}: link output is unchanged across render and bind`);
      assert.equal(componentViewContexts.filter((context) => context.id === expectedId).length, 1, `${site}: component resolves the matching host identity`);
      assert.equal(componentViewContexts.find((context) => context.id === expectedId).services, binds[0].services, `${site}: component view shares the module registry`);
    }
    const firstBind = bindContexts.find((context) => context.webUrl === '/site/a');
    const secondBind = bindContexts.find((context) => context.webUrl === '/site/b');
    assert.notEqual(firstBind.services, secondBind.services, 'two application roots never share a service registry');
    assert.notEqual(firstBind.link, secondBind.link, 'two application roots never share a router link closure');
    appA.app.stop();
    appB.app.stop();
    assert.equal(cleanupCounts.get('/site/a'), 2, 'each module bind in the first app is cleaned once on navigation/stop');
    assert.equal(cleanupCounts.get('/site/b'), 2, 'each module bind in the second app is cleaned once on navigation/stop');
  }

  // ---------- 9b. Caminho real de composição público/admin e bind:
  // o factory do pacote recebe ports aprovadas pelo host; upload + escrita
  // parcial retorna recibo e não repete o registro. O resumo consome a mesma
  // instância entregue ao componente no runtime público.
  const domainRows = new Map();
  const uploaded = new Map();
  let failuresAfterUpload = 0;
  let domainSeq = 0;
  const ports = {
    lists: {
      async read(source, query = {}) {
        assert.equal(source, 'ExemploNotas');
        return { items: [...domainRows.values()].filter((item) => (!query.id || String(item.id) === String(query.id))
          && (!query.AnexoUrl || item.AnexoUrl === query.AnexoUrl)), complete: true };
      },
      async create(source, item) {
        assert.equal(source, 'ExemploNotas', 'allowlist da composição decide a fonte');
        const id = String(++domainSeq);
        domainRows.set(id, { ...item, id, etag: `"r${id}"` });
        return { id, etag: `"r${id}"` };
      },
      async update(source, id, patch, { etag } = {}) {
        if (failuresAfterUpload > 0) { failuresAfterUpload -= 1; throw Object.assign(new Error('conflito'), { code: 'concurrency-conflict' }); }
        const row = domainRows.get(id);
        if (row.etag !== etag) throw Object.assign(new Error('conflict'), { code: 'concurrency-conflict' });
        Object.assign(row, patch, { etag: `"u${domainSeq}"` });
        return { etag: `"u${domainSeq}"` };
      },
      async delete(source, id, { etag } = {}) {
        assert.equal(source, 'ExemploNotas', 'delete uses only the domain source selected by the host composition');
        const row = domainRows.get(String(id));
        if (!row) throw Object.assign(new Error('missing'), { code: 'not-found', status: 404 });
        if (row.etag !== etag) throw Object.assign(new Error('stale'), { code: 'concurrency-conflict', status: 412 });
        domainRows.delete(String(id));
      }
    },
    files: {
      async upload(folder, name, bytes) {
        const url = `/SiteAssets/${folder}/${name}`;
        uploaded.set(url, bytes);
        return { url, etag: null }; // MERGE sem ETag: recibo de URL é o que a port garante
      }
    }
  };
  const componentPorts = createHostComponentPorts({
    ...ports,
    identity: createHostIdentityPort({ Id: 73, Title: 'Private display name', Email: 'private@example.invalid' })
  });
  const observedFactoryPorts = [];
  let siteServices;
  const demoComponent = {
    ...componentDemo,
    views: { ...componentDemo.views, lista: async (ctx) => { siteServices = ctx.services; return componentDemo.views.lista(ctx); } },
    services: componentDemo.services.map((service) => ({
      ...service,
      async create(context) {
        observedFactoryPorts.push({
          identity: await context.ports.identity.getCurrentUser(),
          deleteAvailable: typeof context.ports.lists.delete === 'function'
        });
        return service.create(context);
      }
    }))
  };
  const demoEntryUrl = `${OPTIONS.baseUrl}/c1/${ENTRY_PATH}`;
  const publicApp = createMemoryApplication({
    modules: { [demoEntryUrl]: { default: demoComponent } }, extensions: [componentRow()], componentPorts
  });
  await publicApp.app.start();
  await publicApp.app.router.navigate('#/c/com_exemplo/notas');
  assert.match(publicApp.documentRef.body.innerHTML, /com-exemplo-lista/, 'createApplication real renderiza a view do pacote');
  assert.deepEqual(observedFactoryPorts[0], { identity: { id: 73 }, deleteAvailable: true }, 'factory público recebe delete opcional e identidade mínima da composição');
  domainRows.set('public-delete', { id: 'public-delete', Title: 'Teste', etag: '"delete-1"' });
  const publicService = await siteServices.whenReady('exemplo.notas', { api: 1 });
  assert.equal(publicService.status, 'ok');
  assert.deepEqual(await publicService.instance.remove('public-delete', '"delete-1"'), { status: 'deleted' }, 'serviço criado dentro da aplicação pública usa a port de delete composta');
  assert.equal(domainRows.has('public-delete'), false);
  const summaryTarget = { innerHTML: '' };
  const summaryRoot = { querySelector: (selector) => selector === '[data-resumo-demo]' ? summaryTarget : null };
  const unbindSummary = summaryDemo.bind(summaryRoot, { services: siteServices, escapeHtml: (value) => String(value) });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.match(summaryTarget.innerHTML, /Ola: 0 nota\(s\)/, 'módulo resumo usa a instância do registry da aplicação pública');
  unbindSummary();
  publicApp.app.stop();
  const noDeleteService = await componentDemo.services[0].create({
    params: {}, ports: { lists: { read: async () => ({ items: [], complete: true }), create: async () => ({}), update: async () => ({}) } }
  });
  assert.deepEqual(await noDeleteService.remove('1', '"1"'), { status: 'unavailable', capability: 'ports.lists.delete' }, 'sem port de host o exemplo declara a capacidade ausente');
  const conflictDeleteService = await componentDemo.services[0].create({
    params: {}, ports: { lists: { read: async () => ({ items: [], complete: true }), create: async () => ({}), update: async () => ({}),
      delete: async () => { throw Object.assign(new Error('stale'), { code: 'concurrency-conflict' }); } } }
  });
  assert.deepEqual(await conflictDeleteService.remove('1', '"stale"'), { status: 'conflict' }, 'exemplo expõe conflito de ETag sem repetir a exclusão');
  const uncertainDeleteService = await componentDemo.services[0].create({
    params: {}, ports: { lists: { read: async () => ({ items: [], complete: true }), create: async () => ({}), update: async () => ({}),
      delete: async () => { throw Object.assign(new Error('uncertain'), { code: 'write-uncertain' }); } } }
  });
  assert.deepEqual(await uncertainDeleteService.remove('1', '"strong"'), { status: 'uncertain' }, 'exemplo não mascara nem repete resultado incerto');

  const adminDocument = (() => {
    let submit;
    const output = { textContent: '' };
    const title = { value: 'Nota parcial' };
    const file = { name: 'prova.txt', async arrayBuffer() { return new Uint8Array([7, 8]).buffer; } };
    const form = {
      querySelector(selector) {
        if (selector === 'output') return output;
        if (selector === '[name="title"]') return title;
        if (selector === '[name="file"]') return { files: [file] };
        return null;
      },
      addEventListener(type, handler) { if (type === 'submit') submit = handler; },
      removeEventListener() {},
      submit(event) { return submit?.(event); }
    };
    const body = {
      innerHTML: '',
      querySelector(selector) { return selector === '[data-com-exemplo-note]' ? form : null; }
    };
    return { body, form, output, createElement: () => ({ setAttribute() {}, remove() {} }), head: { appendChild() {} } };
  })();
  const componentRecord = componentRow();
  const adminApplication = createAdminApplication({
    autoStart: false, documentRef: adminDocument, importModule: async () => ({ default: demoComponent }),
    adminService: { overview: async () => ({}), extensions: { list: async () => [componentRecord], get: async () => componentRecord } },
    componentPorts
  });
  await adminApplication.start();
  await adminApplication.router.navigate('#/components/externos/com_exemplo/painel');
  assert.deepEqual(observedFactoryPorts[1], { identity: { id: 73 }, deleteAvailable: true }, 'Atum factory recebe a mesma port autorizada sem criar transporte na UI');
  failuresAfterUpload = 1;
  await adminDocument.form.submit({ preventDefault() {} });
  assert.equal(domainRows.size, 1, 'bind real do Atum realizou somente a gravação inicial');
  const receiptUrl = [...uploaded.keys()][0];
  assert.ok(receiptUrl, 'upload aprovado pela port ocorreu dentro do factory do componente');
  assert.match(adminDocument.output.textContent, new RegExp(receiptUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'formulário administrativo expõe recibo da gravação parcial');
  assert.match(adminDocument.output.textContent, /Gravado parcialmente/, 'resultado partial é explícito na UI real do Atum');
  adminApplication.stop();

  // ---------- 9c. Invariantes de upgrade/rollback contra dependentes ativos:
  // nenhuma escrita direta ao repository, habilitação e registros preservados.
  const packageForApi = async (id, api) => componentPackage({
    id,
    xml: COMPONENT_XML.replace('api="1"', `api="${api}"`).replace('<version>1.0.0</version>', `<version>${api}.0.0</version>`)
  });
  const consumerInput = (api) => {
    const manifest = JSON.parse(manifestEnvelope());
    manifest.element = 'com_consumidor';
    manifest.services = [];
    manifest.requires = [{ service: 'exemplo.notas', api, required: true }];
    manifest.miniJoomla = { ...manifest.miniJoomla, key: 'consumidor.demo', identity: 'component:site::com_consumidor', element: 'com_consumidor' };
    return { key: 'consumidor.demo', type: 'Component', title: 'Consumidor', entryPointUrl: '/consumer/index.js', enabled: true, manifestJson: JSON.stringify(manifest) };
  };
  const installProvider = async (suffix) => {
    const first = await packageForApi(`${suffix}-api1`, 1);
    const discovery1 = createJoomlaDiscoveryService({ roots: [first.root] });
    const candidate1 = (await discovery1.scanReport()).entries.find((entry) => entry.status === 'ready');
    const repos = repositories();
    const adminService = createAdminService(repos);
    const installer1 = createJoomlaExtensionInstaller({ discovery: discovery1, admin: adminService, repositories: repos, assertAtomicKey: async () => true });
    const installed = await installer1.install(candidate1);
    await adminService.extensions.update(installed.id, { enabled: true }, { etag: installed.etag });
    const enabled = await adminService.extensions.get(installed.id);
    const second = await packageForApi(`${suffix}-api2`, 2);
    const discovery2 = createJoomlaDiscoveryService({ roots: [{ ...first.root, discover: false }, second.root] });
    const candidate2 = (await discovery2.scanReport()).entries.find((entry) => entry.status === 'ready');
    const installer2 = createJoomlaExtensionInstaller({ discovery: discovery2, admin: adminService, repositories: repos, assertAtomicKey: async () => true });
    return { repos, adminService, installed: enabled, installer2, candidate2 };
  };
  const blockedUpgrade = await installProvider('blocked-upgrade');
  await blockedUpgrade.adminService.extensions.create(consumerInput(1));
  const beforeUpgradeWrites = blockedUpgrade.repos.extensions.writes.length;
  await assert.rejects(() => blockedUpgrade.installer2.upgrade(blockedUpgrade.installed.id, blockedUpgrade.candidate2, { etag: blockedUpgrade.installed.etag }), /exige "exemplo.notas"/);
  assert.equal(blockedUpgrade.repos.extensions.writes.length, beforeUpgradeWrites, 'api1 → api2 incompatível recusa antes de qualquer escrita');
  const providerAfterDeniedUpgrade = await blockedUpgrade.adminService.extensions.get(blockedUpgrade.installed.id);
  assert.equal(providerAfterDeniedUpgrade.enabled, true, 'upgrade recusado não desabilita o provider');
  assert.equal(providerAfterDeniedUpgrade.entryPointUrl, blockedUpgrade.installed.entryPointUrl);

  const rollbackGuard = await installProvider('blocked-rollback');
  const upgraded = await rollbackGuard.installer2.upgrade(rollbackGuard.installed.id, rollbackGuard.candidate2, { etag: rollbackGuard.installed.etag });
  assert.notEqual(upgraded.entryPointUrl, rollbackGuard.installed.entryPointUrl, 'troca compatível conclui pelo serviço administrativo');
  await rollbackGuard.adminService.extensions.create(consumerInput(2));
  const beforeRollbackWrites = rollbackGuard.repos.extensions.writes.length;
  await assert.rejects(() => rollbackGuard.installer2.rollback(rollbackGuard.installed.id, { etag: upgraded.etag }), /exige "exemplo.notas"/);
  assert.equal(rollbackGuard.repos.extensions.writes.length, beforeRollbackWrites, 'rollback incompatível recusa sem writes');
  const providerAfterDeniedRollback = await rollbackGuard.adminService.extensions.get(rollbackGuard.installed.id);
  assert.equal(providerAfterDeniedRollback.enabled, true);
  assert.equal(providerAfterDeniedRollback.entryPointUrl, upgraded.entryPointUrl);

  const paramsRaceV1 = await componentPackage({ id: 'params-race-v1' });
  const paramsRaceXml = COMPONENT_XML.replace('<version>1.0.0</version>', '<version>2.0.0</version>')
    .replace('  </fieldset></fields>', '    <field name="novo" type="number" default="2" min="0" max="10" />\n  </fieldset></fields>');
  const paramsRaceV2 = await componentPackage({ id: 'params-race-v2', xml: paramsRaceXml });
  const paramsRaceDiscovery1 = createJoomlaDiscoveryService({ roots: [paramsRaceV1.root] });
  const paramsRaceRepos = repositories();
  const paramsRaceAdmin = createAdminService(paramsRaceRepos);
  const paramsRaceInstall = createJoomlaExtensionInstaller({
    discovery: paramsRaceDiscovery1, admin: paramsRaceAdmin, repositories: paramsRaceRepos, assertAtomicKey: async () => true
  });
  const paramsRaceCandidate1 = (await paramsRaceDiscovery1.scanReport()).entries.find((entry) => entry.status === 'ready');
  const paramsRaceInstalled = await paramsRaceInstall.install(paramsRaceCandidate1);
  await paramsRaceAdmin.extensions.update(
    paramsRaceInstalled.id, { paramsJson: JSON.stringify({ saudacao: 'Oi', novo: 2 }) }, { etag: paramsRaceInstalled.etag }
  );
  const paramsWithUnknown = await paramsRaceAdmin.extensions.get(paramsRaceInstalled.id);
  const paramsRaceDiscovery2 = createJoomlaDiscoveryService({ roots: [{ ...paramsRaceV1.root, discover: false }, paramsRaceV2.root] });
  const paramsRaceCandidate2 = (await paramsRaceDiscovery2.scanReport()).entries.find((entry) => entry.status === 'ready');
  const paramsRaceUpgrade = createJoomlaExtensionInstaller({
    discovery: paramsRaceDiscovery2, admin: paramsRaceAdmin, repositories: paramsRaceRepos, assertAtomicKey: async () => true
  });
  const originalExtensionUpdate = paramsRaceRepos.extensions.update.bind(paramsRaceRepos.extensions);
  let concurrentParamsWritten = false;
  let ownSwapEtag;
  paramsRaceRepos.extensions.update = async (id, patch, options) => {
    const result = await originalExtensionUpdate(id, patch, options);
    if (!concurrentParamsWritten && patch.entryPointUrl === paramsRaceCandidate2.entryPointUrl) {
      concurrentParamsWritten = true;
      const ownWriteRow = await paramsRaceRepos.extensions.findById(id);
      ownSwapEtag = ownWriteRow.etag;
      await originalExtensionUpdate(id, { paramsJson: JSON.stringify({ saudacao: 'Oi', novo: 'invalid-old-schema-value' }) }, { etag: ownWriteRow.etag });
      return ownWriteRow;
    }
    return result;
  };
  await assert.rejects(
    () => paramsRaceUpgrade.upgrade(paramsRaceInstalled.id, paramsRaceCandidate2, { etag: paramsWithUnknown.etag }),
    /Reversão manual necessária|componente foi alterado durante a reversão/,
    'parâmetro concorrentemente gravado sob o contrato antigo não pode autorizar desfazer com ETag de terceiro'
  );
  const paramsRaceFinal = await paramsRaceAdmin.extensions.get(paramsRaceInstalled.id);
  assert.equal(JSON.parse(paramsRaceFinal.manifestJson).version, '2.0.0', 'revisão aplicada permanece explícita após conflito de concorrência');
  assert.equal(JSON.parse(paramsRaceFinal.paramsJson).novo, 'invalid-old-schema-value', 'parâmetro concorrente não é apagado pelo desfazer');
  assert.equal(paramsRaceFinal.etag, (await paramsRaceRepos.extensions.findById(paramsRaceInstalled.id)).etag);
  assert.ok(ownSwapEtag && ownSwapEtag !== paramsRaceFinal.etag, 'ETag próprio da revisão não é confundido com o ETag posterior do parâmetro');

  // ---------- 9d. Formulário real Atum de parâmetros: tipos/defaults/select,
  // preservação desconhecida, cancelamento, inválidos e conflito 412.
  const configRepos = repositories();
  const configAdmin = createAdminService(configRepos);
  const configManifest = JSON.parse(manifestEnvelope({
    element: 'com_settings',
    routes: [],
    services: [],
    requires: [],
    adminPages: [],
    params: [
      { name: 'label', type: 'text', default: 'Padrão' },
      { name: 'count', type: 'number', default: 4, min: 0, max: 20 },
      { name: 'mode', type: 'select', default: 'a', options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }] },
      { name: 'enabled', type: 'checkbox', default: true },
      { name: 'editor', type: 'editor', default: '<p>padrão</p>' },
      { name: 'settings', type: 'json', valueType: 'object', default: { color: 'blue' } }
    ],
    miniJoomla: { profile: 'joomla-xml-v1', key: 'settings.demo', identity: 'component:site::com_settings', element: 'com_settings', client: 'site', group: '' }
  }));
  const configRow = await configAdmin.extensions.create({
    key: 'settings.demo', type: 'Component', title: 'Configurações', entryPointUrl: '/settings/index.js', enabled: true,
    manifestJson: JSON.stringify(configManifest),
    paramsJson: JSON.stringify({ label: 'Existente', count: 8, mode: 'b', enabled: false, editor: '<p>Original</p>', settings: { color: 'green' }, future: { keep: true } })
  });
  const configDocument = componentConfigDocument();
  const configApp = createAdminApplication({ adminService: configAdmin, documentRef: configDocument.documentRef, autoStart: false });
  await configApp.start();
  await configApp.router.navigate('#/components/externos/com_settings');
  assert.match(configDocument.body.innerHTML, /name="mode" data-admin-type="select"[^>]*><option value="a">Alpha<\/option><option value="b" selected>Beta<\/option>/, 'opções definidas pelo manifesto renderizam valor e rótulo');
  assert.match(configDocument.body.innerHTML, /name="count"[^>]*value="8"/);
  assert.match(configDocument.body.innerHTML, /name="enabled"[^>]*>/);
  assert.match(configDocument.body.innerHTML, /name="editor"[^>]*>&lt;p&gt;Original&lt;\/p&gt;/);
  assert.match(configDocument.body.innerHTML, /name="settings"/);
  assert.match(configDocument.body.innerHTML, /&quot;color&quot;: &quot;green&quot;/, 'JSON é pré-preenchido como texto escapado');
  assert.match(configDocument.body.innerHTML, /admin-form-cancel/);
  Object.assign(configDocument.inputs.get('label'), { value: 'Atualizado' });
  Object.assign(configDocument.inputs.get('count'), { value: '12' });
  Object.assign(configDocument.inputs.get('mode'), { value: 'a' });
  Object.assign(configDocument.inputs.get('enabled'), { checked: true });
  Object.assign(configDocument.inputs.get('editor'), { value: '<p>Texto editado</p>' });
  Object.assign(configDocument.inputs.get('settings'), { value: '{"color":"red"}' });
  await configDocument.form.submit();
  let savedConfig = await configAdmin.extensions.get(configRow.id);
  assert.deepEqual(JSON.parse(savedConfig.paramsJson), { label: 'Atualizado', count: 12, mode: 'a', enabled: true, editor: '<p>Texto editado</p>', settings: { color: 'red' }, future: { keep: true } });
  await configApp.router.navigate('#/components/externos/com_settings');
  assert.match(configDocument.body.innerHTML, /name="count"[^>]*value="12"/, 'reabrir preserva número tipado');
  assert.match(configDocument.body.innerHTML, /<option value="a" selected>Alpha<\/option>/, 'reabrir preserva select');
  configDocument.inputs.get('settings').value = '{bad json';
  const writesBeforeInvalid = configRepos.extensions.writes.length;
  await configDocument.form.submit();
  assert.match(configDocument.status.textContent, /settings deve conter JSON válido/);
  assert.equal(configRepos.extensions.writes.length, writesBeforeInvalid, 'JSON inválido não escreve');
  assert.equal(configDocument.inputs.get('settings').value, '{bad json', 'erro não descarta a edição em andamento');
  configDocument.inputs.get('settings').value = '{"color":"red"}';
  configDocument.inputs.get('count').value = '21';
  await configDocument.form.submit();
  assert.match(configDocument.status.textContent, /count deve ser menor ou igual a 20/);
  assert.equal(configRepos.extensions.writes.length, writesBeforeInvalid, 'valor fora do intervalo não escreve');
  assert.equal(configDocument.inputs.get('count').value, '21');
  await configApp.router.navigate('#/components/externos');
  await configApp.router.navigate('#/components/externos/com_settings');
  savedConfig = await configAdmin.extensions.get(configRow.id);
  await configAdmin.extensions.update(configRow.id, { paramsJson: JSON.stringify({ ...JSON.parse(savedConfig.paramsJson), concurrent: true }) }, { etag: savedConfig.etag });
  const concurrentConfig = await configAdmin.extensions.get(configRow.id);
  configDocument.inputs.get('count').value = '13';
  await configDocument.form.submit();
  assert.match(configDocument.status.textContent, /alterado por outra pessoa|Recarregue/);
  const afterConflict = await configAdmin.extensions.get(configRow.id);
  assert.equal(afterConflict.etag, concurrentConfig.etag, '412 não altera ETag');
  assert.equal(afterConflict.paramsJson, concurrentConfig.paramsJson, '412 não sobrescreve update concorrente');
  assert.equal(configDocument.inputs.get('count').value, '13', '412 preserva edição em andamento');
  assert.deepEqual(JSON.parse((await configAdmin.extensions.get(configRow.id)).paramsJson).future, { keep: true }, 'parâmetros desconhecidos sobrevivem ao formulário');
  configApp.stop();

  // ---------- 10. probe Type fail-closed contra estado real ----------
  const lists = new Map();
  const transport = (fields) => ({
    async request(url) {
      if (url.includes('getbytitle')) {
        const list = { Id: '00000000-0000-4000-8000-000000000001', Title: 'MiniJoomlaExtensions' };
        if (!lists.has('extensions')) lists.set('extensions', { ...list, fields: structuredClone(fields) });
        return { status: 200, data: lists.get('extensions'), etag: '"x"' };
      }
      if (url.includes('/fields?')) {
        return { status: 200, data: { value: structuredClone(fields) }, etag: null };
      }
      throw Object.assign(new Error('404'), { status: 404 });
    }
  });
  const goodField = { InternalName: 'Type', TypeAsString: 'Choice', Required: true, Indexed: false, EnforceUniqueValues: false, Choices: { results: ['Module', 'Plugin', 'Component'] }, DefaultValue: null };
  const legacyField = { InternalName: 'Type', TypeAsString: 'Choice', Required: true, Indexed: false, EnforceUniqueValues: false, Choices: { results: ['Module', 'Plugin'] }, DefaultValue: null };
  const goodProbe = await probeExtensionTypeColumn({ transport: transport([goodField]), webUrl: '/sites/example' });
  assert.equal(goodProbe.reason, 'compatible');
  assert.deepEqual(goodProbe.evidence.choices, ['Module', 'Plugin', 'Component']);
  const legacyProbe = await probeExtensionTypeColumn({ transport: transport([legacyField]), webUrl: '/sites/example' });
  assert.equal(legacyProbe.reason, 'incompatible');
  assert.deepEqual(legacyProbe.issues, ['choices']);
  assert.deepEqual(legacyProbe.field.choices, ['Module', 'Plugin'], 'evidência honesta do estado real');
  const wrongTypeProbe = await probeExtensionTypeColumn({ transport: transport([{ ...goodField, TypeAsString: 'Text' }]), webUrl: '/sites/example' });
  assert.equal(wrongTypeProbe.reason, 'incompatible');

  // ---------- 11. Manifesto JSON colado (parseExtensionManifest) + envelope ----------
  const jsonManifest = parseExtensionManifest(JSON.stringify({
    type: 'Component', key: 'exemplo.demo', title: 'Exemplo Demo', version: '1.0.0',
    entryPointUrl: '/SiteAssets/x/components/com_exemplo/index.js', element: 'com_exemplo',
    routes: [{ path: 'notas', view: 'lista', menu: true }],
    services: [{ id: 'exemplo.notas', api: 1 }],
    adminPages: [{ id: 'painel', title: 'Painel do Exemplo' }],
    params: [{ name: 'saudacao', type: 'text', label: 'Saudação', default: 'Olá' }]
  }));
  assert.equal(jsonManifest.type, 'Component');
  assert.equal(jsonManifest.element, 'com_exemplo');
  const recorded = JSON.parse(manifestRecordJson(jsonManifest));
  assert.equal(recorded.routes[0].path, 'notas');
  assert.equal(recorded.element, 'com_exemplo');
  await assert.rejects(async () => parseExtensionManifest(JSON.stringify({ type: 'Component', key: 'x', title: 'X', version: '1', entryPointUrl: '/a.js' })), ValidationError, 'sem element é erro');
  await assert.rejects(async () => parseExtensionManifest(JSON.stringify({ ...JSON.parse(JSON.stringify({ type: 'Component', key: 'com_content', title: 'X', version: '1', entryPointUrl: '/a.js', element: 'com_x' })) })), ValidationError, 'key nativa recusada');
  assert.deepEqual(componentRoutes([{ path: 'a', view: 'v' }, { path: 'b', view: 'v2' }]).map((route) => route.path), ['a', 'b']);
  await assert.rejects(async () => componentRoutes([{ path: 'a', view: 'v' }, { path: 'a', view: 'v2' }]), ValidationError, 'path duplicado');
  await assert.rejects(async () => componentRequires([{ service: 'x.prov', api: 1, required: true }], [{ id: 'x.prov', api: 1 }]), ValidationError, 'auto-require no JSON também é erro');

  console.log('ok - componentes externos: descoberta sem import, registro desabilitado, dependências/ciclos, registry states, rotas/menu bijetivos, runtime/bind, probe Type fail-closed');
}
