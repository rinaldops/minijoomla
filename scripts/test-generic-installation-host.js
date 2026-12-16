import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, webcrypto } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { stageGenericInstallation } from './stage-generic-installation.js';
import { createInstallationMemoryServer } from '../tests/sharepoint-installation.test.js';

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = '/sites/example', LIBRARY = `${WEB}/SiteAssets/minijoomla`;
const RELEASE = `https://tenant.example${LIBRARY}/releases/0.1.0/`;
const within = (root, path) => path === root || (!isAbsolute(relative(root, path)) && relative(root, path) !== '..' && !relative(root, path).startsWith(`..${sep}`));
const plain = value => JSON.parse(JSON.stringify(value));
const writes = server => server.calls.filter(call => call.method !== 'GET');
const decode = value => value.replace(/&(quot|amp|lt|gt|#39);/g, (_, name) => ({ quot: '"', amp: '&', lt: '<', gt: '>', '#39': "'" })[name]);
const valueOf = attributes => decode(attributes.match(/\bvalue="([^"]*)"/)?.[1] ?? '');

// Rendering-string/form-handle contract only: no browser, DOM emulator, editor,
// layout, HTML constraint validation or tenant acceptance is claimed.
function documentContract(kind, release) {
  const styles = [], listeners = new Map(); let root;
  root = {
    textContent: '', attributes: {}, isConnected: true, html: '', history: [], forms: new Map(),
    matches: selector => selector === `[data-minijoomla-${kind === 'admin' ? 'admin-root' : 'site'}]`,
    setAttribute(name, value) { this.attributes[name] = value; },
    get innerHTML() { return this.html; },
    set innerHTML(html) {
      this.html = html; this.history.push(html); this.forms.clear();
      for (const match of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)) {
        const rootAdd = /\bdata-root-add\b/.exec(match[1]);
        const rootDiscovery = /\bdata-root-discovery="([^"]+)"/.exec(match[1]);
        const key = /\bdata-install-form\b/.test(match[1]) ? '[data-install-form]' : /\bdata-admin-form\b/.test(match[1]) ? '[data-admin-form]' : rootAdd ? '[data-root-add]' : rootDiscovery ? `[data-root-discovery="${decode(rootDiscovery[1])}"]` : null;
        if (!key) continue;
        const controls = new Map(), handlers = new Map();
        for (const input of match[2].matchAll(/<(input|textarea|select)\b([^>]*\bname="([^"]+)"[^>]*)(?:>([\s\S]*?)<\/\1>|>)/g)) {
          const [, tag, attrs, name, body = ''] = input;
          const options = [...body.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)];
          const selected = options.find(option => /\bselected\b/.test(option[1])) ?? options[0];
          controls.set(name, { value: tag === 'textarea' ? decode(body) : tag === 'select' ? selected ? valueOf(selected[1]) : '' : valueOf(attrs), checked: /\bchecked\b/.test(attrs), disabled: /\bdisabled\b/.test(attrs) });
        }
        const button = { disabled: /<button\b[^>]*type="submit"[^>]*\bdisabled\b/.test(match[2]) };
        const form = {
            controls, handlers, button, isRootAdd: Boolean(rootAdd), dataset: rootDiscovery ? { rootDiscovery: decode(rootDiscovery[1]) } : {}, elements: { namedItem: name => controls.get(name) ?? null },
          querySelector(selector) { return selector === 'button[type="submit"]' ? button : controls.get(selector.match(/^\[name="([^"]+)"\]$/)?.[1]) ?? null; },
          querySelectorAll: selector => selector === '[data-root-discovery]' ? [...root.forms.values()].filter(item => item.dataset.rootDiscovery) : [], addEventListener: (name, handler) => handlers.set(name, handler),
           async submit() { assert.equal(button.disabled, false); assert.ok(handlers.has('submit'), 'Actual UI bound submit'); let prevented = false; await handlers.get('submit')({ preventDefault() { prevented = true; } }); assert.ok(prevented); }
        };
        this.forms.set(key, form);
      }
    },
    querySelector(selector) {
      if (this.forms.has(selector)) return this.forms.get(selector);
      if (selector === '[data-root-add]') return this.forms.get(selector) ?? null;
      const discovery = selector.match(/^\[data-root-discovery="([^"]+)"\]$/);
      if (discovery) return this.forms.get(`[data-root-discovery="${discovery[1]}"]`) ?? null;
      if (selector === '[data-install-recheck]' && this.html.includes('data-install-recheck')) return { addEventListener: (name, handler) => listeners.set(name, handler) };
      if (selector === '[data-install-status]' && this.html.includes('data-install-status')) return this.status ??= { textContent: '' };
       if (selector === '[data-roots-status]' && this.html.includes('data-roots-status')) return this.rootsStatus ??= { textContent: '' };
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-root-add], [data-root-discovery]') return [...this.forms.values()].filter(form => form.dataset.rootDiscovery || form.isRootAdd);
      if (selector === '[data-root-discovery]') return [...this.forms.values()].filter(form => form.dataset.rootDiscovery);
      return [];
    }
  };
  const document = {
    root, styles, baseURI: `${release}host/${kind}.html`, title: '', documentElement: {}, body: { innerHTML: 'Host page preserved' },
    // 0.17.32: o host monta várias raízes [data-minijoomla-site] e uma única
    // raiz de painel; o documento da fixture expõe os dois seletores.
    querySelector(selector) {
      assert.ok(selector === '[data-minijoomla-admin-root]' || selector === '[data-minijoomla-site],[data-minijoomla-admin-root]', `Unexpected document query: ${selector}`);
      if (selector === '[data-minijoomla-admin-root]') return kind === 'admin' ? root : null;
      return root;
    },
    querySelectorAll(selector) {
      if (selector === 'link[rel="stylesheet"]') return styles;
      assert.equal(selector, '[data-minijoomla-site]');
      return kind === 'site' ? [root] : [];
    },
    createElement(tag) {
      assert.equal(tag, 'link', 'Never load TinyMCE/script resources in this contract');
      const link = { attributes: {}, setAttribute(name, value) { this.attributes[name] = value; this[name] = value; }, addEventListener() {}, remove() { const index = styles.indexOf(this); if (index >= 0) styles.splice(index, 1); } };
      return link;
    },
    head: { append(link) { styles.push(link); }, appendChild(link) { styles.push(link); } }
  };
  return document;
}

