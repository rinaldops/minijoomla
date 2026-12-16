/*
 * Registro de serviços de domínio do host (CONTRATO-COMPONENTES-EXTERNOS §5).
 * Instância POR createApplication (site) / composição admin — nunca um
 * singleton de módulo: duas aplicações na mesma página NÃO compartilham
 * serviços. O host controla declaração, ativação em duas fases, criação
 * assíncrona sob demanda, cache, invalidação por revisão/desabilitação e
 * descarte no stop.
 *
 * Mensagens de erro PÚBLICAS são genéricas ("Não foi possível iniciar o
 * serviço."); o detalhe original (código/mensagem interna de create/import)
 * vai SOMENTE ao callback de diagnóstico privado `onError` — nunca para a UI,
 * sem URL/IDs/segredos (revisão estratégica item 3).
 */
import { normalizeParamDefinitions, normalizeParamValues, parseJsonObject } from './declared-params.js';
import { ValidationError } from '../core/contracts.js';

export const SERVICE_FAILED_PUBLIC_MESSAGE = 'Não foi possível iniciar o serviço.';

function report(onError, info) {
  try {
    const result = onError(info);
    if (result && typeof result.then === 'function') void Promise.resolve(result).catch(() => {});
  } catch { /* Diagnostics must never alter provider lifecycle. */ }
}

/*
 * Fase 1 — DECLARAÇÃO pura (sem importar código): lê provides/requires dos
 * envelopes ManifestJson de TODOS os registros e valida o grafo.
 * Devolve { providersByService, requiresByExtension, cycle } onde cycle é o
 * primeiro ciclo OBRIGATÓRIO entre registros distintos (recusado pelo
 * chamador antes de qualquer ativação — nunca fica esperando missing).
 */
export function readServiceDeclarations(extensionRows) {
  const providersByService = new Map(); // serviceId -> [{ key, api, manifest }]
  const requiresByExtension = new Map(); // extensionKey -> [{ service, api, required }]
  const byKey = new Map();
  for (const row of Array.isArray(extensionRows) ? extensionRows : []) {
    if (!row || row.type !== 'Component') continue;
    let manifest = null;
    try { manifest = parseJsonObject(row.manifestJson, { strict: true, field: 'manifestJson' }); } catch { continue; }
    const services = readServiceList(manifest.services);
    const requires = readRequireList(manifest.requires);
    byKey.set(row.key, { row, manifest, services, requires });
    for (const service of services) {
      const list = providersByService.get(service.id) ?? [];
      list.push({ key: row.key, api: service.api, manifest });
      providersByService.set(service.id, list);
    }
    requiresByExtension.set(row.key, requires);
  }
  return {
    providersByService,
    requiresByExtension,
    byKey,
    /** Primeiro ciclo obrigatório (A requer B, B requer A), ou null. */
    findMandatoryCycle() {
      const edges = new Map();
      for (const [key, requires] of requiresByExtension) {
        edges.set(key, requires.filter((require) => require.required).map((require) => require.service));
      }
      const providerOf = (serviceId) => providersByService.get(serviceId)?.map((provider) => provider.key) ?? [];
      // DFS colorida sobre arestas provider→dependent implicadas por requires.
      const WHITE = 0, GRAY = 1, BLACK = 2;
      const color = new Map();
      const stack = [];
      let cycle = null;
      function visit(key) {
        if (cycle) return;
        color.set(key, GRAY);
        stack.push(key);
        for (const serviceId of edges.get(key) ?? []) {
          for (const providerKey of providerOf(serviceId)) {
            if (providerKey === key) continue; // self skip (inválido no manifesto, tolerado aqui)
            const state = color.get(providerKey) ?? WHITE;
            if (state === GRAY) {
              const start = stack.indexOf(providerKey);
              cycle = stack.slice(start).concat(providerKey);
              return;
            }
            if (state === WHITE) visit(providerKey);
            if (cycle) return;
          }
        }
        color.set(key, BLACK);
        stack.pop();
      }
      for (const key of requiresByExtension.keys()) {
        if ((color.get(key) ?? WHITE) === WHITE) visit(key);
        if (cycle) break;
      }
      return cycle;
    }
  };
}

function readServiceList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((service) => service && typeof service === 'object' && typeof service.id === 'string').map((service) => ({ id: service.id, api: Number(service.api) }));
}
function readRequireList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((require) => require && typeof require === 'object' && typeof require.service === 'string').map((require) => ({ service: require.service, api: Number(require.api), required: require.required === true }));
}

/** Compatibilidade major: api versão inteira; majors iguais = compatível. */
export function apiCompatible(required, provided) {
  return provided === required;
}

/*
 * Validação PRÉ-ATIVAÇÃO (fase 1, sem imports): dependências obrigatórias
 * visíveis + ciclo obrigatório. `rows` são TODAS as extensões registradas;
 * `enablingKey` é o componente que está sendo habilitado.
 */
