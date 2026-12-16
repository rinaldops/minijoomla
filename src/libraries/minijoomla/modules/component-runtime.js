import { normalizeParamDefinitions } from '../application/declared-params.js';

/*
 * Runtime de componentes externos (CONTRATO-COMPONENTES-EXTERNOS §§3/4).
 * Loader por APLICAÇÃO (createApplication) — cache de import por
 * (key, entryPointUrl): upgrade/rollback trocam a URL (raízes por revisão
 * publicam URLs distintas), então a revisão nova NUNCA herda o module cache
 * da antiga (achado C3). Valida exports ANTES de ativar rotas/páginas:
 * falta de view declarada = capacidade desativada com aviso, shell íntegro.
 */
export const COMPONENT_PUBLIC_ERROR = 'Não foi possível carregar este componente.';
export const COMPONENT_ROUTE_PREFIX = /^\/c\/(com_[a-z][a-z0-9_]{2,39})\/([^/].*)?$/;
const safeReport = (onError, details) => {
  try {
    const result = onError(details);
    if (result && typeof result.then === 'function') void Promise.resolve(result).catch(() => {});
  } catch { /* Diagnostics cannot interrupt component loading. */ }
};

function validateComponentExports(definitions, module) {
  const component = module?.default ?? module;
  if (!component || typeof component !== 'object') return { component: null, error: 'export default ausente' };
  const views = component.views && typeof component.views === 'object' && !Array.isArray(component.views) ? component.views : null;
  const errors = [];
  if (!Array.isArray(definitions.params)) errors.push('definições de parâmetros inválidas');
  if (definitions.routes.length && !views) errors.push('manifesto declara rotas mas o entrypoint não exporta views');
  for (const route of definitions.routes) {
    if (!views || typeof views[route.view] !== 'function') errors.push(`view "${route.view}" não exportada`);
  }
  const adminPages = Array.isArray(component.adminPages) ? component.adminPages : null;
  if (definitions.adminPages.length && !adminPages) errors.push('manifesto declara páginas administrativas mas o entrypoint não exporta adminPages');
  for (const declared of definitions.adminPages) {
    const page = adminPages?.find((entry) => entry && entry.id === declared.id);
    if (!page || typeof page.render !== 'function') errors.push(`página administrativa "${declared.id}" não exportada`);
  }
  const services = Array.isArray(component.services) ? component.services : null;
  if (definitions.services.length && !services) errors.push('manifesto declara serviços mas o entrypoint não exporta services');
  for (const declared of definitions.services) {
    const service = services?.find((entry) => entry && entry.id === declared.id);
    if (!service || typeof service.create !== 'function' || Number(service.api) !== declared.api) errors.push(`serviço "${declared.id}" não exportado com a api declarada`);
  }
  if (errors.length) return { component: null, error: errors[0] };
  return { component, error: null };
}

export function createComponentRuntime({ importModule, onError = () => {}, services = null } = {}) {
  if (typeof importModule !== 'function') throw new TypeError('component runtime requer importModule.');
  const cache = new Map(); // `${key}\n${entryPointUrl}` -> Promise<{component, error}>
  const epochs = new Map();
  let revision = 0; // cancelamento latest-wins: navegação obsoleta não monta bind

  function invalidate(key) {
    revision += 1;
    if (key) epochs.set(key, (epochs.get(key) ?? 0) + 1);
    else for (const token of cache.keys()) {
      const owner = token.slice(0, token.indexOf('\n'));
      epochs.set(owner, (epochs.get(owner) ?? 0) + 1);
    }
    for (const token of [...cache.keys()]) if (!key || token.startsWith(`${key}\n`)) cache.delete(token);
  }

  function load(row) {
    const token = `${row.key}\n${row.entryPointUrl}`;
    const epoch = epochs.get(row.key) ?? 0;
    if (!cache.has(token)) {
      cache.set(token, (async () => {
        try {
          const module = await importModule(row.entryPointUrl);
          if ((epochs.get(row.key) ?? 0) !== epoch || cache.get(token) === undefined) return { component: null, error: 'stale' };
          const definitions = componentDefinitionsFromManifest(row);
          const validated = validateComponentExports(definitions, module);
          if (validated.error) {
            safeReport(onError, { key: row.key, phase: 'component-exports', error: new Error(validated.error) });
            return { component: null, error: validated.error };
          }
          return { component: validated.component, error: null };
        } catch (error) {
          safeReport(onError, { key: row.key, phase: 'component-import', error: error instanceof Error ? error : new Error(String(error)) });
          return { component: null, error: 'import' };
        }
      })());
    }
    return cache.get(token);
  }

  function clear() { invalidate(); }

  return Object.freeze({ load, invalidate, clear, exports: { validateComponentExports }, get revision() { return revision; } });
}

/*
 * Dados puros do envelope ManifestJson (o site/admin leem rotas/admin/
 * services SEM importar o entrypoint). Linha inválida => listas vazias
 * (runtime informa estado honesto, nunca derruba a navegação do shell).
 */
