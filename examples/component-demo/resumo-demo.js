/*
 * Resumo NEUTRO consumidor do serviço compartilhado — prova do contrato §5:
 * `render` síncrono devolve o esqueleto; o `bind` resolve o serviço PELO
 * REGISTRY do host (MESMA instância do componente). Em host NOVO, estados
 * não-ok (disabled/missing/incompatible/failed) são finais e honestos SEM
 * leitura de reposição; a ausência de `context.services` identifica host
 * antigo (sem a API), onde um resumo real pode ter pipeline local próprio.
 */
const summaryHtml = (summary, escapeHtml) => `<section class="module resumo-exemplo" aria-live="polite"><h2>Resumo do serviço</h2><p>${escapeHtml(`${summary.greeting}: ${summary.count} nota(s).`)}</p></section>`;
const stateHtml = (label, escapeHtml) => `<section class="module resumo-exemplo" role="status"><h2>Resumo do serviço</h2><p>${escapeHtml(label)}</p></section>`;

export default {
  name: 'exemplo.resumo_demo',
  settings: {},
  settingsSchema: {},
  render(context = {}) {
    this.cachedContext = context;
    return stateHtml('Carregando…', context.escapeHtml ?? ((value) => value));
  },
  bind(root, context = {}) {
    const escapeHtml = context.escapeHtml ?? ((value) => String(value));
    const target = root.querySelector?.('[data-resumo-demo]');
    const services = context.services;
    if (!services || typeof services.whenReady !== 'function') {
      if (target) target.innerHTML = stateHtml('Host sem API de serviços (legado).', escapeHtml).replace(/^<section[^>]*>|<\/section>$/g, '');
      return () => {};
    }
    let cancelled = false;
    services.whenReady('exemplo.notas', { api: 1 }).then(async (result) => {
      if (cancelled) return;
      if (target) {
        const summary = result.status === 'ok' ? await result.instance.summary() : null;
        const html = summary ? summaryHtml(summary, escapeHtml)
          : stateHtml('Serviço do componente indisponível neste momento.', escapeHtml);
        target.innerHTML = html.replace(/^<section[^>]*>|<\/section>$/g, '');
      }
    }).catch(() => {
      if (!cancelled && target) target.innerHTML = stateHtml('Serviço do componente indisponível neste momento.', escapeHtml).replace(/^<section[^>]*>|<\/section>$/g, '');
    });
    return () => { cancelled = true; };
  }
};
