import { normalizeExtensionsConfig } from './joomla-host-config.js';

const PREFIX = 'MINIJOOMLA: configuração de extensões indisponível; usando a configuração da publicação.';
const fallbackResult = (service, configuration) => ({ service, configuration, source: 'fallback' });

function withInitialInspection(service, result) {
  let pending = true;
  return Object.freeze({
    inspect(options) {
      if (!pending) return service.inspect(options);
      pending = false;
      if (options?.isCurrent) {
        try { if (options.isCurrent() !== true) return Promise.resolve({ status: 'unavailable', etag: null, message: 'A tela não está mais ativa.' }); }
        catch { return Promise.resolve({ status: 'unavailable', etag: null, message: 'A tela não está mais ativa.' }); }
      }
      return Promise.resolve(result);
    },
    add(options) { pending = false; return service.add(options); },
    setDiscover(options) { pending = false; return service.setDiscover(options); }
  });
}

export async function loadInstalledExtensionConfiguration({ service, webUrl, fallback, signal, warn = console.warn }) {
  const configuration = {
    joomlaDiscoveryRoots: fallback?.joomlaDiscoveryRoots ?? [],
    moduleStyles: fallback?.moduleStyles ?? {},
    moduleStyleRevisions: fallback?.moduleStyleRevisions ?? {}
  };
  const notify = detail => { try { warn(PREFIX, detail); } catch { /* A diagnostic must not break startup. */ } };
  let aborted = signal?.aborted === true;
  const onAbort = () => { aborted = true; };
  let abortListener;
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    if (aborted) return fallbackResult(service, configuration);
    const inspection = Promise.resolve().then(() => service.inspect({ isCurrent: () => !aborted }));
    const outcome = await Promise.race([
      inspection.then(result => ({ result }), error => ({ error })),
      signal ? new Promise(resolve => {
        if (signal.aborted) resolve({ aborted: true });
        else { abortListener = () => resolve({ aborted: true }); signal.addEventListener('abort', abortListener, { once: true }); }
      }) : new Promise(() => {})
    ]);
    if (aborted || outcome.aborted) return fallbackResult(service, configuration);
    if (outcome.error) {
      let code; try { code = outcome.error?.code; } catch { /* Do not expose error payloads. */ }
      notify(code ?? 'read-error');
      return fallbackResult(service, configuration);
    }
    const result = outcome.result;
    if (result?.status !== 'ready') {
      notify(result?.status ?? 'read-error');
      return fallbackResult(service, configuration);
    }
    if (result.etag === null) return { service: withInitialInspection(service, result), configuration, source: 'fallback' };
    try {
      const input = Object.fromEntries(['joomlaDiscoveryRoots', 'moduleStyles', 'moduleStyleRevisions'].map(key => [key, result.configuration?.[key]]));
      const normalized = normalizeExtensionsConfig(input, { webUrl });
      return { service: withInitialInspection(service, result), configuration: normalized, source: 'overlay' };
    } catch {
      notify('invalid-configuration');
      return fallbackResult(service, configuration);
    }
  } catch {
    notify('read-error');
    return fallbackResult(service, configuration);
  } finally { signal?.removeEventListener('abort', onAbort); if (abortListener) signal?.removeEventListener('abort', abortListener); }
}
