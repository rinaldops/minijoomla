import assert from 'node:assert/strict';
import { createAdminApplication } from '../src/administrator/components/com_minijoomla/app.js';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { ARTICLE_HISTORY_EDITABLE_FIELDS, createArticleHistoryService } from '../src/libraries/minijoomla/application/article-history-service.js';
import { createMiniJoomlaAdminApp } from '../src/libraries/minijoomla/composition/createMiniJoomlaAdminApp.js';

function makeRoot() {
  const listeners = new Map();
  const node = () => ({ value: '', hidden: false, disabled: false, textContent: '', innerHTML: '', addEventListener(type, fn) { listeners.set(`${type}:${listeners.size}`, fn); }, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } });
  const form = node();
  const root = { innerHTML: '', isConnected: true, querySelector(selector) { return selector === '[data-admin-form]' ? form : selector === '.admin-form-status' ? node() : null; }, querySelectorAll() { return []; } };
  return { root, form, documentRef: { body: root } };
}

const article = { id: 41, title: 'Current', alias: 'current', introtext: 'now', fulltext: '', categoryId: null, state: 'Published', featured: false, etag: '"etag-original"' };
function repositories({ canonicalizeEmptyText = false } = {}) {
  const writes = [], hooks = [];
  let etag = article.etag;
  const data = { ...article };
  const articles = {
    async findMany() { return { items: [{ ...data }] }; },
    async findById() { return { ...data, etag }; },
    async update(id, patch, options) {
      writes.push({ id, patch: { ...patch }, options });
      Object.assign(data, patch);
      if (canonicalizeEmptyText) {
        for (const key of ['introtext', 'fulltext', 'author', 'authorAlias', 'language', 'note', 'versionNote', 'metaDescription', 'metaKeywords', 'attribsJson', 'tags']) {
          if (data[key] === '') data[key] = null;
        }
      }
      etag = '"etag-next"';
      return { ...data, etag };
    },
    async create() { throw new Error('unexpected create'); }, async delete() {}
  };
  return { repo: { articles, categories: { findMany: async () => ({ items: [] }), findById: async () => null } }, writes, hooks };
}

function completeVersion(articleValues = article) {
  return Object.fromEntries(ARTICLE_HISTORY_EDITABLE_FIELDS.map(({ key, internalName }) => [internalName, articleValues[key] === undefined ? (key === 'featured' ? false : key === 'state' ? 'Published' : '') : articleValues[key]]));
}

async function adversarialRestore({ field, internalName, historicalValue, normalizedValue }) {
  const writes = [];
  let etag = article.etag;
  const current = { title: article.title, alias: article.alias, [field]: 'current-value' };
  const articles = {
    async get() { const result = { ...current }; Object.defineProperty(result, 'etag', { value: etag }); return result; },
    async update(_id, patch, options) { writes.push({ patch: { ...patch }, options }); Object.assign(current, patch); etag = '"etag-next"'; return null; }
  };
  const service = createArticleHistoryService({
    articles,
    versions: { async list() { return { items: [] }; }, async fields() { return { Title: 'Historical title', Alias: 'historical-alias', [internalName]: historicalValue }; } },
    normalizeArticleInput(input) { return { ...input, [field]: normalizedValue }; },
    fieldMappings: { title: 'Title', alias: 'Alias', [field]: internalName }
  });
  const result = await service.restore({ id: article.id, versionId: '1', confirm: true, expectedEtag: article.etag });
  return { result, writes };
}

