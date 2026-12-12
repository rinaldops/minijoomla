import { escapeHtml } from '../security/sanitize.js';
import { menuModule } from '../../../modules/mod_menu/mod_menu.js';
import { resolveLayoutRenderer, layoutTargetOfModuleKey } from '../application/template-layouts.js';

export { menuModule };

/*
 * Desenho por instância com layout de template (PLANO-R-01 §2.3/§2.4, fase 3 —
 * decisão da revisão: campo independente `moduleLayout` da LINHA de
 * MiniJoomlaModuleInstances, NÃO em settingsJson). A escolha vem de
 * `entry.moduleLayout` (lida por resolveModuleEntries do campo da linha,
 * camelCase do SharePoint `ModuleLayout`); o `settingsJson` da instância é
 * parâmetro DA EXTENSÃO e chega ao desenho INTEGRAL — inclusive uma chave
 * `moduleLayout` dentro de settings é valor legado da própria extensão:
 * nunca interpretada, nunca removida, sem adivinhar pelo catálogo e sem
 * migração. A validação continua no resolvedor do contrato (nome
 * `^[a-z][a-z0-9-]{0,39}$` + cruzamento catálogo×funções): valor ausente,
 * inválido ou órfão recua no `default` do template e depois no desenho
 * original; função que lança/devolve não-string cai no original NAQUELA
 * chamada com aviso genérico. `layout.index` ausente (builtin/legado sem
 * catálogo): nenhum candidato — o desenho original é devolvido intacto.
 * O invólucro (título/posição/atribuição/CSS/margens), o `bind` e a
 * limpeza continuam do núcleo e do módulo original: o layout substitui
 * SOMENTE o desenho (chamada `render(context)` com a MESMA assinatura).
 */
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
    render(name, context = {}, layout) {
      const module = modules.get(name);
      if (!module || module.enabled === false) return '';
      try {
        const draw = !layout || !layout.index
          ? module.render
          : resolveLayoutRenderer({ index: layout.index, target: layoutTargetOfModuleKey(name), requested: layout.requested ?? '', original: module.render });
        return draw.call(module, context);
      } catch {
        return context.error ?? '<p class="module-error" role="alert">Não foi possível carregar este módulo.</p>';
      }
    },
    renderPosition(position, entries = [], context = {}, layout) {
      const items = Array.isArray(entries) ? entries : [];
      return [...items.filter((entry) => entry && entry.enabled !== false && (entry.position ?? 'sidebar') === position)]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((entry) => {
          // Coluna ausente (site 0.21 não provisionado) = sem escolha (''):
          // default do template quando declarado — mesmo recuo de '' explícito.
          const requested = typeof entry.moduleLayout === 'string' ? entry.moduleLayout : '';
          const html = this.render(entry.name, {
            ...context, settings: { ...this.settings(entry.name), ...(entry.settings ?? {}) },
            moduleTitle: entry.title, showTitle: entry.showTitle, headerTag: entry.headerTag, headerClass: entry.headerClass
          }, layout ? { ...layout, requested } : layout);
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
    has(name) { return modules.has(name); },
    /** Chaves registradas (R-01: para o template-runtime cruzar o catálogo). */
    keys() { return [...modules.keys()]; }
  };
}
