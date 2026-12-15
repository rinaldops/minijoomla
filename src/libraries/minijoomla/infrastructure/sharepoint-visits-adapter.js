import { ValidationError } from '../core/contracts.js';

const PAGE_SIZE_MAX = 100;
const MAX_PAGES = 20;
const MAX_ITEMS = PAGE_SIZE_MAX * MAX_PAGES;
const AUTHOR_FIELDS = Object.freeze(['AuthorId']);
const VISIT_DEDUPE_INDEX = Object.freeze({ name: 'visitorsByAuthor', fields: AUTHOR_FIELDS });
const READ_DEDUPE_INDEX = Object.freeze({ name: 'authorArticle', fields: Object.freeze(['AuthorId', 'ArticleAlias']) });
const LATEST_VISIT_INDEX = Object.freeze({ name: 'lastVisit', fields: Object.freeze(['UltimaVisita']) });
const FIRST_READ_INDEX = Object.freeze({ name: 'firstReadPeriod', fields: Object.freeze(['DataLeitura']) });
const VISITOR_SELECT = 'Id,Title,AuthorId,PrimeiraVisita,UltimaVisita,UltimaRota,ContagemVisitas';
const READ_SELECT = 'Id,Title,AuthorId,ArticleAlias,DataLeitura';
const FORBIDDEN_AUTHOR_FIELDS = new Set(['author', 'authorid', 'pessoaid']);

function own(value, key) {
  if (!value || typeof value !== 'object') return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (descriptor && !Object.hasOwn(descriptor, 'value')) throw new ValidationError(`Propriedade inválida: ${key}.`);
  return descriptor?.value;
}

function plain(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new ValidationError(`${label} inválido.`);
  }
  return value;
}

function positiveId(value, label = 'id') {
  const id = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(id) || id < 1) throw new ValidationError(`${label} inválido.`);
  return id;
}

function safeFieldInput(input, allowed, label) {
  plain(input, label);
  const output = Object.create(null);
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (typeof key !== 'string' || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
      throw new ValidationError(`${label} contém propriedade inválida.`);
    }
    if (FORBIDDEN_AUTHOR_FIELDS.has(key.toLowerCase())) continue;
    if (!allowed.includes(key)) throw new ValidationError(`${label} contém campo não suportado: ${key}.`);
    output[key] = descriptor.value;
  }
  return output;
}

function cleanWebUrl(value) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('webUrl server-relative é obrigatório.');
  const path = value.trim().replace(/\/+$/, '');
  if (path === '') return '/';
  if (!path.startsWith('/') || path.startsWith('//') || /[?#\\\u0000-\u0020\u007f]/.test(path)
    || path.split('/').some(segment => segment === '.' || segment === '..')) throw new TypeError('webUrl inválido.');
  return path;
}

function listRoot(webUrl, reference, label) {
  plain(reference, `listRefs.${label}`);
  const listId = own(reference, 'listId');
  const listPath = own(reference, 'listPath');
  const listName = own(reference, 'listName');
  const allowedNames = label === 'visitors' ? ['MiniJoomlaVisitantes', 'R06-Prova-Visitantes'] : ['MiniJoomlaLeituras', 'R06-Prova-Leituras'];
  if ((listId === undefined) === (listPath === undefined)) throw new TypeError(`${label} exige exatamente um listId ou listPath explícito.`);
  const prefix = webUrl === '/' ? '' : webUrl;
  if (listId !== undefined) {
    if (typeof listId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(listId)) {
      throw new TypeError(`${label} listId inválido.`);
    }
    if (!allowedNames.includes(listName)) throw new TypeError(`${label} listName dedicado é obrigatório junto ao listId explícito.`);
    return `${prefix}/_api/web/lists(guid'${listId}')`;
  }
  if (typeof listPath !== 'string' || !/^lists\/[A-Za-z0-9_'().-]+(?:\/[A-Za-z0-9_'().-]+)*$/.test(listPath)
    || listPath.includes('..')) throw new TypeError(`${label} listPath deve ser uma referência REST explícita e segura.`);
  const allowedTitles = label === 'visitors' ? ["lists/getbytitle('MiniJoomlaVisitantes')", "lists/getbytitle('R06-Prova-Visitantes')"]
    : ["lists/getbytitle('MiniJoomlaLeituras')", "lists/getbytitle('R06-Prova-Leituras')"];
  if (!allowedTitles.includes(listPath)) throw new TypeError(`${label} listPath deve apontar somente à lista R-06 dedicada esperada.`);
  if (listName !== undefined && !allowedNames.includes(listName)) throw new TypeError(`${label} listName não corresponde a uma lista dedicada R-06.`);
  return `${prefix}/_api/web/${listPath}`;
}

