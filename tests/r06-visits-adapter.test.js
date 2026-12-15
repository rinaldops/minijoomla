import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import adapterFixture from './fixtures/r06/visits-adapter.sanitized.json' with { type: 'json' };
import { createSharePointRestClient } from '../../SPMIDDLE/packages/sharepoint-rest-browser/src/index.js';
import { createSharePointVisitsAdapter, createVisitsPorts, SHAREPOINT_VISITS_INDEXES } from '../src/libraries/minijoomla/infrastructure/sharepoint-visits-adapter.js';
import { fileURLToPath } from 'node:url';

const WEB = adapterFixture.webUrl;
const LIST_REFS = Object.freeze({
  visitors: { listPath: adapterFixture.lists.visitors },
  reads: { listPath: adapterFixture.lists.reads }
});
const INDEX_CAPABILITIES = Object.fromEntries(Object.values(SHAREPOINT_VISITS_INDEXES).map(index => [index.name, {
  approved: true, effective: true, source: 'sharepoint-readback', indexName: index.name, fields: [...index.fields]
}]));
const AUTHORITATIVE_VISITOR = adapterFixture.visitor;

function response(status, body = '', headers = {}) {
  return {
    status, ok: status >= 200 && status < 300,
    headers: { get(name) { return headers[name] ?? headers[name.toLowerCase()] ?? null; } },
    async text() { return typeof body === 'string' ? body : JSON.stringify(body); }
  };
}

function fixture({ onRequest, origin = 'https://example.test' } = {}) {
  const calls = [];
  const rest = createSharePointRestClient({
    webUrl: WEB, maxRetries: 0, sleepImpl: async () => {},
    fetchImpl: async (url, options) => {
      const call = { url, options };
      calls.push(call);
      if (url.endsWith('/_api/contextinfo')) return response(200, { FormDigestValue: 'fixture-digest', FormDigestTimeoutSeconds: 600 });
      return onRequest ? onRequest(call, calls) : response(500, 'unexpected request');
    }
  });
  // REST middleware validates its own request path; origin is only used to
  // validate absolute SharePoint continuations by the adapter.
  const transport = Object.freeze({ ...rest, origin });
  const adapter = createSharePointVisitsAdapter({ transport, webUrl: WEB, listRefs: LIST_REFS, capabilities: INDEX_CAPABILITIES });
  return { adapter, calls };
}

function recorded(call) { return { url: call.url, method: call.options.method, body: call.options.body, headers: call.options.headers }; }

test('adapter factory is inert by default, requires explicit dedicated refs and verified index capabilities', async () => {
  let requests = 0;
  const transport = { webUrl: WEB, request: async () => { requests++; throw new Error('must not happen'); } };
  assert.throws(() => createSharePointVisitsAdapter({ transport }), /listRefs/);
  const unverified = createSharePointVisitsAdapter({ transport, listRefs: LIST_REFS });
  await assert.rejects(() => unverified.visitors.lookupByAuthor(42, { limit: 2 }), /Required SharePoint index capability/);
  const disabled = createSharePointVisitsAdapter({
    transport, listRefs: LIST_REFS,
    capabilities: Object.fromEntries(Object.values(SHAREPOINT_VISITS_INDEXES).map(index => [index.name, {
      approved: false, effective: false, source: 'sharepoint-readback', indexName: index.name, fields: [...index.fields]
    }]))
  });
  assert.equal(requests, 0, 'constructing an adapter never performs REST');
  await assert.rejects(() => disabled.visitors.lookupByAuthor(42, { limit: 2 }), /Required SharePoint index capability/);
  assert.equal(requests, 0, 'a disabled capability fails before transport dispatch');
  assert.throws(() => createSharePointVisitsAdapter({ transport, listRefs: { visitors: LIST_REFS.visitors, reads: { listPath: "lists/getbytitle('MiniJoomlaArticles')" } }, capabilities: INDEX_CAPABILITIES }), /listPath/);
});

