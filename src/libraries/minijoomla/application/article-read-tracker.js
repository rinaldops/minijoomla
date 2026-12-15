import { ValidationError } from '../core/contracts.js';

const INDEX = Object.freeze({ name: 'authorArticle', fields: Object.freeze(['AuthorId', 'ArticleAlias']) });
const ALIAS = /^[a-z0-9][a-z0-9_-]{0,99}$/;

function ownRecord(value, label, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new ValidationError(`${label} inválido.`);
  }
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !allowed.includes(key) || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
      throw new ValidationError(`${label} contém campo não suportado.`);
    }
    result[key] = descriptor.value;
  }
  return result;
}

function dataField(value, key) {
  if (!value || typeof value !== 'object') return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (descriptor && !Object.hasOwn(descriptor, 'value')) throw new ValidationError(`Propriedade não suportada: ${key}.`);
  return descriptor?.value;
}

function identity(value) {
  const number = typeof value === 'number' ? value : NaN;
  if (!Number.isSafeInteger(number) || number < 1) throw new ValidationError('Sessão sem identidade SharePoint válida.');
  return number;
}

function routeAlias(route) {
  if (typeof route !== 'string' || route.length > 512 || route.includes('?') || route.includes('#')
    || route.includes('%') || route.includes('\\')) throw new ValidationError('Rota de artigo não canônica.');
  const match = /^\/article\/([^/]+)$/.exec(route);
  if (!match || !ALIAS.test(match[1])) throw new ValidationError('Rota de artigo não canônica.');
  return match[1];
}

function timestamp(value) {
  if (!(value instanceof Date) && typeof value !== 'string') throw new ValidationError('Timestamp inválido.');
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new ValidationError('Timestamp de leitura inválido.');
  return date.toISOString();
}

function numericAuthor(record) {
  return identity(dataField(record, 'authorId') ?? dataField(record, 'AuthorId'));
}

function validIndexedResult(result, authorId, articleAlias) {
  if (!result || typeof result !== 'object' || Array.isArray(result)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(result))) return false;
  const descriptor = dataField(result, 'descriptor');
  if (!descriptor || typeof descriptor !== 'object' || Array.isArray(descriptor)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(descriptor))) return false;
  const fields = dataField(descriptor, 'fields');
  const filter = dataField(descriptor, 'filter');
  const limit = dataField(descriptor, 'appliedLimit');
  const filterIsExact = filter && typeof filter === 'object' && !Array.isArray(filter)
    && [Object.prototype, null].includes(Object.getPrototypeOf(filter))
    && dataField(filter, 'AuthorId') === authorId
    && dataField(filter, 'ArticleAlias') === articleAlias
    && Reflect.ownKeys(filter).length === 2;
  const items = dataField(result, 'items');
  return Array.isArray(items) && Object.getPrototypeOf(items) === Array.prototype
    && dataField(result, 'complete') === true && dataField(result, 'truncated') === false
    && limit === 2 && filterIsExact
    && dataField(descriptor, 'indexName') === INDEX.name && dataField(descriptor, 'effective') === true
    && Array.isArray(fields) && Object.getPrototypeOf(fields) === Array.prototype
    && INDEX.fields.every((field, index) => dataField(fields, String(index)) === field)
    && fields.length === INDEX.fields.length;
}

/**
 * Records one canonical article read through injected ports only. `reads.findByAuthorArticle`
 * must execute the bounded indexed query and return `{ items, complete, truncated,
 * descriptor: { indexName, fields, effective } }`; `create` returns a receipt containing
 * an item id, and `readback(id)` returns the SharePoint-authored row.
 */
