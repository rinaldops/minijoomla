import { renderDiscoveryPage } from '../../tmpl/discover/default.js';
import { prepareDiscoveryEntries } from '../Model/discovery.js';
import { confirmInstallerAction } from '../View/confirmation.js';

const CONFIRMATIONS = {
  upgrade: 'Atualizar a versao deste modulo preservando suas instancias e configuracoes?',
  rollback: 'Reverter a versao deste modulo para o pacote anterior aprovado?',
  install: 'Registrar esta extensão desabilitada? Confirme que a origem do manifesto é confiável. A habilitação será uma ação separada.'
};

/** Falha real sem dados de sessão: nome e mensagem do erro original. */
function reportInstallerError(error) {
  try { console.error(`Descobrir extensões: ${error?.name ?? 'Error'}: ${error?.message ?? ''}`); }
  catch { /* logging must never break the screen */ }
}

/* Confirmacao pos-erro das acoes versionadas (upgrade/rollback): rele o
 * registro e, quando o manifesto gravado ja traz a versao-alvo da acao, a
 * gravacao aconteceu — o erro veio de um passo POSTERIOR (revalidacao
 * pos-troca, releitura de instancias), nao do registro em si. Devolve a
 * mensagem de conclusao; null quando o registro nao confirma a acao. */
async function confirmRecordedRevision(adminService, submission) {
  if (!adminService?.extensions?.get || submission?.action !== 'upgrade' && submission?.action !== 'rollback' || !submission.installedId) return null;
  // prepareDiscoveryEntries grava em targetVersion a versao do candidato no
  // upgrade e a do previousRevision no rollback — a versao-alvo da acao.
  const expected = submission.targetVersion ?? submission.version;
  if (!expected) return null;
  try {
    const row = await adminService.extensions.get(submission.installedId);
    const manifest = JSON.parse(row?.manifestJson ?? 'null');
    if (manifest?.version !== expected) return null;
    // Revisao 0.17.31: a versao foi gravada, mas o erro veio de um passo POSTERIOR (a conferencia das instancias contra o
    // schema novo nao terminou). A tela diz as duas coisas e orienta a validacao, sem chamar de 'concluida'.
    const check = ' A conferência dos módulos desta extensão não terminou: abra e salve cada módulo dela em Módulos do site para validá-los.';
    return { message: (submission.action === 'upgrade' ? `Atualização gravada para a versão ${expected}.` : `Reversão gravada para a versão ${expected}.`) + check };
  } catch { return null; }
}

