import { ValidationError } from '../core/contracts.js';
import { MINIJOOMLA_FIELD_MAPPINGS } from '../infrastructure/spmiddle-repositories.js';

const MAX_PAGES = 100;
const MAX_VERSIONS = 10000;
const editableFieldsFor = (mapping) => Object.freeze(Object.entries(mapping)
  .filter(([key, value]) => key !== 'id' && key !== 'created' && key !== 'modified' && (typeof value === 'string' || typeof value?.internalName === 'string' && value.readOnly !== true))
  .map(([key, value]) => Object.freeze({ key, internalName: typeof value === 'string' ? value : value.internalName })));
const EDITABLE_FIELDS = editableFieldsFor(MINIJOOMLA_FIELD_MAPPINGS.articles);
const READ_ONLY = new Set(['id', 'etag', 'created', 'modified', 'ETag', 'Created', 'Modified']);

class HistoryFailure extends Error {
  constructor(status, message, cause) { super(message, cause ? { cause } : undefined); this.status = status; }
}
const fail = (status, message, cause) => { throw new HistoryFailure(status, message, cause); };
function dataObject(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new ValidationError(`${name} inválido.`);
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') throw new ValidationError(`${name} inválido.`);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (key === 'etag' && !descriptor.enumerable && Object.hasOwn(descriptor, 'value')) continue;
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw new ValidationError(`${name} deve conter dados próprios.`);
    Object.defineProperty(result, key, { value: descriptor.value, enumerable: true, configurable: true, writable: true });
  }
  return result;
}
function field(value, key) {
  const descriptor = value && Object.getOwnPropertyDescriptor(value, key);
  if (descriptor && !Object.hasOwn(descriptor, 'value')) throw new ValidationError(`Propriedade de dados obrigatória: ${key}.`);
  return descriptor?.value;
}
function id(value) {
  const number = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number < 1) throw new ValidationError('id do artigo inválido.');
  return number;
}
function etag(value) {
  // Match articles.update's established opaque-tag contract exactly; do not
  // parse, trim, quote-normalize, or otherwise rewrite the repository token.
  if (typeof value !== 'string' || !value.trim() || value.trim() === '*') throw new ValidationError('ETag específico obrigatório.');
  return value;
}
function versionId(value) {
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^(?:\d+(?:\.\d+)?|[A-Za-z0-9_-]{1,100})$/.test(String(value))) throw new ValidationError('Identificador de versão inválido.');
  return String(value);
}
function errorStatus(error) {
  const seen = new Set();
  let current = error;
  for (let depth = 0; depth < 16 && current && (typeof current === 'object' || typeof current === 'function') && !seen.has(current); depth++) {
    seen.add(current);
    const statusDescriptor = Object.getOwnPropertyDescriptor(current, 'status');
    if (statusDescriptor && Object.hasOwn(statusDescriptor, 'value') && Number.isInteger(statusDescriptor.value)) return statusDescriptor.value;
    const causeDescriptor = Object.getOwnPropertyDescriptor(current, 'cause');
    if (!causeDescriptor || !Object.hasOwn(causeDescriptor, 'value')) break;
    current = causeDescriptor.value;
  }
  return undefined;
}
function mapVersionFields(wire, editableFields) {
  const source = dataObject(wire, 'Campos da versão');
  const result = Object.create(null);
  for (const { key, internalName } of editableFields) {
    if (Object.hasOwn(source, internalName)) result[key] = source[internalName];
    else if (Object.hasOwn(source, key)) result[key] = source[key];
  }
  return result;
}
function snapshotTag(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new ValidationError('Artigo não encontrado.');
  return etag(field(record, 'etag'));
}
function editableRecord(record, editableFields) {
  const source = dataObject(record, 'Artigo');
  const result = Object.create(null);
  for (const { key } of editableFields) if (Object.hasOwn(source, key)) result[key] = source[key];
  return result;
}
function equal(left, right) {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, index) => equal(item, right[index]));
  const a = Object.keys(left).sort(), b = Object.keys(right).sort();
  return a.length === b.length && a.every((key, index) => key === b[index] && equal(left[key], right[key]));
}
const OPTIONAL_TEXT_FIELDS = new Set([
  'author', 'authorAlias', 'language', 'note', 'versionNote',
  'metaDescription', 'metaKeywords', 'introtext', 'fulltext'
]);
const JSON_MAX_DEPTH = 32;
const JSON_MAX_NODES = 50000;
function cloneSafeJsonData(value, seen = new Set(), depth = 0, budget = { nodes: 0 }) {
  if (depth > JSON_MAX_DEPTH || ++budget.nodes > JSON_MAX_NODES) return { valid: false };
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return { valid: true, value };
  if (typeof value === 'number') return { valid: Number.isFinite(value), value };
  if (typeof value !== 'object' || seen.has(value)) return { valid: false };

  const prototype = Object.getPrototypeOf(value);
  const isArray = Array.isArray(value);
  if (isArray ? prototype !== Array.prototype : ![Object.prototype, null].includes(prototype)) return { valid: false };
  seen.add(value);
  const keys = Reflect.ownKeys(value);
  if (keys.length > JSON_MAX_NODES - budget.nodes) return { valid: false };
  if (keys.some(key => typeof key !== 'string')) return { valid: false };
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const result = isArray ? [] : Object.create(null);
  if (isArray) {
    const lengthDescriptor = descriptors.length;
    if (!lengthDescriptor || !Object.hasOwn(lengthDescriptor, 'value') || !Number.isSafeInteger(lengthDescriptor.value)
      || lengthDescriptor.value < 0 || keys.length !== lengthDescriptor.value + 1) return { valid: false };
    for (let index = 0; index < lengthDescriptor.value; index++) {
      const key = String(index), descriptor = descriptors[key];
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) return { valid: false };
      const child = cloneSafeJsonData(descriptor.value, seen, depth + 1, budget);
      if (!child.valid) return { valid: false };
      result.push(child.value);
    }
    if (keys.some(key => key !== 'length' && (!/^(?:0|[1-9]\d*)$/.test(key) || Number(key) >= lengthDescriptor.value))) return { valid: false };
  } else {
    for (const key of keys) {
      const descriptor = descriptors[key];
      if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) return { valid: false };
      const child = cloneSafeJsonData(descriptor.value, seen, depth + 1, budget);
      if (!child.valid) return { valid: false };
      Object.defineProperty(result, key, { value: child.value, enumerable: true, configurable: true, writable: true });
    }
  }
  seen.delete(value);
  return { valid: true, value: result };
}
function safeJsonData(value) {
  try { return cloneSafeJsonData(value); } catch { return { valid: false }; }
}
function isSafePlainDataObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const cloned = safeJsonData(value);
  return cloned.valid && cloned.value !== null && !Array.isArray(cloned.value);
}
function safeJsonObject(value) {
  let candidate = value;
  if (typeof candidate === 'string') {
    try { candidate = JSON.parse(candidate); } catch { return { valid: false }; }
  }
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)
    || typeof value === 'string' && !isSafePlainDataObject(candidate)) return { valid: false };
  const cloned = safeJsonData(candidate);
  return cloned.valid ? cloned : { valid: false };
}
function attribsJsonObject(value) {
  if (value === null || value === '') return { valid: true, value: Object.create(null) };
  return safeJsonObject(value);
}
function validHistoricalAttribsJson(value) {
  return value === null || value === '' || typeof value === 'string' && safeJsonObject(value).valid
    || typeof value === 'object' && isSafePlainDataObject(value);
}
function semanticEqualForField(key, left, right) {
  if (key === 'attribsJson') {
    const leftObject = attribsJsonObject(left), rightObject = attribsJsonObject(right);
    return leftObject.valid && rightObject.valid && equal(leftObject.value, rightObject.value);
  }
  if (equal(left, right)) return true;
  if (['publishUp', 'publishDown', 'featuredUp', 'featuredDown'].includes(key)) {
    if (left === '' && right === null) return true;
    if (typeof left === 'string' && typeof right === 'string') {
      const leftTime = Date.parse(left), rightTime = Date.parse(right);
      return Number.isFinite(leftTime) && leftTime === rightTime;
    }
    return false;
  }
  if (key === 'categoryId' && (typeof left === 'number' || typeof left === 'string') && (typeof right === 'number' || typeof right === 'string')) {
    const leftNumber = Number(left), rightNumber = Number(right);
    return Number.isFinite(leftNumber) && leftNumber === rightNumber;
  }
  if (OPTIONAL_TEXT_FIELDS.has(key)) return left === null && right === '' || left === '' && right === null;
  if (key === 'tags') {
    const empty = (value) => value === null || value === '' || Array.isArray(value) && value.length === 0;
    return empty(left) && empty(right);
  }
  return false;
}
function normalizedValuePreservesHistory(key, original, normalized) {
  return semanticEqualForField(key, original, normalized);
}
function failure(error) {
  if (error instanceof HistoryFailure) return { status: error.status, reason: error.status, message: error.message, ...(error.cause ? { cause: error.cause } : {}) };
  if (error instanceof ValidationError || error instanceof TypeError) return { status: 'validation-failed', reason: 'validation-failed', message: error.message };
  return { status: 'unavailable', reason: 'unavailable', message: 'Não foi possível carregar ou gravar o histórico do artigo.', cause: error };
}
async function observedArticle(articles, articleId) {
  try {
    const record = await articles.get(articleId);
    return { record, etag: snapshotTag(record) };
  } catch (error) {
    if (errorStatus(error) === 404) fail('version-not-found', 'Artigo não encontrado.', error);
    throw error;
  }
}
async function fetchVersionFields(versions, articleId, selected, editableFields) {
  try { return mapVersionFields(await versions.fields(articleId, selected), editableFields); }
  catch (error) {
    if (errorStatus(error) === 404) fail('version-not-found', 'Versão não encontrada.', error);
    throw error;
  }
}
async function collectVersions(versions, articleId) {
  const items = [], visited = new Set();
  let nextLink;
  for (let page = 0; page < MAX_PAGES; page++) {
    let result;
    try { result = await versions.list(articleId, nextLink === undefined ? {} : { nextLink }); }
    catch (error) { if (errorStatus(error) === 404) fail('version-not-found', 'Histórico de versões não encontrado.', error); throw error; }
    if (!result || !Array.isArray(result.items)) fail('unavailable', 'Página de versões inválida.');
    for (const item of result.items) {
      const row = dataObject(item, 'Metadado de versão');
      row.id = versionId(row.id);
      if (visited.has(row.id)) fail('unavailable', 'Paginação de versões repetida ou inconsistente.');
      visited.add(row.id);
      items.push(row);
      if (items.length > MAX_VERSIONS) fail('unavailable', 'Histórico excede o limite de leitura.');
    }
    if (result.nextLink === undefined || result.nextLink === null || result.nextLink === '') return items;
    if (typeof result.nextLink !== 'string' || !result.nextLink || visited.has(`link:${result.nextLink}`)) fail('unavailable', 'Paginação de versões incompleta.');
    visited.add(`link:${result.nextLink}`);
    nextLink = result.nextLink;
  }
  fail('unavailable', 'Paginação de versões excedeu o limite de páginas.');
}