export function createArticleReadTracker({ reads, session, now = () => new Date() } = {}) {
  if (!reads || typeof reads.findByAuthorArticle !== 'function' || typeof reads.create !== 'function'
    || typeof reads.readback !== 'function') throw new TypeError('Porta de leituras incompleta.');
  if (typeof now !== 'function') throw new TypeError('now deve ser uma função.');
  let authorId;
  try {
    if (!session || typeof session !== 'object' || Array.isArray(session)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(session))) throw new ValidationError('Sessão inválida.');
    const descriptor = Object.getOwnPropertyDescriptor(session, 'id');
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new ValidationError('Sessão inválida.');
    authorId = identity(descriptor.value);
  } catch { authorId = undefined; }
  const inflight = new Map();

  async function record(input = {}) {
    let alias;
    try {
      if (authorId === undefined) return { status: 'unavailable', reason: 'no-session' };
      const request = ownRecord(input, 'Leitura', ['route']);
      alias = routeAlias(request.route);
      if (!authorId) return { status: 'unavailable', reason: 'no-session' };
      const key = `${authorId}\u0000${alias}`;
      if (inflight.has(key)) return inflight.get(key);
      const operation = recordOnce(alias, key);
      inflight.set(key, operation);
      return await operation;
    } catch (error) {
      return { status: 'unavailable', reason: error instanceof ValidationError ? 'invalid-input' : 'unavailable' };
    }
  }

  async function recordOnce(alias, key) {
    let dispatched = false;
    try {
      const result = await reads.findByAuthorArticle({
        authorId, articleAlias: alias, limit: 2,
        filter: Object.freeze({ AuthorId: authorId, ArticleAlias: alias }),
        index: INDEX
      });
      if (!result || typeof result !== 'object' || Array.isArray(result)
        || ![Object.prototype, null].includes(Object.getPrototypeOf(result))) return { status: 'unavailable', reason: 'query-unproven' };
      // Only adapter evidence about the executed scope and applied cap counts;
      // the requested options passed above do not prove server behavior.
      if (!validIndexedResult(result, authorId, alias)) return { status: 'unavailable', reason: 'query-unproven' };
      const matches = validRows(dataField(result, 'items'));
      if (matches.length > 2) return { status: 'unavailable', reason: 'query-unproven' };
      for (const item of matches) {
        if (numericAuthor(item) !== authorId) return { status: 'unavailable', reason: 'author-mismatch' };
        if (dataField(item, 'articleAlias') !== alias && dataField(item, 'ArticleAlias') !== alias) return { status: 'unavailable', reason: 'query-mismatch' };
      }
      if (matches.length) return { status: 'duplicate', articleAlias: alias };

      let dataLeitura;
      try { dataLeitura = timestamp(now()); }
      catch { return { status: 'unavailable', reason: 'invalid-clock' }; }
      // Author/PessoaId/AuthorId never cross the write boundary. SharePoint assigns AuthorId.
      const payload = Object.freeze({ title: alias, articleAlias: alias, dataLeitura });
      let receipt;
      dispatched = true;
      try { receipt = await reads.create(payload); }
      catch { return { status: 'uncertain', reason: 'write-outcome-unknown', retry: false }; }
      const id = dataField(receipt, 'id') ?? dataField(receipt, 'itemId') ?? dataField(dataField(receipt, 'item'), 'id');
      if ((typeof id !== 'number' && typeof id !== 'string') || !String(id).trim()) {
        return { status: 'uncertain', reason: 'missing-write-receipt', retry: false };
      }
      let observed;
      try { observed = await reads.readback(id); }
      catch { return { status: 'uncertain', reason: 'readback-unavailable', retry: false }; }
      if (!observed || numericAuthor(observed) !== authorId) {
        return { status: 'uncertain', reason: 'author-mismatch', retry: false };
      }
      let readbackTimestamp;
      try { readbackTimestamp = timestamp(dataField(observed, 'dataLeitura') ?? dataField(observed, 'DataLeitura')); }
      catch { return { status: 'uncertain', reason: 'readback-mismatch', retry: false }; }
      if ((dataField(observed, 'articleAlias') ?? dataField(observed, 'ArticleAlias')) !== alias
        || (dataField(observed, 'title') ?? dataField(observed, 'Title')) !== alias || readbackTimestamp !== dataLeitura) {
        return { status: 'uncertain', reason: 'readback-mismatch', retry: false };
      }
      return { status: 'recorded', articleAlias: alias, dataLeitura, verification: 'sharepoint-readback' };
    } catch {
      return dispatched
        ? { status: 'uncertain', reason: 'write-outcome-unknown', retry: false }
        : { status: 'unavailable', reason: 'query-failed' };
    } finally {
      inflight.delete(key);
    }
  }

  return Object.freeze({ record });
}

function validRows(rows) {
  if (!Array.isArray(rows) || Object.getPrototypeOf(rows) !== Array.prototype) throw new ValidationError('Resultado de consulta inválido.');
  const length = dataField(rows, 'length');
  if (!Number.isSafeInteger(length) || length < 0 || Reflect.ownKeys(rows).length !== length + 1) throw new ValidationError('Resultado de consulta incompleto.');
  const result = [];
  for (let index = 0; index < length; index++) {
    const row = dataField(rows, String(index));
    if (!row || typeof row !== 'object' || Array.isArray(row)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(row))) throw new ValidationError('Linha de consulta inválida.');
    result.push(row);
  }
  return result;
}

export { INDEX as ARTICLE_READ_DEDUPE_INDEX };
