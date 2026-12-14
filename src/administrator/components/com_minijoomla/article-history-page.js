/*
 * View pura e handlers da tela administrativa de histórico de versões de
 * artigos (R-03). Não conhece REST nem escreve HTML de artigo: toda operação
 * passa pelo serviço injetado e todo valor de versão é apresentado como texto.
 */
import { escapeHtml } from '../../../libraries/minijoomla/security/sanitize.js';
import { ARTICLE_FIELDS } from './field-schemas.js';

const esc = (value) => escapeHtml(String(value ?? ''));
const stateLabels = { equal: 'Igual', different: 'Diferente', absent: 'Ausente' };
const fieldLabels = new Map(ARTICLE_FIELDS.map(({ name, label }) => [name, label]));
fieldLabels.set('introtext', 'Texto do artigo — introdução');
fieldLabels.set('fulltext', 'Texto do artigo — continuação');
fieldLabels.set('attribsJson', 'Opções persistidas (JSON)');

function displayDate(version) {
  return version.created ?? version.date ?? version.createdAt ?? version.modified ?? '';
}

function displayDateMarkup(value) {
  const raw = String(value ?? '');
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?)?$/);
  if (!match) return esc(raw || 'Data não informada');
  const [, year, month, day, hour, minute, second, , zone] = match;
  const parsed = new Date(`${year}-${month}-${day}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== `${year}-${month}-${day}`
    || hour !== undefined && (Number(hour) > 23 || Number(minute) > 59 || Number(second ?? 0) > 59)) return esc(raw);
  const localizedDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' }).format(parsed);
  const localizedTime = hour === undefined ? '' : ` ${hour}:${minute}${second === undefined ? '' : `:${second}`}${zone ? ` ${zone === 'Z' ? 'UTC' : zone}` : ''}`;
  return `<time datetime="${esc(raw)}">${esc(`${localizedDate}${localizedTime}`)}</time>`;
}

function metadataRow(label, value) {
  return `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
}

function numericVersion(value) {
  const parts = String(value ?? '').match(/^\d+(?:\.\d+)*$/);
  return parts ? String(value).split('.').map(Number) : null;
}

function sortVersions(items) {
  return [...items].sort((left, right) => {
    const leftDate = Date.parse(displayDate(left));
    const rightDate = Date.parse(displayDate(right));
    if (Number.isFinite(leftDate) && Number.isFinite(rightDate) && leftDate !== rightDate) return rightDate - leftDate;
    const a = numericVersion(left.label ?? left.versionLabel ?? left.id);
    const b = numericVersion(right.label ?? right.versionLabel ?? right.id);
    if (a && b) {
      for (let index = 0; index < Math.max(a.length, b.length); index++) {
        const difference = (b[index] ?? 0) - (a[index] ?? 0);
        if (difference) return difference;
      }
    }
    return 0;
  });
}

function versionLabel(version) {
  return version.label ?? version.versionLabel ?? version.version ?? version.id;
}

function versionCurrentLabel(version) {
  if (version.isCurrentVersion === true) return 'Versão atual';
  if (version.isCurrentVersion === false) return 'Versão histórica';
  return 'Situação atual indisponível';
}

function versionStateMarkup(version) {
  const label = versionCurrentLabel(version);
  return `<span${version.isCurrentVersion === true ? ' class="admin-badge"' : ''} data-history-current-state>${label}</span>`;
}

function renderRows(items) {
  if (!items.length) return '<p class="admin-empty" role="status">Nenhuma versão histórica foi disponibilizada pelo serviço.</p>';
  return `<ul class="admin-discovery-list" data-history-list>${items.map((version) => `<li data-history-version="${esc(version.id)}"><dl>${metadataRow('Versão', esc(versionLabel(version)))}${metadataRow('Situação', versionStateMarkup(version))}${metadataRow('Data', displayDateMarkup(displayDate(version)))}${version.author ? metadataRow('Autor', esc(version.author)) : ''}</dl></li>`).join('')}</ul>`;
}

