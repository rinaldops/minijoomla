import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createMiniJoomlaVisits } from '../src/libraries/minijoomla/composition/createMiniJoomlaVisits.js';
import { SHAREPOINT_VISITS_INDEXES } from '../src/libraries/minijoomla/infrastructure/sharepoint-visits-adapter.js';

const FIXED = new Date('2026-12-14T12:00:00.000Z');
const LIST_REFS = Object.freeze({
  visitors: { listPath: "lists/getbytitle('R06-Prova-Visitantes')" },
  reads: { listPath: "lists/getbytitle('R06-Prova-Leituras')" }
});
const descriptor = (indexName, fields) => ({ indexName, fields, effective: true });

function localAdapter() {
  const visitorRows = new Map();
  const readRows = new Map();
  const calls = { visitorQueries: [], visitorCreates: [], visitorUpdates: [], readsQueries: [], readCreates: [], latest: 0, firstReads: 0 };
  let nextVisitorId = 1;
  let nextReadId = 1;
  const visitors = {
    async lookupByAuthor(authorId, options) {
      calls.visitorQueries.push({ authorId, options });
      const row = visitorRows.get(authorId);
      return {
        items: row ? [{ ...row }] : [], complete: true, truncated: false, appliedLimit: 2,
        filter: { AuthorId: authorId }, descriptor: descriptor('visitorsByAuthor', ['AuthorId'])
      };
    },
    async get(id) {
      const row = [...visitorRows.values()].find(candidate => candidate.id === id);
      if (!row) throw new Error('not found');
      return { ...row };
    },
    async create(payload) {
      calls.visitorCreates.push(payload);
      const authorId = calls.visitorQueries.at(-1).authorId;
      visitorRows.set(authorId, {
        id: nextVisitorId++, ...payload, authorId, etag: '"visitor-1"'
      });
    },
    async update(id, patch, options) {
      calls.visitorUpdates.push({ id, patch, options });
      const [authorId, row] = [...visitorRows.entries()].find(([, candidate]) => candidate.id === id);
      visitorRows.set(authorId, { ...row, ...patch, etag: `"visitor-${calls.visitorUpdates.length + 1}"` });
    }
  };
  const reads = {
    async findByAuthorArticle({ authorId, articleAlias, limit }) {
      calls.readsQueries.push({ authorId, articleAlias, limit });
      const row = readRows.get(`${authorId}:${articleAlias}`);
      return {
        items: row ? [{ ...row }] : [], complete: true, truncated: false,
        descriptor: {
          ...descriptor('authorArticle', ['AuthorId', 'ArticleAlias']), appliedLimit: 2,
          filter: { AuthorId: authorId, ArticleAlias: articleAlias }
        }
      };
    },
    async create(payload) {
      calls.readCreates.push(payload);
      const { authorId, articleAlias } = calls.readsQueries.at(-1);
      const row = { id: nextReadId++, ...payload, authorId };
      readRows.set(`${authorId}:${articleAlias}`, row);
      return { id: row.id };
    },
    async readback(id) {
      return [...readRows.values()].find(row => row.id === id);
    }
  };
  const queries = {
    async latestPage() {
      calls.latest++;
      return {
        items: [...visitorRows.values()], complete: true, truncated: false,
        descriptor: { ...descriptor('lastVisit', ['UltimaVisita']), orderBy: 'UltimaVisita desc' }
      };
    },
    async firstReadsPage() {
      calls.firstReads++;
      return {
        items: [...readRows.values()], complete: true, truncated: false,
        descriptor: { ...descriptor('firstReadPeriod', ['DataLeitura']), orderBy: 'DataLeitura asc' }
      };
    }
  };
  return { adapter: { visitors, reads, queries }, calls };
}

test('disabled default does not initialize adapter, transport, or capabilities', async () => {
  let factories = 0;
  const visits = createMiniJoomlaVisits({
    transportFactory() { factories++; throw new Error('must remain inert'); },
    adapterFactory() { factories++; throw new Error('must remain inert'); },
    warn: assert.fail
  });
  assert.equal(visits.enabled, false);
  assert.deepEqual(await visits.onPageRendered({ route: '/', session: { id: 1, name: 'Simulado' } }), {
    status: 'skipped', reason: 'disabled'
  });
  assert.deepEqual(await visits.query.latestVisitors(), { status: 'skipped', reason: 'disabled' });
  assert.equal(factories, 0);
});

