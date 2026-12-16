import assert from 'node:assert/strict';
import { createMountWindow, createSharedExtensionsReader, disableSpaInterception } from '../host-adapters/modern-script-editor/roots-window.js';
import { createHostComponentPorts, createHostIdentityPort } from '../host-adapters/modern-script-editor/host.js';

function documentDouble() {
  const links = [];
  return {
    body: { innerHTML: '' }, documentElement: {}, baseURI: 'https://site.invalid/examples/index.html',
    head: { appendChild: (link) => links.push(link) }, createElement: () => ({ setAttribute(name, value) { this[name] = value; }, remove() { links.splice(links.indexOf(this), 1); } }), links
  };
}

const MOUNTED = 'data-minijoomla-mounted';

class RecordingObserver {
  constructor() { this.callbacks = new Set(); this.observations = []; this.connected = false; }
  observe(target, options) { this.connected = true; this.observations.push({ target, options }); }
  disconnect() { this.connected = false; this.callbacks.clear(); }
  trigger() { for (const callback of this.callbacks) callback([]); }
}

function fakeDocument({ siteRoots = [], adminRoot = null } = {}) {
  const state = { siteRoots, adminRoot };
  return {
    documentElement: {},
    get siteRoots() { return state.siteRoots; },
    set siteRoots(value) { state.siteRoots = value; },
    querySelectorAll: (selector) => selector === '[data-minijoomla-site]' ? [...state.siteRoots] : [],
    querySelector: (selector) => selector === '[data-minijoomla-admin-root]' ? state.adminRoot : null
  };
}

function fakeRoot(attributes = {}) {
  const stored = new Map(Object.entries(attributes));
  return {
    matches: (selector) => selector === '[data-minijoomla-site]',
    hasAttribute: (name) => stored.has(name),
    setAttribute: (name, value) => { stored.set(name, value); },
    getAttribute: (name) => stored.has(name) ? stored.get(name) : null,
    innerHTML: ''
  };
}

