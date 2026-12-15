import assert from 'node:assert/strict';
import { bindArticleHistoryPage, loadArticleHistoryPage, renderArticleHistoryPage } from '../src/administrator/components/com_minijoomla/article-history-page.js';

function fakeNode({ value = '', checked = false } = {}) {
  const listeners = new Map();
  return {
    value, checked, hidden: false, disabled: false, textContent: '', innerHTML: '',
    children: new Map(),
    querySelector(selector) { return this.children.get(selector) ?? null; },
    querySelectorAll() { return []; },
    addEventListener(type, handler) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(handler); },
    removeEventListener(type, handler) { listeners.get(type)?.delete(handler); },
    async fire(type, event = {}) { for (const handler of [...(listeners.get(type) ?? [])]) await handler({ preventDefault() {}, ...event }); },
    listenerCount() { return [...listeners.values()].reduce((sum, set) => sum + set.size, 0); }
  };
}

function dom() {
  const root = fakeNode();
  root.isConnected = true;
  const documentRef = { body: root };
  const status = fakeNode(), compare = fakeNode(), left = fakeNode({ value: '3' }), right = fakeNode({ value: '2' });
  const diff = fakeNode(), comparison = fakeNode(), prepare = fakeNode(), confirmation = fakeNode(), snapshot = fakeNode(), summary = fakeNode(), summaryEmpty = fakeNode(), confirmRestore = fakeNode(), cancel = fakeNode();
  compare.children.set('[name="leftVersion"]', left);
  compare.children.set('[name="rightVersion"]', right);
  const nodes = {
    '[data-history-status]': status,
    '[data-history-compare]': compare,
    '[data-history-diff]': diff,
    '[data-history-comparison]': comparison,
    '[data-history-prepare-restore]': prepare,
    '[data-history-confirmation]': confirmation,
    '[data-history-snapshot]': snapshot,
    '[data-history-patch-summary]': summary,
    '[data-history-patch-empty]': summaryEmpty,
    '[data-history-confirm-restore]': confirmRestore,
    '[data-history-cancel-restore]': cancel
  };
  root.querySelector = (selector) => nodes[selector] ?? null;
  root.querySelectorAll = () => [];
  return { root, documentRef, nodes, status, compare, left, right, diff, comparison, prepare, confirmation, snapshot, summary, summaryEmpty, confirmRestore, cancel };
}

const serviceCompare = {
  status: 'compared', leftVersionId: '3', rightVersionId: '2', current: { etag: '"snapshot-5"' },
  fields: [
    { field: 'title', state: 'different', left: 'Revisão 3', right: 'Revisão 2' },
    { field: 'introtext', state: 'absent', leftExists: true, left: '<script>alert(1)</script>', rightExists: false },
    { field: 'nullPair', state: 'equal', leftExists: true, left: null, rightExists: true, right: null },
    { field: 'nullValue', state: 'different', leftExists: true, left: null, rightExists: true, right: 'conteúdo' },
    { field: 'nullWithoutPresenceFlags', state: 'equal', left: null, right: null },
    { field: 'nullVsMissing', state: 'absent', left: null },
    { field: 'falseValue', state: 'different', leftExists: true, left: false, rightExists: true, right: true },
    { field: 'zeroValue', state: 'different', leftExists: true, left: 0, rightExists: true, right: 1 },
    { field: 'emptyValue', state: 'different', leftExists: true, left: '', rightExists: true, right: 'texto' },
    { field: 'metaDescription', state: 'equal', left: 'igual', right: 'igual' }
  ]
};