async function loadHost(rootPath, inventory, server, storage, kind, wrapped = false, options = {}) {
  const web = server.webUrl === '/' ? '' : server.webUrl;
  const release = `https://tenant.example${server.libraryPath}/releases/0.1.0/`;
  const document = documentContract(kind, release), diagnostics = [], requests = [], violations = [], events = new Map(), pagehideListeners=new Set();
  let wrapper;
  if(wrapped){
    const values=new Map(),classes=new Set();
    document.documentElement.clientWidth=1366;
    document.defaultView={addEventListener:(name,handler)=>events.set(name,handler),removeEventListener:name=>events.delete(name)};
    wrapper={ownerDocument:document,isConnected:true,parentElement:{closest:()=>null},matches:selector=>selector==='[data-spmiddle-host]',getAttribute:()=> 'FullBleed',classList:{contains:name=>classes.has(name),toggle(name,on){if(on)classes.add(name);else classes.delete(name);}},style:{getPropertyValue:name=>values.get(name)??'',getPropertyPriority:()=>'',setProperty:(name,value)=>values.set(name,value),removeProperty:name=>values.delete(name)},getBoundingClientRect(){const left=200+(parseFloat(values.get('--spmiddle-host-margin-left'))||0),right=1166-(parseFloat(values.get('--spmiddle-host-margin-right'))||0);return {left,right,width:right-left};}};
    document.root.closest=()=>wrapper;
    document.styles.push({tagName:'LINK',rel:'stylesheet',href:`${release}host/spmiddle-layout/layout.css`,sheet:{}});
    document.querySelectorAll=selector=>selector==='link[rel="stylesheet"]'?document.styles:selector==='[data-minijoomla-site]'?(kind==='site'?[document.root]:[]):[];
  }
  const nativeSetTimeout = setTimeout;
  const contextSetTimeout = options.shortInstalledDeadline ? (callback, delay, ...args) => nativeSetTimeout(callback, delay === 4000 ? 20 : delay, ...args) : setTimeout;
  const context = vm.createContext({ URL, URLSearchParams, TextEncoder, TextDecoder, crypto: webcrypto, AbortController, AbortSignal, setTimeout: contextSetTimeout, clearTimeout,
    document, localStorage: storage, location: { origin: 'https://tenant.example', href: document.baseURI, pathname: new URL(document.baseURI).pathname, hash: '#/', search: '' },
    _spPageContextInfo: undefined,
    addEventListener: (name, handler) => name==='pagehide'?pagehideListeners.add(handler):events.set(name, handler), removeEventListener(name, handler) { if(name==='pagehide')pagehideListeners.delete(handler);else if (events.get(name) === handler) events.delete(name); },
     console: Object.fromEntries(['warn', 'error', 'log'].map(level => [level, (...args) => diagnostics.push([level, ...args])])),
      __portFactoryObservation: options.portFactoryObservation,
      __writeGuardObserved: options.writeGuardObserved,
      __receiptObserved: options.receiptObserved,
       __lateHostContinuation: options.lateHostContinuation,
       __installationTransitionFailure: options.onInstallationTransitionFailure,
      ...(Object.hasOwn(options, 'componentPortsFactory') ? { MINIJOOMLA_COMPONENT_PORTS_FACTORY: options.componentPortsFactory } : {})
  });
  const parse = vm.runInContext('(text) => JSON.parse(text)', context);
  const response = result => {
    const text = result.status === 204 ? '' : JSON.stringify(result.data);
    return { ok: result.status >= 200 && result.status < 300, status: result.status,
      headers: { get: name => name.toLowerCase() === 'etag' ? result.etag ?? null : name.toLowerCase() === 'content-type' ? result.mime ?? 'application/json' : null },
      text: async () => text, json: async () => parse(text), arrayBuffer: async () => new TextEncoder().encode(text).buffer };
  };
  context.fetch = async (url, init = {}) => {
    try {
      assert.equal(typeof url, 'string');
      if (server.extensionRootImports && decodeURIComponent(url).includes('/modules/mod_example/mod_example.js')) return response({status:200,data:'export default {settings:{},render:()=>"<span>Example</span>"};',mime:'application/javascript'});
      if (url.startsWith(release)) {
        const name = url.slice(release.length); assert.ok(inventory.has(name));
        return response({status:200,data:{asset:'fixture'},mime:name.endsWith('.css')?'text/css':'application/javascript'});
      }
      assert.ok(url.startsWith(`${web}/_api/`) && !url.includes('//'), 'Fetch confined to simulated current web, no double slash');
      requests.push({ url, method: init.headers?.['X-HTTP-Method'] ?? init.method ?? 'GET' });
      if (url === `${web}/_api/contextinfo`) {
        assert.equal(init.method, 'POST');
        return response({ status: 200, data: { FormDigestValue: 'offline-fixture-only', FormDigestTimeoutSeconds: 1800, WebFullUrl:`https://tenant.example${web}` } });
      }
      if (url === `${web}/_api/web?$select=Id,Url,ServerRelativeUrl,EffectiveBasePermissions`) return response({status:200,data:{Id:'11111111-1111-4111-8111-111111111111',Url:`https://tenant.example${web}`,ServerRelativeUrl:server.webUrl,EffectiveBasePermissions:{Low:'2048',High:'0'}}});
      if (url === `${web}/_api/web/currentuser?$select=Id,Title`) return response({ status: 200, data: {} });
      // O painel resolve o escopo da memória de filtros com o Id numérico do
      // usuário (opaco, sem PII) — um segundo fetch ao currentuser. O
      // contrato do host continua o mesmo: só GET na web simulada.
      if (url === `${web}/_api/web/currentuser?$select=Id`) return response({ status: 200, data: { Id: 7 } });
      const method = init.headers?.['X-HTTP-Method'] ?? init.method ?? 'GET';
      if (method !== 'GET') {
        assert.equal(init.headers['X-RequestDigest'], 'offline-fixture-only');
        if (!url.includes('/items')) { assert.ok(init.signal instanceof AbortSignal); assert.equal(init.signal.aborted, false); }
      }
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
      return response(await server.transport.request(url, { method, body, headers: init.headers, etag: init.headers?.['If-Match'], signal: init.signal }));
    } catch (error) {
      if (Number.isInteger(error.status)) return response({ status: error.status, data: {} });
      violations.push(error.message); throw error;
    }
  };
  const loaded = new Map(), evaluations = new Map(); let links = Promise.resolve();
  function moduleUrl(specifier, parent = release) {
    if (server.componentEntryPointUrl === specifier) return new URL('host/__fixture__/components/ports.js', release);
    if (server.extensionRootImports && /\/extensions\/(overlay|embedded)\/1\.0\.0\/modules\/mod_example\/mod_example\.js$/.test(specifier)) {
      return new URL('host/__fixture__/modules/mod_example/mod_example.js', release);
    }
    assert.ok(specifier.startsWith('.'), `Nonlocal import forbidden: ${specifier}`);
    const url = new URL(specifier, parent);
    assert.equal(url.origin, new URL(release).origin, 'External import forbidden');
    assert.ok(url.href.startsWith(release) && !url.search && !url.hash, `Import outside staged release: ${specifier}`);
    const name = url.pathname.slice(new URL(release).pathname.length);
    assert.equal(name, decodeURIComponent(name), 'Encoded import forbidden');
    assert.ok(inventory.has(name), `Import not inventoried: ${name}`);
    const path = resolve(rootPath, name); assert.ok(within(rootPath, path));
    let current = rootPath;
    for (const part of relative(rootPath, path).split(sep)) { current = join(current, part); assert.equal(lstatSync(current).isSymbolicLink(), false); }
    assert.ok(lstatSync(path).isFile());
    return url;
  }
  function moduleFor(url) {
    if (!loaded.has(url.href)) {
      const name = url.pathname.slice(new URL(release).pathname.length);
      if (name === 'host/__fixture__/modules/mod_example/mod_example.js') {
        const module = new vm.SourceTextModule('export default { settings: {}, render: () => "<span>Example</span>" };', { context, identifier: url.href,
          initializeImportMeta(meta) { meta.url = url.href; } });
        loaded.set(url.href, module);
        return module;
      }
      if (name === 'host/__fixture__/components/ports.js') {
        const source = `export default {
          views: { probe: async ({ ports }) => {
            const list = await ports.lists.read('Fixture', {});
            const file = await ports.files.upload('fixture', 'probe.txt', new Uint8Array([1]));
            const rest = await ports.rest.request('/fixture');
            const identity = await ports.identity.getCurrentUser();
            return '<section data-port-result>' + list.items.length + ':' + file.url + ':' + rest.status + ':' + identity.id + '</section>';
          } },
          adminPages: [{ id: 'probe', render: async ({ ports }) => {
            const list = await ports.lists.read('Fixture', {});
            const file = await ports.files.upload('fixture', 'admin.txt', new Uint8Array([2]));
            const rest = await ports.rest.request('/admin-fixture');
            const identity = await ports.identity.getCurrentUser();
            return '<section data-port-result>' + list.items.length + ':' + file.url + ':' + rest.status + ':' + identity.id + '</section>';
          } }]
        };`;
        const module = new vm.SourceTextModule(source, { context, identifier: url.href,
          initializeImportMeta(meta) { meta.url = url.href; } });
        loaded.set(url.href, module);
        return module;
      }
       let source = name === 'host/host.js' && options.hostSourcePath ? readFileSync(options.hostSourcePath, 'utf8') : readFileSync(join(rootPath, name), 'utf8');
        if ((name.endsWith('/installation/template.js') || name === 'installation/template.js') && options.onInstallationTransitionFailure) {
          // Test-only probe at the installation boundary: its normal recovery
          // message intentionally hides implementation details from users.
          const instrumented = source.replace('    catch {\n      if (root.isConnected === false) return;', '    catch (error) {\n      globalThis.__installationTransitionFailure?.(error);\n      if (root.isConnected === false) return;');
          assert.notEqual(instrumented, source, 'Root-web diagnostic probe must instrument the real transition catch');
          if (instrumented !== source) source = instrumented;
        }
       if (name === 'host/host.js' && options.instrumentRoots) {
            source = source.replace('const port = rootsModule.createSharePointExtensionRootsPort({ webUrl: CONFIG.webUrl, libraryPath: CONFIG.libraryPath, transport,', 'const portOptions = { webUrl: CONFIG.webUrl, libraryPath: CONFIG.libraryPath, transport,')
              .replace('fileClientFactory: ({ webUrl, root }) => {', 'fileClientFactory: ({ webUrl, root }) => {')
              .replace('      });\n      service = serviceModule.createExtensionRootsService({ port });', '      }; globalThis.__portFactoryObservation?.({ mutationTransportFactory: portOptions.mutationTransportFactory }); const port = rootsModule.createSharePointExtensionRootsPort(portOptions);\n      service = serviceModule.createExtensionRootsService({ port });')
              .replace('guard(); return fetch(url, init);', 'globalThis.__writeGuardObserved?.(); guard(); return fetch(url, init);');
       }
       if (name.endsWith('/application/extension-roots-service.js') && options.instrumentRoots) source = source.replace('uncertain = false; return ready(saved);', 'uncertain = false; globalThis.__receiptObserved?.(receipt); return ready(saved);');
       // B.6: o marcador de continuação tardia fica logo após o await do
       // Promise.all dos seis imports do host — a promessa da fixture só
       // resolve quando o import dinâmico foi realmente entregue ao host e a
       // continuação dele já executou (inclusive o caminho abortado).
       if (name === 'host/host.js' && options.lateHostContinuation) source = source.replace("        import('../libraries/minijoomla/application/installed-extension-configuration.js')\n      ]);", "        import('../libraries/minijoomla/application/installed-extension-configuration.js')\n      ]);\n      globalThis.__lateHostContinuation?.();");
      const module = new vm.SourceTextModule(source, { context, identifier: url.href,
        initializeImportMeta(meta) { meta.url = url.href; },
          async importModuleDynamically(specifier, parent) {
            if (options.pendingImport && specifier.endsWith(options.pendingImport)) return new Promise(() => {});
       if (options.delayedImport && specifier.endsWith(options.delayedImport)) await new Promise(resolve => nativeSetTimeout(resolve, 60));
             const imported = await evaluate(moduleFor(moduleUrl(specifier, parent.identifier)));
           if (options.delayedImport && specifier.endsWith(options.delayedImport)) { options.delayedImportCompleted?.(imported); }
             return imported;
          }
      });
      loaded.set(url.href, module);
    }
    return loaded.get(url.href);
  }
  const linker = (specifier, parent) => moduleFor(moduleUrl(specifier, parent.identifier));
  async function evaluate(module) {
    // Serialize root linking, not evaluation: concurrently imported roots share
    // static dependencies without racing .link() while another graph links them.
    const linked = links.then(async () => { if (module.status === 'unlinked') await module.link(linker); });
    links = linked.catch(() => {}); await linked;
    if (!evaluations.has(module)) evaluations.set(module, module.evaluate({ timeout: 10000 }));
    await evaluations.get(module); return module;
  }
  await evaluate(moduleFor(moduleUrl('./host/host.js')));
  const clean = () => {
    assert.deepEqual(violations, [], 'No forbidden requests or fixture contract failures swallowed by application');
    if (options.allowedWarning) {
      assert.equal(diagnostics.length, 1, 'Only the explicitly allowed overlay warning is present');
      assert.deepEqual(diagnostics[0], ['warn', options.allowedWarning.prefix, options.allowedWarning.code]);
    } else assert.deepEqual(diagnostics, [], 'No swallowed host/navigation/import diagnostics');
    assert.notEqual(document.root.attributes.role, 'alert');
    assert.doesNotMatch(document.root.innerHTML, /Instalação preservada|Não foi possível carregar/);
    assert.equal(document.body.innerHTML, 'Host page preserved');
    for (const style of document.styles) {
      const url = new URL(style.href);
      if (Object.hasOwn(style, 'data-mj-module-style')) assert.ok(url.origin === new URL(release).origin && url.pathname.startsWith(`${server.libraryPath}/extensions/`), 'Module styles stay under the current site extension assets');
      else { assert.ok(url.href.startsWith(release)); assert.ok(inventory.has(url.pathname.slice(new URL(release).pathname.length)), 'Styles belong to exact package'); }
    }
  };
  clean();
  return { document, loaded, requests, diagnostics, clean, moduleUrl, wrapper, disposeLayout(){for(const listener of [...pagehideListeners])listener();}, async navigate(hash) { context.location.hash = hash; assert.ok(events.has('hashchange')); await events.get('hashchange')(); clean(); } };
}