function quote(value) { return String(value).replace(/'/g, "''"); }
function responseData(response) {
  if (!response || !Number.isInteger(response.status) || response.status < 200 || response.status >= 300
    || response.complete === false || response.truncated === true) {
    const error = new Error('SharePoint visits request failed or incomplete.');
    if (Number.isInteger(response?.status)) error.status = response.status;
    throw error;
  }
  return response.data?.d ?? response.data;
}
function collection(data) {
  const items = data?.value ?? data?.results ?? data?.d?.results;
  if (!Array.isArray(items)) throw new Error('SharePoint visits collection response is incomplete.');
  if (data.complete === false || data.truncated === true) throw new Error('SharePoint visits collection response is incomplete.');
  const next = data['@odata.nextLink'] ?? data['odata.nextLink'] ?? data.__next ?? null;
  return { items, next };
}
function rowId(row) { return positiveId(own(row, 'Id') ?? own(row, 'ID') ?? own(row, 'id')); }
function authorId(row) {
  const raw = own(row, 'AuthorId') ?? own(row, 'authorId');
  if (raw === undefined || raw === null || raw === '') return undefined;
  return positiveId(raw, 'AuthorId');
}
function etagFrom(response, data) {
  const value = response?.etag ?? own(data, 'odata.etag') ?? own(data, '@odata.etag') ?? own(own(data, '__metadata'), 'etag');
  if (typeof value !== 'string' || value.length < 1 || value.length > 512 || /[\u0000-\u001f\u007f]/.test(value) || value.trim() === '*') {
    throw new Error('SharePoint item response did not include an opaque item ETag.');
  }
  return value;
}
function mappedRow(data, etag) {
  plain(data, 'SharePoint item');
  const id = authorId(data);
  if (id === undefined) throw new Error('SharePoint item is missing native AuthorId.');
  const mapped = {
    id: rowId(data),
    title: own(data, 'Title'),
    authorId: id,
    etag
  };
  for (const [domain, wire] of [
    ['primeiraVisita', 'PrimeiraVisita'], ['ultimaVisita', 'UltimaVisita'],
    ['ultimaRota', 'UltimaRota'], ['contagemVisitas', 'ContagemVisitas'],
    ['articleAlias', 'ArticleAlias'], ['dataLeitura', 'DataLeitura']
  ]) {
    const value = own(data, wire);
    if (value !== undefined) mapped[domain] = value;
  }
  return mapped;
}
function checkCapability(capabilities, expected) {
  const capability = own(capabilities, expected.name);
  if (!capability || typeof capability !== 'object' || own(capability, 'effective') !== true
    || own(capability, 'approved') !== true || own(capability, 'source') !== 'sharepoint-readback'
    || own(capability, 'indexName') !== expected.name) {
    throw new Error(`Required SharePoint index capability is not explicitly approved and verified: ${expected.name}.`);
  }
  const fields = own(capability, 'fields');
  if (!Array.isArray(fields) || fields.length !== expected.fields.length
    || !expected.fields.every((field, index) => own(fields, String(index)) === field)) {
    throw new Error(`SharePoint index capability does not match the approved type: ${expected.name}.`);
  }
  return Object.freeze({ indexName: expected.name, fields: [...expected.fields], effective: true });
}

function safeCapabilities(value) {
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
      throw new TypeError('capabilities deve conter somente propriedades próprias de dados.');
    }
    if (!Object.values({ ...SHAREPOINT_VISITS_INDEXES }).some(index => index.name === key)) {
      throw new TypeError(`Capability index não suportada: ${key}.`);
    }
    const entry = plain(descriptor.value, `capabilities.${key}`);
    const fields = own(entry, 'fields');
    result[key] = Object.freeze({
      approved: own(entry, 'approved'), effective: own(entry, 'effective'), indexName: own(entry, 'indexName'),
      source: own(entry, 'source'),
      fields: Array.isArray(fields) ? fields.map((field, index) => own(fields, String(index))) : fields
    });
  }
  return Object.freeze(result);
}