export async function runR03ArticleHistoryPageTests() {
  {
    const html = renderArticleHistoryPage({ articleId: '<img src=x onerror=alert(1)>', versions: [{ id: '2" onmouseover="x', label: '<svg onload=alert(1)>', author: '<img onerror=alert(1)>', created: '2026-02-03T14:05:09Z' }], link: (path) => path, shell: ({ bodyHtml }) => bodyHtml, location: { params: { q: 'a&b' } } });
    assert.match(html, /&lt;svg onload=alert\(1\)&gt;/);
    assert.match(html, /2&quot; onmouseover=&quot;x/);
    assert.match(html, /&lt;img onerror=alert\(1\)&gt;/);
    assert.ok(!html.includes('<svg onload'));
    assert.ok(!html.includes('<img src=x'));
    assert.match(html, /<dt>Versão<\/dt><dd>&lt;svg onload=alert\(1\)&gt;<\/dd>/);
    assert.match(html, /<dt>Situação<\/dt><dd><span data-history-current-state>Situação atual indisponível<\/span><\/dd>/);
    assert.match(html, /<time datetime="2026-02-03T14:05:09Z">03\/02\/2026 14:05:09 UTC<\/time>/);
    assert.match(html, /<dt>Autor<\/dt><dd>&lt;img onerror=alert\(1\)&gt;<\/dd>/);
    assert.match(html, /class="admin-discovery-list" data-history-list/);
    assert.match(html, /class="admin-history-page"/);
    const dateOnlyHtml = renderArticleHistoryPage({ articleId: 7, versions: [{ id: '4', label: '4.0', created: '2026-02-03' }], link: (path) => path, shell: ({ bodyHtml }) => bodyHtml });
    assert.match(dateOnlyHtml, /<time datetime="2026-02-03">03\/02\/2026<\/time>/);
    assert.match(html, /data-history-current-state>Situação atual indisponível<\/span>/);
    assert.doesNotMatch(html, /class="admin-badge"/);
  }
  {
    const html = renderArticleHistoryPage({
      articleId: 41,
      versions: [
        { id: '99', label: '99.0', isCurrentVersion: false },
        { id: '2', label: '2.0', isCurrentVersion: true },
        { id: '1', label: '1.0' }
      ],
      link: (path) => path, shell: ({ bodyHtml }) => bodyHtml
    });
    assert.match(html, /data-history-current-version[\s\S]*data-history-version="2"[\s\S]*<dt>Versão<\/dt><dd>2\.0<\/dd>[\s\S]*<span class="admin-badge" data-history-current-state>Versão atual<\/span>/);
    assert.match(html, /data-history-version="99"[\s\S]*<dt>Versão<\/dt><dd>99\.0<\/dd>[\s\S]*<span data-history-current-state>Versão histórica<\/span>/);
    assert.doesNotMatch(html, /data-history-version="99"[\s\S]*?<span class="admin-badge"/);
    assert.match(html, /data-history-version="1"[\s\S]*<dt>Versão<\/dt><dd>1\.0<\/dd>[\s\S]*<span data-history-current-state>Situação atual indisponível<\/span>/);
    assert.match(html, /value="99">99\.0 — Versão histórica/);
    assert.match(html, /value="2">2\.0 — Versão atual/);
    assert.match(html, /value="1">1\.0 — Situação atual indisponível/);
    assert.match(html, /class="admin-form-actions"><button type="button" class="admin-btn admin-btn-success" data-history-confirm-restore/);
    assert.match(html, /class="admin-btn admin-btn-ghost" data-history-cancel-restore/);
    assert.match(html, /class="admin-discovery-list admin-history-summary" data-history-patch-summary/);
    assert.match(html, /<select id="history-left" name="leftVersion">[\s\S]*value="2">2\.0 — Versão atual/);
    assert.match(html, /<select id="history-right" name="rightVersion">/);
    assert.equal((html.match(/value="2">2\.0 — Versão atual/g) ?? []).length, 2);
    assert.doesNotMatch(html, /data-history-version="99"><strong>Versão 99\.0<\/strong><span class="admin-badge"/);
    assert.match(html, /não presume essa classificação pelo identificador/);
    assert.equal((html.match(/data-history-version=/g) ?? []).length, 3);
  }
  {
    const html = renderArticleHistoryPage({
      articleId: 41,
      currentVersion: { id: '10', label: '10.0', isCurrentVersion: true },
      versions: [{ id: '11', label: '11.0', isCurrentVersion: false }, { id: '9', label: '9.0' }],
      link: (path) => path, shell: ({ bodyHtml }) => bodyHtml
    });
    assert.match(html, /data-history-current-version[\s\S]*data-history-version="10"/);
    assert.match(html, /data-history-version="11"[\s\S]*<dt>Versão<\/dt><dd>11\.0<\/dd>[\s\S]*<span data-history-current-state>Versão histórica<\/span>/);
    assert.match(html, /data-history-version="9"[\s\S]*<dt>Versão<\/dt><dd>9\.0<\/dd>[\s\S]*<span data-history-current-state>Situação atual indisponível<\/span>/);
    assert.ok(!html.includes('Versão 11.0 — Versão atual'));
    assert.match(html, /value="10">10\.0 — Versão atual/);
    assert.equal((html.match(/data-history-version=/g) ?? []).length, 3);
  }
  {
    const f = dom();
    let restoreCalls = 0;
    let observed;
    const service = {
      async compare(...args) { assert.deepEqual(args, [41, '3', '2']); return serviceCompare; },
      async restore(request) { restoreCalls++; observed = request; return { status: 'restored', previousEtag: '"snapshot-5"', etag: '"snapshot-6"' }; }
    };
    const dispose = bindArticleHistoryPage({ ...f, documentRef: f.documentRef, articleHistoryService: service, articleId: 41, confirm: () => true });
    await f.compare.fire('submit');
    assert.match(f.status.textContent, /Snapshot atual: "snapshot-5"/);
    assert.equal(f.status.textContent.includes('"snapshot-5"'), true);
    assert.ok(!f.status.textContent.includes('SharePoint'));
    assert.match(f.diff.innerHTML, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.ok(!f.diff.innerHTML.includes('<script>'));
    assert.match(f.diff.innerHTML, /<dt>nullPair<\/dt><dd>Igual<\/dd>[\s\S]*<dt>Versão selecionada<\/dt><dd>Valor nulo<\/dd>[\s\S]*<dt>Outra versão<\/dt><dd>Valor nulo<\/dd>/);
    assert.match(f.diff.innerHTML, /<dt>nullValue<\/dt><dd>Diferente<\/dd>[\s\S]*<dt>Versão selecionada<\/dt><dd>Valor nulo<\/dd>[\s\S]*<dt>Outra versão<\/dt><dd>conteúdo<\/dd>/);
    assert.match(f.diff.innerHTML, /<dt>nullWithoutPresenceFlags<\/dt><dd>Igual<\/dd>[\s\S]*<dt>Versão selecionada<\/dt><dd>Valor nulo<\/dd>[\s\S]*<dt>Outra versão<\/dt><dd>Valor nulo<\/dd>/);
    assert.match(f.diff.innerHTML, /<dt>nullVsMissing<\/dt><dd>Ausente<\/dd>[\s\S]*<dt>Versão selecionada<\/dt><dd>Valor nulo<\/dd>[\s\S]*<dt>Outra versão<\/dt><dd>Ausente<\/dd>/);
    assert.match(f.diff.innerHTML, /<dt>falseValue<\/dt><dd>Diferente<\/dd>[\s\S]*<dd>false<\/dd>/);
    assert.match(f.diff.innerHTML, /<dt>zeroValue<\/dt><dd>Diferente<\/dd>[\s\S]*<dd>0<\/dd>/);
    assert.match(f.diff.innerHTML, /<dt>emptyValue<\/dt><dd>Diferente<\/dd>[\s\S]*<dd>String vazia<\/dd>/);
    assert.match(f.diff.innerHTML, /<dt>Texto do artigo — introdução<\/dt><dd>Ausente<\/dd>/);
    await f.prepare.fire('click');
    assert.match(f.snapshot.textContent, /"snapshot-5"/);
    assert.equal(f.summary.hidden, false);
    assert.equal(f.summaryEmpty.hidden, true);
    assert.equal(f.confirmRestore.disabled, false);
    assert.match(f.summary.innerHTML, /Revisão 3/);
    assert.match(f.summary.innerHTML, /<dt>Campo<\/dt><dd>Texto do artigo — introdução<\/dd><\/div><div><dt>Valor<\/dt><dd>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/dd>/);
    assert.match(f.summary.innerHTML, /<dt>Campo<\/dt><dd>nullPair<\/dd><\/div><div><dt>Valor<\/dt><dd>Valor nulo<\/dd>/);
    assert.match(f.summary.innerHTML, /<dt>Campo<\/dt><dd>nullWithoutPresenceFlags<\/dd><\/div><div><dt>Valor<\/dt><dd>Valor nulo<\/dd>/);
    assert.match(f.summary.innerHTML, /<dt>Campo<\/dt><dd>nullVsMissing<\/dd><\/div><div><dt>Valor<\/dt><dd>Valor nulo<\/dd>/);
    assert.match(f.summary.innerHTML, /<dt>Campo<\/dt><dd>falseValue<\/dd><\/div><div><dt>Valor<\/dt><dd>false<\/dd>/);
    assert.match(f.summary.innerHTML, /<dt>Campo<\/dt><dd>zeroValue<\/dd><\/div><div><dt>Valor<\/dt><dd>0<\/dd>/);
    assert.match(f.summary.innerHTML, /<dt>Campo<\/dt><dd>emptyValue<\/dd><\/div><div><dt>Valor<\/dt><dd>String vazia<\/dd>/);
    await f.confirmRestore.fire('click');
    assert.equal(restoreCalls, 1);
    assert.equal(observed.expectedEtag, '"snapshot-5"');
    assert.equal(observed.versionId, '3');
    assert.equal(observed.confirm, true);
    assert.match(f.status.textContent, /novo ETag: "snapshot-6"/);
    dispose();
    assert.equal(f.compare.listenerCount(), 0);
  }
  {
    const f = dom();
    let restoreCalls = 0;
    const dispose = bindArticleHistoryPage({ ...f, documentRef: f.documentRef, articleHistoryService: { async compare() { return serviceCompare; }, async restore() { restoreCalls++; return { status: 'restored' }; } }, articleId: 41, confirm: () => false });
    await f.compare.fire('submit');
    await f.prepare.fire('click');
    await f.confirmRestore.fire('click');
    assert.equal(restoreCalls, 0);
    await f.cancel.fire('click');
    assert.equal(f.confirmation.hidden, true);
    assert.match(f.status.textContent, /cancelada/);
    dispose();
  }
  {
    const f = dom();
    let restoreCalls = 0;
    const emptyCompare = { status: 'compared', leftVersionId: '3', rightVersionId: '2', current: { etag: '"snapshot-empty"' }, fields: [] };
    const dispose = bindArticleHistoryPage({
      ...f, documentRef: f.documentRef, articleId: 41,
      articleHistoryService: { async compare() { return emptyCompare; }, async restore() { restoreCalls++; return { status: 'restored' }; } },
      confirm: () => true
    });
    await f.compare.fire('submit');
    await f.prepare.fire('click');
    assert.equal(f.summary.innerHTML, '');
    assert.equal(f.summary.hidden, true);
    assert.equal(f.summaryEmpty.hidden, false);
    assert.equal(f.confirmRestore.disabled, true);
    await f.confirmRestore.fire('click');
    assert.equal(restoreCalls, 0);
    assert.match(f.snapshot.textContent, /snapshot-empty/);
    dispose();
  }
  {
    const f = dom();
    const dispose = bindArticleHistoryPage({
      ...f, documentRef: f.documentRef, articleId: 41,
      articleHistoryService: { async compare() { return { ...serviceCompare, fields: [serviceCompare.fields[0]] }; }, async restore() { return { status: 'restored' }; } }
    });
    await f.compare.fire('submit');
    await f.prepare.fire('click');
    assert.equal(f.summary.hidden, false);
    assert.equal(f.summaryEmpty.hidden, true);
    assert.equal(f.confirmRestore.disabled, false);
    dispose();
  }
  {
    const f = dom();
    let finish;
    let restoreCalls = 0;
    const service = {
      async compare() { return serviceCompare; },
      restore() { restoreCalls++; return new Promise((resolve) => { finish = resolve; }); }
    };
    const dispose = bindArticleHistoryPage({ ...f, documentRef: f.documentRef, articleHistoryService: service, articleId: 41, confirm: () => true });
    await f.compare.fire('submit');
    await f.prepare.fire('click');
    const pending = f.confirmRestore.fire('click');
    await Promise.resolve();
    await f.confirmRestore.fire('click');
    assert.equal(restoreCalls, 1);
    finish({ status: 'uncertain', message: 'Readback inconclusivo.' });
    await pending;
    assert.match(f.status.textContent, /Não repita/);
    await f.confirmRestore.fire('click');
    assert.equal(restoreCalls, 1);
    dispose();
    assert.equal(f.confirmRestore.listenerCount(), 0);
  }
  {
    const f = dom();
    f.left.value = '10';
    f.right.value = '9';
    const service = {
      async compare(...args) {
        assert.deepEqual(args, [41, '10', '9']);
        return { status: 'compared', leftVersionId: '10', rightVersionId: '9', current: { etag: '"current-snapshot-10"' }, fields: [] };
      },
      async restore() { throw new Error('restore is outside this selector comparison check'); }
    };
    const dispose = bindArticleHistoryPage({ ...f, documentRef: f.documentRef, articleHistoryService: service, articleId: 41 });
    await f.compare.fire('submit');
    assert.match(f.status.textContent, /Snapshot atual: "current-snapshot-10"/);
    dispose();
  }
  {
    const f = dom();
    let restoreCalls = 0;
    const service = {
      async compare() { return serviceCompare; },
      async restore() { restoreCalls++; return { status: 'validation-failed', message: '<script>normalizer blocked</script>' }; }
    };
    const dispose = bindArticleHistoryPage({ ...f, documentRef: f.documentRef, articleHistoryService: service, articleId: 41, confirm: () => true });
    await f.compare.fire('submit');
    await f.prepare.fire('click');
    await f.confirmRestore.fire('click');
    assert.equal(restoreCalls, 1);
    assert.equal(f.status.textContent, '<script>normalizer blocked</script>');
    assert.equal(f.status.innerHTML, '');
    dispose();
  }
  {
    const routeCalls = [];
    const result = await loadArticleHistoryPage({
      articleHistoryService: { async versions(id) { assert.equal(id, 41); return { status: 'listed', currentVersion: { id: '10', label: '10.0', isCurrentVersion: true }, items: [{ id: '9', label: '9.0', isCurrentVersion: false }, { id: '8', label: '8.0' }] }; }, compare() {}, restore() {} },
      articleId: 41, location: { params: { q: 'termo', categoryId: '8', sort: 'title' } }, documentRef: dom().documentRef,
      router: { link(path, params) { routeCalls.push({ path, params }); return `${path}?${new URLSearchParams(params).toString()}`; } },
      shell: ({ bodyHtml, toolbarActionsHtml }) => `${toolbarActionsHtml}${bodyHtml}`
    });
    assert.match(result.html, /\/articles\?q=termo&amp;categoryId=8&amp;sort=title/);
    assert.match(result.html, /data-history-current-version[\s\S]*data-history-version="10"/);
    assert.match(result.html, /value="10">10\.0 — Versão atual/);
    assert.match(result.html, /data-history-version="9"[\s\S]*<dt>Versão<\/dt><dd>9\.0<\/dd>[\s\S]*<span data-history-current-state>Versão histórica<\/span>/);
    assert.match(result.html, /data-history-version="8"[\s\S]*<dt>Versão<\/dt><dd>8\.0<\/dd>[\s\S]*<span data-history-current-state>Situação atual indisponível<\/span>/);
    assert.ok(routeCalls.some(({ path, params }) => path === '/articles' && params.q === 'termo' && params.categoryId === '8' && params.sort === 'title'));
  }
  console.log('R03 article history page checks: 10 passed (XSS/null/missing/primitive comparison and summary values, localized dates/metadata, empty confirmation, validation report, current/history/unavailable labels, selector/snapshot, cancel, uncertain single-dispatch lock, route params, cleanup).');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) await runR03ArticleHistoryPageTests();