export function renderArticleHistoryPage({ articleId, versions = [], currentVersion, link, shell, location = {} } = {}) {
  const suppliedVersions = Array.isArray(versions) ? versions : [];
  const current = currentVersion?.isCurrentVersion === true
    ? currentVersion
    : suppliedVersions.find((version) => version.isCurrentVersion === true);
  const history = sortVersions(suppliedVersions.filter((version) => version.isCurrentVersion !== true));
  const selectable = sortVersions(current ? [...history, current] : history);
  const options = selectable.map((version) => `<option value="${esc(version.id)}">${esc(versionLabel(version))} — ${versionCurrentLabel(version)}${displayDate(version) ? ` — ${esc(displayDate(version))}` : ''}</option>`).join('');
  const backHref = link('/articles', location.params ?? {});
  const body = `<div class="admin-history-page"><p>Histórico de versões do artigo <strong>${esc(articleId)}</strong>. A classificação como versão atual só é exibida quando o serviço informa explicitamente <code>isCurrentVersion</code>; a tela não presume essa classificação pelo identificador da versão. Cada comparação também mostra o ETag do snapshot do artigo observado pelo serviço.</p>
    ${current ? `<section data-history-current-version aria-labelledby="history-current-title"><h2 id="history-current-title">Versão atual</h2>${renderRows([current])}</section>` : ''}
    <section aria-labelledby="history-list-title"><h2 id="history-list-title">Versões disponíveis</h2>${renderRows(history)}</section>
    ${selectable.length >= 2 ? `<form class="admin-form" data-history-compare>
      <div class="admin-field"><label for="history-left">Versão a comparar</label><select id="history-left" name="leftVersion">${options}</select></div>
      <div class="admin-field"><label for="history-right">Comparar com</label><select id="history-right" name="rightVersion">${options}</select></div>
      <button type="submit" class="admin-btn admin-btn-primary">Comparar versões</button>
    </form>` : '<p class="admin-help">São necessárias pelo menos duas versões para comparar.</p>'}
    <p role="status" aria-live="polite" aria-atomic="true" data-history-status></p>
    <section data-history-comparison hidden aria-labelledby="history-comparison-title"><h2 id="history-comparison-title">Comparação por campos</h2><dl data-history-diff></dl>
      <button type="button" class="admin-btn admin-btn-success" data-history-prepare-restore hidden>Preparar restauração desta versão</button>
    </section>
    <section data-history-confirmation hidden aria-labelledby="history-confirm-title"><h2 id="history-confirm-title">Confirmar restauração</h2>
      <p class="admin-help" data-history-snapshot></p><ul class="admin-discovery-list admin-history-summary" data-history-patch-summary></ul>
      <p class="admin-empty" role="status" data-history-patch-empty hidden>Nenhum campo disponível para preparar a restauração.</p>
      <p>A gravação cria uma nova versão e usa exatamente o ETag deste snapshot. Se o artigo mudou, a operação será recusada como conflito.</p>
      <div class="admin-form-actions"><button type="button" class="admin-btn admin-btn-success" data-history-confirm-restore>Confirmar restauração</button>
      <button type="button" class="admin-btn admin-btn-ghost" data-history-cancel-restore>Cancelar</button></div>
    </section>
    <p class="admin-help">O histórico é fornecido pelo serviço de versões configurado para esta composição. Esta tela não interpreta HTML de artigo.</p></div>`;
  return shell({ activeKey: 'articles', pageTitle: 'Versões do artigo', breadcrumbItems: [{ label: 'Painel de controle', href: link('/') }, { label: 'Artigos', href: backHref }, { label: 'Versões' }], toolbarActionsHtml: `<a class="admin-btn admin-btn-ghost" href="${esc(backHref)}" data-history-back>Voltar aos artigos</a>`, bodyHtml: body, link });
}

function fieldSide(field, side) {
  const existsKey = `${side}Exists`;
  if (Object.hasOwn(field, existsKey)) return { exists: field[existsKey] === true, value: field[side] };
  return { exists: Object.hasOwn(field, side), value: field[side] };
}

