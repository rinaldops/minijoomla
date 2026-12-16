/*
 * Pacote neutro de referência — entrypoint do componente externo
 * (CONTRATO-COMPONENTES-EXTERNOS §4). Serviço EM MEMÓRIA (sem tenant, sem
 * rede): componente (páginas) e módulo de resumo compartilham a MESMA
 * instância por meio do registry do host (o resumo lê do registry, nunca
 * recria leitura própria). Nenhum transporte na UI.
 *
 * `ctx.ports` (quando a composição injeta) segue o contrato §5-R1: a
 * allowlist de fontes é do HOST (o manifesto não concede nada). Sem ports,
 * o serviço opera SOMENTE em memória e informa a limitação honestamente.
 * Exclusão de registro é uma capacidade opcional da composição, sempre com
 * ETag específica; isso não implica exclusão/cancelamento de arquivo.
 */
function createDemoService({ params = {}, ports = null } = {}) {
  const greeting = typeof params.saudacao === 'string' && params.saudacao.trim() ? params.saudacao.trim() : 'Olá';
  const filesPort = ports?.files ?? null;
  const listsPort = ports?.lists ?? null;
  const notes = new Map();
  const uploads = [];
  let nextId = 1;
  const source = 'ExemploNotas';
  const list = async () => listsPort ? listsPort.read(source, {}) : { items: [...notes.values()], complete: true };
  const add = async (title) => {
    if (typeof title !== 'string' || !title.trim()) throw new Error('título inválido');
    if (listsPort) return listsPort.create(source, { Title: title.trim() });
    const note = { id: String(nextId++), title: title.trim() };
    notes.set(note.id, note);
    return note;
  };
  return {
    api: 1,
    list,
    async get(id) {
      if (listsPort) {
        const result = await listsPort.read(source, { id: String(id) });
        return result.items.find((item) => String(item.id) === String(id)) ?? null;
      }
      return notes.get(String(id)) ?? null;
    },
    async remove(id, etag) {
      if (typeof listsPort?.delete !== 'function') return { status: 'unavailable', capability: 'ports.lists.delete' };
      // The host validates the strong ETag; an uncertain result needs an
      // explicit later read and is never retried here.
      try {
        await listsPort.delete(source, String(id), { etag });
        return { status: 'deleted' };
      } catch (error) {
        if (error?.code === 'concurrency-conflict') return { status: 'conflict' };
        if (error?.code === 'write-uncertain') return { status: 'uncertain' };
        throw error;
      }
    },
    add,
    async summary() { return { count: (await list()).items.length, greeting }; },
    // R1: upload pela port injetada; falha parcial preserva o recibo (id/url)
    // e nunca recria o que já gravou — reconciliação por releitura.
    async addComAnexo(title, fileName, bytes) {
      if (!filesPort || typeof filesPort.upload !== 'function' || !listsPort) {
        return { status: 'unavailable', receipt: null, capability: 'ports.files-and-lists' };
      }
      if (typeof title !== 'string' || !title.trim()) throw new Error('título inválido');
      let upload;
      try {
        upload = await filesPort.upload('exemplo-midia', fileName, bytes);
        uploads.push(upload);
      } catch (error) {
        return { status: 'error', receipt: null, pending: 'upload', code: error?.code };
      }
      let created;
      try {
        created = await listsPort.create(source, { Title: title.trim(), AnexoUrl: upload.url });
        await listsPort.update(source, created.id, { AnexoConfirmado: true }, { etag: created.etag });
        return { status: 'ok', id: created.id, receipt: upload };
      } catch (error) {
        const existing = created ?? (await listsPort.read(source, { title: title.trim(), AnexoUrl: upload.url })).items
          .find((item) => item.Title === title.trim() && item.AnexoUrl === upload.url);
        return { status: 'partial', id: existing?.id ?? null, receipt: upload, pending: 'confirmation', code: error?.code };
      }
    },
    uploads: () => [...uploads]
  };
}

