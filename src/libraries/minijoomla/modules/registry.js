import { escapeHtml } from '../security/sanitize.js';
import { menuModule } from '../../../modules/mod_menu/mod_menu.js';

export { menuModule };

export function createModuleRegistry() {
  const modules = new Map();
  return {
    register(name, module) { if (!name || !module || typeof module.render !== 'function' || !module.settings || (module.settingsSchema && typeof module.settingsSchema !== 'object') || (module.bind !== undefined && typeof module.bind !== 'function')) throw new TypeError(`Módulo inválido: ${name}`); modules.set(name, { name, ...module, settings: { ...module.settings }, settingsSchema: module.settingsSchema ? { ...module.settingsSchema } : module.settingsSchema }); return this; },
    // Comportamento de módulo no navegador (0.18.0): módulo ausente, desabilitado
    // ou sem `bind` devolve noop; falha/retorno inválido do `bind` é isolado.
    bind(name, root, context = {}) {
      const module = modules.get(name);
      try {
        if (!module || module.enabled === false || typeof module.bind !== 'function') return () => {};
        const cleanup = module.bind(root, context);
        return typeof cleanup === 'function' ? cleanup : () => {};
      } catch {
        console.warn('MINIJOOMLA: falha ao ligar o comportamento de um módulo.');
        return () => {};
      }
    },
    render(name, context = {}) { const module = modules.get(name); if (!module || module.enabled === false) return ''; try { return module.render(context); } catch { return context.error ?? '<p class="module-error" role="alert">Não foi possível carregar este módulo.</p>'; } },
    renderPosition(position, entries = [], context = {}) {
      const items = Array.isArray(entries) ? entries : [];
      return [...items.filter((entry) => entry && entry.enabled !== false && (entry.position ?? 'sidebar') === position)]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((entry) => {
          const html = this.render(entry.name, {
            ...context, settings: { ...this.settings(entry.name), ...(entry.settings ?? {}) },
            moduleTitle: entry.title, showTitle: entry.showTitle, headerTag: entry.headerTag, headerClass: entry.headerClass
          });
          // Posicionamento (0.20.0): o invólucro ENVOLVE o chrome completo do
          // módulo (título incluído). `moduleBoxStyle` é string gerada por
          // moduleBoxStyle() — só números e enumeração fechada, nunca texto
          // do painel. Sem nenhum valor preenchido, nenhum div extra.
          const wrapped = entry.moduleBoxStyle
            ? `<div class="mj-module-box" style="${entry.moduleBoxStyle}">${entry.moduleClass ? `<div class="module ${escapeHtml(entry.moduleClass)}">${html}</div>` : html}</div>`
            : entry.moduleClass ? `<div class="module ${escapeHtml(entry.moduleClass)}">${html}</div>` : html;
          return wrapped;
        }).join('');
    },
    settings(name) { return { ...(modules.get(name)?.settings ?? {}) }; },
    has(name) { return modules.has(name); }
  };
}