function serverFixture(webUrl = WEB) {
  const server = createInstallationMemoryServer({ webUrl });
  server.hook = call => {
    if (call.url.includes('/GetFileByServerRelativePath(') && decodeURIComponent(call.url).includes(`${server.libraryPath}/extensions-host.json`)) {
      if (call.method !== 'GET') {
        assert.equal(server.allowExtensionOverlayWrites, true, 'Installed file mutations are enabled only in their explicit form scenario');
        assert.equal(call.method, 'PUT');
        assert.equal(call.etag, server.extensionsOverlayETag ?? '"overlay-1"', 'Mutation uses the inspection ETag, never wildcard');
        assert.equal(call.headers['If-Match'], call.etag);
        const raw = call.body instanceof Uint8Array ? new TextDecoder().decode(call.body) : String(call.body);
        server.extensionsOverlay = JSON.parse(raw); server.extensionsOverlayETag = '"overlay-2"';
        return { status: 204, etag: server.extensionsOverlayETag, data: null };
      }
      if(server.extensionsOverlay) return {status:200,etag:server.extensionsOverlayETag ?? '"overlay-1"',data:call.url.includes('/$value')?server.extensionsOverlay:{Exists:true,ServerRelativeUrl:`${server.libraryPath}/extensions-host.json`,ETag:server.extensionsOverlayETag ?? '"overlay-1"'}};
      return {status:404,data:{}};
    }
    if (call.url.includes('/GetFolderByServerRelativePath(') && decodeURIComponent(call.url).includes(`${server.libraryPath}/uploads`)) {
      assert.equal(call.method, 'GET', 'Media navigation never creates the uploads folder');
      return { status: 404, data: {} };
    }
    const match = call.url.match(/\/lists\(guid'([^']+)'\)\/items(?:\((\d+)\))?(?:\?|$)/);
    if (!match) return;
    const list = [...server.lists.values()].find(list => list.Id === match[1]); assert.ok(list, 'Repository reads configured GUID');
    if (call.method === 'POST') {
      assert.equal(server.explicitConfigurationSave, true, 'No automatic editorial/configuration rows');
      assert.equal(list, server.lists.get('siteConfig')); assert.equal(list.rows.length, 0);
      for (const key of Object.keys(call.body)) assert.ok(list.fields.some(field => field.InternalName === key), `Provisioned configuration field: ${key}`);
      assert.equal(call.body.Title, 'MiniJoomlaSiteConfig'); assert.equal(call.body.PageSize, 10);
      assert.equal(call.body.TemplateKey, 'cassiopeia'); assert.equal(call.body.HomeView, 'featured'); assert.equal(call.body.HomeCategory, '');
      list.rows.push({ ...call.body, Id: 1, 'odata.etag': '"item-1"' }); list.ItemCount = 1;
      return { status: 201, data: list.rows[0], etag: '"item-1"' };
    }
    assert.equal(call.method, 'GET', 'Focused fixture never allows unrequested item mutations');
    const select = new URLSearchParams(call.url.split('?')[1]).get('$select');
    assert.ok(select === null || select.split(',').includes('Id'), 'All-fields or explicit identity selection');
    if (match[2]) { const row = list.rows.find(row => row.Id === Number(match[2])); assert.ok(row); return { status: 200, data: row, etag: row['odata.etag'] }; }
    return { status: 200, data: { value: list.rows }, etag: null };
  };
  return server;
}