export default {
  views: {
    async lista(ctx) {
      const service = await ctx.services.whenReady('exemplo.notas', { api: 1 });
      if (service.status !== 'ok') return '<section class="error-state" role="alert"><h1>Serviço indisponível</h1><p>Este componente precisa do próprio serviço, que não está disponível agora.</p></section>';
      const { items, complete } = await service.instance.list();
      const greeting = ctx.escapeHtml(ctx.params?.saudacao || 'Olá');
      const rows = items.map((note) => `<li><a href="${ctx.link(`/c/com_exemplo/nota/${encodeURIComponent(note.id)}`)}">${greeting}, ${ctx.escapeHtml(note.Title ?? note.title)}</a></li>`).join('');
      return `<section class="com-exemplo-lista"><h1>${greeting}</h1><ul>${rows || '<li>Nenhuma nota ainda.</li>'}</ul>${complete ? '' : '<p role="status">Lista parcial.</p>'}</section>`;
    },
    async detalhe(ctx) {
      const service = await ctx.services.whenReady('exemplo.notas', { api: 1 });
      if (service.status !== 'ok') return '<section class="error-state" role="alert"><h1>Serviço indisponível</h1></section>';
      const note = await service.instance.get(ctx.route?.params?.id);
      if (!note) return '<section class="error-state" role="alert"><h1>404</h1><p>Nota não encontrada.</p></section>';
      return `<section class="com-exemplo-nota"><h1>${ctx.escapeHtml(note.Title ?? note.title)}</h1><p><a href="${ctx.link('/c/com_exemplo/notas')}">Voltar</a></p></section>`;
    }
  },
  services: [
    { id: 'exemplo.notas', api: 1, create: async (ctx) => createDemoService({ params: ctx.params ?? {}, ports: ctx.ports ?? null }) }
  ],
  adminPages: [
    {
      id: 'painel',
      async render(ctx) {
        if (!ctx.services) return '<p role="status">Este host não oferece a API de serviços para componentes.</p>';
        const service = await ctx.services.whenReady('exemplo.notas', { api: 1 });
        if (service.status !== 'ok') return '<p role="alert">Serviço de domínio indisponível; nenhum fallback local foi usado.</p>';
        const items = (await service.instance.list()).items;
        return `<h2>Notas do domínio (${items.length})</h2><p>Formulários e regras são do componente; o host não recria domínios.</p><form data-com-exemplo-note><label>Título<input name="title"></label><label>Anexo<input name="file" type="file"></label><button type="submit">Criar nota</button><output aria-live="polite"></output></form><ul>${items.map((note) => `<li>${ctx.escapeHtml(note.Title ?? note.title)}</li>`).join('') || '<li>Nenhuma nota.</li>'}</ul>`;
      },
      bind(root, ctx) {
        const form = root.querySelector?.('[data-com-exemplo-note]');
        if (!form) return;
        let active = true;
        const submit = async (event) => {
          event.preventDefault?.();
          const output = form.querySelector?.('output');
          try {
            const ready = await ctx.services.whenReady('exemplo.notas', { api: 1 });
            if (!active || ready.status !== 'ok') return;
            const file = form.querySelector?.('[name="file"]')?.files?.[0];
            const bytes = file ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array();
            const result = await ready.instance.addComAnexo(form.querySelector?.('[name="title"]')?.value ?? '', file?.name ?? 'sem-anexo', bytes);
            if (output) output.textContent = result.status === 'partial' ? `Gravado parcialmente (${result.id ?? 'ID pendente'}); recibo ${result.receipt?.url ?? 'indisponível'}.` : `Resultado: ${result.status}.`;
          } catch {
            if (output) output.textContent = 'Não foi possível concluir a operação.';
          }
        };
        form.addEventListener?.('submit', submit);
        return () => { active = false; form.removeEventListener?.('submit', submit); };
      }
    }
  ]
};