export function componentDefinitionsFromManifest(row) {
  let manifest = {};
  try {
    const data = JSON.parse(row?.manifestJson ?? '{}');
    if (data && typeof data === 'object' && !Array.isArray(data)) manifest = data;
  } catch { manifest = {}; }
  const routes = Array.isArray(manifest.routes) ? manifest.routes.filter((route) => route && typeof route === 'object' && typeof route.path === 'string' && typeof route.view === 'string') : [];
  const adminPages = Array.isArray(manifest.adminPages) ? manifest.adminPages.filter((page) => page && typeof page === 'object' && typeof page.id === 'string') : [];
  const services = Array.isArray(manifest.services) ? manifest.services.filter((service) => service && typeof service === 'object' && typeof service.id === 'string') : [];
  const miniJoomla = manifest.miniJoomla && typeof manifest.miniJoomla === 'object' && !Array.isArray(manifest.miniJoomla) ? manifest.miniJoomla : {};
  let params;
  try { params = normalizeParamDefinitions(manifest.params); } catch { params = null; }
  return {
    element: typeof manifest.element === 'string' ? manifest.element : '',
    styles: Array.isArray(miniJoomla.styles) ? miniJoomla.styles : Array.isArray(manifest.styles) ? manifest.styles : [],
    routes: routes.map((route) => ({ path: route.path, view: route.view, menu: route.menu === true })),
    adminPages: adminPages.map((page) => ({ id: page.id, title: typeof page.title === 'string' ? page.title : page.id })),
    services: services.map((service) => ({ id: service.id, api: Number(service.api) })),
    params
  };
}

/** CSS declarado, com ownership por instância de aplicação e revisão. */
export function createComponentStyles({ documentRef, onError = () => {} } = {}) {
  const links = new Map();
  function apply(row) {
    const definitions = row ? componentDefinitionsFromManifest(row) : null;
    const wanted = new Set();
    if (definitions) {
      const base = new URL(documentRef?.baseURI ?? 'http://localhost/');
      for (const style of definitions.styles) {
        if (typeof style !== 'string') continue;
        try {
          const url = new URL(style, base);
          if (!['http:', 'https:'].includes(url.protocol) || url.origin !== base.origin || !url.pathname.endsWith('.css')) continue;
          wanted.add(url.href);
        } catch { /* Invalid persisted style is ignored with a diagnostic below. */ }
      }
      if (wanted.size !== definitions.styles.length) safeReport(onError, { key: row.key, phase: 'component-styles', error: new Error('URL de estilo inválida ou não aprovada') });
    }
    for (const [url, link] of links) if (!wanted.has(url)) { link.remove(); links.delete(url); }
    if (!documentRef?.head?.appendChild || typeof documentRef.createElement !== 'function') return;
    for (const url of wanted) if (!links.has(url)) {
      const link = documentRef.createElement('link');
      link.rel = 'stylesheet';
      link.href = url;
      link.setAttribute?.('data-mj-component-style', '');
      link.addEventListener?.('error', () => safeReport(onError, { key: row?.key, phase: 'component-styles', error: new Error('Falha ao carregar CSS') }), { once: true });
      links.set(url, link);
      documentRef.head.appendChild(link);
    }
  }
  function clear() { apply(null); }
  return Object.freeze({ apply, clear });
}

/*
 * Resolve a rota pública de componente a partir do path do site.
 * Devolve { element, route, params } quando um componente HABILITADO
 * declara o encaixe exato; senão null (o 404 canônico do núcleo segue).
 * Precedência NATIVA: o núcleo só chama aqui DEPOIS de nenhuma rota
 * nativa casar — um pacote nunca captura /article, /search etc.
 * A ordem declarada no manifesto é a ordem de casamento; rotas mais
 * específicas devem vir primeiro no manifesto (documentado no contrato).
 */
export function matchComponentRoute(extensions, path) {
  const match = COMPONENT_ROUTE_PREFIX.exec(path);
  if (!match) return null;
  const element = match[1];
  const remainder = match[2] ?? '';
  const segments = remainder.split('/').filter((segment) => segment !== '');
  for (const row of Array.isArray(extensions) ? extensions : []) {
    if (!row || row.type !== 'Component' || row.enabled === false) continue;
    const definitions = componentDefinitionsFromManifest(row);
    if (definitions.element !== element) continue;
    for (const route of definitions.routes) {
      const routeSegments = route.path.split('/');
      if (segments.length !== routeSegments.length) continue;
      const params = {};
      let matched = true;
      for (let index = 0; index < routeSegments.length; index += 1) {
        const declared = routeSegments[index];
        if (declared.startsWith(':')) {
          if (!segments[index]) { matched = false; break; }
          params[declared.slice(1)] = safeDecode(segments[index]);
        } else if (declared !== segments[index]) { matched = false; break; }
      }
      if (matched) return { row, route, params, componentPath: `/c/${element}/${route.path}` };
    }
  }
  return null;
}

function safeDecode(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

/** Rotas de menu de um componente habilitado (path LITERAL declarado). */
export function componentMenuEntries(extensions) {
  const entries = [];
  for (const row of Array.isArray(extensions) ? extensions : []) {
    if (!row || row.type !== 'Component' || row.enabled === false) continue;
    const definitions = componentDefinitionsFromManifest(row);
    for (const route of definitions.routes) {
      if (route.menu && !route.path.includes(':')) entries.push({ componentKey: row.key, element: definitions.element, path: route.path, view: route.view, title: row.title });
    }
  }
  return entries;
}