// Discovery reads metadata only. Registration stays disabled until a separate action.
export async function loadExtensionDiscoveryPage({ adminService, discoveryService, documentRef, router, shell, isCurrent }) {
  const link = (path, params) => router.link(path, params);
  const fallback = (bodyHtml) => ({ html: shell({ activeKey: 'extensions', pageTitle: 'Descobrir extensões', breadcrumbItems: [{ label: 'Painel de controle', href: link('/') }, { label: 'Extensões registradas' }], bodyHtml, link }) });
  if (!discoveryService) return fallback('<p class="admin-empty" role="status">Descoberta de extensões não está configurada nesta composição.</p>');
  try {
    const [registered, report] = await Promise.all([
      adminService.extensions.list(),
      discoveryService.scanReport ? discoveryService.scanReport() : discoveryService.scan().then((entries) => ({ entries }))
    ]);
    const prepared = await prepareDiscoveryEntries(report.entries, registered, adminService.extensions);
    const entries = prepared.map((entry) => structuredClone(entry));
    return { html: renderDiscoveryPage(entries, link, shell, report), bind() {
      const root = documentRef.body;
      let inFlight = false;
      const status = documentRef.body.querySelector?.('.admin-management-status');
      documentRef.body.querySelectorAll?.('[data-admin-register]')?.forEach?.((button) => {
        const entry = entries.find((item) => item.key === button.dataset?.adminRegister && !item.error);
        if (!entry) return;
        button.addEventListener?.('click', async () => {
          const current = () => isCurrent() && documentRef.body === root && root.isConnected !== false && button.isConnected !== false && root.contains?.(button) !== false;
          if (!current() || inFlight || button.disabled || button.dataset?.adminRegister !== entry.key) return;
          // Lock the entire screen, including the asynchronous consent phase.
          // Neither mutable scan objects nor datasets may refresh the screen ETag.
          inFlight = true;
          // `submission` também alimenta a conferência do catch: um upgrade
          // gravado precisa ser confirmado pela versão-alvo dele.
          let submission = null;
          try {
            submission = structuredClone(entry);
            if (!await confirmInstallerAction({ documentRef, entry: submission, message: CONFIRMATIONS[submission.action] ?? CONFIRMATIONS.install, isCurrent: current })) return;
            if (!current() || button.dataset?.adminRegister !== submission.key) return;
            button.disabled = true;
            // The XML installer owns versioned candidates; legacy JSON manifests stay on the catalogue.
            if (submission.candidateId) {
              if (!discoveryService.installer) throw Object.assign(new Error('Instalador XML nao configurado.'), { name: 'ValidationError' });
              if (submission.action === 'upgrade') await discoveryService.installer.upgrade(submission.installedId, submission, { etag: submission.installedEtag });
              else if (submission.action === 'rollback') await discoveryService.installer.rollback(submission.installedId, { etag: submission.installedEtag });
              else await discoveryService.installer.install(submission);
            } else {
              const metadata = JSON.parse(submission.manifestJson || '{}');
              await adminService.extensions.create({
                title: submission.title, key: submission.key, type: submission.type, entryPointUrl: submission.entryPointUrl,
                discoveredFrom: submission.discoveredFrom, enabled: false,
                manifestJson: submission.manifestJson || '{}', folder: submission.type === 'Plugin' ? metadata.group || 'content' : ''
              });
            }
            if (current()) await router.navigate(link('/extensions/discover'));
          } catch (error) {
            if (!current() || !status) {
              reportInstallerError(error);
            } else if (error?.code === 'concurrency-conflict') {
              status.textContent = 'O registro ou a configuração foi alterado por outra pessoa. Recarregue antes de tentar novamente.';
            } else if (error?.name === 'ValidationError') {
              status.textContent = error.message;
            } else {
              // A gravacao (update/MERGE) pode ter sido persistida antes de o
              // passo seguinte falhar com um erro comum (ex.: revalidacao
              // pos-troca rejeitando a releitura das instancias). A tela nao
              // pode chamar de falha um registro que foi gravado: rele o
              // registro e confirme a versao-alvo antes de decidir.
              const completed = await confirmRecordedRevision(adminService, submission);
              if (completed) {
                if (current()) await router.navigate(link('/extensions/discover'));
                // A navegacao substitui o corpo; a conclusao precisa sobreviver
                // na tela recarregada, no novo elemento de status.
                const live = documentRef.body.querySelector?.('.admin-management-status');
                if (live) live.textContent = completed.message;
              } else {
                reportInstallerError(error);
                status.textContent = 'Não foi possível registrar a extensão.';
              }
            }
          } finally { inFlight = false; button.disabled = false; }
        });
      });
      documentRef.body.querySelectorAll?.('[data-admin-migrate]')?.forEach?.((button) => {
        const key = button.dataset?.adminMigrate;
        button.addEventListener?.('click', async () => {
          if (!isCurrent() || button.dataset?.adminMigrate !== key) return;
          button.disabled = true;
          if (isCurrent()) router.navigate(router.link('/installer/migrate', { key }));
        });
      });
    } };
  } catch {
    return fallback('<p role="alert">Não foi possível consultar a pasta de extensões ou o catálogo. Verifique o caminho e as permissões e tente novamente. Nenhum registro foi alterado.</p>');
  }
}
