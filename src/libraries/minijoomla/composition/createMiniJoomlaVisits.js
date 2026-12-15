import { createArticleReadTracker } from '../application/article-read-tracker.js';
import { createVisitTracker, canonicalVisitRoute } from '../application/visit-tracker.js';
import { createVisitsQuery } from '../application/visits-query.js';
import { createSharePointVisitsAdapter, createVisitsPorts } from '../infrastructure/sharepoint-visits-adapter.js';

const WARNING = 'Registro R-06 indisponível.';
const INDEX_CAPABILITIES = Object.freeze([
  Object.freeze({ name: 'visitorsByAuthor', fields: Object.freeze(['AuthorId']) }),
  Object.freeze({ name: 'authorArticle', fields: Object.freeze(['AuthorId', 'ArticleAlias']) }),
  Object.freeze({ name: 'lastVisit', fields: Object.freeze(['UltimaVisita']) }),
  Object.freeze({ name: 'firstReadPeriod', fields: Object.freeze(['DataLeitura']) })
]);
const own = (value, key) => {
  if (!value || typeof value !== 'object') return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
};
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));

function warnSafely(warn) {
  try { warn(WARNING); } catch { /* logging must not affect navigation */ }
}

function enabledRoutes(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length === 0) {
    throw new TypeError('config.visits.routes deve listar explicitamente ao menos uma rota permitida.');
  }
  const routes = new Set();
  for (let index = 0; index < value.length; index++) {
    const route = own(value, String(index));
    const canonical = canonicalVisitRoute(route);
    if (!canonical || canonical !== route || routes.has(canonical)) {
      throw new TypeError('config.visits.routes contém rota inválida, não canônica ou duplicada.');
    }
    routes.add(canonical);
  }
  return routes;
}