test('active SharePoint adapter with missing index capabilities fails before any transport request', async () => {
  let requests = 0;
  let transportFactories = 0;
  const warnings = [];
  const visits = createMiniJoomlaVisits({
    config: { visits: { enabled: true, routes: ['/'] } },
    webUrl: '/sites/r06-fixture',
    listRefs: LIST_REFS,
    capabilities: {},
    transportFactory: () => {
      transportFactories++;
      return { webUrl: '/sites/r06-fixture', request: async () => { requests++; throw new Error('must not dispatch'); } };
    },
    warn: (...args) => warnings.push(args)
  });
  const result = await visits.onPageRendered({ route: '/', session: { id: 42, name: 'Simulada' } });
  assert.equal(result.status, 'rendered');
  assert.equal(result.visit.status, 'unavailable');
  assert.equal(transportFactories, 1);
  assert.equal(requests, 0);
  assert.deepEqual(warnings, [['Registro R-06 indisponível.']]);
});

test('composition wires the real R-06 adapter to a local fake transport and explicit simulated index capabilities', async () => {
  const webUrl = '/sites/r06-composition-fixture';
  const visitorItems = `${webUrl}/_api/web/${LIST_REFS.visitors.listPath}/items`;
  const readItems = `${webUrl}/_api/web/${LIST_REFS.reads.listPath}/items`;
  const requests = [];
  let visitorRow;
  let readRow;
  let nextId = 1;
  const capabilities = Object.fromEntries(Object.values(SHAREPOINT_VISITS_INDEXES).map(index => [index.name, {
    // This is local simulated readback metadata for this test only, never evidence of production index state.
    approved: true, effective: true, source: 'sharepoint-readback', indexName: index.name, fields: [...index.fields]
  }]));
  const visits = createMiniJoomlaVisits({
    config: { visits: { enabled: true, routes: ['/article/guia'] } },
    webUrl,
    listRefs: LIST_REFS,
    capabilities,
    transportFactory: () => ({
      webUrl,
      async request(path, options) {
        requests.push({ path, options });
        if (path.startsWith(`${visitorItems}?`)) return {
          status: 200, data: { value: visitorRow ? [{ ...visitorRow }] : [] }
        };
        if (path.startsWith(`${readItems}?`)) return {
          status: 200, data: { value: readRow ? [{ ...readRow }] : [] }
        };
        if (path === visitorItems && options.method === 'POST') {
          visitorRow = {
            Id: nextId++, ...options.body, AuthorId: 501, 'odata.etag': '"visitor-fixture"'
          };
          return { status: 201, data: visitorRow };
        }
        if (path === readItems && options.method === 'POST') {
          readRow = {
            Id: nextId++, ...options.body, AuthorId: 501, 'odata.etag': '"read-fixture"'
          };
          return { status: 201, data: readRow };
        }
        if (path === `${readItems}(1)?$select=${encodeURIComponent('Id,Title,AuthorId,ArticleAlias,DataLeitura')}`) {
          return { status: 200, data: readRow, etag: '"read-fixture"' };
        }
        return { status: 500, data: { error: 'unexpected local fixture call' } };
      }
    }),
    now: () => FIXED,
    warn: assert.fail
  });

  const result = await visits.onPageRendered({ route: '/article/guia', session: { id: 501, name: 'Conta simulada' } });
  assert.equal(result.visit.status, 'recorded');
  assert.equal(result.read.status, 'recorded', JSON.stringify({ read: result.read, requests }));
  assert.equal(requests.filter(({ options }) => options.method === 'POST').length, 2);
  const writeBodies = requests.filter(({ options }) => options.method === 'POST').map(({ options }) => ({ ...options.body }));
  assert.deepEqual(writeBodies.sort((left, right) => left.ArticleAlias ? -1 : right.ArticleAlias ? 1 : 0), [
    { Title: 'guia', ArticleAlias: 'guia', DataLeitura: FIXED.toISOString() },
    { Title: 'Conta simulada', PrimeiraVisita: FIXED.toISOString(), UltimaVisita: FIXED.toISOString(), UltimaRota: '/article/guia', ContagemVisitas: 1 }
  ]);
  assert.equal(requests.some(({ path }) => path.includes('MiniJoomlaArticles')), false);
  assert.equal(requests.some(({ path }) => path.includes('R06-Prova-Visitantes')), true);
  assert.equal(requests.some(({ path }) => path.includes('R06-Prova-Leituras')), true);
});

