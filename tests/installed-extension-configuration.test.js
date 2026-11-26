import assert from 'node:assert/strict';
import { loadInstalledExtensionConfiguration } from '../src/libraries/minijoomla/application/installed-extension-configuration.js';

const webUrl = '/sites/example';
const baseUrl = `${webUrl}/SiteAssets/extensions/example/1.0.0/`;
const overlay = {
  joomlaDiscoveryRoots: [{ id: 'example', baseUrl, immutable: true, inventoryHash: 'a'.repeat(64) }],
  moduleStyles: { 'example.mod_card': [`${baseUrl}media/css/a.css`, `${baseUrl}media/css/b.css`, `${baseUrl}media/css/a.css`] },
  moduleStyleRevisions: { 'example.mod_card': { [`${baseUrl}modules/mod_card/mod_card.js`]: [`${baseUrl}media/css/a.css`, `${baseUrl}media/css/b.css`, `${baseUrl}media/css/a.css`] } }
};
const fallback = { joomlaDiscoveryRoots: [], moduleStyles: { embedded: [] }, moduleStyleRevisions: {} };
const ready = (configuration = overlay, etag = '"overlay-1"') => ({ status: 'ready', configuration, etag });

function double(result, { error, pending = false } = {}) {
  const state = { calls: 0, options: [], result, error, pending };
  state.service = Object.freeze({
    inspect(options) { state.calls++; state.options.push(options); if (state.pending) return new Promise(() => {}); if (state.error) throw state.error; return Promise.resolve(state.result); },
    add() { state.calls++; return Promise.resolve({ status: 'ready' }); },
    setDiscover() { state.calls++; return Promise.resolve({ status: 'ready' }); }
  });
  return state;
}

async function load(state, warnings = [], options = {}) {
  return loadInstalledExtensionConfiguration({ service: state.service, webUrl, fallback, warn: (...args) => warnings.push(args), ...options });
}

export async function runInstalledExtensionConfigurationTests() {
  {
    const state = double(ready()), warnings = [];
    const loaded = await load(state, warnings);
    assert.equal(state.calls, 1); assert.equal(loaded.source, 'overlay'); assert.equal(loaded.service !== state.service, true);
    assert.deepEqual(loaded.configuration.joomlaDiscoveryRoots[0], { id: 'example', baseUrl, inventoryHash: 'a'.repeat(64), immutable: true, discover: true });
    assert.deepEqual([...loaded.configuration.moduleStyles['example.mod_card']], [`${baseUrl}media/css/a.css`, `${baseUrl}media/css/b.css`]);
    assert.deepEqual([...loaded.configuration.moduleStyleRevisions['example.mod_card'][`${baseUrl}modules/mod_card/mod_card.js`]], [`${baseUrl}media/css/a.css`, `${baseUrl}media/css/b.css`]);
    assert.deepEqual(warnings, []); assert.equal(Object.isFrozen(loaded.service), true);
    await loaded.service.inspect(); assert.equal(state.calls, 1);
    await loaded.service.inspect(); assert.equal(state.calls, 2);
    for (const isCurrent of [() => false, () => { throw new Error('not current'); }]) {
      const staleState = double(ready()), staleLoaded = await load(staleState);
      const stale = await staleLoaded.service.inspect({ isCurrent });
      assert.equal(stale.status, 'unavailable'); assert.equal(stale.etag, null); assert.equal(staleState.calls, 1);
    }
  }
  {
    const state = double(ready({ joomlaDiscoveryRoots: [], moduleStyles: {}, moduleStyleRevisions: {} }, null)), warnings = [];
    const loaded = await load(state, warnings);
    assert.equal(loaded.source, 'fallback'); assert.deepEqual(loaded.configuration, fallback); assert.deepEqual(warnings, []);
    await loaded.service.inspect(); assert.equal(state.calls, 1, 'Absent overlay snapshot is reused by the panel');
  }
  for (const status of ['blocked', 'unavailable']) {
    const state = double({ status }), warnings = [];
    const loaded = await load(state, warnings);
    assert.equal(loaded.source, 'fallback'); assert.deepEqual(loaded.configuration, fallback);
    assert.equal(warnings.length, 1); assert.equal(warnings[0][1], status);
    await loaded.service.inspect(); assert.equal(state.calls, 2);
  }
  {
    const foreign = structuredClone(overlay); foreign.moduleStyles['example.mod_card'] = ['/foreign.css'];
    const state = double(ready(foreign)), warnings = [];
    const loaded = await load(state, warnings);
    assert.equal(loaded.source, 'fallback'); assert.deepEqual(loaded.configuration, fallback);
    assert.equal(warnings.length, 1); assert.equal(warnings[0][1], 'invalid-configuration');
    await loaded.service.inspect(); assert.equal(state.calls, 2);
  }
  {
    const state = double(null, { error: Object.assign(new Error('sensitive token payload'), { code: 'transport-error' }) }), warnings = [];
    const loaded = await load(state, warnings);
    assert.equal(loaded.source, 'fallback'); assert.deepEqual(loaded.configuration, fallback);
    assert.equal(warnings.length, 1); assert.equal(warnings[0][1], 'transport-error');
    assert.doesNotMatch(JSON.stringify(warnings), /sensitive|token|payload/);
  }
  {
    const state = double(null, { pending: true }), warnings = [], controller = new AbortController();
    const pending = load(state, warnings, { signal: controller.signal });
    await new Promise(resolve => setTimeout(resolve, 0)); controller.abort();
    const loaded = await pending;
    assert.equal(loaded.source, 'fallback'); assert.deepEqual(loaded.configuration, fallback);
    assert.deepEqual(warnings, []); assert.equal(state.options[0].isCurrent(), false);
    const subsequent = loaded.service.inspect();
    assert.equal(state.calls, 2, 'Aborted inspection is not reused');
    void subsequent;
  }
  {
    const state = double(ready()), controller = new AbortController(); controller.abort();
    const loaded = await load(state, [], { signal: controller.signal });
    assert.equal(loaded.source, 'fallback'); assert.deepEqual(loaded.configuration, fallback);
    assert.equal(state.calls, 0, 'An already-aborted signal never starts inspect');
  }
  for (const method of ['add', 'setDiscover']) {
    const state = double(ready()), loaded = await load(state);
    await loaded.service[method]({}); await loaded.service.inspect();
    assert.equal(state.calls, 3, `${method} invalidates cached inspection before the first inspect`);
  }
  console.log('ok - installed extension configuration: overlay, fallback, privacy-safe errors, deadline cancellation and snapshot reuse');
}