function summaryValue(value, exists = true) {
  if (!exists) return 'Ausente';
  if (value === null) return 'Valor nulo';
  if (typeof value === 'string') return value === '' ? 'String vazia' : value;
  if (value === undefined) return 'Valor indefinido';
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

function fieldMarkup(field) {
  const label = fieldLabels.get(field.field) ?? field.field;
  const state = stateLabels[field.state] ?? 'Indisponível';
  const leftSide = fieldSide(field, 'left');
  const rightSide = fieldSide(field, 'right');
  const left = summaryValue(leftSide.value, leftSide.exists);
  const right = summaryValue(rightSide.value, rightSide.exists);
  const large = Math.max(left.length, right.length) > 180 || /text|json|attribs/i.test(field.field);
  const values = `<div><dt>${esc(label)}</dt><dd>${esc(state)}</dd></div><div><dt>Versão selecionada</dt><dd>${esc(left)}</dd></div><div><dt>Outra versão</dt><dd>${esc(right)}</dd></div>`;
  return large ? `<details><summary>${esc(label)} — ${esc(state)}</summary><dl>${values}</dl></details>` : `<div class="admin-history-field"><dl>${values}</dl></div>`;
}

function summaryRow(field, side) {
  const label = fieldLabels.get(field.field) ?? field.field;
  const text = summaryValue(side.value, side.exists);
  const value = text.length > 180 ? `<details><summary>Exibir conteúdo</summary><pre>${esc(text)}</pre></details>` : esc(text);
  return `<li><dl>${metadataRow('Campo', esc(label))}${metadataRow('Valor', value)}</dl></li>`;
}

export function bindArticleHistoryPage({ documentRef, articleHistoryService, articleId, isCurrent = () => true, confirm = globalThis.confirm?.bind(globalThis) } = {}) {
  const root = documentRef?.body;
  if (!root) return () => {};
  const listeners = [];
  let disposed = false;
  let busy = false;
  let restoreConsumed = false;
  let uncertainLocked = false;
  let comparison = null;
  let selectedVersionId = null;
  let noRestorableFields = true;
  const node = (selector) => root.querySelector?.(selector);
  const status = node('[data-history-status]');
  const current = () => Boolean(root) && !disposed && (!isCurrent || isCurrent()) && documentRef?.body === root && root.isConnected !== false;
  const report = (message) => { if (current() && status) status.textContent = message; };
  const listen = (element, type, handler) => {
    if (!element?.addEventListener) return;
    element.addEventListener(type, handler);
    listeners.push(() => element.removeEventListener?.(type, handler));
  };
  const setBusy = (value) => {
    busy = value;
    if (!current()) return;
    root.querySelectorAll?.('[data-history-compare] button, [data-history-confirm-restore], [data-history-prepare-restore]')?.forEach?.((button) => { button.disabled = value || uncertainLocked || restoreConsumed || button === node('[data-history-confirm-restore]') && noRestorableFields; });
  };

  const compareForm = node('[data-history-compare]');
  listen(compareForm, 'submit', async (event) => {
    event?.preventDefault?.();
    if (busy || uncertainLocked || !current()) return;
    const left = compareForm.querySelector?.('[name="leftVersion"]')?.value;
    const right = compareForm.querySelector?.('[name="rightVersion"]')?.value;
    if (!left || !right || left === right) { report('Selecione duas versões diferentes para comparar.'); return; }
    setBusy(true);
    try {
      const result = await articleHistoryService.compare(articleId, left, right);
      if (!current()) return;
      if (result?.status !== 'compared') {
        report(result?.message ?? (result?.status === 'version-not-found' ? 'Versão não encontrada.' : 'Não foi possível comparar as versões.'));
        return;
      }
      comparison = result;
      selectedVersionId = String(left);
      const diff = node('[data-history-diff]');
      if (diff) diff.innerHTML = (Array.isArray(result.fields) ? result.fields : []).map(fieldMarkup).join('');
      const section = node('[data-history-comparison]');
      if (section) section.hidden = false;
      const prepare = node('[data-history-prepare-restore]');
      if (prepare) { prepare.hidden = false; prepare.textContent = `Preparar restauração da versão ${left}`; }
      const confirmation = node('[data-history-confirmation]');
      if (confirmation) confirmation.hidden = true;
      report(`Comparação carregada. Snapshot atual: ${result.current?.etag ?? 'ETag indisponível'}.`);
    } catch {
      if (current()) report('Não foi possível comparar as versões.');
    } finally { setBusy(false); }
  });

  const prepareButton = node('[data-history-prepare-restore]');
  listen(prepareButton, 'click', () => {
    if (busy || uncertainLocked || !comparison || !current()) return;
    const confirmation = node('[data-history-confirmation]');
    const summary = node('[data-history-patch-summary]');
    const empty = node('[data-history-patch-empty]');
    const snapshot = node('[data-history-snapshot]');
    if (!confirmation || !summary || !snapshot) return;
    const fields = Array.isArray(comparison.fields) ? comparison.fields : [];
    summary.innerHTML = fields.map((field) => {
      const side = fieldSide(field, selectedVersionId === String(comparison.leftVersionId) ? 'left' : 'right');
      return summaryRow(field, side);
    }).join('');
    noRestorableFields = fields.length === 0;
    summary.hidden = noRestorableFields;
    if (empty) empty.hidden = !noRestorableFields;
    const confirmButton = node('[data-history-confirm-restore]');
    if (confirmButton) confirmButton.disabled = noRestorableFields || busy || uncertainLocked || restoreConsumed;
    snapshot.textContent = `Artigo ${articleId}; versão ${selectedVersionId}; ETag do snapshot: ${comparison.current?.etag ?? '(não informado)'}.`;
    confirmation.hidden = false;
    report('Revise os campos e confirme explicitamente para solicitar a restauração.');
  });

  listen(node('[data-history-cancel-restore]'), 'click', () => {
    if (!current()) return;
    const confirmation = node('[data-history-confirmation]');
    if (confirmation) confirmation.hidden = true;
    report('Restauração cancelada. Nenhuma solicitação de gravação foi enviada.');
  });

  listen(node('[data-history-confirm-restore]'), 'click', async () => {
    if (busy || restoreConsumed || uncertainLocked || noRestorableFields || !comparison || !current()) return;
    if (typeof confirm === 'function' && !confirm('Restaurar os campos listados como uma nova versão do artigo?')) return;
    if (!current()) return;
    restoreConsumed = true;
    setBusy(true);
    try {
      const result = await articleHistoryService.restore({ id: articleId, versionId: selectedVersionId, confirm: true, expectedEtag: comparison.current?.etag });
      if (!current()) return;
      if (result?.status === 'restored') {
        const section = node('[data-history-confirmation]');
        if (section) section.hidden = true;
        report(`Versão restaurada em uma nova gravação. ETag anterior: ${result.previousEtag ?? comparison.current?.etag}; novo ETag: ${result.etag ?? 'não informado'}.`);
      } else if (result?.status === 'uncertain') {
        uncertainLocked = true;
        report(`${result.message ?? 'O resultado da gravação é indeterminado.'} Não repita a operação; confira o artigo diretamente antes de qualquer nova ação.`);
      } else if (result?.status === 'concurrency-conflict') {
        report('O artigo mudou desde o snapshot comparado. Volte a carregar o histórico e compare novamente; nenhuma repetição foi feita.');
      } else {
        report(result?.message ?? 'Não foi possível restaurar esta versão. A tentativa não será repetida nesta visita.');
      }
    } catch {
      if (current()) {
        uncertainLocked = true;
        report('Não foi possível confirmar o resultado da gravação. Não repita a operação; confira o artigo diretamente antes de qualquer nova ação.');
      }
    } finally { setBusy(false); }
  });

  return () => {
    disposed = true;
    listeners.splice(0).forEach((remove) => remove());
  };
}

export async function loadArticleHistoryPage({ articleHistoryService, articleId, location = {}, documentRef, router, shell, isCurrent = () => true } = {}) {
  const link = (path, params) => router.link(path, params);
  const fallback = (message, role = 'status') => ({ html: shell({ activeKey: 'articles', pageTitle: 'Versões do artigo', breadcrumbItems: [{ label: 'Painel de controle', href: link('/') }, { label: 'Artigos', href: link('/articles', location.params ?? {}) }, { label: 'Versões' }], bodyHtml: `<p role="${role}" class="admin-empty">${esc(message)}</p>`, link }) });
  if (!articleHistoryService?.versions || !articleHistoryService?.compare || !articleHistoryService?.restore) return fallback('Histórico de versões não configurado nesta composição.');
  let result;
  try { result = await articleHistoryService.versions(articleId); }
  catch { return fallback('Não foi possível carregar o histórico do artigo.', 'alert'); }
  if (!isCurrent()) return { html: '' };
  if (result?.status !== 'listed') return fallback(result?.message ?? (result?.status === 'version-not-found' ? 'Artigo ou histórico de versões não encontrado.' : 'Histórico de versões indisponível.'));
  const html = renderArticleHistoryPage({ articleId, versions: result.items, currentVersion: result.currentVersion, location, link, shell });
  return { html, bind() { return bindArticleHistoryPage({ documentRef, articleHistoryService, articleId, isCurrent }); } };
}