export async function runR03AdminIntegrationTests() {
  {
    const fixture = repositories();
    const versions = { provisional: true, list: async () => ({ items: [{ id: '2', label: '2.0' }, { id: '1', label: '1.0' }] }), fields: async () => completeVersion() };
    let before = 0, after = 0;
    const admin = createAdminService(fixture.repo, { articleVersionsPort: versions, pluginManager: { async beforeSave(input) { before++; return input; }, async afterSave() { after++; } } });
    const listed = await admin.articles.versions(41);
    assert.equal(listed.status, 'listed', JSON.stringify(listed));
    const compared = await admin.articles.compare(41, '2', '1');
    assert.equal(compared.status, 'compared');
    const restored = await admin.articles.restore({ id: 41, versionId: '1', confirm: true, expectedEtag: compared.current.etag });
    assert.equal(restored.status, 'restored', JSON.stringify(restored));
    assert.deepEqual(fixture.writes[0].options, { etag: '"etag-original"' });
    assert.equal(before, 1);
    assert.equal(after, 1);
    assert.ok(!Object.hasOwn(fixture.writes[0].patch, 'id'));
    assert.ok(!Object.hasOwn(fixture.writes[0].patch, 'etag'));
  }
  {
    const fixture = repositories({ canonicalizeEmptyText: true });
    const versions = { list: async () => ({ items: [] }), fields: async () => ({ Title: 'Null snapshot title', Alias: 'null-snapshot', Introtext: null, Fulltext: 'restored text' }) };
    const admin = createAdminService(fixture.repo, { articleVersionsPort: versions });
    const result = await admin.articles.restore({ id: 41, versionId: '2.0', confirm: true, expectedEtag: article.etag });
    assert.equal(result.status, 'restored', JSON.stringify({ status: result.status, message: result.message }));
    assert.equal(fixture.writes.length, 1);
    assert.deepEqual(fixture.writes[0].options, { etag: article.etag });
    assert.equal(fixture.writes[0].patch.introtext, ''); // optional text null normalizes to empty form value
    assert.equal(fixture.writes[0].patch.fulltext, 'restored text');
    assert.equal(result.acknowledgment, 'received');
    assert.equal(result.etag, '"etag-next"');
    assert.equal(result.verification, 'readback-match-not-causal-proof'); // readback canonicalized empty string back to null
  }
  {
    const fixture = repositories();
    const versions = { list: async () => ({ items: [] }), fields: async () => ({ Title: 'Null snapshot title', Alias: 'null-snapshot', CategoryId: null, PublishUp: null, Fulltext: 'restored text' }) };
    const admin = createAdminService(fixture.repo, { articleVersionsPort: versions });
    const result = await admin.articles.restore({ id: 41, versionId: '2.0', confirm: true, expectedEtag: article.etag });
    assert.equal(result.status, 'restored', JSON.stringify(result)); // normalizer preserves explicit nullable category/date semantics
    assert.equal(fixture.writes[0].patch.categoryId, null);
    assert.equal(fixture.writes[0].patch.publishUp, null);
    assert.equal(fixture.writes[0].patch.fulltext, 'restored text');
  }
  {
    const fixture = repositories();
    const versions = { list: async () => ({ items: [] }), fields: async () => ({ Title: 'Null snapshot title', Alias: 'null-snapshot', Featured: null, AttribsJson: null }) };
    const admin = createAdminService(fixture.repo, { articleVersionsPort: versions });
    const result = await admin.articles.restore({ id: 41, versionId: '2.0', confirm: true, expectedEtag: article.etag });
    assert.equal(result.status, 'validation-failed');
    assert.match(result.message, /featured/);
    assert.equal(fixture.writes.length, 0); // null boolean -> false remains a hard rejection
  }
  {
    const scenarios = [
      { field: 'featured', internalName: 'Featured', historicalValue: null, normalizedValue: false },
      { field: 'attribsJson', internalName: 'AttribsJson', historicalValue: null, normalizedValue: '{"enabled":true}' },
      { field: 'language', internalName: 'Language', historicalValue: null, normalizedValue: 'pt-BR' },
      { field: 'publishUp', internalName: 'PublishUp', historicalValue: null, normalizedValue: '2026-12-13T19:00:00Z' }
    ];
    for (const scenario of scenarios) {
      const rejected = await adversarialRestore(scenario);
      assert.equal(rejected.result.status, 'validation-failed', scenario.field);
      assert.equal(rejected.writes.length, 0, scenario.field);
    }
  }
  {
    const calls = [];
    const transportFactory = ({ webUrl }) => ({ webUrl, async request(path, options) { calls.push({ path, options }); return { status: 200, data: { value: [] } }; } });
    const options = { webUrl: '/sites/demo', lists: { categories: { listPath: 'lists/categories' } }, transportFactory };
    const byId = createMiniJoomlaAdminApp({ ...options, lists: { ...options.lists, articles: { listId: '12345678-1234-4234-8234-123456789abc' } } });
    const composedList = await byId.articleVersionsPort.list(1);
    assert.equal(composedList.items.length, 0);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].options.method === 'GET' && /items\(1\)\/versions/.test(calls[0].path));
    assert.equal(byId.articleVersionsPort.provisional, true);

    calls.length = 0;
    const byPath = createMiniJoomlaAdminApp({ ...options, lists: { ...options.lists, articles: { listPath: "lists/getbytitle('MiniJoomlaArticles')" } } });
    assert.ok(byPath.articleVersionsPort);
    await byPath.articleVersionsPort.list(2);
    assert.equal(calls.length, 1); // Direct REST endpoint only; no list metadata lookup.
    assert.match(calls[0].path, /_api\/web\/lists\/getbytitle\('MiniJoomlaArticles'\)\/items\(2\)\/versions/);
    assert.equal(calls[0].options.method, 'GET');

    const rejectedPath = createMiniJoomlaAdminApp({ ...options, lists: { ...options.lists, articles: { listPath: 'lists/%2e%2e/other' } } });
    assert.equal(rejectedPath.articleVersionsPort, null); // Unsafe route disables history instead of deriving a URL.
    assert.equal(typeof rejectedPath.admin.articles.versions, 'undefined');
    assert.equal(calls.length, 1); // Invalid path did not even instantiate a transport.
    assert.throws(() => createMiniJoomlaAdminApp({ ...options, lists: options.lists }), /lists\.articles/); // Missing source fails closed.
    assert.throws(() => createMiniJoomlaAdminApp({ ...options, lists: { ...options.lists, articles: {} } }), /exatamente um de listId ou listPath/);
    assert.throws(() => createMiniJoomlaAdminApp({ ...options, lists: { ...options.lists, articles: { listId: 'not-a-guid' } } }), /GUID válido/);
  }
  {
    const f = makeRoot();
    const service = { articles: { async get(id) { return { ...article, id }; }, list: async () => [article], async versions() { return { status: 'listed', items: [{ id: '2', label: '2.0' }, { id: '1', label: '1.0' }] }; }, async compare() { return { status: 'compared', leftVersionId: '2', rightVersionId: '1', current: { etag: article.etag }, fields: [] }; }, async restore() { return { status: 'concurrency-conflict' }; } }, categories: { list: async () => [], get: async () => null }, overview: async () => ({}) };
    const app = createAdminApplication({ adminService: service, documentRef: f.documentRef, autoStart: false });
    await app.router.navigate('#/articles/41');
    assert.match(f.root.innerHTML, /data-admin-article-versions/);
    assert.match(f.root.innerHTML, /articles\/41\/versoes/);
    await app.router.navigate('#/articles/new');
    assert.doesNotMatch(f.root.innerHTML, /data-admin-article-versions/);
    await app.router.navigate('#/articles/41/versoes?q=preservar&sort=title');
    assert.match(f.root.innerHTML, /Histórico de versões do artigo/);
    assert.match(f.root.innerHTML, /articles\?q=preservar&amp;sort=title/);
    await app.router.navigate('#/articles/41');
    app.stop();
  }
  {
    const fixture = repositories();
    const badVersions = { list: async () => ({ items: [{ id: '1' }] }), fields: async () => completeVersion() };
    const admin = createAdminService(fixture.repo, { articleVersionsPort: badVersions });
    const compared = await admin.articles.compare(41, '1', '1');
    assert.equal(compared.status, 'compared');
    const conflictRepo = fixture.repo.articles;
    conflictRepo.update = async (_id, _patch, options) => { fixture.writes.push({ options }); throw Object.assign(new Error('stale'), { status: 412 }); };
    const conflict = await admin.articles.restore({ id: 41, versionId: '1', confirm: true, expectedEtag: article.etag });
    assert.equal(conflict.status, 'concurrency-conflict');
    assert.equal(fixture.writes.length, 1);
  }
  console.log('R03 admin integration checks: 4 passed (composition GET port, admin restore normalizer/hooks/ETag, route/button/return params, conflict).');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) await runR03AdminIntegrationTests();