function sessionId(session) {
  const id = own(session, 'id');
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/**
 * Optional R-06 composition. It is inert unless config.visits.enabled is the
 * literal `true`; active SharePoint objects and transports are created lazily
 * on the first explicitly allow-listed rendered route. This exposes a hook but
 * never subscribes to a router or mounts global page lifecycle handlers.
 */
export function createMiniJoomlaVisits({
  config = {}, webUrl, transportFactory, listRefs, capabilities, adapter, adapterFactory,
  now = () => new Date(), warn = (...args) => globalThis.console?.warn?.(...args)
} = {}) {
  const visitsConfig = plain(config) ? own(config, 'visits') : undefined;
  const active = plain(visitsConfig) && own(visitsConfig, 'enabled') === true;
  if (!active) {
    const unavailable = async () => ({ status: 'skipped', reason: 'disabled' });
    return Object.freeze({
      enabled: false,
      onPageRendered: unavailable,
      query: Object.freeze({ latestVisitors: unavailable, firstArticleReaders: unavailable }),
      dispose() {}
    });
  }

  const routes = enabledRoutes(own(visitsConfig, 'routes'));
  const refs = listRefs ?? own(visitsConfig, 'listRefs');
  const approved = capabilities ?? own(visitsConfig, 'capabilities') ?? {};
  const makeAdapter = adapterFactory ?? (input => createSharePointVisitsAdapter(input));
  if (typeof makeAdapter !== 'function') throw new TypeError('adapterFactory deve ser uma função.');
  if (adapter !== undefined && (typeof adapter !== 'function' && (!adapter || typeof adapter !== 'object'))) {
    throw new TypeError('adapter deve ser um adapter ou uma fábrica.');
  }
  if (typeof warn !== 'function' || typeof now !== 'function') throw new TypeError('warn e now devem ser funções.');

  // A composition instance belongs to one page load and one session owner.
  // The first valid rendered route reserves the one visitor attempt; route
  // hashes/aliases never create another visitor tracker for this load.
  let owner;
  let ownerServices;
  let visitAttempt;
  const renderedRoutes = new Map();
  let resolvedAdapter;
  let resolvedPorts;
  let resolvedQuery;
  let disposed = false;

  function ports() {
    if (resolvedPorts) return resolvedPorts;
    if (adapter && typeof adapter === 'object') resolvedAdapter = adapter;
    else {
      const transport = typeof transportFactory === 'function' ? transportFactory({ webUrl }) : undefined;
      if (typeof transportFactory === 'function' && (!transport || typeof transport.request !== 'function')) {
        throw new TypeError('transportFactory deve fornecer um transporte com request.');
      }
      const input = { transport, webUrl, listRefs: refs, capabilities: approved };
      resolvedAdapter = typeof adapter === 'function' ? adapter(input) : makeAdapter(input);
    }
    if (!resolvedAdapter || typeof resolvedAdapter.then === 'function') throw new TypeError('adapterFactory deve retornar um adapter síncrono.');
    resolvedPorts = createVisitsPorts(resolvedAdapter);
    return resolvedPorts;
  }

  function queryService() {
    if (!resolvedQuery) {
      const current = ports();
      resolvedQuery = createVisitsQuery({
        visitors: current.query.visitors, reads: current.query.reads, now
      });
    }
    return resolvedQuery;
  }

  function sessionIdentity(session) {
    const id = sessionId(session);
    const rawName = own(session, 'name');
    if (id === undefined || typeof rawName !== 'string' || !rawName.trim() || rawName.trim().length > 255) return null;
    return Object.freeze({ id, name: rawName.trim() });
  }

  function servicesFor(identity) {
    if (owner) {
      if (owner.id !== identity.id || owner.name !== identity.name) return null;
      return ownerServices;
    }
    const current = ports();
    const services = {
      visit: createVisitTracker({ visitors: current.tracker.visitors, now, warn: () => {} }),
      reads: createArticleReadTracker({ reads: current.reads, session: { id: identity.id }, now })
    };
    owner = identity;
    ownerServices = services;
    return services;
  }

  async function onPageRendered(input = {}) {
    if (disposed) return { status: 'skipped', reason: 'disposed' };
    if (!plain(input)) return { status: 'skipped', reason: 'invalid-render' };
    const route = canonicalVisitRoute(own(input, 'route'));
    if (!route || !routes.has(route)) return { status: 'skipped', reason: 'route-not-enabled' };
    const session = own(input, 'session');
    const identity = sessionIdentity(session);
    if (!identity) return { status: 'skipped', reason: 'missing-session' };
    let services;
    try { services = servicesFor(identity); }
    catch {
      warnSafely(warn);
      return { status: 'unavailable' };
    }
    if (!services) return { status: 'skipped', reason: 'session-mismatch' };

    if (renderedRoutes.has(route)) return renderedRoutes.get(route);
    // Reserve exactly one visit synchronously before work begins; distinct
    // routes share it while article reads remain independent per alias.
    if (!visitAttempt) {
      const visitServices = services;
      const visitIdentity = identity;
      const visitRoute = route;
      visitAttempt = Promise.resolve().then(() => {
        if (disposed) return { status: 'skipped', reason: 'disposed' };
        return visitServices.visit.recordPageLoad({
          route: visitRoute, session: { id: visitIdentity.id, name: visitIdentity.name }
        });
      });
    }
    // Keep the accepted operation's references independent from the mutable
    // dedupe cache: dispose fences later calls but does not falsify/cancel this
    // already-returned promise.
    const acceptedVisit = visitAttempt;
    const acceptedServices = services;
    const operation = Promise.resolve().then(async () => {
      if (disposed) return { status: 'skipped', reason: 'disposed' };
      const visitResult = acceptedVisit;
      const read = route.startsWith('/article/') ? acceptedServices.reads.record({ route }) : Promise.resolve({ status: 'skipped', reason: 'not-article' });
      const [recordedVisit, readResult] = await Promise.all([visitResult, read]);
      if (['unavailable', 'uncertain', 'conflict'].includes(recordedVisit.status)
        || ['unavailable', 'uncertain'].includes(readResult.status)) warnSafely(warn);
      return { status: 'rendered', visit: recordedVisit, read: readResult };
    }).catch(() => {
      warnSafely(warn);
      return { status: 'unavailable' };
    });
    renderedRoutes.set(route, operation);
    return operation;
  }

  const query = Object.freeze({
    async latestVisitors(input) {
      if (disposed) return { status: 'unavailable', reason: 'disposed', items: [], complete: false };
      try {
        const result = await queryService().latestVisitors(input);
        if (result.status === 'unavailable') warnSafely(warn);
        return result;
      } catch {
        warnSafely(warn);
        return { status: 'unavailable', reason: 'query-failed', items: [], complete: false };
      }
    },
    async firstArticleReaders(input) {
      if (disposed) return { status: 'unavailable', reason: 'disposed', items: [], complete: false };
      try {
        const result = await queryService().firstArticleReaders(input);
        if (result.status === 'unavailable') warnSafely(warn);
        return result;
      } catch {
        warnSafely(warn);
        return { status: 'unavailable', reason: 'query-failed', items: [], complete: false };
      }
    }
  });

  return Object.freeze({
    enabled: true,
    onPageRendered,
    query,
    dispose() {
      if (disposed) return;
      disposed = true;
      // Dispose fences future hook/query starts. Accepted promises are not
      // aborted: already-started writes continue to their normal result.
      renderedRoutes.clear();
      ownerServices = undefined;
      owner = undefined;
      visitAttempt = undefined;
      resolvedQuery = undefined;
      resolvedPorts = undefined;
      resolvedAdapter = undefined;
    }
  });
}

export { INDEX_CAPABILITIES as MINIJOOMLA_VISITS_INDEX_CAPABILITIES };
