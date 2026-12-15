import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { canonicalVisitRoute, createVisitTracker, VISITOR_LOOKUP_INDEX } from '../src/libraries/minijoomla/application/visit-tracker.js';

const SESSION = Object.freeze({ id: 42, name: 'Ana de Teste' });
const NOW = new Date('2026-12-14T11:12:13.000Z');
const item = (values = {}) => ({
  id: 9, authorId: SESSION.id, etag: '"visit-1"', title: SESSION.name,
  primeiraVisita: '2026-12-13T08:00:00.000Z', ultimaVisita: '2026-12-13T08:00:00.000Z',
  ultimaRota: '/', contagemVisitas: 4, ...values
});

function memoryPorts({ initial = null, query = null } = {}) {
  const state = { row: initial, queries: [], gets: [], creates: [], updates: [], nextTag: 1 };
  const ports = {
    async lookupByAuthor(authorId, options) {
      state.queries.push({ authorId, options });
      return query ? query(authorId, options, state) : {
        items: state.row ? [state.row] : [], complete: true, truncated: false,
        appliedLimit: 2, filter: { AuthorId: authorId },
        descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true }
      };
    },
    async get(id) {
      state.gets.push(id);
      if (!state.row || state.row.id !== id) throw new Error('not found');
      return { ...state.row };
    },
    async create(payload) {
      state.creates.push(payload);
      state.row = item({ ...payload, id: 10, etag: '"visit-created"' });
      return { accepted: true };
    },
    async update(id, patch, options) {
      state.updates.push({ id, patch, options });
      assert.equal(options.etag, state.row.etag);
      state.row = { ...state.row, ...patch, etag: `"visit-${++state.nextTag + 1}"` };
      return { accepted: true };
    }
  };
  return { state, ports };
}

test('creates a visitor row with canonical route and no client-authored identity', async () => {
  const { state, ports } = memoryPorts();
  const tracker = createVisitTracker({ visitors: ports, now: () => NOW, warn: assert.fail });
  const result = await tracker.recordPageLoad({ route: '#/article/annual-report?search=secret#part', session: SESSION });

  assert.equal(result.status, 'recorded');
  assert.equal(state.queries.length, 2, 'lookup before create and complete create reconciliation');
  assert.deepEqual(state.queries[0], { authorId: SESSION.id, options: { limit: 2 } });
  assert.deepEqual(VISITOR_LOOKUP_INDEX, { name: 'visitorsByAuthor', fields: ['AuthorId'] });
  assert.deepEqual(state.creates, [{
    title: SESSION.name, primeiraVisita: NOW.toISOString(), ultimaVisita: NOW.toISOString(),
    ultimaRota: '/article/annual-report', contagemVisitas: 1
  }]);
  for (const payload of [...state.creates, ...state.updates.map(write => write.patch)]) {
    for (const forbidden of ['author', 'authorId', 'Author', 'AuthorId', 'pessoaId', 'PessoaId']) {
      assert.equal(Object.hasOwn(payload, forbidden), false);
    }
  }
});

test('missing or malformed session quietly skips without querying or warning', async () => {
  const { state, ports } = memoryPorts();
  const warnings = [];
  const tracker = createVisitTracker({ visitors: ports, warn: (...args) => warnings.push(args) });
  assert.deepEqual(await tracker.recordPageLoad({ route: '/', session: { name: SESSION.name } }), {
    status: 'skipped', reason: 'missing-session'
  });
  assert.deepEqual(await tracker.recordPageLoad({ route: '/', session: { id: 0, name: SESSION.name } }), {
    status: 'skipped', reason: 'missing-session'
  });
  assert.deepEqual(await tracker.recordPageLoad({ route: '/', session: { id: '42', name: SESSION.name } }), {
    status: 'skipped', reason: 'missing-session'
  });
  assert.deepEqual(await tracker.recordPageLoad({ route: '/', session: { id: 42.5, name: SESSION.name } }), {
    status: 'skipped', reason: 'missing-session'
  });
  assert.deepEqual(await tracker.recordPageLoad({ route: '/', session: { id: Number.MAX_SAFE_INTEGER + 1, name: SESSION.name } }), {
    status: 'skipped', reason: 'missing-session'
  });
  assert.equal(state.queries.length, 0);
  assert.equal(warnings.length, 0);
});

