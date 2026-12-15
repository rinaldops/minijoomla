import { DataError, ValidationError } from '../core/contracts.js';

const MAX_PAGES = 100;
const MAX_LINK = 4000;

function fail(message) { throw new ValidationError(message); }
function positiveId(value, name) {
  const number = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number < 1) fail(`${name} inválido.`);
  return number;
}
function plainObject(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(`${name} inválido.`);
  return value;
}
function contextPath(value, name) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.endsWith('/') || /[?#\\\u0000-\u0020\u007f]/.test(value)
    || /%2f|%5c|%2e/i.test(value) || value.slice(1).split('/').some(part => !part || part === '.' || part === '..')) fail(`${name} inválido.`);
  return value;
}
function registryListPath(value) {
  if (typeof value !== 'string' || value.startsWith('/') || value.endsWith('/') || /[?#\\\u0000-\u0020\u007f]/.test(value)
    || /%2f|%5c|%2e/i.test(value) || value.split('/').some(part => !part || part === '.' || part === '..' || !/^[A-Za-z0-9_'().-]+$/.test(part))) {
    fail('listPath inválido.');
  }
  return value;
}
function canonicalWebUrl(value, name = 'webUrl') {
  if (value === '' || value === '/') return '/';
  if (typeof value !== 'string') fail(`${name} inválida.`);
  return contextPath(value, name);
}
function listRoot({ webUrl, listId, listPath }) {
  const canonicalWeb = canonicalWebUrl(webUrl);
  const web = canonicalWeb === '/' ? '' : canonicalWeb;
  if ((listId === undefined) === (listPath === undefined)) fail('Informe exatamente um de listId ou listPath.');
  let target;
  if (listId !== undefined) {
    if (typeof listId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(listId)) fail('listId inválido.');
    target = `lists(guid'${listId}')`;
  } else {
    if (typeof listPath !== 'string') fail('listPath inválido.');
    if (!listPath.startsWith('/')) {
      // The public SPMIDDLE contract supplies a REST-relative list route
      // (for example lists/getbytitle('Articles')); append that route directly
      // without looking up remote list metadata or inventing a physical URL.
      target = registryListPath(listPath);
      return `${web}/_api/web/${target}`;
    }
    // Keep support for explicitly supplied server-relative physical list URLs.
    target = contextPath(listPath, 'listPath');
    if (web && !target.startsWith(`${web}/`)) fail('listPath fora do webUrl.');
    return `${web}/_api/web/GetList(@listUrl)?@listUrl='${encodeURIComponent(target)}'`;
  }
  return `${web}/_api/web/${target}`;
}
function itemId(value) { return positiveId(value, 'itemId'); }
function versionKey(value) {
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^(?:\d+(?:\.\d+)?|[A-Za-z0-9_-]{1,100})$/.test(String(value))) fail('versionId inválido.');
  return String(value);
}
function responseData(response) {
  if (!response || !Number.isInteger(response.status) || response.status < 200 || response.status >= 300 || response.complete === false || response.truncated === true) {
    const error = new Error('Falha ao consultar versões do artigo.');
    error.status = response?.status;
    throw error;
  }
  return response.data?.d ?? response.data;
}
// Version metadata shape is confirmed by the authorized phase-0 receipt;
// editable field coverage and value semantics remain provisional separately.
export function adaptVersionsPage(response) {
  const data = responseData(response);
  const rows = data?.value ?? data?.results ?? data?.d?.results;
  if (!Array.isArray(rows) || data?.complete === false || data?.truncated === true) throw new TypeError('Formato provisório de página de versões incompleto.');
  const nextLink = data?.['@odata.nextLink'] ?? data?.['odata.nextLink'] ?? data?.__next ?? data?.d?.__next ?? null;
  const items = rows.map((row) => {
    plainObject(row, 'metadado de versão');
    const id = row.VersionId ?? row.versionId ?? row.Id ?? row.id;
    if (id === undefined || id === null) throw new TypeError('Versão sem identificador.');
    const item = {
      id: versionKey(id),
      label: row.VersionLabel ?? row.versionLabel ?? row.Label ?? row.label ?? String(id),
      created: row.Created ?? row.created ?? null,
      modified: row.Modified ?? row.modified ?? null,
      // LookupValue is the safe display label; never expose LookupId or Email.
      author: row.Author && typeof row.Author === 'object' && typeof row.Author.LookupValue === 'string' ? row.Author.LookupValue : null
    };
    const current = typeof row.IsCurrentVersion === 'boolean' ? row.IsCurrentVersion
      : typeof row.isCurrentVersion === 'boolean' ? row.isCurrentVersion : undefined;
    if (current !== undefined) item.isCurrentVersion = current;
    return item;
  });
  return { items, nextLink, metadataConfirmed: true, fieldValuesConfirmed: false, valueTypesConfirmed: false, paginationObserved: false };
}

export function adaptVersionFields(response) {
  const data = responseData(response);
  const entity = data?.d ?? data;
  const fields = entity?.Fields ?? entity?.fields ?? entity;
  plainObject(fields, 'campos da versão');
  const output = Object.create(null);
  for (const key of Object.keys(fields)) {
    if (['__metadata', 'Fields', 'fields', 'VersionId', 'VersionLabel', 'IsCurrentVersion', 'Created', 'CreatedBy', 'Modified', 'ModifiedBy', 'Author', 'Editor', 'ETag', 'odata.etag', '@odata.etag'].includes(key)) continue;
    if (['Id', 'ID', 'id'].includes(key) || /^(?:Created|Modified|Author|Editor)$/i.test(key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(fields, key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Resposta de versão não contém somente campos de dados.');
    output[key] = descriptor.value;
  }
  return output;
}

function continuation(value, originalPath, transport, webUrl) {
  if (typeof value !== 'string' || !value || value.length > MAX_LINK || /[\\\u0000-\u0020\u007f]/.test(value) || value.startsWith('//')) fail('Link de paginação inválido.');
  const origin = transport.origin ?? globalThis.location?.origin;
  let path = value;
  if (/^https?:\/\//i.test(value)) {
    let url;
    try { url = new URL(value); } catch { fail('Link de paginação inválido.'); }
    if (!origin || url.origin !== origin || url.username || url.password || url.hash) fail('Origem do link de paginação inválida.');
    path = `${url.pathname}${url.search}`;
  } else if (!value.startsWith('/')) {
    path = `${originalPath}${value.startsWith('?') ? value : `?${value}`}`;
  }
  const queryAt = path.indexOf('?');
  const pathname = queryAt < 0 ? path : path.slice(0, queryAt);
  if (pathname !== originalPath || queryAt < 0 || !path.slice(queryAt + 1) || /%2f|%5c|%2e/i.test(pathname) || webUrl !== '/' && !pathname.startsWith(`${webUrl}/`)) fail('Caminho do link de paginação inválido.');
  return path;
}

/**
 * GET-only adapter for SharePoint list item versions. Version metadata and
 * detail endpoint shapes are confirmed; article-field coverage/types and
 * observed tenant pagination remain separately provisional.
 */
export function createSharePointItemVersionsPort({ transport, webUrl = transport?.webUrl, listId, listPath } = {}) {
  if (!transport || typeof transport.request !== 'function') throw new TypeError('transport.request deve ser uma função.');
  const canonicalWeb = canonicalWebUrl(webUrl);
  const root = listRoot({ webUrl: canonicalWeb, listId, listPath });
  if (transport.webUrl !== undefined && canonicalWebUrl(transport.webUrl, 'webUrl do transporte') !== canonicalWeb) throw new TypeError('webUrl do transporte diverge do contexto de versões.');
  function request(path) {
    return Promise.resolve().then(() => transport.request(path, { method: 'GET', cache: 'no-store' })).then(response => {
      try { return { response, data: responseData(response) }; }
      catch (error) { throw new DataError('Falha ao consultar versões do artigo.', { cause: error }); }
    }).catch(error => {
      if (error instanceof DataError) throw error;
      throw new DataError('Falha ao consultar versões do artigo.', { cause: error });
    });
  }
  async function list(id, { nextLink } = {}) {
    const original = `${root}/items(${itemId(id)})/versions`;
    const url = nextLink === undefined ? `${original}?$orderby=VersionId%20desc` : continuation(nextLink, original, transport, canonicalWeb);
    const { response } = await request(url);
    try { return adaptVersionsPage(response); }
    catch (cause) { throw new DataError('Resposta de versões incompleta ou inválida.', { cause }); }
  }
  async function fields(id, versionId) {
    const path = `${root}/items(${itemId(id)})/versions(${encodeURIComponent(versionKey(versionId))})`;
    const { response } = await request(path);
    try { return adaptVersionFields(response); }
    catch (cause) { throw new DataError('Campos da versão incompletos ou inválidos.', { cause }); }
  }
  return Object.freeze({ list, fields, provisional: true, metadataConfirmed: true, fieldValuesConfirmed: false, valueTypesConfirmed: false, paginationObserved: false });
}