function nextPath(value, { origin, collectionPath, webUrl }) {
  if (typeof value !== 'string' || !value || value.length > 4000 || /[\\\u0000-\u0020\u007f]/.test(value) || value.startsWith('//')) {
    throw new Error('Invalid SharePoint continuation link.');
  }
  let path = value;
  if (/^https?:\/\//i.test(path)) {
    let url;
    try { url = new URL(path); } catch { throw new Error('Invalid SharePoint continuation link.'); }
    if (!origin || url.origin !== origin || url.username || url.password || url.hash) throw new Error('SharePoint continuation origin mismatch.');
    path = `${url.pathname}${url.search}`;
  }
  if (path.startsWith('/_api/')) path = `${webUrl === '/' ? '' : webUrl}${path}`;
  if (!path.startsWith('/')) {
    if (path.startsWith('?')) path = `${collectionPath}${path}`;
    else throw new Error('SharePoint continuation path mismatch.');
  }
  if (path.split('?')[0] !== collectionPath || !path.includes('?')) throw new Error('SharePoint continuation path mismatch.');
  return path;
}

function indexDescriptor(index) {
  return Object.freeze({ indexName: index.indexName, fields: [...index.fields], effective: true });
}

/**
 * Read/write adapter for the two dedicated R-06 lists. Construction is local
 * and inert: callers must inject both list references, transport, and explicit
 * approved/read-back index capabilities before any port can issue REST calls.
 * No provisioning, permission changes, or list discovery is performed here.
 */
