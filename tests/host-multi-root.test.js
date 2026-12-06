import assert from 'node:assert/strict';
import { createMountWindow } from '../host-adapters/modern-script-editor/roots-window.js';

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

  console.log('ok - roots window mounts every site root once, delivers late roots, keeps admin unique and isolates per-root failures');
}

if (process.argv[1] && new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href === new URL(import.meta.url).href) {
  try { await runHostMultiRootTests(); }
  catch (error) { console.error(error); process.exitCode = 1; }
}