export async function verifyGenericInstallationHost(rootPath) {
  assert.equal(typeof vm.SourceTextModule, 'function', 'Child requires --experimental-vm-modules');
  rootPath = resolve(rootPath); assert.ok(within(join(PROJECT, 'tmp'), rootPath) && rootPath !== join(PROJECT, 'tmp'));
  const manifest = JSON.parse(readFileSync(join(rootPath, 'manifest.json'), 'utf8'));
  assert.equal(manifest.target, 'all');
  const inventory = new Set(manifest.files.map(file => file.path));
  function normalLoading(host, kind) {
    const history = host.document.root.history;
    assert.ok(history.some(html => html.includes(kind === 'site' ? 'Carregando o site…' : 'Carregando o painel…')), 'CMS loading is explicit');
    assert.ok(history.every(html => !/Instalação do MINIJOOMLA|Verificando a instalação|data-install-form|data-install-progress-panel|O administrador deve/.test(html)), 'installed reload never briefly renders an installer');
  }
  function unchanged() { for (const file of manifest.files) { const bytes = readFileSync(join(rootPath, file.path)); assert.equal(bytes.length, file.bytes); assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256, file.path); } }
  unchanged();
  assert.match(readFileSync(join(rootPath, 'host/host.js'), 'utf8'), /const PRECONFIGURED = \/\* MINIJOOMLA_CONFIG \*\/ null;/);
  const values = new Map(), storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)),removeItem:key=>values.delete(key) };
  const server = serverFixture();
  const admin = await loadHost(rootPath, inventory, server, storage, 'admin');
  const form = admin.document.root.querySelector('[data-install-form]'); assert.ok(form);
  assert.match(admin.document.root.history[0], /Carregando o painel/);
  assert.match(admin.document.root.innerHTML, /Confirmação explícita necessária/);
  assert.equal(writes(server).length, 0); assert.equal(values.size, 0);
  const publicMissing = await loadHost(rootPath, inventory, server, storage, 'site');
  assert.match(publicMissing.document.root.innerHTML, /administrador deve concluir/);
  assert.match(publicMissing.document.root.history[0], /Carregando o site/);
  assert.equal(publicMissing.document.root.querySelector('[data-install-form]'), null);
  assert.equal(writes(server).length, 0); assert.equal(values.size, 0);
  console.log('ok - generic host: administrator/public missing bootstrap is readonly; public has no install action');
  await form.submit(); assert.equal(writes(server).length, 0, 'Unchecked confirmation cannot install');
  form.controls.get('siteName').value = 'Portal genérico instalado'; form.controls.get('siteDescription').value = 'Instalação vazia'; form.controls.get('confirmed').checked = true;
  await form.submit(); admin.clean();
  assert.match(admin.document.root.innerHTML, /Painel de controle/);
  assert.equal(server.lists.size, 8);
  assert.deepEqual(server.config.initialSite, { siteName: 'Portal genérico instalado', siteDescription: 'Instalação vazia', timezone: 'UTC', language: 'pt-BR', pageSize: 10, templateKey: 'cassiopeia', homeView: 'featured', homeCategory: '', offline: false, offlineMessage: '' });
  assert.deepEqual(server.config.joomlaDiscoveryRoots, []); assert.deepEqual(server.config.moduleStyles, {}); assert.deepEqual(server.config.moduleStyleRevisions, {});
  for (const [domain, list] of server.lists) { assert.equal(list.ItemCount, 0); assert.deepEqual(list.rows, []); assert.equal(server.config.lists[domain].listId, list.Id); }
  const journal = JSON.parse(values.get(`minijoomla:installation:${WEB}`));
  assert.equal(journal.receipts.length, 8); assert.equal(journal.pending, null); assert.equal(journal.configurationReceipt.etag, '"config-1"'); assert.deepEqual(journal.configurationReceipt.configuration, server.config);
  const mutations = writes(server); assert.equal(mutations.filter(call => call.url.endsWith('/lists')).length, 8);
  assert.equal(mutations.filter(call => call.url.includes('/Files/AddUsingPath')).length, 1);
  assert.ok(mutations.every(call => !/\/items|recycle|DELETE/.test(call.url)));
  assert.ok(mutations.filter(call => call.method === 'MERGE').every(call => /^"field-\d+"$/.test(call.etag) && call.headers['If-Match'] === call.etag));
  console.log('ok - generic host: actual installation form requires confirmation, creates eight empty lists/configuration and durable strong-ETag receipts');
  const stored = new Map(values), count = mutations.length;
  const reloaded = await loadHost(rootPath, inventory, server, storage, 'admin');
  normalLoading(reloaded, 'admin');
  assert.match(reloaded.document.root.innerHTML, /Painel de controle/); assert.equal(writes(server).length, count);
  await reloaded.navigate('#/media');
  assert.match(reloaded.document.root.innerHTML, /data-ext-upload/); assert.match(reloaded.document.root.innerHTML, /Nenhum arquivo/);
  assert.ok(server.calls.some(call => decodeURIComponent(call.url).includes(`${LIBRARY}/uploads`) && call.method === 'GET'));
  assert.equal(writes(server).length, count, 'Reading missing media folder never provisions it');
  const site = await loadHost(rootPath, inventory, server, storage, 'site');
  normalLoading(site, 'site');
  assert.match(site.document.root.innerHTML, /data-template="cassiopeia"/);
  assert.match(site.document.root.innerHTML, /Portal genérico instalado|Nenhum artigo/);
  assert.doesNotMatch(site.document.root.innerHTML, /Bem-vindo ao MINIJOOMLA|Artigos recentes|camap-hero|Destaque CAMAP|Organize o seu portal/);
  assert.equal(site.document.root.lang, 'pt-BR');
  const componentEntryPointUrl = `https://tenant.example${LIBRARY}/extensions/fixture/1.0.0/components/com_ports/index.js`;
  server.componentEntryPointUrl = componentEntryPointUrl;
  const extensionsList = server.lists.get('extensions');
  extensionsList.rows.push({
    Id: 90, Title: 'Ports fixture', Key: 'fixture.ports', Type: 'Component', EntryPointUrl: componentEntryPointUrl,
    Enabled: true, Ordering: 0, ParamsJson: '{}',
    ManifestJson: JSON.stringify({
      version: '1.0.0', params: [], element: 'com_ports',
      routes: [{ path: 'probe', view: 'probe' }], services: [], requires: [],
      adminPages: [{ id: 'probe', title: 'Ports fixture' }],
      miniJoomla: { profile: 'joomla-xml-v1', key: 'fixture.ports', identity: 'component:site::com_ports', element: 'com_ports', client: 'site', group: '' }
    })
  });
  extensionsList.ItemCount = extensionsList.rows.length;
  const listsBeforePorts = plain([...server.lists]);
  const factoryContexts = [], adapterCalls = [];
  const componentPortsFactory = async context => {
    factoryContexts.push(context);
    const surface = context.surface;
    return {
      lists: {
        read: async source => { adapterCalls.push(`${surface}:lists:${source}`); return { items: [], complete: true }; },
        create: async () => ({ id: 'fixture' }),
        update: async () => ({ etag: '"fixture"' })
      },
      files: { upload: async (folder, name) => { adapterCalls.push(`${surface}:files:${folder}/${name}`); return { url: `memory://${surface}/${name}` }; } },
      rest: { request: async path => { adapterCalls.push(`${surface}:rest:${path}`); return { status: 200 }; } },
      identity: { getCurrentUser: async () => { adapterCalls.push(`${surface}:identity`); return { id: surface === 'site' ? 41 : 42 }; } }
    };
  };
  const writesBeforePorts = writes(server).length;
  const siteWithPorts = await loadHost(rootPath, inventory, server, storage, 'site', false, { componentPortsFactory });
  await siteWithPorts.navigate('#/c/com_ports/probe');
  assert.match(siteWithPorts.document.root.innerHTML, /data-port-result>0:memory:\/\/site\/probe\.txt:200:41/);
  const adminWithPorts = await loadHost(rootPath, inventory, server, storage, 'admin', false, { componentPortsFactory });
  await adminWithPorts.navigate('#/components/externos/com_ports/probe');
  assert.match(adminWithPorts.document.root.innerHTML, /data-port-result>0:memory:\/\/admin\/admin\.txt:200:42/);
  assert.deepEqual(factoryContexts.map(({ surface, webUrl, libraryPath }) => ({ surface, webUrl, libraryPath })), [
    { surface: 'site', webUrl: WEB, libraryPath: LIBRARY }, { surface: 'admin', webUrl: WEB, libraryPath: LIBRARY }
  ], 'The trusted factory is called once per real installed application with only explicit host context');
  assert.deepEqual(adapterCalls, [
    'site:lists:Fixture', 'site:files:fixture/probe.txt', 'site:rest:/fixture', 'site:identity',
    'admin:lists:Fixture', 'admin:files:fixture/admin.txt', 'admin:rest:/admin-fixture', 'admin:identity'
  ], 'Actual site and Atum component pages execute every simulated port');
  assert.equal(writes(server).length, writesBeforePorts, 'Simulated component ports and both installed mounts remain read-only');
  const failedPorts = await loadHost(rootPath, inventory, server, storage, 'site', false, {
    componentPortsFactory: async () => { throw new Error('private adapter detail'); },
    allowedWarning: { prefix: 'MINIJOOMLA: adapters de componentes indisponíveis.', code: 'unavailable' }
  });
  normalLoading(failedPorts, 'site');
  assert.doesNotMatch(JSON.stringify(failedPorts.diagnostics), /private adapter detail/);
  const invalidPorts = await loadHost(rootPath, inventory, server, storage, 'admin', false, {
    componentPortsFactory: () => ({ files: { upload: 'invalid' } }),
    allowedWarning: { prefix: 'MINIJOOMLA: adapters de componentes indisponíveis.', code: 'unavailable' }
  });
  normalLoading(invalidPorts, 'admin');
  assert.doesNotMatch(JSON.stringify(invalidPorts.diagnostics), /invalid/);
  console.log('ok - generic host: installed site and Atum compose isolated lists/files/rest/identity adapters; absent and invalid providers fail closed without writes');
  for (const suffix of ['infrastructure/spmiddle-schemas.js', 'application/installation-service.js', 'infrastructure/sharepoint-installation.js', 'composition/createMiniJoomlaAdminApp.js', 'application/admin-service.js', 'composition/mountMiniJoomlaSite.js', 'vendor/spmiddle/sharepoint-rest-browser/src/index.js', 'vendor/spmiddle/data-core/src/index.js']) assert.ok([...admin.loaded.keys(), ...site.loaded.keys()].some(url => url.endsWith(suffix)), `Actual staged module evaluated: ${suffix}`);
  assert.deepEqual(plain([...server.lists]), listsBeforePorts); assert.deepEqual(values, stored); assert.equal(writes(server).length, count);
  for (const kind of ['admin', 'site']) {
    const freshValues = new Map();
    const freshStorage = { getItem: key => freshValues.get(key) ?? null, setItem: (key, value) => freshValues.set(key, String(value)), removeItem: key => freshValues.delete(key) };
    const fresh = await loadHost(rootPath, inventory, server, freshStorage, kind);
    normalLoading(fresh, kind);
    assert.equal(freshValues.size, 0, 'installed startup needs no cached installation marker');
    assert.equal(writes(server).length, count, 'fresh-browser installed startup remains read-only');
  }
  console.log('ok - generic host: readonly admin reload/media and public empty Cassiopeia use actual staged repositories, no sample data/hero');
  for (const mode of ['missing', 'corrupt']) {
    const blocked = serverFixture(); blocked.seedAll(); if (mode === 'corrupt') blocked.config = { broken: true };
    for (const kind of ['admin', 'site']) { const host = await loadHost(rootPath, inventory, blocked, { getItem: () => null, setItem() {},removeItem() {} }, kind); assert.equal(host.document.root.querySelector('[data-install-form]'), null); assert.match(host.document.root.innerHTML, /Instalação do MINIJOOMLA/); }
    assert.equal(writes(blocked).length, 0);
  }
  for (const specifier of ['https://outside.invalid/module.js', '../../../../SPMIDDLE/module.js', './missing.js']) assert.throws(() => site.moduleUrl(specifier, `${RELEASE}host/host.js`), /forbidden|outside staged|not inventoried/i);
  console.log('ok - generic host: existing missing/corrupt configuration blocks without writes; external/outside/missing module controls rejected');
  await reloaded.navigate('#/config');
  const configForm = reloaded.document.root.querySelector('[data-admin-form]'); assert.ok(configForm);
  for (const [name, expected] of Object.entries(server.config.initialSite)) {
    const control = configForm.controls.get(name); assert.ok(control, `Rendered configuration ${name}`);
    assert.equal(name === 'offline' ? control.checked : control.value, typeof expected === 'boolean' ? expected : String(expected), `Installed settings reach actual admin form: ${name}`);
  }
  assert.equal(writes(server).length, count); assert.deepEqual(values, stored);
  server.explicitConfigurationSave = true;
  await configForm.submit(); reloaded.clean();
  assert.equal(writes(server).length, count + 1, 'Only an explicit configuration submit creates its first row');
  assert.equal(server.lists.get('siteConfig').ItemCount, 1);
  for (const [field, expected] of [['SiteName', 'Portal genérico instalado'], ['SiteDescription', 'Instalação vazia'], ['Timezone', 'UTC'], ['Language', 'pt-BR'], ['Offline', false], ['OfflineMessage', '']]) assert.equal(server.lists.get('siteConfig').rows[0][field], expected, `Saved full default: ${field}`);
  const savedSite = await loadHost(rootPath, inventory, server, storage, 'site');
  assert.match(savedSite.document.root.innerHTML, /data-template="cassiopeia"/); assert.doesNotMatch(savedSite.document.root.innerHTML, /Artigos recentes|camap-hero/);
  assert.deepEqual(values, stored); assert.equal(writes(server).length, count + 1);
  console.log('ok - generic host: real configuration form retains full installed defaults, explicit save only, public reload consumes first configuration row');
  const approvedBase = `${LIBRARY}/packages/example-v1/`;
  server.extensionsOverlay = {format:'minijoomla-extensions-host-v1',webUrl:WEB,libraryPath:LIBRARY,
    joomlaDiscoveryRoots:[{id:'example-v1',baseUrl:approvedBase,immutable:true,inventoryHash:'a'.repeat(64),discover:false}],
    moduleStyles:{'example.mod_message':[`${approvedBase}media/mod_message/css/message.css`]},
    moduleStyleRevisions:{'example.mod_message':{[`${approvedBase}modules/mod_message/mod_message.js`]:[`${approvedBase}media/mod_message/css/message.css`]}}
  };
  const preservedRows = plain([...server.lists]);
  const overlayAdmin = await loadHost(rootPath,inventory,server,storage,'admin');
  await overlayAdmin.navigate('#/installer/roots');
  assert.match(overlayAdmin.document.root.innerHTML,/example-v1|Retida para revisão\/rollback/);
  const overlaySite = await loadHost(rootPath,inventory,server,storage,'site');
  assert.match(overlaySite.document.root.innerHTML,/data-template="cassiopeia"/);
  assert.equal(writes(server).length,count+1);assert.deepEqual(plain([...server.lists]),preservedRows);assert.deepEqual(values,stored);
  const hostCopyDir = mkdtempSync(join(PROJECT, 'tmp', 'installed-host-config-'));
  try {
    const prefix = 'MINIJOOMLA: configuração de extensões indisponível; usando a configuração da publicação.';
    const overlayRoot = `${LIBRARY}/extensions/overlay/1.0.0/`, embeddedRoot = `${LIBRARY}/extensions/embedded/1.0.0/`;
    const overlayConfiguration = {
      joomlaDiscoveryRoots: [{ id: 'overlay-root', baseUrl: overlayRoot, immutable: true, inventoryHash: 'b'.repeat(64), discover: true }],
      moduleStyles: {
        'example.mod_message': [`${overlayRoot}media/mod_example/css/a.css`, `${overlayRoot}media/mod_example/css/b.css`],
        'example.mod_second': [`${overlayRoot}media/mod_example/css/b.css`]
      },
      moduleStyleRevisions: { 'example.mod_message': { [`${overlayRoot}modules/mod_example/mod_example.js`]: [`${overlayRoot}media/mod_example/css/a.css`, `${overlayRoot}media/mod_example/css/b.css`] } }
    };
    const embeddedConfiguration = {
      joomlaDiscoveryRoots: [
        { id: 'embedded-root', baseUrl: embeddedRoot, immutable: true, inventoryHash: 'c'.repeat(64), discover: true },
        { id: 'overlay-root', baseUrl: overlayRoot, immutable: true, inventoryHash: 'b'.repeat(64), discover: true }
      ],
      moduleStyles: { 'example.mod_message': [`${embeddedRoot}media/mod_example/css/embedded.css`] },
      moduleStyleRevisions: { 'example.mod_message': { [`${overlayRoot}modules/mod_example/mod_example.js`]: [`${embeddedRoot}media/mod_example/css/embedded.css`] } }
    };
     const installedHost = readFileSync(join(rootPath, 'host/host.js'), 'utf8').replace('/* MINIJOOMLA_CONFIG */ null', JSON.stringify({ webUrl: server.webUrl, libraryPath: server.libraryPath, lists: server.config.lists, ...embeddedConfiguration }));
    assert.doesNotMatch(installedHost, /\/\* MINIJOOMLA_CONFIG \*\/ null/);
     const hostSourcePath = join(hostCopyDir, 'host.js'); writeFileSync(hostSourcePath, installedHost, 'utf8');
     const extensionList = server.lists.get('extensions');
     const entryPointUrl = `${overlayRoot}modules/mod_example/mod_example.js`;
     const manifest = (key) => JSON.stringify({ type: 'Module', key, title: key, version: '1.0.0', entryPointUrl, params: [] });
     extensionList.rows.push({ Id: 1, Title: 'Example module', Key: 'example.mod_message', Type: 'Module', EntryPointUrl: entryPointUrl, Enabled: true, Ordering: 0, ParamsJson: '{}', ManifestJson: manifest('example.mod_message') }, { Id: 2, Title: 'Second module', Key: 'example.mod_second', Type: 'Module', EntryPointUrl: entryPointUrl, Enabled: true, Ordering: 1, ParamsJson: '{}', ManifestJson: manifest('example.mod_second') }); extensionList.ItemCount = extensionList.rows.length;
     const instancesList = server.lists.get('moduleInstances');
     instancesList.rows.push({ Id: 1, Title: 'Example module', ExtensionKey: 'example.mod_message', Position: 'sidebar-right', Ordering: 1, SettingsJson: '{}', Enabled: true, ScopeKind: 'All', ScopeRoute: '', ScopeCategoryAlias: '', ShowTitle: true, PublishUp: null, PublishDown: null, Trashed: false, Assignment: 'all', AssignmentJson: '[]', Note: '' }, { Id: 2, Title: 'Second module', ExtensionKey: 'example.mod_second', Position: 'sidebar-right', Ordering: 2, SettingsJson: '{}', Enabled: true, ScopeKind: 'All', ScopeRoute: '', ScopeCategoryAlias: '', ShowTitle: true, PublishUp: null, PublishDown: null, Trashed: false, Assignment: 'all', AssignmentJson: '[]', Note: '' }); instancesList.ItemCount = instancesList.rows.length;
      server.extensionRootImports = true;
    server.extensionsOverlay = null;
    let resolveDelayedImport;
    const pendingImportHost = await loadHost(rootPath, inventory, server, storage, 'site', false, { hostSourcePath, pendingImport: 'installed-extension-configuration.js', shortInstalledDeadline: true, allowedWarning: { prefix, code: 'timeout' } });
    assert.match(pendingImportHost.document.root.innerHTML, /data-template="cassiopeia"/, 'Pending helper import still mounts the public site from embedded maps');
    assert.equal(pendingImportHost.requests.filter(call => decodeURIComponent(call.url).includes('extensions-host.json')).length, 0, 'Pending import times out before any inspection request');
      const hostContinuation = new Promise(resolve => { resolveDelayedImport = resolve; });
      const delayedImportHost = await loadHost(rootPath, inventory, server, storage, 'site', false, { hostSourcePath, delayedImport: 'installed-extension-configuration.js', lateHostContinuation: () => resolveDelayedImport(), shortInstalledDeadline: true, allowedWarning: { prefix, code: 'timeout' } });
     assert.match(delayedImportHost.document.root.innerHTML, /data-template="cassiopeia"/, 'Import that completes after the budget still mounts the public fallback');
     assert.deepEqual(delayedImportHost.document.styles.filter(link => Object.hasOwn(link, 'data-mj-module-style')).map(link => link.href), [`https://tenant.example${embeddedRoot}media/mod_example/css/embedded.css`], 'Embedded CSS is applied while an active extension instance renders after configuration timeout');
      await Promise.race([hostContinuation, new Promise((_, reject) => setTimeout(() => reject(new Error('Late import continuation did not settle within the external budget')), 5000))]);
    assert.equal(delayedImportHost.requests.filter(call => decodeURIComponent(call.url).includes('extensions-host.json')).length, 0, 'Imports completing late do not start a stale inspect');
     assert.deepEqual(delayedImportHost.document.styles.filter(link => Object.hasOwn(link, 'data-mj-module-style')).map(link => link.href), [`https://tenant.example${embeddedRoot}media/mod_example/css/embedded.css`], 'Late imports do not replace embedded CSS after fallback mount');
    assert.equal(delayedImportHost.diagnostics.length, 1, 'The deadline emits one warning for the whole operation');
    server.extensionRootImports = true;
    server.extensionsOverlay = { format: 'minijoomla-extensions-host-v1', webUrl: server.webUrl, libraryPath: server.libraryPath, ...overlayConfiguration };
    const overlayAdminInstalled = await loadHost(rootPath, inventory, server, storage, 'admin', false, { hostSourcePath });
    assert.equal(overlayAdminInstalled.requests.filter(call => decodeURIComponent(call.url).includes('extensions-host.json')).length, 3, 'Installed panel startup reads metadata, body and metadata confirmation once');
    const beforeRootsNavigation = overlayAdminInstalled.requests.filter(call => decodeURIComponent(call.url).includes('extensions-host.json')).length;
    await overlayAdminInstalled.navigate('#/installer/roots');
    assert.equal(overlayAdminInstalled.requests.filter(call => decodeURIComponent(call.url).includes('extensions-host.json')).length, beforeRootsNavigation, 'Roots route consumes the startup snapshot without an additional inspect');
    assert.match(overlayAdminInstalled.document.root.innerHTML, /overlay-root/, 'Installed roots panel receives overlay discovery roots');
    const discoveryForm = overlayAdminInstalled.document.root.querySelector('[data-root-discovery="overlay-root"]'); assert.ok(discoveryForm);
    const writesBeforeMissingConfirm = writes(server).length;
    await discoveryForm.submit(); assert.equal(writes(server).length, writesBeforeMissingConfirm, 'Missing confirmation prevents an overlay POST');
    server.extensionsOverlay = { format: 'minijoomla-extensions-host-v1', webUrl: server.webUrl, libraryPath: server.libraryPath, ...overlayConfiguration };
    const staleForm = await loadHost(rootPath, inventory, server, storage, 'admin', false, { hostSourcePath });
    await staleForm.navigate('#/installer/roots');
    const staleDiscoveryForm = staleForm.document.root.querySelector('[data-root-discovery="overlay-root"]'); assert.ok(staleDiscoveryForm);
    staleDiscoveryForm.controls.get('confirmed').checked = true;
    const baseServerHook = server.hook;
     server.extensionsOverlayETag = '"overlay-concurrent"';
    server.hook = call => {
        if (call.url.includes('/GetFileByServerRelativePath(') && decodeURIComponent(call.url).includes(`${server.libraryPath}/extensions-host.json`) && call.method === 'GET') {
          if (!call.url.includes('/$value')) return { status: 200, etag: '"overlay-concurrent"', data: { Exists: true, ServerRelativeUrl: `${server.libraryPath}/extensions-host.json`, ETag: '"overlay-concurrent"' } };
           return { status: 200, etag: '"overlay-concurrent"', data: { ...server.extensionsOverlay, etag: '"overlay-concurrent"' } };
        }
        return baseServerHook(call);
      };
     const beforeStale = writes(server).length;
      await staleDiscoveryForm.submit(); assert.equal(writes(server).length, beforeStale, 'Concurrent ETag change prevents a write');
      staleForm.document.root.rootsStatus = staleForm.document.root.querySelector('[data-roots-status]'); staleDiscoveryForm.status = staleForm.document.root.rootsStatus;
      assert.match(staleForm.document.root.rootsStatus.textContent, /O destino mudou/);
      const inconsistentForm = await loadHost(rootPath, inventory, server, storage, 'admin', false, { hostSourcePath });
      await inconsistentForm.navigate('#/installer/roots');
      const inconsistent = inconsistentForm.document.root.querySelector('[data-root-discovery="overlay-root"]'); inconsistent.controls.get('confirmed').checked = true;
      server.hook = call => {
        if (call.url.includes('/GetFileByServerRelativePath(') && decodeURIComponent(call.url).includes(`${server.libraryPath}/extensions-host.json`)) {
          if (call.method !== 'GET') assert.fail('Inconsistent metadata/body ETags must not write');
          if (!call.url.includes('/$value')) return { status: 200, etag: '"overlay-metadata"', data: { Exists: true, ServerRelativeUrl: `${server.libraryPath}/extensions-host.json`, ETag: '"overlay-metadata"' } };
          return { status: 200, etag: '"overlay-body"', data: server.extensionsOverlay };
        }
        return baseServerHook(call);
      };
     const beforeInconsistent = writes(server).length;
     await inconsistent.submit(); assert.equal(writes(server).length, beforeInconsistent, 'Inconsistent metadata/body ETags remain separately rejected');
    server.extensionsOverlayETag = '"overlay-1"';
    server.hook = call => {
      if (call.url.includes('/GetFileByServerRelativePath(') && decodeURIComponent(call.url).includes(`${server.libraryPath}/extensions-host.json`)) {
        if (call.method !== 'GET') {
          assert.equal(server.allowExtensionOverlayWrites, true); assert.equal(call.headers['If-Match'], '"overlay-1"');
          server.extensionsOverlay = JSON.parse(new TextDecoder().decode(call.body)); server.extensionsOverlayETag = '"overlay-2"'; return { status: 204, etag: '"overlay-2"', data: null };
        }
        const currentETag = server.extensionsOverlayETag ?? '"overlay-1"';
        return { status: 200, etag: currentETag, data: call.url.includes('/$value') ? server.extensionsOverlay : { Exists: true, ServerRelativeUrl: `${server.libraryPath}/extensions-host.json`, ETag: currentETag } };
      }
      if (call.url.includes('/GetFolderByServerRelativePath(') && decodeURIComponent(call.url).includes(`${server.libraryPath}/uploads`)) return { status: 404, data: {} };
      return baseServerHook(call);
    };
      let guardCalls = 0, receipt;
      const successfulForm = await loadHost(rootPath, inventory, server, storage, 'admin', false, { hostSourcePath, instrumentRoots: true, writeGuardObserved: () => { guardCalls++; }, receiptObserved: value => { receipt = value; } });
    await successfulForm.navigate('#/installer/roots');
     const confirmed = successfulForm.document.root.querySelector('[data-root-discovery="overlay-root"]'); assert.ok(confirmed);
     successfulForm.document.root.rootsStatus = successfulForm.document.root.querySelector('[data-roots-status]');
     confirmed.status = successfulForm.document.root.rootsStatus;
    confirmed.controls.get('confirmed').checked = true; server.allowExtensionOverlayWrites = true;
    const beforeSuccess = writes(server).length;
     await confirmed.submit(); server.allowExtensionOverlayWrites = false;
     assert.equal(writes(server).length, beforeSuccess + 1, 'Confirmed setDiscover performs the guarded PUT');
     assert.match(successfulForm.document.root.rootsStatus.textContent, /Configuração de raízes verificada/);
     const mutation = writes(server).at(-1);
     assert.equal(mutation.method, 'PUT'); assert.equal(mutation.etag, '"overlay-1"');
     assert.equal(server.extensionsOverlay.joomlaDiscoveryRoots.find(root => root.id === 'overlay-root').discover, false);
     assert.equal(receipt?.etag, '"overlay-2"', 'Service receipt exposes the fresh ETag read back from SharePoint');
      assert.ok(guardCalls > 0, 'Synchronous write guard was exercised before transport dispatch');
    assert.equal(successfulForm.diagnostics.some(entry => entry[0] === 'warn'), false);
    server.extensionsOverlay = { format: 'minijoomla-extensions-host-v1', webUrl: server.webUrl, libraryPath: server.libraryPath, ...overlayConfiguration };
     server.extensionsOverlayETag = '"overlay-1"';
    server.hook = call => {
      if (call.url.includes('/GetFileByServerRelativePath(') && decodeURIComponent(call.url).includes(`${server.libraryPath}/extensions-host.json`)) {
        if (call.method !== 'GET') { assert.fail('Public host must not write extensions-host.json'); }
        return { status: 200, etag: '"overlay-1"', data: call.url.includes('/$value') ? server.extensionsOverlay : { Exists: true, ServerRelativeUrl: `${server.libraryPath}/extensions-host.json`, ETag: '"overlay-1"' } };
      }
      return baseServerHook(call);
    };
     let publicFactoryCalls = 0;
     const siteNoWriteFactory = await loadHost(rootPath, inventory, server, storage, 'site', false, { hostSourcePath, instrumentRoots: true, portFactoryObservation: value => { publicFactoryCalls++; server.lastMutationFactory = value.mutationTransportFactory; } });
     assert.equal(publicFactoryCalls, 1, 'The actual public port creation is observed');
     assert.equal(server.lastMutationFactory, undefined, 'Public startup passes no mutationTransportFactory to the created port');
    const publicOverlayCallsBefore = server.calls.filter(call => decodeURIComponent(call.url).includes('extensions-host.json')).length;
    await siteNoWriteFactory.navigate('#/search');
    assert.equal(server.calls.filter(call => decodeURIComponent(call.url).includes('extensions-host.json')).length, publicOverlayCallsBefore, 'Public navigation exposes no API to mutate or reread the read-only extension config');
    server.hook = call => {
      if (call.url.includes('/GetFileByServerRelativePath(') && decodeURIComponent(call.url).includes(`${server.libraryPath}/extensions-host.json`)) {
        if (call.method !== 'GET') assert.fail('Public host must not write extensions-host.json');
        return { status: 200, etag: '"overlay-1"', data: call.url.includes('/$value') ? server.extensionsOverlay : { Exists: true, ServerRelativeUrl: `${server.libraryPath}/extensions-host.json`, ETag: '"overlay-1"' } };
      }
      return baseServerHook(call);
    };
    const overlaySiteInstalled = await loadHost(rootPath, inventory, server, storage, 'site', false, { hostSourcePath });
    assert.equal(overlaySiteInstalled.requests.filter(call => decodeURIComponent(call.url).includes('extensions-host.json')).length, 3, 'Installed site reads metadata, body and metadata confirmation once');
    assert.match(overlaySiteInstalled.document.root.innerHTML, /data-template="cassiopeia"/);
    const overlayStyleLinks = () => overlaySiteInstalled.document.styles.filter(link => Object.hasOwn(link, 'data-mj-module-style')).map(link => link.href);
    assert.deepEqual(overlayStyleLinks(), [`https://tenant.example${overlayRoot}media/mod_example/css/a.css`, `https://tenant.example${overlayRoot}media/mod_example/css/b.css`], 'Overlay styles are ordered and deduplicated across map values and active extensions');
    await overlaySiteInstalled.navigate('#/search');
    assert.deepEqual(overlayStyleLinks(), [`https://tenant.example${overlayRoot}media/mod_example/css/a.css`, `https://tenant.example${overlayRoot}media/mod_example/css/b.css`], 'Internal navigation does not duplicate approved module styles');
    server.extensionsOverlay = null;
    server.hook = baseServerHook;
    for (const kind of ['site', 'admin']) {
      const absent = await loadHost(rootPath, inventory, server, storage, kind, false, { hostSourcePath });
      assert.deepEqual(absent.diagnostics, [], 'Missing overlay has no diagnostic');
      assert.equal(absent.requests.filter(call => decodeURIComponent(call.url).includes('extensions-host.json')).length, 1, 'Missing overlay needs one metadata request');
      if (kind === 'site') assert.deepEqual(absent.document.styles.filter(link => Object.hasOwn(link, 'data-mj-module-style')).map(link => link.href), [`https://tenant.example${embeddedRoot}media/mod_example/css/embedded.css`]);
    }
    server.extensionsOverlay = { format: 'invalid-format', webUrl: server.webUrl, libraryPath: server.libraryPath, ...overlayConfiguration };
    const invalidInstalled = await loadHost(rootPath, inventory, server, storage, 'site', false, { hostSourcePath, allowedWarning: { prefix, code: 'blocked' } });
    assert.equal(invalidInstalled.requests.filter(call => decodeURIComponent(call.url).includes('extensions-host.json')).length, 3, 'Invalid envelope reaches the ETag confirmation before service validation rejects its schema');
    assert.match(invalidInstalled.document.root.innerHTML, /data-template="cassiopeia"/);
    assert.deepEqual(invalidInstalled.document.styles.filter(link => Object.hasOwn(link, 'data-mj-module-style')).map(link => link.href), [`https://tenant.example${embeddedRoot}media/mod_example/css/embedded.css`]);
  } finally { rmSync(hostCopyDir, { recursive: true, force: true }); }
  server.extensionsOverlay = null;
  const rootServer = serverFixture('/'), rootValues = new Map();
  const rootStorage = { getItem: key => rootValues.get(key) ?? null, setItem: (key, value) => rootValues.set(key, String(value)),removeItem:key=>rootValues.delete(key) };
  let rootTransitionError;
  const rootAdmin = await loadHost(rootPath, inventory, rootServer, rootStorage, 'admin', false, { onInstallationTransitionFailure: error => { rootTransitionError = error.stack ?? String(error); } });
  const rootForm = rootAdmin.document.root.querySelector('[data-install-form]'); assert.ok(rootForm); assert.equal(writes(rootServer).length, 0);
  rootForm.controls.get('siteName').value = 'Portal raiz'; rootForm.controls.get('confirmed').checked = true;
  await rootForm.submit();
  assert.equal(rootTransitionError, undefined, `Root web install must initialize the app: ${rootTransitionError}`);
  rootAdmin.clean(); assert.match(rootAdmin.document.root.innerHTML, /Painel de controle/);
  assert.equal(rootServer.lists.size, 8); assert.equal(rootServer.config.webUrl, '/'); assert.equal(rootServer.config.libraryPath, '/SiteAssets/minijoomla');
  const rootCount = writes(rootServer).length, rootSaved = new Map(rootValues);
  rootTransitionError = undefined;
  const rootReload = await loadHost(rootPath, inventory, rootServer, rootStorage, 'admin', false, { onInstallationTransitionFailure: error => { rootTransitionError = error.stack ?? String(error); } });
  assert.equal(rootTransitionError, undefined, `Root web installed admin startup must work: ${rootTransitionError}`);
  normalLoading(rootReload, 'admin');
  await rootReload.navigate('#/media'); assert.match(rootReload.document.root.innerHTML, /data-ext-upload/); assert.match(rootReload.document.root.innerHTML, /Nenhum arquivo/);
  const rootSite = await loadHost(rootPath, inventory, rootServer, rootStorage, 'site');
  normalLoading(rootSite, 'site');
  assert.match(rootSite.document.root.innerHTML, /data-template="cassiopeia"/); assert.match(rootSite.document.root.innerHTML, /Portal raiz/);
  assert.ok(rootServer.calls.every(call => call.url.startsWith('/_api/') && !call.url.includes('//')));
  assert.equal(writes(rootServer).length, rootCount); assert.deepEqual(rootValues, rootSaved);
  assert.ok([...rootServer.lists.values()].every(list => list.ItemCount === 0 && list.rows.length === 0));
  for(const kind of ['admin','site']){
    const wrappedHost=await loadHost(rootPath,inventory,rootServer,rootStorage,kind,true);
    assert.equal(wrappedHost.wrapper.getBoundingClientRect().width,1366,'Actual staged official adapter receives publisher wrapper before CMS mounting');
    assert.ok([...wrappedHost.loaded.keys()].some(path=>path.endsWith('/host/spmiddle-layout/layout.js')));
    assert.equal(writes(rootServer).length,rootCount);assert.deepEqual(rootValues,rootSaved);
    wrappedHost.disposeLayout();assert.equal(wrappedHost.wrapper.getBoundingClientRect().width,966,'pagehide restores only wrapper margins');
  }
  unchanged();
  console.log('Generic installation host: 9 offline contract groups passed; exact staged all payload, real VM modules/REST client/UI submit/reload, root web/media, no browser/editor/tenant acceptance');
}