test('one tracker instance shares the same page-load attempt across duplicate concurrent calls', async () => {
  const { state, ports } = memoryPorts();
  let unblock;
  const wait = new Promise(resolve => { unblock = resolve; });
  const lookup = ports.lookupByAuthor;
  ports.lookupByAuthor = async (...args) => { await wait; return lookup(...args); };
  const tracker = createVisitTracker({ visitors: ports, now: () => NOW, warn: assert.fail });
  const first = tracker.recordPageLoad({ route: '/', session: SESSION });
  const second = tracker.recordPageLoad({ route: '/search?q=private', session: SESSION });
  assert.equal(first, second, 'the second call must not initiate a different visit');
  unblock();
  assert.deepEqual(await Promise.all([first, second]), [{ status: 'recorded' }, { status: 'recorded' }]);
  assert.equal(state.creates.length, 1);
  assert.equal(state.queries[0].authorId, SESSION.id);
  assert.equal(state.creates[0].ultimaRota, '/');
});

test('existing visits preserve first visit and increment after fresh ETag readback', async () => {
  const original = item();
  const { state, ports } = memoryPorts({ initial: original });
  const tracker = createVisitTracker({ visitors: ports, now: () => NOW, warn: assert.fail });
  const result = await tracker.recordPageLoad({ route: '/category/noticias', session: SESSION });
  assert.equal(result.status, 'recorded');
  assert.equal(state.gets.length, 2, 'fresh read before write and authoritative post-write readback');
  assert.deepEqual(state.updates, [{
    id: original.id,
    patch: {
      title: SESSION.name, ultimaVisita: NOW.toISOString(), ultimaRota: '/category/noticias',
      contagemVisitas: 5
    },
    options: { etag: original.etag }
  }]);
  assert.equal(state.row.primeiraVisita, original.primeiraVisita);
});

test('412 is retried once only after complete reread and fresh ETag; repeated 412 is bounded', async () => {
  for (const secondConflict of [false, true]) {
    const { state, ports } = memoryPorts({ initial: item() });
    const update = ports.update;
    ports.update = async (...args) => {
      if (state.updates.length < (secondConflict ? 2 : 1)) {
        state.updates.push({ id: args[0], patch: args[1], options: args[2] });
        // Another tab wins. The next write must use this full new state/ETag.
        state.row = { ...state.row, contagemVisitas: 7, etag: '"visit-other-tab"' };
        throw Object.assign(new Error('precondition failed'), { status: 412 });
      }
      return update(...args);
    };
    const warnings = [];
    const tracker = createVisitTracker({ visitors: ports, now: () => NOW, warn: (...args) => warnings.push(args) });
    const result = await tracker.recordPageLoad({ route: '/tags', session: SESSION });
    assert.equal(result.status, secondConflict ? 'conflict' : 'recorded');
    assert.equal(state.updates.length, secondConflict ? 2 : 2);
    if (!secondConflict) {
      assert.equal(state.updates[1].options.etag, '"visit-other-tab"');
      assert.equal(state.updates[1].patch.contagemVisitas, 8, 'retry increments the newly-read counter');
    }
    assert.equal(state.gets.length, secondConflict ? 2 : 3);
    assert.equal(state.creates.length, 0);
    assert.deepEqual(warnings, secondConflict ? [['Registro de visita indisponível.']] : []);
  }
});

test('ambiguous create does one complete readback and never blindly creates again', async () => {
  const { state, ports } = memoryPorts();
  ports.create = async payload => {
    state.creates.push(payload);
    throw new Error('response lost');
  };
  const warnings = [];
  const tracker = createVisitTracker({ visitors: ports, now: () => NOW, warn: (...args) => warnings.push(args) });
  const result = await tracker.recordPageLoad({ route: '/', session: SESSION });
  assert.equal(result.status, 'uncertain');
  assert.equal(state.creates.length, 1);
  assert.equal(state.queries.length, 2, 'initial lookup and one reconciliation read');
  assert.deepEqual(warnings, [['Registro de visita indisponível.']]);
});

test('lost create ACK can reconcile only with a complete bounded indexed lookup and exact AuthorId row', async () => {
  const { state, ports } = memoryPorts();
  ports.create = async payload => {
    state.creates.push(payload);
    state.row = item({ ...payload, id: 10, etag: '"visit-created"' });
    throw new Error('response lost after create');
  };
  const tracker = createVisitTracker({ visitors: ports, now: () => NOW, warn: assert.fail });
  assert.equal((await tracker.recordPageLoad({ route: '/', session: SESSION })).status, 'recorded');
  assert.equal(state.creates.length, 1);
  assert.equal(state.queries.length, 2);
  assert.equal(state.queries[1].authorId, 42);
});