export function createSharePointVisitsAdapter({ transport, webUrl = transport?.webUrl, listRefs, capabilities = {} } = {}) {
  if (!transport || typeof transport.request !== 'function') throw new TypeError('transport.request deve ser uma função injetada.');
  const site = cleanWebUrl(webUrl);
  if (transport.webUrl !== undefined && cleanWebUrl(transport.webUrl) !== site) throw new TypeError('webUrl diverge do transporte injetado.');
  plain(listRefs, 'listRefs');
  const visitorRef = plain(own(listRefs, 'visitors'), 'listRefs.visitors');
  const readRef = plain(own(listRefs, 'reads'), 'listRefs.reads');
  const visitorsRoot = listRoot(site, visitorRef, 'visitors');
  const readsRoot = listRoot(site, readRef, 'reads');
  plain(capabilities, 'capabilities');
  const approvedCapabilities = safeCapabilities(capabilities);
  const origin = transport.origin ?? globalThis.location?.origin;

  async function request(path, options) {
    return Promise.resolve().then(() => transport.request(path, options)).then(response => ({ response, data: responseData(response) }));
  }
  async function readItem(root, id, select) {
    const { response, data } = await request(`${root}/items(${positiveId(id)})?$select=${encodeURIComponent(select)}`, { method: 'GET', cache: 'no-store' });
    return mappedRow(data, etagFrom(response, data));
  }
  async function getPages(collectionPath, firstUrl, maxItems = MAX_ITEMS) {
    const items = [];
    const seen = new Set();
    let url = firstUrl;
    let pages = 0;
    while (url && pages < MAX_PAGES && items.length <= maxItems) {
      const { data } = await request(url, { method: 'GET', cache: 'no-store' });
      const page = collection(data);
      if (page.items.length > PAGE_SIZE_MAX || items.length + page.items.length > maxItems) throw new Error('SharePoint query exceeded its bounded result limit.');
      items.push(...page.items);
      pages++;
      if (page.next === null || page.next === undefined || page.next === '') { url = null; break; }
      const safe = nextPath(page.next, { origin, collectionPath, webUrl: site });
      if (seen.has(safe)) throw new Error('SharePoint returned a repeated continuation link.');
      seen.add(safe);
      url = safe;
    }
    if (url) throw new Error('SharePoint query did not complete within its page bound.');
    return items;
  }
  async function getPage(collectionPath, url, pageSize) {
    const { data } = await request(url, { method: 'GET', cache: 'no-store' });
    const page = collection(data);
    if (page.items.length > pageSize) throw new Error('SharePoint query exceeded its requested page size.');
    const next = page.next === null || page.next === undefined || page.next === ''
      ? undefined : nextPath(page.next, { origin, collectionPath, webUrl: site });
    if (next === url) throw new Error('SharePoint returned a repeated continuation link.');
    return { items: page.items.map(row => mappedRow(row, etagFrom(null, row))), ...(next === undefined ? {} : { nextCursor: next }) };
  }
  function queryUrl(root, select, filter, orderBy, top) {
    const query = [`$select=${encodeURIComponent(select)}`];
    if (filter) query.push(`$filter=${encodeURIComponent(filter)}`);
    if (orderBy) query.push(`$orderby=${encodeURIComponent(orderBy)}`);
    if (top !== undefined) query.push(`$top=${encodeURIComponent(String(top))}`);
    return `${root}/items?${query.join('&')}`;
  }
  function authorLookupPort(root, select, index) {
    async function lookupByAuthor(id, { limit = 2 } = {}) {
      const author = positiveId(id, 'authorId');
      if (!Number.isSafeInteger(limit) || limit !== 2) throw new ValidationError('lookupByAuthor aceita somente limit=2.');
      const descriptor = checkCapability(approvedCapabilities, index);
      const path = `${root}/items`;
      const query = queryUrl(root, select, `AuthorId eq ${author}`, undefined, limit);
      const rows = await getPages(path, query, limit);
      return {
        items: rows.map(row => mappedRow(row, etagFrom(null, row))),
        complete: true,
        truncated: false,
        filter: { AuthorId: author },
        appliedLimit: limit,
        descriptor
      };
    }
    return lookupByAuthor;
  }

  const visitors = Object.freeze({
    async lookupByAuthor(author, options) {
      const lookup = authorLookupPort(visitorsRoot, VISITOR_SELECT, VISIT_DEDUPE_INDEX);
      return lookup(author, options);
    },
    get: id => readItem(visitorsRoot, id, VISITOR_SELECT),
    async create(input) {
      const values = safeFieldInput(input, ['title', 'primeiraVisita', 'ultimaVisita', 'ultimaRota', 'contagemVisitas'], 'visit create');
      const body = Object.create(null);
      for (const [domain, wire] of Object.entries({ title: 'Title', primeiraVisita: 'PrimeiraVisita', ultimaVisita: 'UltimaVisita', ultimaRota: 'UltimaRota', contagemVisitas: 'ContagemVisitas' })) {
        if (Object.hasOwn(values, domain)) body[wire] = values[domain];
      }
      const { response, data } = await request(`${visitorsRoot}/items`, { method: 'POST', body });
      return { id: rowId(data), etag: etagFrom(response, data) };
    },
    async update(id, input, options = {}) {
      const patch = safeFieldInput(input, ['title', 'ultimaVisita', 'ultimaRota', 'contagemVisitas'], 'visit update');
      const etag = own(options, 'etag');
      if (typeof etag !== 'string' || !etag || etag.trim() === '*') throw new ValidationError('ETag opaca específica obrigatória.');
      const body = Object.create(null);
      for (const [domain, wire] of Object.entries({ title: 'Title', ultimaVisita: 'UltimaVisita', ultimaRota: 'UltimaRota', contagemVisitas: 'ContagemVisitas' })) {
        if (Object.hasOwn(patch, domain)) body[wire] = patch[domain];
      }
      await request(`${visitorsRoot}/items(${positiveId(id)})`, { method: 'MERGE', body, etag });
      return { id: positiveId(id) };
    }
  });

  const reads = Object.freeze({
    async findByAuthorArticle({ authorId: id, articleAlias, limit = 2, filter = { AuthorId: id, ArticleAlias: articleAlias }, index = READ_DEDUPE_INDEX } = {}) {
      const author = positiveId(id, 'authorId');
      if (typeof articleAlias !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,99}$/.test(articleAlias)) throw new ValidationError('articleAlias inválido.');
      if (limit !== 2) throw new ValidationError('findByAuthorArticle aceita somente limit=2.');
      plain(filter, 'read query filter');
      if (positiveId(own(filter, 'AuthorId'), 'filter.AuthorId') !== author || own(filter, 'ArticleAlias') !== articleAlias) {
        throw new ValidationError('Filtro indexado de leitura diverge da chave consultada.');
      }
      if (Reflect.ownKeys(filter).length !== 2) throw new ValidationError('Filtro indexado de leitura deve conter somente AuthorId e ArticleAlias.');
      plain(index, 'read query index');
      if (own(index, 'name') !== READ_DEDUPE_INDEX.name || !Array.isArray(own(index, 'fields'))
        || own(index, 'fields').length !== READ_DEDUPE_INDEX.fields.length
        || !READ_DEDUPE_INDEX.fields.every((field, position) => own(own(index, 'fields'), String(position)) === field)) {
        throw new ValidationError('Índice de dedupe de leituras diverge do contrato.');
      }
      const capability = checkCapability(approvedCapabilities, READ_DEDUPE_INDEX);
      const path = `${readsRoot}/items`;
      const rows = await getPages(path, queryUrl(readsRoot, READ_SELECT, `AuthorId eq ${author} and ArticleAlias eq '${quote(articleAlias)}'`, undefined, limit), limit);
      const executedFilter = Object.freeze({ AuthorId: author, ArticleAlias: articleAlias });
      return {
        items: rows.map(row => mappedRow(row, etagFrom(null, row))), complete: true, truncated: false,
        descriptor: Object.freeze({ ...capability, appliedLimit: 2, filter: executedFilter })
      };
    },
    async create(input) {
      const values = safeFieldInput(input, ['title', 'articleAlias', 'dataLeitura'], 'read create');
      const body = Object.create(null);
      for (const [domain, wire] of Object.entries({ title: 'Title', articleAlias: 'ArticleAlias', dataLeitura: 'DataLeitura' })) {
        if (Object.hasOwn(values, domain)) body[wire] = values[domain];
      }
      const { response, data } = await request(`${readsRoot}/items`, { method: 'POST', body });
      return { id: rowId(data), etag: etagFrom(response, data) };
    },
    readback: id => readItem(readsRoot, id, READ_SELECT)
  });

  const queries = Object.freeze({
    async latestPage({ since, asOf, pageSize = PAGE_SIZE_MAX, cursor, orderBy = 'UltimaVisita desc', index = LATEST_VISIT_INDEX } = {}) {
      const descriptor = checkCapability(approvedCapabilities, LATEST_VISIT_INDEX);
      if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > PAGE_SIZE_MAX || orderBy !== 'UltimaVisita desc') throw new ValidationError('Consulta de visitantes fora do contrato.');
      const filters = [];
      if (since !== undefined) filters.push(`UltimaVisita ge datetime'${quote(since)}'`);
      if (asOf !== undefined) filters.push(`UltimaVisita le datetime'${quote(asOf)}'`);
      const collectionPath = `${visitorsRoot}/items`;
      const first = queryUrl(visitorsRoot, VISITOR_SELECT, filters.join(' and '), orderBy, pageSize);
      const url = cursor === undefined ? first : nextPath(cursor, { origin, collectionPath, webUrl: site });
      const page = await getPage(collectionPath, url, pageSize);
      return { ...page, complete: true, truncated: false, descriptor: { ...indexDescriptor(descriptor), orderBy } };
    },
    async firstReadsPage({ from, to, pageSize = PAGE_SIZE_MAX, cursor, orderBy = 'DataLeitura asc', index = FIRST_READ_INDEX } = {}) {
      const descriptor = checkCapability(approvedCapabilities, FIRST_READ_INDEX);
      if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > PAGE_SIZE_MAX || orderBy !== 'DataLeitura asc') throw new ValidationError('Consulta de leituras fora do contrato.');
      const filters = [];
      if (from !== undefined) filters.push(`DataLeitura ge datetime'${quote(from)}'`);
      if (to !== undefined) filters.push(`DataLeitura le datetime'${quote(to)}'`);
      const collectionPath = `${readsRoot}/items`;
      const first = queryUrl(readsRoot, READ_SELECT, filters.join(' and '), orderBy, pageSize);
      const url = cursor === undefined ? first : nextPath(cursor, { origin, collectionPath, webUrl: site });
      const page = await getPage(collectionPath, url, pageSize);
      return { ...page, complete: true, truncated: false, descriptor: { ...indexDescriptor(descriptor), orderBy } };
    }
  });

  const safeRefs = Object.freeze({
    visitors: Object.freeze({ ...(own(visitorRef, 'listId') === undefined ? { listPath: own(visitorRef, 'listPath') } : { listId: own(visitorRef, 'listId') }), ...(own(visitorRef, 'listName') === undefined ? {} : { listName: own(visitorRef, 'listName') }) }),
    reads: Object.freeze({ ...(own(readRef, 'listId') === undefined ? { listPath: own(readRef, 'listPath') } : { listId: own(readRef, 'listId') }), ...(own(readRef, 'listName') === undefined ? {} : { listName: own(readRef, 'listName') }) })
  });
  return Object.freeze({ visitors, reads, queries, capabilities: approvedCapabilities, listRefs: safeRefs });
}

/** Bridge the separate writes/lookups and read-only aggregate query ports. */
export function createVisitsPorts(adapter) {
  if (!adapter || !adapter.visitors || !adapter.reads || !adapter.queries) throw new TypeError('SharePoint visits adapter incompleto.');
  return Object.freeze({
    visitors: adapter.visitors,
    reads: adapter.reads,
    queries: adapter.queries,
    tracker: Object.freeze({ visitors: adapter.visitors, reads: adapter.reads }),
    query: Object.freeze({
      visitors: Object.freeze({ latestPage: adapter.queries.latestPage }),
      reads: Object.freeze({ firstReadsPage: adapter.queries.firstReadsPage })
    })
  });
}

export const SHAREPOINT_VISITS_INDEXES = Object.freeze({
  visitorByAuthor: VISIT_DEDUPE_INDEX,
  readByAuthorArticle: READ_DEDUPE_INDEX,
  latestVisitors: LATEST_VISIT_INDEX,
  firstReads: FIRST_READ_INDEX
});
