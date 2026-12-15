const WARNING = 'Registro de visita indisponível.';
const MAX_ROUTE_LENGTH = 120;
const ALIAS = /^[a-z0-9][a-z0-9_-]{0,99}$/;
const own = (value, key) => {
  if (value === null || typeof value !== 'object') return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
};
const identityConflict = () => Object.assign(new Error('author-mismatch'), { visitTrackerConflict: true });
const VISITOR_LOOKUP_INDEX = Object.freeze({ name: 'visitorsByAuthor', fields: Object.freeze(['AuthorId']) });

function canonicalRoute(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  let path = value;
  if (path.startsWith('#')) path = path.slice(1);
  const end = path.search(/[?#]/);
  if (end >= 0) path = path.slice(0, end);
  if (path === '') path = '/';
  if (path.length > MAX_ROUTE_LENGTH || !path.startsWith('/') || path.startsWith('//')
    || path.includes('\\') || /[%\u0000-\u0020\u007f]/.test(path)) return null;
  if (path === '/' || ['/tags', '/search', '/archive'].includes(path)) return path;
  const match = path.match(/^\/(article|category)\/([^/]+)$/);
  if (!match || !ALIAS.test(match[2])) return null;
  return `/${match[1]}/${match[2]}`;
}

function sessionData(session) {
  const id = own(session, 'id');
  const name = own(session, 'name');
  if (!Number.isSafeInteger(id) || id <= 0 || typeof name !== 'string' || !name.trim()
    || name.trim().length > 255) return null;
  return { id, name: name.trim() };
}

function strongETag(value) {
  return typeof value === 'string' && /^"[^"\u0000-\u001f\u007f]{1,200}"$/.test(value);
}

function dataArray(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return false;
  const length = own(value, 'length');
  if (!Number.isSafeInteger(length) || Reflect.ownKeys(value).length !== length + 1) return false;
  for (let index = 0; index < length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) return false;
  }
  return true;
}

function completeItems(result, authorId) {
  const descriptor = own(result, 'descriptor');
  const fields = own(descriptor, 'fields');
  const filter = own(result, 'filter');
  const filterKeys = filter && typeof filter === 'object' ? Reflect.ownKeys(filter) : [];
  if (!result || typeof result !== 'object' || own(result, 'complete') !== true
    || own(result, 'truncated') !== false || own(result, 'appliedLimit') !== 2
    || !filter || typeof filter !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(filter))
    || filterKeys.length !== 1 || filterKeys[0] !== 'AuthorId' || own(filter, 'AuthorId') !== authorId
    || !descriptor || typeof descriptor !== 'object'
    || ![Object.prototype, null].includes(Object.getPrototypeOf(descriptor))
    || own(descriptor, 'indexName') !== VISITOR_LOOKUP_INDEX.name || own(descriptor, 'effective') !== true
    || !dataArray(fields) || fields.length !== VISITOR_LOOKUP_INDEX.fields.length
    || !VISITOR_LOOKUP_INDEX.fields.every((field, index) => own(fields, String(index)) === field)
    || !dataArray(own(result, 'items')) || own(result, 'items').length > 2) {
    throw new Error('incomplete-query');
  }
  return own(result, 'items');
}

function visitRow(row, authorId) {
  return !!row && typeof row === 'object'
    && Number.isSafeInteger(own(row, 'id')) && own(row, 'id') > 0
    && own(row, 'authorId') === authorId
    && strongETag(own(row, 'etag'))
    && typeof own(row, 'title') === 'string'
    && typeof own(row, 'primeiraVisita') === 'string'
    && Number.isFinite(Date.parse(own(row, 'primeiraVisita')))
    && typeof own(row, 'ultimaVisita') === 'string'
    && Number.isFinite(Date.parse(own(row, 'ultimaVisita')))
    && typeof own(row, 'ultimaRota') === 'string'
    && own(row, 'ultimaRota').length <= MAX_ROUTE_LENGTH
    && Number.isSafeInteger(own(row, 'contagemVisitas')) && own(row, 'contagemVisitas') >= 1;
}

function samePatch(row, patch) {
  return Object.entries(patch).every(([key, value]) => own(row, key) === value);
}

function preconditionFailed(error) {
  return own(error, 'status') === 412 || own(error, 'code') === 'concurrency-conflict';
}

/**
 * Standalone, fail-open visit recorder. Repositories are injected deliberately:
 * this service does not know REST, SharePoint list names, the DOM, or the site
 * lifecycle. One service instance represents one page load.
 */
