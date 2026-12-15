import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVisitsQuery, VISITS_QUERY_MAX_ITEMS, VISITS_QUERY_MAX_PAGES } from '../src/libraries/minijoomla/application/visits-query.js';

const asOf = '2026-12-14T12:00:00.000Z';
const visitorDescriptor = { indexName: 'lastVisit', fields: ['UltimaVisita'], effective: true, orderBy: 'UltimaVisita desc' };
const readDescriptor = { indexName: 'firstReadPeriod', fields: ['DataLeitura'], effective: true, orderBy: 'DataLeitura asc' };
const visitorPage = (items, nextCursor) => ({ items, complete: true, truncated: false, descriptor: visitorDescriptor, ...(nextCursor ? { nextCursor } : {}) });
const readPage = (items, nextCursor) => ({ items, complete: true, truncated: false, descriptor: readDescriptor, ...(nextCursor ? { nextCursor } : {}) });

export async function runR06VisitsQueryTests() {
  assert.equal(VISITS_QUERY_MAX_ITEMS, 2000);
  assert.equal(VISITS_QUERY_MAX_PAGES, 20);
  const visitorCalls = [];
  const visits = createVisitsQuery({
    now: () => new Date(asOf),
    visitors: { latestPage: async options => {
      visitorCalls.push(options);
      if (options.cursor === undefined) return visitorPage([
        { id: 8, AuthorId: 2, UltimaVisita: '2026-12-13T10:00:00.000Z' },
        { id: 9, AuthorId: 2, UltimaVisita: '2026-12-12T10:00:00.000Z' },
        { id: 2, AuthorId: 1, UltimaVisita: '2026-12-13T09:00:00.000Z' }
      ], 'next');
      return visitorPage([{ id: 4, AuthorId: 3, UltimaVisita: '2026-12-12T10:00:00.000Z' }]);
    } },
    reads: { firstReadsPage: async () => readPage([
      { id: 1, AuthorId: 5, ArticleAlias: 'guia', DataLeitura: '2026-12-13T11:00:00.000Z' },
      { id: 2, AuthorId: 5, ArticleAlias: 'guia', DataLeitura: '2026-12-12T11:00:00.000Z' },
      { id: 3, AuthorId: 3, ArticleAlias: 'guia', DataLeitura: '2026-12-10T11:00:00.000Z' },
      { id: 4, AuthorId: 5, ArticleAlias: 'noticia', DataLeitura: '2026-12-10T11:00:00.000Z' },
      { id: 5, AuthorId: 1, ArticleAlias: 'noticia', DataLeitura: '2026-11-01T11:00:00.000Z' }
    ]) }
  });
  const latest = await visits.latestVisitors({ limit: 2, period: 7, since: '2026-12-10T00:00:00.000Z' });
  assert.equal(latest.status, 'listed');
  assert.equal(latest.pages, 1);
  assert.equal(latest.period, 7);
  assert.equal(latest.from, '2026-12-10T00:00:00.000Z');
  assert.deepEqual(latest.items, [
    { authorId: 2, ultimaVisita: '2026-12-13T10:00:00.000Z' },
    { authorId: 1, ultimaVisita: '2026-12-13T09:00:00.000Z' }
  ], 'latest visitor rows consolidate duplicate AuthorId deterministically');
  assert.deepEqual(visitorCalls.map(call => call.index.fields), [['UltimaVisita']]);
  assert.equal(visitorCalls[0].orderBy, 'UltimaVisita desc');

  const firstReads = await visits.firstArticleReaders({ period: 7, limit: 10 });
  assert.equal(firstReads.status, 'listed');
  assert.deepEqual(firstReads.items, [
    { articleAlias: 'guia', distinctAuthorIdCount: 2 },
    { articleAlias: 'noticia', distinctAuthorIdCount: 1 }
  ], 'first-read period counts distinct AuthorId, ignoring duplicates and older records');
  assert.equal(firstReads.period, 7);
  assert.equal((await visits.firstArticleReaders({ period: 14 })).reason, 'query-failed');
  assert.equal((await visits.latestVisitors({ limit: 101 })).reason, 'query-failed');
  assert.equal((await visits.latestVisitors({ asOf: 'bad date' })).reason, 'query-failed');
  let accessorCalls = 0;
  const accessorRows = createVisitsQuery({
    visitors: { latestPage: async () => visitorPage([Object.defineProperty({}, 'AuthorId', { enumerable: true, get() { accessorCalls++; return 1; } })]) },
    reads: { firstReadsPage: async () => readPage([]) }, now: () => new Date(asOf)
  });
  assert.equal((await accessorRows.latestVisitors()).status, 'unavailable');
  assert.equal(accessorCalls, 0, 'rows use own data descriptors rather than invoking adapter accessors');

  const incomplete = createVisitsQuery({
    visitors: { latestPage: async () => ({ ...visitorPage([{ AuthorId: 1, UltimaVisita: asOf }]), complete: false }) },
    reads: { firstReadsPage: async () => ({ ...readPage([]), truncated: true }) }, now: () => new Date(asOf)
  });
  assert.equal((await incomplete.latestVisitors()).reason, 'query-unproven');
  assert.equal((await incomplete.firstArticleReaders()).reason, 'query-unproven');

  const unknownIndex = createVisitsQuery({
    visitors: { latestPage: async () => ({ ...visitorPage([]), descriptor: { ...visitorDescriptor, fields: ['Title'] } }) },
    reads: { firstReadsPage: async () => readPage([]) }, now: () => new Date(asOf)
  });
  assert.equal((await unknownIndex.latestVisitors()).reason, 'query-unproven');

  let page = 0;
  const pageLimit = createVisitsQuery({
    visitors: { latestPage: async () => { page++; return visitorPage([], `c${page}`); } },
    reads: { firstReadsPage: async () => readPage([]) }, now: () => new Date(asOf)
  });
  assert.equal((await pageLimit.firstArticleReaders()).status, 'listed');
  page = 0;
  const looping = createVisitsQuery({
    visitors: { latestPage: async () => { page++; return visitorPage([], 'same'); } },
    reads: { firstReadsPage: async () => readPage([]) }, now: () => new Date(asOf)
  });
  assert.equal((await looping.latestVisitors()).reason, 'cursor-invalid');
  assert.equal(page, 2, 'cursor loops fail after one repeated cursor without unbounded fetches');

  let readPages = 0;
  const capped = createVisitsQuery({
    visitors: { latestPage: async () => visitorPage([]) },
    reads: { firstReadsPage: async () => { readPages++; return readPage([], `page-${readPages}`); } },
    now: () => new Date(asOf)
  });
  assert.equal((await capped.firstArticleReaders()).reason, 'page-limit');
  assert.equal(readPages, VISITS_QUERY_MAX_PAGES);
}

test('visits query completeness, deterministic aggregation and bounds', runR06VisitsQueryTests);