test('explicit test adapter composes one page-load owner per instance and read-only queries', async () => {
  const { adapter, calls } = localAdapter();
  const warnings = [];
  const users = [
    { id: 42, name: 'Usuária simulada A' },
    { id: 84, name: 'Usuário simulado B' }
  ];
  const loads = users.map(session => ({
    session,
    visits: createMiniJoomlaVisits({
      config: { visits: { enabled: true, routes: ['/', '/article/guia'] } },
      adapter,
      now: () => FIXED,
      warn: (...args) => warnings.push(args)
    })
  }));

  for (const { session, visits } of loads) {
    const first = await visits.onPageRendered({ route: '/article/guia?query=privada', session });
    assert.equal(first.status, 'rendered');
    assert.equal(first.visit.status, 'recorded');
    assert.equal(first.read.status, 'recorded');
    const duplicateHook = await visits.onPageRendered({ route: '/article/guia', session });
    assert.strictEqual(duplicateHook, first, 'the route/load reservation returns the original operation');
  }

  assert.equal(calls.visitorCreates.length, 2);
  assert.equal(calls.readCreates.length, 2);
  assert.deepEqual(calls.readsQueries.map(({ authorId, articleAlias, limit }) => ({ authorId, articleAlias, limit })), [
    { authorId: 42, articleAlias: 'guia', limit: 2 },
    { authorId: 84, articleAlias: 'guia', limit: 2 }
  ]);
  for (const payload of [...calls.visitorCreates, ...calls.readCreates]) {
    assert.equal(Object.keys(payload).some(key => /^(author|authorid|pessoaid)$/i.test(key)), false);
  }

  const visits = loads[0].visits;
  const latest = await visits.query.latestVisitors({ period: 7, limit: 10, asOf: FIXED });
  assert.equal(latest.status, 'listed');
  assert.deepEqual(latest.items.map(item => item.authorId).sort((a, b) => a - b), [42, 84]);
  const readers = await visits.query.firstArticleReaders({ period: 7, asOf: FIXED });
  assert.equal(readers.status, 'listed');
  assert.deepEqual(readers.items, [{ articleAlias: 'guia', distinctAuthorIdCount: 2 }]);
  assert.equal(calls.latest, 1);
  assert.equal(calls.firstReads, 1);
  assert.deepEqual(warnings, []);
  for (const load of loads) load.visits.dispose();
  assert.deepEqual(await visits.onPageRendered({ route: '/', session: users[0] }), { status: 'skipped', reason: 'disposed' });
});

test('distinct routes, fragments, and concurrent renders share one load visit while article reads remain per alias', async () => {
  const { adapter, calls } = localAdapter();
  const visits = createMiniJoomlaVisits({
    config: { visits: { enabled: true, routes: ['/article/guia', '/article/noticia'] } },
    adapter, now: () => FIXED, warn: assert.fail
  });
  const session = { id: 77, name: 'Leitor do mesmo load' };
  let releaseLookup;
  const gate = new Promise(resolve => { releaseLookup = resolve; });
  const lookup = adapter.visitors.lookupByAuthor;
  adapter.visitors.lookupByAuthor = async (...args) => { await gate; return lookup(...args); };

  const guiaFirst = visits.onPageRendered({ route: '/article/guia#secao-a', session });
  const guiaHash = visits.onPageRendered({ route: '#/article/guia?secret=omitido#secao-b', session });
  const noticia = visits.onPageRendered({ route: '/article/noticia', session });
  releaseLookup();
  const [first, hash, other] = await Promise.all([guiaFirst, guiaHash, noticia]);

  assert.strictEqual(first, hash, 'hash/query variants of a canonical route share its read and render promise');
  assert.equal(first.visit.status, 'recorded');
  assert.equal(other.visit.status, 'recorded');
  assert.deepEqual(calls.visitorCreates.map(row => row.ultimaRota), ['/article/guia']);
  assert.equal(calls.visitorUpdates.length, 0, 'a second route in the same load must not increment visits');
  assert.deepEqual(calls.readCreates.map(row => row.articleAlias).sort(), ['guia', 'noticia']);
  assert.deepEqual(calls.readsQueries.map(row => row.articleAlias).sort(), ['guia', 'noticia']);
  visits.dispose();
});

test('missing initial session does not reserve a visit load or block a later valid render; identity changes are refused', async () => {
  const { adapter, calls } = localAdapter();
  const visits = createMiniJoomlaVisits({
    config: { visits: { enabled: true, routes: ['/article/guia', '/article/noticia'] } },
    adapter, now: () => FIXED, warn: assert.fail
  });
  assert.deepEqual(await visits.onPageRendered({ route: '/article/guia', session: null }), {
    status: 'skipped', reason: 'missing-session'
  });
  const first = await visits.onPageRendered({ route: '/article/guia', session: { id: 12, name: 'Conta A' } });
  assert.equal(first.visit.status, 'recorded');
  assert.deepEqual(await visits.onPageRendered({ route: '/article/noticia', session: { id: 13, name: 'Conta B' } }), {
    status: 'skipped', reason: 'session-mismatch'
  });
  assert.equal(calls.visitorCreates.length, 1);
  assert.deepEqual(calls.readCreates.map(row => row.articleAlias), ['guia']);
  visits.dispose();
});

