import { planExtensionMigration } from '../../../../../libraries/minijoomla/application/extension-migration-plan.js';
import { createExtensionMigrationExecutor } from '../../../../../libraries/minijoomla/application/extension-migration-executor.js';
import { parseJsonObject } from '../../../../../libraries/minijoomla/application/declared-params.js';
import { escapeHtml } from '../../../../../libraries/minijoomla/security/sanitize.js';

const esc = escapeHtml;
const instDescription = row => [
  `ID ${row.id}`, row.title || '(sem título)', row.enabled ? 'habilitada' : 'desabilitada',
  row.trashed === true || row.state === 'Trashed' ? 'na lixeira' : 'ativa',
  `posição ${row.position ?? '(não definida)'}`, `ordem ${row.ordering ?? 0}`,
  `atribuição ${row.assignmentJson ?? row.assignment ?? row.scopeRoute ?? row.scopeKind ?? 'all'}`
].join(' · ');

function previewHtml(plan, extension, candidate) {
  if (!plan.ready) return `<p role="alert">Prévia bloqueada: ${esc(plan.reason ?? 'entrada incompleta')}.</p>`;
  const schema = plan.changes.extension.schema.map(change => {
    if (change.kind === 'added-declaration') return `<li>Parâmetro novo <code>${esc(change.name)}</code>, default ${esc(JSON.stringify(change.after.default ?? ''))}; instância renderizada com o default sem gravar esse valor em settings.</li>`;
    if (change.kind === 'removed-declaration') return `<li>Parâmetro removido <code>${esc(change.name)}</code> (valores persistidos desconhecidos serão preservados).</li>`;
    if (change.kind === 'rename') return `<li>Mapeamento <code>${esc(change.from)}</code> → <code>${esc(change.to)}</code></li>`;
    return `<li>${esc(change.kind)}: <code>${esc(change.name ?? change.field ?? '')}</code></li>`;
  }).join('');
  const rows = plan.snapshots.instances.map((row, index) => {
    const details = plan.changes.instances[index];
    const effective = { ...details.after };
    for (const definition of plan.target.descriptor.params) if (!Object.hasOwn(effective, definition.name)) effective[definition.name] = definition.default ?? '';
    return `<tr><td>${esc(instDescription(row))}</td><td><code>${esc(row.etag)}</code></td><td>${esc(JSON.stringify(details.before))}</td><td><strong>Persistido:</strong> ${esc(JSON.stringify(details.after))}<br><strong>Efetivo:</strong> ${esc(JSON.stringify(effective))}</td></tr>`;
  }).join('');
  return `<h2>Prévia da migração</h2><p>Extensão <code>${esc(extension.key)}</code>, ${esc(extension.enabled ? 'habilitada' : 'desabilitada')}: ${esc(JSON.parse(extension.manifestJson || '{}').version ?? 'versão desconhecida')} → ${esc(candidate.version)}.</p>
    <dl><dt>Entry point atual</dt><dd><code>${esc(extension.entryPointUrl)}</code></dd><dt>Entry point XML</dt><dd><code>${esc(candidate.entryPointUrl)}</code></dd></dl>
    <h3>Schema e parâmetros</h3><ul>${schema || '<li>Nenhuma mudança declarada.</li>'}</ul>
    <h3>Instâncias completas (${plan.snapshots.instances.length})</h3><div class="admin-table-wrap"><table class="admin-list"><thead><tr><th>Instância</th><th>ETag</th><th>Parâmetros antes</th><th>Parâmetros após</th></tr></thead><tbody>${rows || '<tr><td colspan="4">Nenhuma instância associada.</td></tr>'}</tbody></table></div>
    <p>Confirme somente após revisar todas as instâncias, inclusive desabilitadas e na lixeira. A aplicação grava o registro e as instâncias sequencialmente; não existe transação multi-lista.</p>`;
}