export async function runGenericInstallationHost() {
  mkdirSync(join(PROJECT, 'tmp'), { recursive: true });
  const base = mkdtempSync(join(PROJECT, 'tmp', 'generic-installation-host-'));
  try {
    const staged = await stageGenericInstallation({ version: '0.1.0', output: `${relative(PROJECT, base).split(sep).join('/')}/release` });
    const child = spawnSync(process.execPath, ['--experimental-vm-modules', '--input-type=module', '-e', `import { verifyGenericInstallationHost } from ${JSON.stringify(import.meta.url)}; await verifyGenericInstallationHost(${JSON.stringify(staged.output)});`], { cwd: staged.output, encoding: 'utf8', timeout: 180000, maxBuffer: 2 * 1024 * 1024 });
    assert.ifError(child.error); assert.equal(child.status, 0, child.stdout + child.stderr);
    assert.ok(child.stdout.includes('Generic installation host: 9 offline contract groups passed;')); process.stdout.write(child.stdout);
    return { groups: 9, browserTested: false, richEditorTested: false, tenantTested: false, stagedTarget: 'all', realSPMiddle: true };
  } finally { rmSync(base, { recursive: true, force: true }); } // Only this invocation's unique fixture.
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { assert.equal(process.argv.length, 2, 'Usage: node scripts/test-generic-installation-host.js'); await runGenericInstallationHost(); }
  catch (error) { console.error(error); process.exitCode = 1; }
}