test('concrete visitor port maps AuthorId read-only, Title/domain fields, opaque ETags, and strips all identity write inputs', async () => {
  const visitorPath = `${WEB}/_api/web/${LIST_REFS.visitors.listPath}/items`;
  const { adapter, calls } = fixture({ onRequest: ({ url, options }) => {
    if (url.startsWith(`${visitorPath}?`)) return response(200, { value: [AUTHORITATIVE_VISITOR] });
    if (url === `${visitorPath}(14)?$select=${encodeURIComponent('Id,Title,AuthorId,PrimeiraVisita,UltimaVisita,UltimaRota,ContagemVisitas')}`) {
      return response(200, AUTHORITATIVE_VISITOR, { ETag: 'W/"opaque-item-tag:abc"' });
    }
    if (url === visitorPath && options.method === 'POST') return response(201, {
      Id: 15, Title: 'Conta de teste', AuthorId: 42, PrimeiraVisita: '2026-12-14T10:00:00.000Z',
      UltimaVisita: '2026-12-14T10:00:00.000Z', UltimaRota: '/article/guia', ContagemVisitas: 1,
      'odata.etag': '"created-opaque"'
    });
    if (url === `${visitorPath}(14)` && options.headers['X-HTTP-Method'] === 'MERGE') return response(204);
    return response(500, 'unexpected request');
  } });

  const visitorPort = createVisitsPorts(adapter).visitors;
  const found = await visitorPort.lookupByAuthor(42, { limit: 2 });
  assert.deepEqual(found.items[0], {
    id: 14, title: 'Conta de teste', authorId: 42, etag: 'W/"opaque-item-tag:abc"',
    primeiraVisita: '2026-12-13T09:00:00.000Z', ultimaVisita: '2026-12-13T09:00:00.000Z',
    ultimaRota: '/', contagemVisitas: 2
  });
  assert.deepEqual(found, {
    items: [found.items[0]], complete: true, truncated: false, filter: { AuthorId: 42 }, appliedLimit: 2,
    descriptor: { indexName: 'visitorsByAuthor', fields: ['AuthorId'], effective: true }
  });
  assert.match(decodeURIComponent(calls[0].url), /\$filter=AuthorId eq 42/);
  assert.match(decodeURIComponent(calls[0].url), /\$select=Id,Title,AuthorId/);

  const current = await visitorPort.get(14);
  assert.equal(current.authorId, 42);
  assert.equal(current.etag, 'W/"opaque-item-tag:abc"');
  await visitorPort.create({
    title: 'Conta de teste', primeiraVisita: '2026-12-14T10:00:00.000Z', ultimaVisita: '2026-12-14T10:00:00.000Z',
    ultimaRota: '/article/guia', contagemVisitas: 1, author: { Id: 999 }, AuthorId: 999, pessoaId: 999, PessoaId: 999
  });
  const createCall = calls.find(call => call.url === visitorPath);
  assert.deepEqual(JSON.parse(createCall.options.body), {
    Title: 'Conta de teste', PrimeiraVisita: '2026-12-14T10:00:00.000Z', UltimaVisita: '2026-12-14T10:00:00.000Z',
    UltimaRota: '/article/guia', ContagemVisitas: 1
  });
  await visitorPort.update(14, {
    title: 'Conta renomeada', ultimaVisita: '2026-12-14T11:00:00.000Z', ultimaRota: '/tags', contagemVisitas: 3,
    Author: { Id: 999 }, authorId: 999, PessoaId: 999
  }, { etag: current.etag });
  const updateCall = calls.find(call => call.url === `${visitorPath}(14)`);
  assert.equal(updateCall.options.headers['If-Match'], current.etag);
  assert.deepEqual(JSON.parse(updateCall.options.body), {
    Title: 'Conta renomeada', UltimaVisita: '2026-12-14T11:00:00.000Z', UltimaRota: '/tags', ContagemVisitas: 3
  });
  assert.equal(calls.filter(call => call.options.headers?.['X-HTTP-Method'] === 'MERGE').length, 1);
});

test('read port keeps ArticleAlias and complete timestamp aliases, uses AuthorId lookup, and never retries ambiguous create', async () => {
  const readsPath = `${WEB}/_api/web/${LIST_REFS.reads.listPath}/items`;
  let writes = 0;
  const { adapter, calls } = fixture({ onRequest: ({ url, options }) => {
    if (url.startsWith(`${readsPath}?`)) return response(200, { value: [] });
    if (url === readsPath && options.method === 'POST') {
      writes++;
      if (writes === 1) throw new Error('ack lost after dispatch');
      return response(201, { Id: 31, Title: 'guia', AuthorId: 42, ArticleAlias: 'guia', DataLeitura: '2026-12-14T12:13:14.567Z', 'odata.etag': '"read-opaque"' });
    }
    if (url === `${readsPath}(31)?$select=${encodeURIComponent('Id,Title,AuthorId,ArticleAlias,DataLeitura')}`) {
      return response(200, { Id: 31, Title: 'guia', AuthorId: 42, ArticleAlias: 'guia', DataLeitura: '2026-12-14T12:13:14.567Z' }, { ETag: '"read-item"' });
    }
    return response(500, 'unexpected request');
  } });
  const reads = createVisitsPorts(adapter).reads;
  const query = await reads.findByAuthorArticle({ authorId: 42, articleAlias: 'guia', limit: 2 });
  assert.deepEqual(query, { items: [], complete: true, truncated: false, descriptor: {
    indexName: 'authorArticle', fields: ['AuthorId', 'ArticleAlias'], effective: true,
    appliedLimit: 2, filter: { AuthorId: 42, ArticleAlias: 'guia' }
  } });
  assert.match(decodeURIComponent(calls[0].url), /AuthorId eq 42 and ArticleAlias eq 'guia'/);
  await assert.rejects(() => reads.create({ title: 'guia', articleAlias: 'guia', dataLeitura: '2026-12-14T12:13:14.567Z' }), error => error.cause?.message === 'ack lost after dispatch');
  assert.equal(writes, 1, 'an ambiguous create is dispatched once and never retried');
  const created = await reads.create({
    title: 'guia', articleAlias: 'guia', dataLeitura: '2026-12-14T12:13:14.567Z', AuthorId: 7, Author: { Id: 7 }, PessoaId: 7
  });
  assert.deepEqual(created, { id: 31, etag: '"read-opaque"' });
  assert.deepEqual(JSON.parse(calls.find(call => call.url === readsPath).options.body), {
    Title: 'guia', ArticleAlias: 'guia', DataLeitura: '2026-12-14T12:13:14.567Z'
  });
  const readback = await reads.readback(31);
  assert.deepEqual(readback, {
    id: 31, title: 'guia', authorId: 42, etag: '"read-item"', articleAlias: 'guia', dataLeitura: '2026-12-14T12:13:14.567Z'
  });
});

