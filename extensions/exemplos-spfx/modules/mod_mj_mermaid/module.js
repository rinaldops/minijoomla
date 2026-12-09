/*
 * mod_mj_mermaid — desenha diagramas a partir de um texto Mermaid configurado.
 * Porta do exemplo SPFx `js-mermaid-diagram`: a biblioteca (npm `mermaid`)
 * vem empacotada como mídia do próprio pacote (build UMD, um arquivo), sem
 * CDN e sem bundler SPFx; o `bind` carrega o script uma única vez por página.
 */

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}

/* URL da mídia do próprio pacote (mesma origem do módulo), sem CDN. */
export function mermaidScriptUrl(importMetaUrl) {
  return new URL('../../media/mod_mj_mermaid/js/mermaid.min.js', String(importMetaUrl)).href;
}

/* O render entrega o texto escapado num <pre> (visível sem JS) e um contêiner
 * vazio para o SVG. Texto vazio ⇒ '' (a seção sai da composição). */
export function renderMermaid(context = {}) {
  const settings = context.settings ?? {};
  const text = String(settings.mermaidText ?? '').trim();
  if (!text) return '';
  const title = String(settings.title ?? '').trim();
  const heading = title ? `<h2 class="mod-mj-mermaid__heading">${escapeHtml(title)}</h2>` : '';
  return `<section class="mod-mj-mermaid" data-mj-module="mod_mj_mermaid">${heading}<pre class="mod-mj-mermaid__source">${escapeHtml(text)}</pre><div class="mod-mj-mermaid__target" data-mermaid-target aria-live="polite"></div><p class="mod-mj-mermaid__error" data-mermaid-error hidden>Não foi possível desenhar o diagrama.</p></section>`;
}

/* Carrega a biblioteca uma única vez por página; reaproveita globalThis.mermaid. */
let scriptLoad = null;

function loadMermaid(documentRef, src) {
  if (typeof globalThis.mermaid === 'object' && globalThis.mermaid !== null) return Promise.resolve(globalThis.mermaid);
  if (scriptLoad) return scriptLoad;
  scriptLoad = new Promise((resolve, reject) => {
    const script = documentRef.createElement('script');
    script.src = src;
    script.onload = () => resolve(globalThis.mermaid);
    script.onerror = () => { scriptLoad = null; reject(new Error('mermaid-load-failed')); };
    documentRef.head.appendChild(script);
  });
  return scriptLoad;
}

/* Bind: carrega a biblioteca, inicializa e desenha cada instância da página.
 * `options.pending` (opcional) permite ao host cancelar o desenho pendente. */
export async function bindMermaid(root, context = {}, { documentRef = globalThis.document, importMetaUrl = import.meta.url, pending = { cancelled: false } } = {}) {
  const instances = root?.querySelectorAll ? [...root.querySelectorAll('[data-mj-module="mod_mj_mermaid"]')] : [];
  if (!instances.length) return () => {};
  const isCancelled = () => pending.cancelled === true;
  try {
    const mermaid = await loadMermaid(documentRef ?? globalThis.document, context.mermaidScriptUrl ?? mermaidScriptUrl(importMetaUrl));
    if (isCancelled() || !mermaid || typeof mermaid.render !== 'function') return () => {};
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
    let counter = 0;
    for (const instance of instances) {
      if (isCancelled()) return () => {};
      const source = instance.querySelector('.mod-mj-mermaid__source');
      const target = instance.querySelector('[data-mermaid-target]');
      const error = instance.querySelector('[data-mermaid-error]');
      if (!source || !target) continue;
      const id = `mod-mj-mermaid-${Date.now().toString(36)}-${(counter += 1)}`;
      try {
        const { svg } = await mermaid.render(id, source.textContent ?? '');
        if (isCancelled()) return () => {};
        target.innerHTML = svg;
        source.setAttribute('hidden', 'hidden');
      } catch {
        if (isCancelled()) return () => {};
        if (error) error.removeAttribute('hidden');
      }
    }
  } catch {
    /* Biblioteca indisponível: mantém o código-fonte visível. */
  }
  return () => { pending.cancelled = true; };
}

/* Processa uma única instância (função pura para teste): decide o resultado
 * do desenho a partir do mermaid falso, sem tocar o DOM real. */
export function drawInstance(mermaid, sourceText, id) {
  return mermaid.render(id, sourceText)
    .then((result) => ({ ok: true, svg: result.svg }))
    .catch(() => ({ ok: false, svg: '' }));
}

export default {
  name: 'mod_mj_mermaid',
  settings: { title: '', mermaidText: '' },
  settingsSchema: [
    { name: 'title', type: 'text', label: 'Título' },
    { name: 'mermaidText', type: 'textarea', label: 'Definição do diagrama Mermaid' }
  ],
  render: renderMermaid,
  /* O host chama o `bind` e guarda a limpeza; o desenho em si é assíncrono
   * (carregar o script/biblioteca), mas a função devolvida é síncrona e
   * cancela o trabalho pendente. */
  bind: (root, context) => {
    const controller = { cancelled: false };
    bindMermaid(root, context, { pending: controller }).catch(() => {});
    return () => { controller.cancelled = true; };
  }
};