export async function loadExtensionMigrationPage({ adminService, repositories, discoveryService, journalFactory, documentRef, router, shell, isCurrent = () => true, keyFilter } = {}) {
  const link = path => router.link(path);
  const fallback = message => ({ html: shell({ activeKey: 'extensionMigration', pageTitle: 'Migração assistida', breadcrumbItems: [{ label: 'Painel de controle', href: link('/') }, { label: 'Extensões registradas', href: link('/extensions') }, { label: 'Migrar para XML' }], bodyHtml: `<p role="alert">${esc(message)}</p>`, link }) });
  if (!discoveryService?.scanReport || typeof journalFactory !== 'function') return fallback('Migração assistida indisponível nesta composição.');
  try {
    const current = () => isCurrent();
    const [registered, report, instances] = await Promise.all([adminService.extensions.list(), discoveryService.scanReport(), adminService.moduleInstances.list()]);
    if (!current()) return fallback('Tela encerrada durante a leitura da prévia; nenhuma gravação foi iniciada.');
    if (!report.complete) return fallback('Descoberta incompleta; nenhuma migração pode ser preparada.');
    const items = [];
    for (const row of registered) {
      if (row.type !== 'Module' || keyFilter && row.key !== keyFilter) continue;
      const metadata = parseJsonObject(row.manifestJson, { strict: true, field: 'manifestJson' });
      if (metadata.miniJoomla?.profile) continue;
      const candidate = report.entries.find(item => item.key === row.key && item.candidateId && item.status === 'ready' && item.type === 'Module');
      if (!candidate) continue;
      const extension = await adminService.extensions.get(row.id);
      const allInstances = instances.filter(item => item.extensionKey === row.key).map(item => adminService.moduleInstances.get(item.id));
      const snapshots = (await Promise.all(allInstances)).filter(Boolean);
      if (!current()) return fallback('Tela encerrada durante a leitura das instâncias; nenhuma gravação foi iniciada.');
      const targetXml = await discoveryService.readManifest(candidate, { isCurrent: current });
      if (!current()) return fallback('Tela encerrada durante a leitura XML; nenhuma gravação foi iniciada.');
      const manifestPath = candidate.manifestPath;
      const planInput = { extension, instances: snapshots, completeInstances: true, targetXml,
        target: { baseUrl: candidate.baseUrl, manifestPath }, parameterMap: {} };
      const plan = planExtensionMigration(planInput);
      const journalStore = journalFactory(row.key, isCurrent);
      const journal = await journalStore.read({ isCurrent });
      if (!current()) return fallback('Tela encerrada durante a leitura do journal; nenhuma migração foi aplicada.');
      items.push({ extension, candidate, planInput, plan, journalStore, journal });
    }
    if (!items.length) return fallback('Nenhum módulo JSON legado possui um candidato XML de mesma chave em uma raiz registrada.');
    const selectedKey = keyFilter ?? items[0].extension.key;
    const selected = items.find(item => item.extension.key === selectedKey) ?? items[0];
    const executor = createExtensionMigrationExecutor({ admin: adminService, repositories, journalStore: selected.journalStore });
    const message = selected.journal ? (selected.journal.stage === 'done' ? 'Migração concluída. O journal permanece para permitir reversão.' : 'Migração parcial registrada; confirme a prévia novamente para retomar.') : selected.plan.ready ? 'Prévia pronta; revise todos os valores antes de confirmar.' : selected.plan.reason;
    const body = `<p>Esta tela migra somente módulos. A extensão XML precisa estar publicada, registrada em raiz imutável e aprovada; nenhuma descoberta executa código.</p>
      <label for="migration-key">Módulo legado</label><select id="migration-key" data-migration-select>${items.map(item => `<option value="${esc(item.extension.key)}"${item === selected ? ' selected' : ''}>${esc(item.extension.title)} · ${esc(item.extension.key)} · ${esc(item.candidate.version)}</option>`).join('')}</select>
      <p role="status" aria-live="polite" data-migration-status>${esc(message ?? '')}</p><section data-migration-preview>${previewHtml(selected.plan, selected.extension, selected.candidate)}</section>
      <form data-migration-apply><label><input type="checkbox" name="confirmed" required> Confirmo a revisão da prévia completa e autorizo migrar este módulo.</label><button type="submit" class="admin-btn admin-btn-success"${selected.plan.ready && selected.journal?.stage !== 'done' ? '' : ' disabled'}>${selected.journal?.stage === 'instances' || selected.journal?.pending ? 'Retomar migração' : 'Aplicar migração'}</button></form>
      ${selected.journal ? '<button type="button" class="admin-btn" data-migration-rollback>Reverter migração</button>' : ''}<section data-migration-result aria-live="polite"></section>`;
    const html = shell({ activeKey: 'extensionMigration', pageTitle: 'Migração assistida para XML', breadcrumbItems: [{ label: 'Painel de controle', href: link('/') }, { label: 'Extensões registradas', href: link('/extensions') }, { label: 'Migrar para XML' }], bodyHtml: body, link });
    return { html, bind() {
      const root = documentRef.body;
      let busy = false;
      const current = () => isCurrent() && root.isConnected !== false && documentRef.body === root;
      if (selected.journalStore.setCurrent) selected.journalStore.setCurrent(current);
      const status = text => { if (current()) { const node = root.querySelector('[data-migration-status]'); if (node) node.textContent = text; } };
      const resultBox = root.querySelector('[data-migration-result]');
      root.querySelector('[data-migration-select]')?.addEventListener('change', event => {
        if (!current() || busy) return;
        const key = event.currentTarget.value;
        router.navigate(router.link('/installer/migrate', { key }));
      });
      const form = root.querySelector('[data-migration-apply]');
      form?.addEventListener('submit', async event => {
        event.preventDefault();
        if (!current() || busy || !selected.plan.ready || root.querySelector('[name="confirmed"]')?.checked !== true) return;
        busy = true; const button = event.currentTarget.querySelector('button'); button.disabled = true;
        try {
          const inspected = await executor.inspect({ planInput: selected.planInput, isCurrent: current });
          if (!current()) return;
          if (!['ready', 'resumable'].includes(inspected.status)) { status(inspected.message); return; }
          const planInput = selected.planInput;
          const outcome = await executor.apply({ planInput, confirm: true, isCurrent: current });
          if (!current()) return;
          status(outcome.message);
          if (resultBox) {
            const ext = await adminService.extensions.get(selected.extension.id);
            const rows = await Promise.all(selected.plan.snapshots.instances.map(row => adminService.moduleInstances.get(row.id)));
            resultBox.innerHTML = `<p><strong>${esc(outcome.status)}:</strong> ${esc(outcome.message)}</p><p>Registro relido: <code>${esc(ext?.entryPointUrl ?? 'indisponível')}</code></p><ul>${rows.map(row => `<li>${esc(row ? instDescription(row) + ' · ' + row.settingsJson : 'Instância indisponível')}</li>`).join('')}</ul>${outcome.status === 'partial' ? '<p>O journal mantém a retomada segura; reabra esta rota e use Retomar migração.</p>' : ''}`;
            if (outcome.status !== 'done' && outcome.status !== 'partial') resultBox.setAttribute('role', 'alert');
          }
        } catch (error) { status(error?.code === 'concurrency-conflict' ? 'Journal alterado em outra sessão; releia antes de continuar.' : 'Migração interrompida; releia o registro e o journal antes de tentar novamente.'); }
        finally { busy = false; if (current()) button.disabled = true; }
      });
      root.querySelector('[data-migration-rollback]')?.addEventListener('click', async event => {
        if (!current() || busy) return;
        const confirm = documentRef.createElement?.('dialog');
        if (!confirm) { status('Use a confirmação nativa para reverter; nenhuma alteração foi feita.'); return; }
        confirm.innerHTML = '<form method="dialog"><p>Reverter somente se as instâncias e o registro não tiverem sido editados após a migração.</p><button value="cancel">Cancelar</button><button value="confirm">Confirmar reversão</button></form>';
        root.append(confirm); confirm.showModal?.(); await new Promise(resolve => confirm.addEventListener('close', resolve, { once: true }));
        const approved = confirm.returnValue === 'confirm'; confirm.remove(); if (!approved || !current()) return;
        busy = true; event.currentTarget.disabled = true;
        try {
          const outcome = await executor.rollback({ isCurrent: current });
          if (!current()) return;
          status(outcome.status === 'blocked' ? `${outcome.reason}: ${outcome.message} Nenhum atalho para forçar a reversão está disponível.` : outcome.message);
          if (resultBox) resultBox.innerHTML = `<p role="${outcome.status === 'blocked' ? 'alert' : 'status'}"><strong>${esc(outcome.status)} / ${esc(outcome.reason)}:</strong> ${esc(outcome.message)}</p>`;
        } finally { busy = false; }
      });
    } };
  } catch { return fallback('Não foi possível reler extensões, instâncias ou candidato XML. Nenhuma migração foi aplicada.'); }
}