export function assertComponentDependencies(enablingKey, rows) {
  const declarations = readServiceDeclarations(rows);
  const cycle = declarations.findMandatoryCycle();
  if (cycle) throw new ValidationError(`Dependência circular obrigatória entre componentes: ${cycle.join(' → ')}. Nenhuma alteração foi feita.`);
  const enabling = declarations.byKey.get(enablingKey);
  if (!enabling) return declarations;
  for (const require of enabling.requires) {
    if (!require.required) continue;
    const providers = declarations.providersByService.get(require.service) ?? [];
    const active = providers.filter((provider) => provider.key !== enablingKey && declarations.byKey.get(provider.key)?.row?.enabled !== false);
    if (!active.length) throw new ValidationError(`Componente exige o serviço "${require.service}" (api ${require.api}) e nenhum componente habilitado o fornece. Nenhuma alteração foi feita.`);
    if (!active.some((provider) => apiCompatible(require.api, provider.api))) {
      throw new ValidationError(`Serviço "${require.service}" disponível apenas em versão de api incompatível (exige ${require.api}). Nenhuma alteração foi feita.`);
    }
  }
  return declarations;
}

/*
 * Registry de runtime (fase 2): providers ativos importados SOB DEMANDA.
 * `descriptor` = { key, entryPointUrl, manifest services[] } vindos dos
 * registros habilitados. Import falho nunca propaga detalhe para a UI.
 *
 * Estados (R2, revisão TD): id COM registro de provedor não habilitado =
 * `disabled`; id SEM NENHUM registro na composição = `missing` — em host
 * novo TODO estado não-ok é final/onesto, sem fallback local.
 * `absent-host-api` NÃO é estado do registry: host antigo é detectado pela
 * AUSÊNCIA da API no contexto (context.services indefinido), nunca inferido
 * de um resolve.
 */