/** Application API for article history. Does not retain snapshots between calls. */
export function createArticleHistoryService({ articles, versions, normalizeArticleInput, fieldMappings = MINIJOOMLA_FIELD_MAPPINGS.articles } = {}) {
  if (!articles || typeof articles.get !== 'function' || typeof articles.update !== 'function') throw new TypeError('articles.get/update são obrigatórios.');
  if (!versions || typeof versions.list !== 'function' || typeof versions.fields !== 'function') throw new TypeError('Porta de versões inválida.');
  if (typeof normalizeArticleInput !== 'function') throw new TypeError('normalizeArticleInput existente deve ser injetado.');
  // Accept only the established wire map; it is never used to write read-only keys.
  if (!fieldMappings || typeof fieldMappings !== 'object' || Array.isArray(fieldMappings)) throw new TypeError('Mapa de campos de artigo inválido.');
  const editableFields = editableFieldsFor(fieldMappings);

  async function versionsFor(articleId) {
    const current = await observedArticle(articles, articleId);
    const allVersions = await collectVersions(versions, articleId);
    const currentMatches = allVersions.filter(item => item.isCurrentVersion === true);
    if (currentMatches.length > 1) fail('unavailable', 'Mais de uma versão foi marcada como atual.');
    const currentVersion = currentMatches[0] ?? null;
    const items = currentVersion ? allVersions.filter(item => item !== currentVersion) : allVersions;
    return {
      status: 'listed', articleId, current: { etag: current.etag }, currentVersion, items,
      empty: items.length === 0, provisional: versions.provisional === true,
      metadataConfirmed: versions.metadataConfirmed === true,
      fieldValuesConfirmed: versions.fieldValuesConfirmed === true,
      valueTypesConfirmed: versions.valueTypesConfirmed === true,
      paginationObserved: versions.paginationObserved === true
    };
  }
  async function compare(articleId, leftId, rightId) {
    const current = await observedArticle(articles, articleId);
    const [left, right] = await Promise.all([
      fetchVersionFields(versions, articleId, versionId(leftId), editableFields),
      fetchVersionFields(versions, articleId, versionId(rightId), editableFields)
    ]);
    const fields = editableFields.map(({ key }) => {
      const hasLeft = Object.hasOwn(left, key), hasRight = Object.hasOwn(right, key);
      const state = !hasLeft || !hasRight ? 'absent' : equal(left[key], right[key]) ? 'equal' : 'different';
      return { field: key, state, leftExists: hasLeft, rightExists: hasRight, ...(hasLeft ? { left: left[key] } : {}), ...(hasRight ? { right: right[key] } : {}) };
    });
    return { status: 'compared', articleId, leftVersionId: versionId(leftId), rightVersionId: versionId(rightId), current: { etag: current.etag }, fields };
  }
  async function restore(input = {}) {
    let dispatched = false;
    try {
      const request = dataObject(input, 'Solicitação de restauração');
      const articleId = id(request.id), selected = versionId(request.versionId);
      if (request.confirm !== true) fail('validation-failed', 'Confirmação explícita obrigatória.');
      const expectedEtag = etag(request.expectedEtag);
      const values = await fetchVersionFields(versions, articleId, selected, editableFields);
      const patchData = Object.create(null);
      for (const { key } of editableFields) {
        if (READ_ONLY.has(key) || !Object.hasOwn(values, key)) continue;
        patchData[key] = values[key];
      }
      if (!Object.keys(patchData).length) fail('validation-failed', 'A versão não contém campos de artigo restauráveis.');
      if (Object.hasOwn(patchData, 'attribsJson') && !validHistoricalAttribsJson(patchData.attribsJson)) {
        fail('validation-failed', 'attribsJson da versão deve ser um objeto JSON de dados válido.');
      }
      let normalized;
      try { normalized = normalizeArticleInput(patchData, { partial: true, preserveNulls: true }); }
      catch (cause) { fail('validation-failed', 'A validação normal do artigo recusou os valores da versão.', cause); }
      const patch = dataObject(normalized, 'Patch normalizado');
      const changedValues = Object.keys(patchData).filter(key => !Object.hasOwn(patch, key) || !normalizedValuePreservesHistory(key, patchData[key], patch[key]));
      if (changedValues.length) fail('validation-failed', `A validação normal alteraria valores históricos em: ${changedValues.join(', ')}.`, { fields: changedValues });
      for (const key of Object.keys(patch)) if (READ_ONLY.has(key) || !editableFields.some(field => field.key === key)) delete patch[key];
      const patchKeys = Object.keys(patch);
      if (!patchKeys.length || patchKeys.some(key => !Object.hasOwn(patchData, key))) fail('validation-failed', 'Validação não aceitou campos restauráveis da versão.');
      // Preserve patch semantics for mapped fields omitted by the selected
      // snapshot: normalizers may synthesize defaults for ordinary CRUD forms.
      for (const { key } of editableFields) if (!Object.hasOwn(patchData, key)) delete patch[key];
      const restoreKeys = Object.keys(patch);
      if (!restoreKeys.length) fail('validation-failed', 'A versão não contém campos de artigo restauráveis.');
      // Keep the ETag shown in the comparison; never re-read to replace it.
      dispatched = true;
      let ack, writeError;
      try { ack = await articles.update(articleId, patch, { etag: expectedEtag }); }
      catch (error) {
        if (errorStatus(error) === 412) fail('concurrency-conflict', 'O artigo mudou desde a comparação; recarregue e compare novamente.', error);
        writeError = error;
      }
      let readback;
      try { readback = await observedArticle(articles, articleId); }
      catch (error) { fail('uncertain', 'A gravação foi enviada, mas o readback não pôde confirmar o resultado; não repita automaticamente.', error); }
      const observed = editableRecord(readback.record, editableFields);
      if (!writeError && readback.etag !== expectedEtag && restoreKeys.every(key => Object.hasOwn(observed, key) && semanticEqualForField(key, observed[key], patch[key]))) {
        return { status: 'restored', articleId, versionId: selected, previousEtag: expectedEtag, etag: readback.etag, patch: { ...patch }, acknowledgment: ack === null || ack === undefined ? 'bodyless' : 'received', verification: 'readback-match-not-causal-proof' };
      }
      fail('uncertain', 'Readback não confirmou a restauração; não repita automaticamente.', writeError);
    } catch (error) {
      if (dispatched && !(error instanceof HistoryFailure && ['concurrency-conflict', 'uncertain'].includes(error.status))) {
        return failure(new HistoryFailure('uncertain', 'A gravação foi enviada, mas o resultado é indeterminado; não repita automaticamente.', error));
      }
      return failure(error);
    }
  }
  async function listOrCompare(operation) {
    try { return await operation(); } catch (error) { return failure(error); }
  }
  return Object.freeze({
    versions: (articleId) => listOrCompare(() => versionsFor(id(articleId))),
    compare: (articleId, leftId, rightId) => listOrCompare(() => compare(articleId, leftId, rightId)),
    restore
  });
}

export { EDITABLE_FIELDS as ARTICLE_HISTORY_EDITABLE_FIELDS };