test('author mismatch, duplicate rows, and incomplete queries block writes', async () => {
  for (const query of [
    () => ({ items: [], complete: true }), // no descriptor or proof of executed filter/limit
    () => ({ items: [], complete: true, truncated: true, appliedLimit: 2, filter: { AuthorId: 42 }, descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true } }),
    () => ({ items: [], complete: true, truncated: false, appliedLimit: 1, filter: { AuthorId: 42 }, descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true } }),
    () => ({ items: [], complete: true, truncated: false, appliedLimit: 2, filter: { AuthorId: 43 }, descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true } }),
    () => ({ items: [], complete: true, truncated: false, appliedLimit: 2, filter: { AuthorId: 42, Title: 'false-proof' }, descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true } }),
    () => ({ items: [], complete: true, truncated: false, appliedLimit: 2, filter: { AuthorId: 42 }, descriptor: { indexName: 'invented', fields: ['AuthorId'], effective: true } }),
    () => ({ items: [], complete: true, truncated: false, appliedLimit: 2, filter: { AuthorId: 42 }, descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: false } }),
    () => ({ items: [item(), item({ id: 10 }), item({ id: 11 })], complete: true, truncated: false, appliedLimit: 2, filter: { AuthorId: 42 }, descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true } }),
    () => ({ items: [item({ authorId: 88 })], complete: true, truncated: false, appliedLimit: 2, filter: { AuthorId: 42 }, descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true } }),
    () => ({ items: [item(), item({ id: 10 })], complete: true, truncated: false, appliedLimit: 2, filter: { AuthorId: 42 }, descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true } })
  ]) {
    const { state, ports } = memoryPorts({ query });
    const warnings = [];
    const tracker = createVisitTracker({ visitors: ports, now: () => NOW, warn: (...args) => warnings.push(args) });
    const result = await tracker.recordPageLoad({ route: '/', session: SESSION });
    assert.notEqual(result.status, 'recorded');
    assert.equal(state.creates.length, 0);
    assert.equal(state.updates.length, 0);
    assert.deepEqual(warnings, [['Registro de visita indisponível.']]);
  }

  const { state, ports } = memoryPorts({ initial: item() });
  ports.get = async id => ({ ...item({ id, authorId: 88 }) });
  const tracker = createVisitTracker({ visitors: ports, now: () => NOW, warn: () => {} });
  assert.equal((await tracker.recordPageLoad({ route: '/', session: SESSION })).status, 'conflict');
  assert.equal(state.updates.length, 0, 'get must revalidate authoritative author identity');
});

test('create ACK followed by incomplete, mismatched, or duplicate reconciliation stays uncertain and never reposts', async () => {
  for (const [invalidReconcile, expectedStatus] of [
    [() => ({ items: [], complete: true }), 'uncertain'],
    [() => ({ items: [item({ authorId: 88 })], complete: true, truncated: false, appliedLimit: 2, filter: { AuthorId: 42 }, descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true } }), 'conflict'],
    [() => ({ items: [item(), item({ id: 10 })], complete: true, truncated: false, appliedLimit: 2, filter: { AuthorId: 42 }, descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true } }), 'uncertain']
  ]) {
    let queryCount = 0;
    const { state, ports } = memoryPorts({ query: (authorId, options, shared) => {
      queryCount++;
      return queryCount === 1
        ? { items: [], complete: true, truncated: false, appliedLimit: 2, filter: { AuthorId: authorId }, descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true } }
        : invalidReconcile();
    } });
    const warnings = [];
    const tracker = createVisitTracker({ visitors: ports, now: () => NOW, warn: (...args) => warnings.push(args) });
    const result = await tracker.recordPageLoad({ route: '/', session: SESSION });
    assert.equal(result.status, expectedStatus);
    assert.equal(state.creates.length, 1);
    assert.equal(queryCount, 2, 'only one post-create reconciliation query');
    assert.deepEqual(warnings, [['Registro de visita indisponível.']]);
  }
});

test('canonical route policy rejects hostile inputs and strips arbitrary query/fragment', () => {
  assert.equal(canonicalVisitRoute('#/article/safe-alias?x=hostile#fragment'), '/article/safe-alias');
  assert.equal(canonicalVisitRoute('/?arbitrary=query'), '/');
  for (const route of [
    '//evil.example/path', 'https://evil.example/', '/article/%2e%2e', '/article/a/b',
    '/article/a\\b', '/article/UpperCase', `/article/${'a'.repeat(101)}`,
    `/${'x'.repeat(121)}`, '/unknown/path', '/category/a%2fb'
  ]) assert.equal(canonicalVisitRoute(route), null, `route must be rejected: ${route}`);

  const { state, ports } = memoryPorts();
  const tracker = createVisitTracker({ visitors: ports, now: () => NOW, warn: assert.fail });
  return tracker.recordPageLoad({ route: '/article/%2e%2e', session: SESSION }).then(result => {
    assert.equal(result.status, 'skipped');
    assert.equal(state.queries.length, 0);
  });
});

export async function runR06VisitTrackerTests() {
  const result = spawnSync(process.execPath, ['--test', fileURLToPath(import.meta.url)], { encoding: 'utf8', timeout: 30000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
}
