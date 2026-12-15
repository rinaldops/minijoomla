import { ValidationError } from '../core/contracts.js';

const MAX_LIMIT = 100;
const PAGE_SIZE = 100;
const MAX_PAGES = 20;
const MAX_ITEMS = PAGE_SIZE * MAX_PAGES;
const INDEXES = Object.freeze({
  visitors: Object.freeze({ name: 'lastVisit', fields: Object.freeze(['UltimaVisita']) }),
  reads: Object.freeze({ name: 'firstReadPeriod', fields: Object.freeze(['DataLeitura']) })
});
const ALIAS = /^[a-z0-9][a-z0-9_-]{0,99}$/;

class QueryFailure extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}
const fail = (reason) => { throw new QueryFailure(reason); };

function ownOptions(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new ValidationError('Opções de consulta inválidas.');
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !allowed.includes(key) || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
      throw new ValidationError('Opções de consulta contêm campo não suportado.');
    }
    result[key] = descriptor.value;
  }
  return result;
}

function dateValue(value, label) {
  if (!(value instanceof Date) && typeof value !== 'string') throw new ValidationError(`${label} inválido.`);
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new ValidationError(`${label} inválido.`);
  return date;
}
function dataField(value, key) {
  if (!value || typeof value !== 'object') return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (descriptor && !Object.hasOwn(descriptor, 'value')) fail('invalid-row');
  return descriptor?.value;
}
function authorId(row) {
  const value = dataField(row, 'authorId') ?? dataField(row, 'AuthorId');
  const id = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(id) || id < 1) fail('invalid-author');
  return id;
}
function rowValue(row, lower, upper) { return dataField(row, lower) ?? dataField(row, upper); }
function indexVerified(result, expected) {
  const descriptor = dataField(result, 'descriptor');
  if (!descriptor || typeof descriptor !== 'object' || Array.isArray(descriptor)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(descriptor))) return false;
  const fields = dataField(descriptor, 'fields');
  return dataField(descriptor, 'effective') === true && dataField(descriptor, 'indexName') === expected.name
    && Array.isArray(fields) && fields.length === expected.fields.length
    && expected.fields.every((field, index) => dataField(fields, String(index)) === field)
    && (expected.name !== INDEXES.visitors.name || dataField(descriptor, 'orderBy') === 'UltimaVisita desc');
}
function pageItems(result, expected) {
  const rawItems = dataField(result, 'items');
  if (!result || !Array.isArray(rawItems) || Object.getPrototypeOf(rawItems) !== Array.prototype
    || dataField(result, 'complete') !== true || dataField(result, 'truncated') !== false
    || !indexVerified(result, expected)) fail('query-unproven');
  const length = dataField(rawItems, 'length');
  if (!Number.isSafeInteger(length) || length < 0 || Reflect.ownKeys(rawItems).length !== length + 1) fail('invalid-row');
  const items = [];
  for (let index = 0; index < length; index++) {
    const item = dataField(rawItems, String(index));
    if (item === undefined) fail('invalid-row');
    items.push(item);
  }
  return items;
}
function cursorOf(result, visited) {
  const cursor = dataField(result, 'nextCursor');
  if (cursor === undefined || cursor === null || cursor === '') return undefined;
  if (typeof cursor !== 'string' || cursor.length > 2048 || visited.has(cursor)) fail('cursor-invalid');
  visited.add(cursor);
  return cursor;
}
function boundedLimit(value, fallback = 10) {
  const number = value === undefined ? fallback : typeof value === 'number' ? value
    : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number < 1 || number > MAX_LIMIT) throw new ValidationError(`limit deve ser de 1 a ${MAX_LIMIT}.`);
  return number;
}
function failure(error) {
  return { status: 'unavailable', reason: error instanceof QueryFailure ? error.reason : 'query-failed', items: [], complete: false };
}
function recordData(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(row))) fail('invalid-row');
  return row;
}

/**
 * Bounded read-only query API. Ports are injected and must execute these exact
 * declared index/order queries. Each page returns `{ items, complete: true,
 * truncated: false, descriptor: { indexName, fields, effective: true }, nextCursor? }`.
 * Completeness is a transport assertion, not inferred from a short page.
 */