export function createServiceRegistry({ importModule, onError = () => {}, ports = {}, hostConfig = {} } = {}) {
  if (typeof importModule !== 'function') throw new TypeError('service registry requer importModule.');
  const providers = new Map(); // serviceId -> { key, api, entryPointUrl, state, instance }
  let declaredIds = new Set();
  const disposed = new WeakSet();
  let generation = 0;
  let stopped = false;

  /** Declara providers por dados do manifesto — SEM importar código desabilitado. */
  function declare(extensionRows) {
    if (stopped) return;
    const nextDeclared = new Set();
    const candidates = new Map();
    for (const row of Array.isArray(extensionRows) ? extensionRows : []) {
      if (!row || row.type !== 'Component') continue;
      let manifest = null;
      try { manifest = parseJsonObject(row.manifestJson, { strict: true, field: 'manifestJson' }); } catch {
        report(onError, { serviceId: null, key: row.key, error: new Error('envelope invalido') });
        continue;
      }
      let params;
      try {
        const definitions = normalizeParamDefinitions(manifest.params);
        params = normalizeParamValues(definitions, parseJsonObject(row.paramsJson, { strict: true, field: 'paramsJson' }), { keepUndeclared: true });
      } catch (error) {
        report(onError, { serviceId: null, key: row.key, error });
        params = null;
      }
      for (const service of readServiceList(manifest.services)) {
        nextDeclared.add(service.id);
        const list = candidates.get(service.id) ?? [];
        list.push({ row, service, params });
        candidates.set(service.id, list);
      }
    }
    const nextProviders = new Map();
    for (const [serviceId, declared] of candidates) {
      const active = declared.filter(({ row }) => row.enabled !== false);
      if (active.length > 1) {
        report(onError, { serviceId, key: null, error: new Error('id de servico fornecido por mais de um componente') });
        nextProviders.set(serviceId, { key: null, api: null, state: { status: 'conflict' }, instance: null, generation: ++generation });
        continue;
      }
      const selected = active[0];
      if (!selected) {
        nextProviders.set(serviceId, { key: declared[0].row.key, api: declared[0].service.api, state: { status: 'disabled' }, instance: null, generation: ++generation });
        continue;
      }
      const signature = JSON.stringify([selected.row.key, selected.row.entryPointUrl, selected.service.api, selected.params]);
      const previous = providers.get(serviceId);
      if (previous?.signature === signature && previous.state.status !== 'disabled' && previous.state.status !== 'conflict') {
        nextProviders.set(serviceId, previous);
      } else {
        const replacement = {
          key: selected.row.key, api: selected.service.api, entryPointUrl: selected.row.entryPointUrl,
          params: selected.params, signature, state: selected.params === null ? { status: 'failed' } : { status: 'declared' },
          instance: null, generation: ++generation
        };
        if (selected.params === null) report(onError, { serviceId, key: selected.row.key, error: new Error('parametros invalidos') });
        nextProviders.set(serviceId, replacement);
      }
    }
    for (const [id, previous] of providers) {
      if (nextProviders.get(id) !== previous) {
        previous.generation = ++generation;
        if (previous.instance) disposeInstance(previous.instance, { serviceId: id, key: previous.key });
      }
    }
    providers.clear();
    for (const [id, provider] of nextProviders) providers.set(id, provider);
    declaredIds = nextDeclared;
  }

  function disposeInstance(instance, context) {
    if (!instance || (typeof instance !== 'object' && typeof instance !== 'function') || disposed.has(instance)) return;
    disposed.add(instance);
    const cleanup = typeof instance.cleanup === 'function' ? instance.cleanup : instance.dispose;
    if (typeof cleanup !== 'function') return;
    try {
      const result = cleanup.call(instance);
      if (result && typeof result.then === 'function') void Promise.resolve(result).catch((error) => report(onError, { ...context, error }));
    } catch (error) { report(onError, { ...context, error }); }
  }

  /** resolve SÍNCRONO: snapshot de estado congelado; criação fica em whenReady. */
  function resolve(serviceId, { api } = {}) {
    if (stopped) return Object.freeze({ status: 'missing', instance: null });
    const provider = providers.get(serviceId);
    if (!provider) return Object.freeze({ status: declaredIds.has(serviceId) ? 'disabled' : 'missing', instance: null });
    if (provider.state.status === 'conflict') return Object.freeze({ status: 'conflict', message: SERVICE_FAILED_PUBLIC_MESSAGE, instance: null });
    if (provider.state.status === 'disabled') return Object.freeze({ status: 'disabled', instance: null });
    if (provider.state.status === 'failed') return Object.freeze({ status: 'failed', message: SERVICE_FAILED_PUBLIC_MESSAGE, instance: null });
    if (api !== undefined && !apiCompatible(Number(api), provider.api)) return Object.freeze({ status: 'incompatible', instance: null });
    if (provider.state.status === 'ok') return Object.freeze({ status: 'ok', instance: provider.instance });
    if (provider.state.status === 'declared' || provider.state.status === 'pending') return Object.freeze({ status: 'pending', instance: null });
    return Object.freeze({ status: provider.state.status, instance: null });
  }

  /** whenReady: promise que resolve com { status:'ok', instance } ou estado final honesto. */
  async function whenReady(serviceId, { api } = {}) {
    const snapshot = resolve(serviceId, { api });
    if (snapshot.status !== 'pending') return snapshot;
    const provider = providers.get(serviceId);
    const loadGeneration = provider.generation;
    if (!provider.state.loading) {
      const loading = (async () => {
        let instance;
        try {
          const module = await importModule(provider.entryPointUrl);
          const definition = (module.default ?? module);
          const factory = Array.isArray(definition.services) ? definition.services.find((entry) => entry && entry.id === serviceId) : null;
          if (!factory || typeof factory.create !== 'function' || Number(factory.api) !== provider.api) throw new Error('servico nao exportado ou api divergente');
          instance = await factory.create({ ports, config: hostConfig, params: provider.params, serviceId, api: provider.api });
          if (!instance || !['object', 'function'].includes(typeof instance)
            || (instance.api !== undefined && Number(instance.api) !== provider.api)) throw new Error('factory nao retornou instancia valida');
          if (providers.get(serviceId) !== provider || provider.generation !== loadGeneration || stopped) {
            disposeInstance(instance, { serviceId, key: provider.key });
            return;
          }
          provider.instance = instance;
          provider.state = { status: 'ok' };
        } catch (error) {
          if (instance !== undefined && instance !== null && (providers.get(serviceId) !== provider || provider.generation !== loadGeneration || stopped)) {
            disposeInstance(instance, { serviceId, key: provider.key });
            return;
          }
          if (providers.get(serviceId) === provider && provider.generation === loadGeneration && !stopped) {
            provider.state = { status: 'failed' };
            report(onError, { serviceId, key: provider.key, error: error instanceof Error ? error : new Error(String(error)) });
          }
        }
      })();
      provider.state = { status: 'pending', loading };
    }
    await provider.state.loading;
    if (providers.get(serviceId) !== provider || provider.generation !== loadGeneration || stopped) return resolve(serviceId, { api });
    if (provider.state.status === 'ok') return Object.freeze({ status: 'ok', instance: provider.instance });
    if (provider.state.status === 'failed') return Object.freeze({ status: 'failed', message: SERVICE_FAILED_PUBLIC_MESSAGE, instance: null });
    return resolve(serviceId, { api });
  }

  /** Descarta instâncias (desabilitou/desativou revisão) sem tocar outros. */
  function discard(serviceId) {
    const provider = providers.get(serviceId);
    if (provider) {
      provider.generation = ++generation;
      if (provider.instance) disposeInstance(provider.instance, { serviceId, key: provider.key });
      provider.instance = null;
      provider.state = { status: 'declared' };
    }
  }

  function stop() {
    stopped = true;
    generation += 1;
    for (const [serviceId, provider] of providers) {
      provider.generation = ++generation;
      if (provider.instance) disposeInstance(provider.instance, { serviceId, key: provider.key });
      provider.instance = null;
      provider.state = { status: 'declared' };
    }
    providers.clear();
    declaredIds = new Set();
  }

  return Object.freeze({ declare, resolve, whenReady, discard, stop, provides: () => [...providers.keys()] });
}
