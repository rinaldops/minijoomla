import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createConfiguredHostVisits, createHostVisitsHook, disposeVisitsWhenPageLeaves } from '../host-adapters/modern-script-editor/host.js';

test('host keeps visits inert by default and never infers opt-in from lists or index fixtures', () => {
  let created = 0;
  const createVisits = () => { created++; throw new Error('must stay inert'); };
  assert.equal(createConfiguredHostVisits({ config: {}, createVisits }), undefined);
  assert.equal(createConfiguredHostVisits({ config: { lists: { visitors: 'existing' } }, createVisits }), undefined);
  assert.equal(createConfiguredHostVisits({ config: { visits: { routes: ['/'] } }, createVisits }), undefined);
  assert.equal(createConfiguredHostVisits({ config: { visits: { enabled: 1, routes: ['/'] } }, createVisits }), undefined);
  assert.equal(createConfiguredHostVisits({ config: { visits: { enabled: true, routes: ['/'] } }, createVisits: undefined }), undefined);
  assert.equal(created, 0);
});

test('explicit abstract config is passed through without discovering/provisioning lists, indexes, or capabilities', () => {
  const config = { visits: { enabled: true, routes: ['/article/guia'] } };
  const calls = [];
  const visits = createConfiguredHostVisits({
    config,
    createVisits(options) { calls.push(options); return { enabled: true, onPageRendered() {} }; },
    webUrl: '/sites/example',
    transportFactory: () => { throw new Error('transport must remain lazy'); }
  });
  assert.equal(visits.enabled, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].config, { visits: config.visits });
  assert.equal(calls[0].listRefs, undefined);
  assert.equal(calls[0].capabilities, undefined);
  assert.equal(calls[0].webUrl, '/sites/example');
  assert.equal(typeof calls[0].transportFactory, 'function');
});

test('public callback forwards only exact {route, session:{name,id}} for valid sessions, fail-open void', async () => {
  const calls = [];
  const visits = { onPageRendered(input) { calls.push(input); return Promise.resolve({ status: 'unavailable' }); } };
  const callback = createHostVisitsHook(visits, assert.fail);
  assert.equal(callback({ route: '/article/guia', session: { name: 'Conta', id: 42, email: 'private@example.test' } }), undefined);
  await Promise.resolve();
  assert.deepEqual(calls, [{ route: '/article/guia', session: { name: 'Conta', id: 42 } }]);
  for (const session of [undefined, { name: 'Conta', id: 0 }, { name: 'Conta', id: Number.MAX_SAFE_INTEGER + 1 }, { name: ' ', id: 42 }, { name: 'x'.repeat(256), id: 42 }]) {
    callback({ route: '/arbitrary?private=1', session });
  }
  callback({ route: '/article/guia', session: Object.defineProperty({}, 'id', { get() { throw new Error('must not invoke getter'); } }) });
  assert.equal(calls.length, 1);
});

test('callback failures warn with one constant and do not reject or leak route/session data', async () => {
  const warnings = [];
  const callback = createHostVisitsHook({ onPageRendered() { return Promise.reject(new Error('private transport detail')); } }, (...args) => warnings.push(args));
  assert.equal(callback({ route: '/article/private', session: { name: 'Secret Name', id: 11 } }), undefined);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(warnings, [['MINIJOOMLA: registro R-06 indisponível.']]);
  assert.equal(createHostVisitsHook({ onPageRendered() { throw new Error('private'); } }, (...args) => warnings.push(args))({ route: '/', session: { name: 'Conta', id: 1 } }), undefined);
  assert.equal(warnings.length, 2);
});

test('pagehide cleanup preserves bfcache and disposes once on final departure', () => {
  const listeners = new Map();
  const target = {
    addEventListener(name, listener) { listeners.set(name, listener); },
    removeEventListener(name, listener) { if (listeners.get(name) === listener) listeners.delete(name); }
  };
  let disposed = 0;
  const visits = { dispose() { disposed++; } };
  disposeVisitsWhenPageLeaves(visits, target);
  const listener = listeners.get('pagehide');
  listener({ persisted: true });
  assert.equal(disposed, 0);
  listener({ persisted: false });
  listener({ persisted: false });
  assert.equal(disposed, 1);
  assert.equal(listeners.has('pagehide'), false);
});

export async function runR06HostOptInTests() {
  const result = spawnSync(process.execPath, ['--test', fileURLToPath(import.meta.url)], { encoding: 'utf8', timeout: 30000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
}