export function createVisitsQuery({ visitors, reads, now = () => new Date() } = {}) {
  if (!visitors || typeof visitors.latestPage !== 'function' || !reads || typeof reads.firstReadsPage !== 'function') {
    throw new TypeError('Portas de consulta de visitas/leitura são obrigatórias.');
  }
  if (typeof now !== 'function') throw new TypeError('now deve ser uma função.');

  async function latestVisitors(input = {}) {
    try {
      const options = ownOptions(input, ['limit', 'period', 'since', 'asOf']);
      const limit = boundedLimit(options.limit);
      const period = options.period === undefined ? 7 : options.period;
      if (![7, 30, 90].includes(period)) throw new ValidationError('period deve ser 7, 30 ou 90 dias.');
      const asOf = dateValue(options.asOf ?? now(), 'asOf');
      const periodStart = new Date(asOf.getTime() - period * 86400000);
      const requestedSince = options.since === undefined ? null : dateValue(options.since, 'since');
      if (requestedSince && requestedSince > asOf) throw new ValidationError('since não pode ser posterior a asOf.');
      const since = requestedSince && requestedSince > periodStart ? requestedSince : periodStart;
      const sinceIso = since?.toISOString() ?? null, asOfIso = asOf.toISOString();
      const seenCursors = new Set(), rows = [];
      let cursor, pages = 0;
      for (; pages < MAX_PAGES; pages++) {
        const result = await visitors.latestPage({
          since: sinceIso, asOf: asOfIso, limit, pageSize: PAGE_SIZE, cursor,
          orderBy: 'UltimaVisita desc', index: INDEXES.visitors
        });
        const items = pageItems(result, INDEXES.visitors);
        if (items.length > PAGE_SIZE || rows.length + items.length > MAX_ITEMS) fail('item-limit');
        rows.push(...items.map(recordData));
        cursor = cursorOf(result, seenCursors);
        // Only stop once there are enough distinct identities, not merely enough
        // rows: concurrent duplicate visitor lines are permitted by the contract.
        if (dataField(dataField(result, 'descriptor'), 'orderBy') === 'UltimaVisita desc') {
          const identities = new Set();
          for (const row of rows) {
            const visitedAt = dateValue(rowValue(row, 'ultimaVisita', 'UltimaVisita'), 'UltimaVisita');
            if ((!since || visitedAt >= since) && visitedAt <= asOf) identities.add(authorId(row));
          }
          if (identities.size >= limit && [...rows].every(row => {
            const rowDate = dateValue(rowValue(row, 'ultimaVisita', 'UltimaVisita'), 'UltimaVisita');
            return (!since || rowDate >= since) && rowDate <= asOf;
          })) break;
        }
        if (cursor === undefined) break;
      }
      if (cursor !== undefined && pages >= MAX_PAGES) fail('page-limit');
      if (rows.length < limit && cursor !== undefined) fail('page-limit');
      if (rows.length < limit && rows.length === MAX_ITEMS) fail('item-limit');
      const latestByAuthor = new Map();
      for (const row of rows) {
        const id = authorId(row), visitedAt = dateValue(rowValue(row, 'ultimaVisita', 'UltimaVisita'), 'UltimaVisita');
        if (since && visitedAt < since || visitedAt > asOf) continue;
        const existing = latestByAuthor.get(id);
        const rawItemId = dataField(row, 'id') ?? dataField(row, 'Id');
        const itemId = typeof rawItemId === 'number' || typeof rawItemId === 'string' && /^\d+$/.test(rawItemId) ? Number(rawItemId) : NaN;
        if (!existing || visitedAt > existing._date || visitedAt.getTime() === existing._date.getTime()
          && (Number.isSafeInteger(itemId) && (!Number.isSafeInteger(existing._id) || itemId < existing._id)
            || !Number.isSafeInteger(itemId) && !Number.isSafeInteger(existing._id))) {
          latestByAuthor.set(id, { authorId: id, ultimaVisita: visitedAt.toISOString(), _date: visitedAt, _id: itemId });
        }
      }
      const items = [...latestByAuthor.values()].sort((a, b) => b._date - a._date || a.authorId - b.authorId)
        .slice(0, limit).map(({ _date, _id, ...item }) => item);
      return { status: 'listed', period, from: sinceIso, to: asOfIso, items, complete: true, pages: pages + 1, bounded: true };
    } catch (error) { return failure(error); }
  }

  async function firstArticleReaders(input = {}) {
    try {
      const options = ownOptions(input, ['period', 'limit', 'asOf']);
      const period = options.period === undefined ? 7 : options.period;
      if (![7, 30, 90].includes(period)) throw new ValidationError('period deve ser 7, 30 ou 90 dias.');
      const limit = boundedLimit(options.limit);
      const asOf = dateValue(options.asOf ?? now(), 'asOf');
      const from = new Date(asOf.getTime() - period * 86400000);
      const fromIso = from.toISOString(), toIso = asOf.toISOString();
      const seenCursors = new Set(), rows = [];
      let cursor, pages = 0;
      for (; pages < MAX_PAGES; pages++) {
        const result = await reads.firstReadsPage({
          from: fromIso, to: toIso, pageSize: PAGE_SIZE, cursor,
          orderBy: 'DataLeitura asc', index: INDEXES.reads
        });
        const items = pageItems(result, INDEXES.reads);
        if (items.length > PAGE_SIZE || rows.length + items.length > MAX_ITEMS) fail('item-limit');
        rows.push(...items.map(recordData));
        cursor = cursorOf(result, seenCursors);
        if (cursor === undefined) break;
      }
      if (cursor !== undefined) fail('page-limit');

      const byAlias = new Map();
      for (const row of rows) {
        const alias = rowValue(row, 'articleAlias', 'ArticleAlias');
        if (typeof alias !== 'string' || !ALIAS.test(alias)) fail('invalid-alias');
        const readAt = dateValue(rowValue(row, 'dataLeitura', 'DataLeitura'), 'DataLeitura');
        if (readAt < from || readAt > asOf) continue;
        const id = authorId(row);
        if (!byAlias.has(alias)) byAlias.set(alias, new Set());
        byAlias.get(alias).add(id);
      }
      const items = [...byAlias].map(([articleAlias, authors]) => ({
        articleAlias, distinctAuthorIdCount: authors.size
      })).sort((a, b) => b.distinctAuthorIdCount - a.distinctAuthorIdCount
        || (a.articleAlias < b.articleAlias ? -1 : a.articleAlias > b.articleAlias ? 1 : 0))
        .slice(0, limit);
      return { status: 'listed', period, from: fromIso, to: toIso, items, complete: true, pages: pages + 1, bounded: true };
    } catch (error) { return failure(error); }
  }

  return Object.freeze({ latestVisitors, firstArticleReaders });
}

export { MAX_ITEMS as VISITS_QUERY_MAX_ITEMS, MAX_PAGES as VISITS_QUERY_MAX_PAGES, INDEXES as VISITS_QUERY_INDEXES };