export function createVisitTracker({ visitors, warn = (...args) => globalThis.console?.warn?.(...args), now = () => new Date() } = {}) {
  let attempt;

  function dependencies() {
    return visitors && ['lookupByAuthor', 'get', 'create', 'update']
      .every(name => typeof visitors[name] === 'function') && typeof now === 'function';
  }

  async function lookup(authorId) {
    const items = completeItems(await visitors.lookupByAuthor(authorId, { limit: 2 }), authorId);
    if (items.length > 1) throw new Error('multiple-author-rows');
    return items[0] ?? null;
  }

  async function readCurrent(id, authorId) {
    const row = await visitors.get(id);
    if (own(row, 'authorId') !== authorId) throw identityConflict();
    if (!visitRow(row, authorId)) throw new Error('invalid-readback');
    return row;
  }

  async function reconcileCreate(authorId, payload) {
    const row = await lookup(authorId);
    if (row && own(row, 'authorId') !== authorId) throw identityConflict();
    if (row && visitRow(row, authorId) && samePatch(row, payload)) return true;
    return false;
  }

  async function createVisit(authorId, sessionName, route, timestamp) {
    const payload = {
      title: sessionName,
      primeiraVisita: timestamp,
      ultimaVisita: timestamp,
      ultimaRota: route,
      contagemVisitas: 1
    };
    try {
      await visitors.create(payload);
    } catch (error) {
      // A lost create response is ambiguous. Read back once to recognize a
      // completed create; absence is never permission to dispatch another.
      try {
        if (await reconcileCreate(authorId, payload)) return { status: 'recorded' };
      } catch (reconcileError) {
        if (own(reconcileError, 'visitTrackerConflict') === true) return { status: 'conflict' };
        // Incomplete/duplicate lookup evidence is not a reason to replay POST.
      }
      if (own(error, 'status') === 409) return { status: 'conflict' };
      return { status: 'uncertain' };
    }
    try {
      if (await reconcileCreate(authorId, payload)) return { status: 'recorded' };
    } catch (reconcileError) {
      if (own(reconcileError, 'visitTrackerConflict') === true) return { status: 'conflict' };
      // An ACK is insufficient if the bounded indexed readback is unproven.
    }
    return { status: 'uncertain' };
  }

  async function updateVisit(found, authorId, sessionName, route, timestamp) {
    let current = await readCurrent(own(found, 'id'), authorId);
    for (let attemptNumber = 0; attemptNumber < 2; attemptNumber++) {
      const patch = {
        title: sessionName,
        ultimaVisita: timestamp,
        ultimaRota: route,
        contagemVisitas: own(current, 'contagemVisitas') + 1
      };
      const previousTag = own(current, 'etag');
      try {
        await visitors.update(own(current, 'id'), patch, { etag: previousTag });
      } catch (error) {
        if (!preconditionFailed(error)) {
          // Never replay a write with an unknown outcome. A readback may prove
          // it landed, but a missing proof is terminal for this page load.
          try {
            const fresh = await readCurrent(own(current, 'id'), authorId);
            if (own(fresh, 'etag') !== previousTag && samePatch(fresh, patch)) return { status: 'recorded' };
          } catch { /* fail-open below */ }
          return { status: 'uncertain' };
        }
        if (attemptNumber === 1) return { status: 'conflict' };
        // A 412 is retried only after an authoritative fresh read. Do not use
        // a replacement row or an AuthorId that disagrees with the session.
        try { current = await readCurrent(own(current, 'id'), authorId); }
        catch { return { status: 'conflict' }; }
        continue;
      }
      try {
        const fresh = await readCurrent(own(current, 'id'), authorId);
        if (own(fresh, 'etag') !== previousTag && samePatch(fresh, patch)) return { status: 'recorded' };
      } catch { /* an ACK without complete readback is not proof */ }
      return { status: 'uncertain' };
    }
    return { status: 'conflict' };
  }

  async function perform({ route, session }) {
    if (!dependencies()) return { status: 'unavailable' };
    const identity = sessionData(session);
    if (!identity) return { status: 'skipped', reason: 'missing-session' };
    const canonical = canonicalRoute(route);
    if (!canonical) return { status: 'skipped', reason: 'invalid-route' };
    const date = now();
    const timestamp = date instanceof Date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
    if (!timestamp) return { status: 'skipped', reason: 'invalid-clock' };
    try {
      const existing = await lookup(identity.id);
      if (!existing) return await createVisit(identity.id, identity.name, canonical, timestamp);
      if (!visitRow(existing, identity.id)) return { status: 'conflict' };
      return await updateVisit(existing, identity.id, identity.name, canonical, timestamp);
    } catch (error) {
      return own(error, 'visitTrackerConflict') === true
        ? { status: 'conflict' }
        : { status: 'unavailable' };
    }
  }

  function recordPageLoad(input = {}) {
    if (!attempt) {
      // Reserve synchronously before any injected async port can run.
      attempt = Promise.resolve().then(() => perform(input)).catch(() => ({ status: 'unavailable' }));
      attempt = attempt.then(result => {
        if (['unavailable', 'uncertain', 'conflict'].includes(result.status)) {
          try { warn(WARNING); } catch { /* logging must not affect navigation */ }
        }
        return result;
      });
    }
    return attempt;
  }

  return Object.freeze({ recordPageLoad });
}

export { canonicalRoute as canonicalVisitRoute, VISITOR_LOOKUP_INDEX };