export async function runHostMultiRootTests() {

  // Ports de exclusão e identidade são opcionais, aprovadas pela composição,
  // e nunca criam transporte nem repetem uma escrita incerta.
  {
    const etags = new Map([['1', '"v1"'], ['2', '"v1"']]);
    let deleteCalls = 0;
    let receivedDelete;
    let receivedSignal;
    const listAdapter = {
      async read() { return { items: [], complete: true }; },
      async create() { return { id: 'new' }; },
      async update(source, id, patch, { etag } = {}) {
        if (etags.get(String(id)) !== etag) throw Object.assign(new Error('stale'), { code: 'concurrency-conflict', status: 412 });
        etags.set(String(id), '"v2"');
        return { etag: '"v2"' };
      },
      async delete(source, id, { etag, signal } = {}) {
        deleteCalls += 1;
        receivedDelete = { source, id: String(id), etag };
        if (id === 'uncertain') throw Object.assign(new Error('network detail'), { code: 'network-error' });
        if (id === 'uncertain-type') throw new TypeError('network private detail');
        if (id === 'uncertain-server') throw Object.assign(new Error('server detail'), { status: 503 });
        const current = etags.get(String(id));
        if (!current) throw Object.assign(new Error('missing'), { code: 'not-found', status: 404 });
        if (current !== etag) throw Object.assign(new Error('stale'), { code: 'concurrency-conflict', status: 412 });
        receivedSignal = signal;
        etags.delete(String(id));
        return undefined;
      }
    };
    const identity = createHostIdentityPort({ Id: 41, Title: 'Private name', Email: 'private@example.invalid' });
    const ports = createHostComponentPorts({ lists: listAdapter, identity });
    assert.deepEqual(await ports.identity.getCurrentUser(), { id: 41 }, 'backend identity exposes only its validated numeric id');
    assert.equal(Object.hasOwn(await ports.identity.getCurrentUser(), 'Email'), false, 'identity drops personal fields');

    const callsBeforeInvalid = deleteCalls;
    for (const etag of [undefined, '*', 'W/"v1"', 'v1']) {
      await assert.rejects(() => ports.lists.delete('Domain', '1', { etag }),
        (error) => error.code === 'etag-required', 'missing, wildcard, weak, and unquoted ETags are refused locally');
    }
    assert.equal(deleteCalls, callsBeforeInvalid, 'invalid ETags never reach the injected backend');

    const controller = new AbortController();
    assert.equal(await ports.lists.delete('Domain', '1', { etag: '"v1"', signal: controller.signal }), undefined, '204-style acknowledgement is preserved');
    assert.equal(receivedSignal, controller.signal, 'abort signal is forwarded unchanged');
    assert.deepEqual(receivedDelete, { source: 'Domain', id: '1', etag: '"v1"' }, 'approved source, item id, and exact strong ETag are forwarded');
    await listAdapter.update('Domain', '2', {}, { etag: '"v1"' });
    await assert.rejects(() => ports.lists.delete('Domain', '2', { etag: '"v1"' }),
      (error) => error.code === 'concurrency-conflict' && error.status === 412, 'stale exact ETag preserves the backend conflict');
    await assert.rejects(() => ports.lists.delete('Domain', 'missing', { etag: '"v1"' }),
      (error) => error.code === 'not-found' && error.status === 404, 'definite 404 is not converted into success');

    const beforeUncertain = deleteCalls;
    await assert.rejects(() => ports.lists.delete('Domain', 'uncertain', { etag: '"v1"' }),
      (error) => error.code === 'write-uncertain' && !/network detail/.test(error.message), 'transport failure is surfaced with safe uncertainty wording');
    await assert.rejects(() => ports.lists.delete('Domain', 'uncertain-type', { etag: '"v1"' }),
      (error) => error.code === 'write-uncertain' && !/private detail/.test(error.message), 'unclassified network TypeError is also uncertain');
    await assert.rejects(() => ports.lists.delete('Domain', 'uncertain-server', { etag: '"v1"' }),
      (error) => error.code === 'write-uncertain' && !/server detail/.test(error.message), '5xx response is uncertain and sanitized');
    assert.equal(deleteCalls, beforeUncertain + 3, 'uncertain writes are never replayed');

    const withoutOptionalPorts = createHostComponentPorts({ lists: {
      read: async () => ({ items: [], complete: true }), create: async () => ({}), update: async () => ({})
    } });
    assert.equal(withoutOptionalPorts.lists.delete, undefined, 'missing host deletion capability remains absent');
    assert.equal(withoutOptionalPorts.identity, undefined, 'missing host identity capability remains absent');
    assert.equal(createHostIdentityPort({ Id: '41' }), undefined, 'identity is absent when the backend id is not a validated integer');
    const malformedIdentity = createHostComponentPorts({ identity: { getCurrentUser: async () => ({ id: '41' }) } });
    await assert.rejects(() => malformedIdentity.identity.getCurrentUser(), (error) => error.code === 'identity-unavailable');
    await assert.rejects(() => createHostComponentPorts({ identity: { getCurrentUser: async () => { throw new Error('backend private detail'); } } }).identity.getCurrentUser(),
      (error) => error.code === 'identity-unavailable' && !/private detail/.test(error.message), 'identity failure is explicit without leaking backend details');
  }

  // Todas as raízes presentes são montadas, cada uma exatamente uma vez, marcadas
  // com data-minijoomla-mounted; a raiz do painel continua única.
  {
    const mounted = [];
    const a = fakeRoot(), b = fakeRoot();
    const admin = { ...fakeRoot(), matches: (selector) => selector === '[data-minijoomla-admin-root]' };
    const documentRef = fakeDocument({ siteRoots: [a, b], adminRoot: admin });
    const count = await createMountWindow({ documentRef, MutationObserverRef: undefined }).run(async (root) => { mounted.push(root); });
    assert.equal(count, 3, 'two site roots plus the single admin root');
    assert.deepEqual(mounted, [a, b, admin], 'every root mounted exactly once, in document order');
    assert.equal(a.hasAttribute(MOUNTED), true, 'site root marked as mounted');
    assert.equal(admin.hasAttribute(MOUNTED), true, 'admin root marked as mounted');
    // Segunda janela: nada é montado de novo.
    const again = await createMountWindow({ documentRef, MutationObserverRef: undefined }).run(async (root) => { mounted.push(root); });
    assert.equal(again, 0, 'already mounted roots are skipped');
    assert.equal(mounted.length, 3, 'no duplicate mounts');
  }

  // Raiz que aparece DEPOIS: o observer entrega a raiz tardia dentro da janela.
  {
    const mounted = [];
    const initial = fakeRoot();
    const documentRef = fakeDocument({ siteRoots: [initial] });
    const observer = new RecordingObserver();
    const window = createMountWindow({
      documentRef, MutationObserverRef: class { constructor(callback) { observer.callbacks.add(callback); } observe(...args) { observer.observations.push(args); } disconnect() { observer.disconnect(); } },
      setTimeoutRef: (resolve) => setTimeout(resolve, 30), clearTimeoutRef: (timer) => clearTimeout(timer)
    });
    const done = window.run(async (root) => { mounted.push(root); });
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(mounted, [initial], 'initial root mounted immediately');
    const late = fakeRoot();
    documentRef.siteRoots = [initial, late];
    observer.trigger();
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(mounted, [initial, late], 'late root mounted within the window');
    const finished = await done;
    assert.equal(finished, 2, 'window mounted both roots');
  }

  // Observer que dispara depois do prazo não remonta nada: a janela fechou.
  {
    const mounted = [];
    const initial = fakeRoot();
    const documentRef = fakeDocument({ siteRoots: [initial] });
    const observer = new RecordingObserver();
    const window = createMountWindow({
      documentRef, MutationObserverRef: class { constructor(callback) { observer.callbacks.add(callback); } observe(...args) { observer.observations.push(args); } disconnect() { observer.disconnect(); } },
      setTimeoutRef: (resolve) => setTimeout(resolve, 10), clearTimeoutRef: (timer) => clearTimeout(timer)
    });
    await window.run(async (root) => { mounted.push(root); });
    const extra = fakeRoot();
    documentRef.siteRoots = [initial, extra];
    observer.trigger();
    assert.equal(extra.hasAttribute(MOUNTED), false, 'window closed: late root never reserved');
    assert.deepEqual(mounted, [initial]);
  }

  // A falha de uma raiz não impede as outras: só a raiz com falha é reportada.
  {
    const alerts = [];
    const mounted = [];
    const a = fakeRoot(), b = fakeRoot();
    const documentRef = fakeDocument({ siteRoots: [a, b] });
    const onRootError = ({ root, error }) => alerts.push({ root, error });
    await createMountWindow({ documentRef, MutationObserverRef: undefined, onRootError }).run(async (root) => {
      mounted.push(root);
      if (root === a) throw new TypeError('boom');
    });
    assert.deepEqual(mounted, [a, b], 'both roots ran their mount callback');
    assert.deepEqual(alerts.map(({ root, error }) => ({ root, message: error.message })), [{ root: a, message: 'boom' }], 'only the failing root is reported');
    // Sem notificador externo, o padrão marca a raiz com o alerta do host sem lançar.
    const failed = fakeRoot();
    const errorThrown = new Error('x');
    await createMountWindow({ documentRef: fakeDocument({ siteRoots: [failed] }), MutationObserverRef: undefined }).run(async () => { throw errorThrown; });
    assert.equal(failed.getAttribute('role'), 'alert', 'default error renders the host alert on the failed root');
    assert.equal(failed.innerHTML, '', 'alert uses textContent semantics in the default handler contract');
  }

  // Sem querySelectorAll disponível: nenhuma raiz, sem quebrar o host.
  {
    const mounted = [];
    const count = await createMountWindow({ documentRef: { documentElement: {}, querySelector: () => null }, MutationObserverRef: undefined }).run(async (root) => { mounted.push(root); });
    assert.equal(count, 0);
    assert.deepEqual(mounted, []);
  }

  // Callback ausente recusa sem montar nada.
  await assert.rejects(() => createMountWindow({ documentRef: fakeDocument(), MutationObserverRef: undefined }).run(undefined), TypeError);

  // 0.17.33: a raiz header recebe as extensões instaladas (antes recebia null) e
  // compartilha a leitura com o footer: uma leitura por página.
  {
    const reads = [];
    const read = (options) => { reads.push(options); return Promise.resolve({ configuration: { reads: reads.length } }); };
    const header = fakeRoot({ 'data-minijoomla-scope': 'header' });
    const footer = fakeRoot({ 'data-minijoomla-scope': 'footer' });
    const headerOnly = createSharedExtensionsReader({ read, documentRef: fakeDocument({ siteRoots: [header] }) });
    const headerExtensions = headerOnly(header);
    assert.ok(headerExtensions instanceof Promise, 'header root receives the installed extensions');
    assert.deepEqual(reads, [{ writable: false }], 'header alone reads once, read-only');

    reads.length = 0;
    const hybrid = createSharedExtensionsReader({ read, documentRef: fakeDocument({ siteRoots: [header, footer] }) });
    const fromHeader = hybrid(header);
    const fromFooter = hybrid(footer);
    assert.equal(fromHeader, fromFooter, 'header and footer share the same read');
    assert.equal(reads.length, 1, 'hybrid page with header and footer reads once');

    // Com o painel na página, a leitura única já usa o guard de escrita.
    reads.length = 0;
    const admin = { ...fakeRoot(), matches: (selector) => selector === '[data-minijoomla-admin-root]' };
    const withAdmin = createSharedExtensionsReader({ read, documentRef: fakeDocument({ siteRoots: [header], adminRoot: admin }) });
    assert.equal(withAdmin(header), withAdmin(admin), 'header and admin share the same read');
    assert.deepEqual(reads, [{ writable: true }], 'one writable read when the admin root is present');

    assert.throws(() => createSharedExtensionsReader({}), TypeError, 'read function is required');
  }

  // 0.17.34: links para OUTRO documento recebem data-interception="off" (o
  // SharePoint deixa de fazer navegação SPA, que deixava as raízes da página
  // nova sem montar); links do próprio documento ficam como estão.
  {
    const anchor = (href, attributes = {}) => {
      const stored = new Map(Object.entries({ href, ...attributes }));
      return { nodeType: 1, matches: (selector) => selector === 'a' || (selector === 'a[href]' && stored.has('href')), querySelectorAll: () => [],
        getAttribute: (name) => stored.has(name) ? stored.get(name) : null, hasAttribute: (name) => stored.has(name),
        setAttribute: (name, value) => { stored.set(name, value); }, removeAttribute: (name) => { stored.delete(name); } };
    };
    const locationRef = new URL('https://tenant.example/teams/site/SitePages/NossoTime.aspx?v=1#topo');
    const links = {
      home: anchor('/teams/site/SitePages/Default.aspx#/'),
      route: anchor('https://tenant.example/teams/site/SitePages/Default.aspx#/article/institucional'),
      absolute: anchor('https://tenant.example/teams/site/SitePages/Outra.aspx'),
      samePage: anchor('/teams/site/sitepages/nossotime.aspx#/x'),
      samePageReload: anchor('https://tenant.example/teams/site/SitePages/NossoTime.aspx'),
      hashOnly: anchor('#/article/x'),
      mail: anchor('mailto:alguem@example.invalid'),
      explicit: anchor('/teams/site/SitePages/Default.aspx', { 'data-interception': 'on' })
    };
    let callback = null;
    const observed = [];
    class FakeObserver { constructor(fn) { callback = fn; } observe(target, options) { observed.push([target, options]); } disconnect() { callback = null; } }
    const root = { nodeType: 1, matches: () => false, querySelectorAll: () => Object.values(links) };
    const dispose = disableSpaInterception({ root, locationRef, MutationObserverRef: FakeObserver });
    const flag = (name) => links[name].getAttribute('data-interception');
    assert.equal(flag('home'), 'off', 'home link on another page does a full load');
    assert.equal(flag('route'), 'off', 'absolute route link to Default.aspx does a full load');
    assert.equal(flag('absolute'), 'off', 'absolute link to another page does a full load');
    assert.equal(flag('samePage'), null, 'same document with hash (case-insensitive path) keeps the hash behavior');
    assert.equal(flag('samePageReload'), 'off', 'same page without hash (current menu item) reloads fully');
    assert.equal(flag('hashOnly'), null, 'hash-only link keeps the hash router');
    assert.equal(flag('mail'), null, 'non-http links are left alone');
    assert.equal(flag('explicit'), 'on', 'an explicit data-interception is respected');
    assert.deepEqual(observed[0][1], { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] }, 'observer limited to the root subtree and href changes');
    // Link renderizado depois (troca de rota/conteúdo) e href alterado.
    const late = anchor('/teams/site/SitePages/Default.aspx#/article/late');
    const changed = anchor('#/local');
    callback([{ type: 'childList', addedNodes: [late] }]);
    assert.equal(late.getAttribute('data-interception'), 'off', 'late link is marked');
    changed.setAttribute('href', '/teams/site/SitePages/Default.aspx#/');
    callback([{ type: 'attributes', target: changed, addedNodes: [] }]);
    assert.equal(changed.getAttribute('data-interception'), 'off', 'href changed to another page is marked');
    // NOSSO-TIME-04, achado 2: href que passa de outro documento para hash
    // local perde a marca automática; a marca explícita do autor fica.
    changed.setAttribute('href', 'https://tenant.example/teams/site/SitePages/NossoTime.aspx#/article/a');
    callback([{ type: 'attributes', target: changed, addedNodes: [] }]);
    assert.equal(changed.getAttribute('data-interception'), null, 'own mark removed when the href becomes a local hash');
    changed.setAttribute('href', '/teams/site/SitePages/Default.aspx');
    callback([{ type: 'attributes', target: changed, addedNodes: [] }]);
    assert.equal(changed.getAttribute('data-interception'), 'off', 'marked again when it points to another page');
    changed.removeAttribute('href');
    callback([{ type: 'attributes', target: changed, addedNodes: [] }]);
    assert.equal(changed.getAttribute('data-interception'), null, 'own mark removed when the href is removed');
    links.explicit.setAttribute('href', '#/local');
    callback([{ type: 'attributes', target: links.explicit, addedNodes: [] }]);
    assert.equal(flag('explicit'), 'on', 'author mark is never removed');
    // NOSSO-TIME-05: o autor sobrescreve a marca automática com "on"; ao virar
    // hash local e depois outro documento, o "on" do autor fica.
    const overridden = anchor('/teams/site/SitePages/Default.aspx');
    callback([{ type: 'childList', addedNodes: [overridden] }]);
    assert.equal(overridden.getAttribute('data-interception'), 'off', 'automatic mark applied first');
    overridden.setAttribute('data-interception', 'on');
    overridden.setAttribute('href', '#/local');
    callback([{ type: 'attributes', target: overridden, addedNodes: [] }]);
    assert.equal(overridden.getAttribute('data-interception'), 'on', 'author override survives a local hash');
    overridden.setAttribute('href', '/teams/site/SitePages/Outra.aspx');
    callback([{ type: 'attributes', target: overridden, addedNodes: [] }]);
    assert.equal(overridden.getAttribute('data-interception'), 'on', 'author override survives another page');
    dispose();
    assert.equal(callback, null, 'dispose disconnects the observer');
    assert.doesNotThrow(() => disableSpaInterception({ root: null }), 'no root is a no-op');

    // Achado 1: escape inválido no href não aborta a montagem nem os demais links.
    const broken = anchor('/teams/site/SitePages/50%.aspx');
    const afterBroken = anchor('/teams/site/SitePages/Default.aspx#/');
    const throwing = { nodeType: 1, matches: () => false, getAttribute: () => { throw new Error('x'); }, hasAttribute: () => false };
    const brokenRoot = { nodeType: 1, matches: () => false, querySelectorAll: () => [throwing, broken, afterBroken] };
    assert.doesNotThrow(() => disableSpaInterception({ root: brokenRoot, locationRef, MutationObserverRef: undefined }), 'invalid escape never aborts the mount');
    assert.equal(broken.getAttribute('data-interception'), 'off', 'invalid escape on another page is still classified');
    assert.equal(afterBroken.getAttribute('data-interception'), 'off', 'links after a broken one are still processed');

    // Demais regras: outra origem com o mesmo caminho, a própria Default.aspx
    // absoluta com hash e ausência de MutationObserver.
    const onDefault = new URL('https://tenant.example/teams/site/SitePages/Default.aspx#/');
    const otherOrigin = anchor('https://other.example/teams/site/SitePages/Default.aspx#/');
    const selfRoute = anchor('https://TENANT.example/teams/site/sitepages/default.aspx#/article/a');
    const plainRoot = { nodeType: 1, matches: () => false, querySelectorAll: () => [otherOrigin, selfRoute] };
    assert.equal(typeof disableSpaInterception({ root: plainRoot, locationRef: onDefault, MutationObserverRef: undefined }), 'function', 'without observer it still returns a dispose');
    assert.equal(otherOrigin.getAttribute('data-interception'), 'off', 'same path on another origin is another document');
    assert.equal(selfRoute.getAttribute('data-interception'), null, 'absolute route of the current Default.aspx keeps the hash router');
  }

  console.log('ok - roots window mounts every site root once, delivers late roots, keeps admin unique and isolates per-root failures; header and footer share one extensions read; cross-document links skip SharePoint SPA interception');
}

if (process.argv[1] && new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href === new URL(import.meta.url).href) {
  try { await runHostMultiRootTests(); }
  catch (error) { console.error(error); process.exitCode = 1; }
}