test('dispose before queued render work starts fences writes and preserves the accepted promise result', async () => {
  const { adapter, calls } = localAdapter();
  const visits = createMiniJoomlaVisits({
    config: { visits: { enabled: true, routes: ['/article/guia'] } },
    adapter, now: () => FIXED, warn: assert.fail
  });
  const accepted = visits.onPageRendered({ route: '/article/guia', session: { id: 27, name: 'Conta enfileirada' } });
  visits.dispose();
  assert.deepEqual(await accepted, { status: 'skipped', reason: 'disposed' });
  assert.deepEqual(calls.visitorQueries, []);
  assert.deepEqual(calls.visitorCreates, []);
  assert.deepEqual(calls.readsQueries, []);
  assert.deepEqual(calls.readCreates, []);
  assert.deepEqual(await visits.onPageRendered({ route: '/article/guia', session: { id: 27, name: 'Conta enfileirada' } }), {
    status: 'skipped', reason: 'disposed'
  });
});

test('dispose during accepted visit/read work does not cancel or falsify it and fences new calls', async () => {
  const { adapter, calls } = localAdapter();
  let releaseLookups;
  let signalStarted;
  const started = new Promise(resolve => { signalStarted = resolve; });
  const gate = new Promise(resolve => { releaseLookups = resolve; });
  const visitorLookup = adapter.visitors.lookupByAuthor;
  const readLookup = adapter.reads.findByAuthorArticle;
  let activeLookups = 0;
  const waitForLookup = async operation => {
    activeLookups++;
    if (activeLookups === 2) signalStarted();
    await gate;
    return operation();
  };
  adapter.visitors.lookupByAuthor = (...args) => waitForLookup(() => visitorLookup(...args));
  adapter.reads.findByAuthorArticle = (...args) => waitForLookup(() => readLookup(...args));
  const visits = createMiniJoomlaVisits({
    config: { visits: { enabled: true, routes: ['/article/guia', '/article/noticia'] } },
    adapter, now: () => FIXED, warn: assert.fail
  });
  const session = { id: 28, name: 'Conta em andamento' };
  const accepted = visits.onPageRendered({ route: '/article/guia', session });
  await started;
  visits.dispose();
  assert.deepEqual(await visits.onPageRendered({ route: '/article/noticia', session }), {
    status: 'skipped', reason: 'disposed'
  });
  releaseLookups();
  const result = await accepted;
  assert.equal(result.status, 'rendered');
  assert.equal(result.visit.status, 'recorded');
  assert.equal(result.read.status, 'recorded');
  assert.equal(calls.visitorCreates.length, 1);
  assert.equal(calls.readCreates.length, 1);
  assert.equal(calls.visitorUpdates.length, 0);
});

test('ambiguous visit and read writes are retained per route/load and never resent', async () => {
  const { adapter, calls } = localAdapter();
  const warnings = [];
  adapter.visitors.create = async payload => {
    calls.visitorCreates.push(payload);
    throw new Error('response lost after dispatch');
  };
  adapter.reads.create = async payload => {
    calls.readCreates.push(payload);
    throw new Error('response lost after dispatch');
  };
  const visits = createMiniJoomlaVisits({
    config: { visits: { enabled: true, routes: ['/article/incerta'] } },
    adapter, now: () => FIXED, warn: (...args) => warnings.push(args)
  });
  const input = { route: '/article/incerta', session: { id: 99, name: 'Conta simulada' } };
  const first = await visits.onPageRendered(input);
  const repeated = await visits.onPageRendered(input);
  assert.strictEqual(repeated, first);
  assert.equal(first.visit.status, 'uncertain');
  assert.equal(first.read.status, 'uncertain');
  assert.equal(calls.visitorCreates.length, 1);
  assert.equal(calls.readCreates.length, 1);
  assert.equal(calls.visitorQueries.length, 2, 'one initial indexed lookup plus the tracker reconciliation read');
  assert.equal(calls.readsQueries.length, 1, 'the read tracker does not retry an ambiguous POST');
  assert.equal(warnings.length, 1);
});

export async function runR06VisitsCompositionTests() {
  const result = spawnSync(process.execPath, ['--test', fileURLToPath(import.meta.url)], { encoding: 'utf8', timeout: 30000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
}