test('read and aggregate query ports fail closed on status, incomplete collections, unsafe cursors, and unverified indexes', async () => {
  const visitorPath = `${WEB}/_api/web/${LIST_REFS.visitors.listPath}/items`;
  const { adapter } = fixture({ onRequest: () => response(403, { error: 'denied' }) });
  await assert.rejects(() => adapter.visitors.lookupByAuthor(42, { limit: 2 }), error => error.status === 403);
  await assert.rejects(() => adapter.queries.latestPage({}), error => error.status === 403);

  const incomplete = fixture({ onRequest: () => response(200, { value: [], complete: false }) });
  await assert.rejects(() => incomplete.adapter.visitors.lookupByAuthor(42, { limit: 2 }), /incomplete/);

  const unsafe = fixture({ onRequest: () => response(200, { value: [], '__next': 'https://evil.invalid/_api/web/lists/getbytitle(\'R06-Prova-Visitantes\')/items?$skip=2' }) });
  await assert.rejects(() => unsafe.adapter.queries.latestPage({}), /origin mismatch/);

  const missingIndexes = fixture({ onRequest: () => { throw new Error('must reject before request'); } });
  const disabled = createSharePointVisitsAdapter({
    transport: { webUrl: WEB, request: missingIndexes.adapter.visitors.get },
    webUrl: WEB, listRefs: LIST_REFS, capabilities: {}
  });
  await assert.rejects(() => disabled.queries.latestPage({}), /Required SharePoint index capability/);
  assert.ok(visitorPath.includes('R06-Prova-Visitantes'));
});

test('bounded query ports return only the exact capability descriptor and safe mapped records', async () => {
  const visitorItems = `${WEB}/_api/web/${LIST_REFS.visitors.listPath}/items`;
  const readItems = `${WEB}/_api/web/${LIST_REFS.reads.listPath}/items`;
  const { adapter, calls } = fixture({ onRequest: ({ url }) => {
    if (url.startsWith(visitorItems)) return response(200, { value: [{
      Id: 14, Title: 'Ana', AuthorId: 42, UltimaVisita: '2026-12-14T10:00:00.000Z',
      PrimeiraVisita: '2026-12-13T09:00:00.000Z', UltimaRota: '/article/guia', ContagemVisitas: 2, 'odata.etag': '"v1"'
    }] });
    if (url.startsWith(readItems)) return response(200, { value: [{
      Id: 31, Title: 'guia', AuthorId: 42, ArticleAlias: 'guia', DataLeitura: '2026-12-14T09:00:00.000Z', 'odata.etag': '"r1"'
    }] });
    return response(500, 'unexpected request');
  } });
  const ports = createVisitsPorts(adapter);
  const visitors = await ports.query.visitors.latestPage({ since: '2026-12-01T00:00:00.000Z', asOf: '2026-12-14T12:00:00.000Z' });
  assert.deepEqual(visitors, {
    items: [{ id: 14, title: 'Ana', authorId: 42, etag: '"v1"', primeiraVisita: '2026-12-13T09:00:00.000Z',
      ultimaVisita: '2026-12-14T10:00:00.000Z', ultimaRota: '/article/guia', contagemVisitas: 2 }],
    complete: true, truncated: false,
    descriptor: { indexName: 'lastVisit', fields: ['UltimaVisita'], effective: true, orderBy: 'UltimaVisita desc' }
  });
  const reads = await ports.query.reads.firstReadsPage({ from: '2026-12-01T00:00:00.000Z', to: '2026-12-14T12:00:00.000Z' });
  assert.deepEqual(reads, {
    items: [{ id: 31, title: 'guia', authorId: 42, etag: '"r1"', articleAlias: 'guia', dataLeitura: '2026-12-14T09:00:00.000Z' }],
    complete: true, truncated: false,
    descriptor: { indexName: 'firstReadPeriod', fields: ['DataLeitura'], effective: true, orderBy: 'DataLeitura asc' }
  });
  assert.match(decodeURIComponent(calls[0].url), /\$orderby=UltimaVisita desc/);
  assert.match(decodeURIComponent(calls[1].url), /\$orderby=DataLeitura asc/);
});

export async function runR06VisitsAdapterTests() {
  const result = spawnSync(process.execPath, ['--test', fileURLToPath(import.meta.url)], { encoding: 'utf8', timeout: 30000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
}
