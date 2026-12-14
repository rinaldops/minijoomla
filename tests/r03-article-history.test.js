import assert from 'node:assert/strict';
import { createArticleHistoryService, ARTICLE_HISTORY_EDITABLE_FIELDS } from '../src/libraries/minijoomla/application/article-history-service.js';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import sanitizedVersions from './fixtures/r03/r03-versions-fixture.sanitized.json' with { type: 'json' };
import typedFixture from './fixtures/r03/r03-typed-fixture.sanitized.json' with { type: 'json' };

const ARTICLE_ID = 41;
const TAG = n => `"article-${n}"`;
const ARTICLE = Object.fromEntries(ARTICLE_HISTORY_EDITABLE_FIELDS.map(({ key }) => [key, key === 'state' ? 'Published' : key === 'featured' ? false : key === 'categoryId' ? 3 : key === 'tags' ? '' : key === 'attribsJson' ? '{}' : 'value']));

function fixture({ pages, historyFields = {}, readback, updateError, updateAck = null, normalizeArticleInputOverride } = {}) {
  const state = { etag: TAG(1), writes: [], reads: 0, listCalls: 0, fieldCalls: [], data: { ...ARTICLE }, pages: pages ?? [{ items: [{ id: '2.0', label: '<script>alert(1)</script>', author: '<img onerror=x>' }] }] };
  const articles = {
    async get(id) { assert.equal(Number(id), ARTICLE_ID); state.reads++; const result = { ...state.data }; Object.defineProperty(result, 'etag', { value: state.etag, enumerable: false }); return result; },
    async update(id, patch, options) {
      state.writes.push({ id, patch: { ...patch }, options });
      if (updateError) throw updateError;
      state.data = { ...state.data, ...patch };
      state.etag = TAG(2);
      if (readback) return updateAck;
      return updateAck;
    }
  };
  const versions = {
    provisional: true,
    async list() { state.listCalls++; if (state.pagesError) throw state.pagesError; return state.pages.shift(); },
    async fields(id, versionId) { state.fieldCalls.push([id, versionId]); if (state.fieldsError) throw state.fieldsError; return historyFields[versionId] ?? Object.fromEntries(ARTICLE_HISTORY_EDITABLE_FIELDS.map(({ key, internalName }) => [internalName, ARTICLE[key]])); }
  };
  const normalizeArticleInput = normalizeArticleInputOverride ?? ((input, { partial }) => {
    const result = {};
    if (!partial || input.title !== undefined) {
      if (typeof input.title !== 'string' || !input.title.trim()) throw new Error('title inválido');
      result.title = input.title.trim();
    }
    if (!partial || input.alias !== undefined) {
      if (typeof input.alias !== 'string' || !input.alias.trim()) throw new Error('alias inválido');
      result.alias = input.alias.trim();
    }
    for (const { key } of ARTICLE_HISTORY_EDITABLE_FIELDS) if (!['title', 'alias'].includes(key) && input[key] !== undefined) result[key] = input[key];
    return result;
  });
  const service = createArticleHistoryService({ articles, versions, normalizeArticleInput });
  return { service, state, articles, versions };
}

function fixtureFromTypedValues({ omitFeatured = false } = {}) {
  const typedValues = Object.fromEntries(typedFixture.fields.map(({ internalName, value }) => [internalName, value]));
  const wire = Object.fromEntries(ARTICLE_HISTORY_EDITABLE_FIELDS.map(({ key }) => [key, ARTICLE[key]]));
  Object.assign(wire, { title: 'R03 phase0 synthetic version probe', featured: typedValues.Fase0Bool, categoryId: typedValues.Fase0Number, publishUp: typedValues.Fase0Date, attribsJson: typedValues.Fase0Json });
  if (omitFeatured) delete wire.featured;
  const current = { ...ARTICLE, title: 'before', alias: 'before', featured: false, categoryId: 2, publishUp: '2020-01-01T00:00:00Z', attribsJson: '{}' };
  let etag = TAG(1);
  const writes = [];
  const articles = {
    async get() { const result = { ...current }; Object.defineProperty(result, 'etag', { value: etag }); return result; },
    async update(_id, patch, options) { writes.push({ patch: { ...patch }, options }); Object.assign(current, patch); etag = TAG(2); return null; }
  };
  const versions = { async list() { return { items: [] }; }, async fields() { return wire; } };
  const normalizeArticleInput = (input) => Object.fromEntries(Object.entries(input));
  return { service: createArticleHistoryService({ articles, versions, normalizeArticleInput, fieldMappings: { title: 'Title', featured: 'Featured', categoryId: 'CategoryId', publishUp: 'PublishUp', attribsJson: 'AttribsJson', alias: 'Alias' } }), writes };
}

function realNormalizerFixture({ versionOverrides = {}, currentOverrides = {}, updateError, readbackFailure, omitReadbackKeyAfterWrite } = {}) {
  const state = {
    etag: TAG(1),
    writes: [],
    reads: 0,
    readsAfterWrite: 0,
    writeAttempted: false,
    current: Object.fromEntries(ARTICLE_HISTORY_EDITABLE_FIELDS.map(({ key }) => [key,
      key === 'title' ? 'Current title' : key === 'alias' ? 'current-alias' : key === 'state' ? 'Published'
        : key === 'featured' ? false : key === 'categoryId' ? 3 : key === 'tags' ? null : null]))
  };
  Object.assign(state.current, { id: ARTICLE_ID }, currentOverrides);
  const versionFields = Object.fromEntries(ARTICLE_HISTORY_EDITABLE_FIELDS.map(({ key, internalName }) => [internalName,
    key === 'title' ? 'Historical title' : key === 'alias' ? 'historical-alias' : key === 'state' ? 'Published'
      : key === 'featured' ? false : key === 'categoryId' ? 3
        : key === 'introtext' ? '<p>Historical intro</p>' : key === 'fulltext' ? '<p>Historical body</p>' : null]));
  Object.assign(versionFields, versionOverrides);
  const repository = {
    async findMany() { return { items: [] }; },
    async findById(id) {
      assert.equal(Number(id), ARTICLE_ID);
      state.reads++;
      if (state.writeAttempted) state.readsAfterWrite++;
      if (readbackFailure && state.writeAttempted) throw new Error('sanitized readback failure');
      const result = { ...state.current, id: ARTICLE_ID, etag: state.etag };
      if (omitReadbackKeyAfterWrite && state.writeAttempted) delete result[omitReadbackKeyAfterWrite];
      return result;
    },
    async update(id, patch, options) {
      state.writeAttempted = true;
      state.writes.push({ id, patch: { ...patch }, options });
      if (updateError) throw updateError;
      Object.assign(state.current, patch);
      // Emulate SharePoint Text/MultilineText empty-value canonicalization in readback.
      for (const key of ['author', 'authorAlias', 'language', 'note', 'versionNote', 'metaDescription', 'metaKeywords', 'introtext', 'fulltext', 'attribsJson', 'tags']) {
        if (state.current[key] === '') state.current[key] = null;
      }
      state.etag = TAG(2);
      return null;
    },
    async create() { throw new Error('unexpected create'); },
    async delete() { throw new Error('unexpected delete'); }
  };
  const articleVersionsPort = {
    async list() { return { items: [] }; },
    async fields() { return versionFields; }
  };
  const admin = createAdminService({ articles: repository }, { articleVersionsPort });
  return { service: admin.articles, state };
}

export async function runR03ArticleHistoryTests() {
  {
    const f = fixture();
    const result = await f.service.versions(ARTICLE_ID);
    assert.equal(result.status, 'listed');
    assert.equal(result.items[0].label, '<script>alert(1)</script>');
    assert.equal(result.items[0].author, '<img onerror=x>');
    assert.equal(f.state.writes.length, 0);
    assert.equal(f.state.reads, 1);
  }
  {
    const f = fixture({ pages: [{ items: [], nextLink: 'token' }, { items: [{ id: 1 }] }] });
    const listed = await f.service.versions(ARTICLE_ID);
    assert.equal(listed.status, 'listed');
    assert.equal(listed.items.length, 1);
    assert.equal(f.state.listCalls, 2);
  }
  {
    const f = fixture({ pages: [{ items: [], nextLink: 'same' }, { items: [], nextLink: 'same' }] });
    assert.equal((await f.service.versions(ARTICLE_ID)).status, 'unavailable');
  }
  {
    const f = fixture({ pages: [{ items: sanitizedVersions.versions.map(row => ({ id: String(row.VersionId), label: row.VersionLabel, isCurrentVersion: row.IsCurrentVersion, created: row.Created, modified: row.Modified })) }] });
    const listed = await f.service.versions(ARTICLE_ID);
    assert.equal(listed.currentVersion.id, '2048');
    assert.deepEqual(listed.items.map(item => item.id), ['1536', '1024', '512']);
    const unknown = fixture({ pages: [{ items: [{ id: 2048, label: '4.0' }, { id: 512, label: '1.0' }] }] });
    const withoutSignal = await unknown.service.versions(ARTICLE_ID);
    assert.equal(withoutSignal.currentVersion, null);
    assert.deepEqual(withoutSignal.items.map(item => item.id), ['2048', '512']); // never infer from max id
  }
  {
    const f = fixture();
    f.state.pagesError = Object.assign(new Error('missing item'), { status: 404 });
    assert.equal((await f.service.versions(ARTICLE_ID)).status, 'version-not-found');
    assert.equal(f.state.writes.length, 0);
  }
  {
    const f = fixture();
    const root = Object.assign(new Error('outer'), { cause: Object.assign(new Error('wrapped'), { cause: Object.assign(new Error('deep missing'), { status: 404 }) }) });
    f.state.pagesError = root;
    assert.equal((await f.service.versions(ARTICLE_ID)).status, 'version-not-found');
    const cycle = Object.assign(new Error('cycle'), { status: undefined });
    cycle.cause = cycle;
    f.state.pagesError = cycle;
    assert.equal((await f.service.versions(ARTICLE_ID)).status, 'unavailable');
  }
  {
    const f = fixture({ historyFields: { '2.0': { Title: 'Earlier', Alias: 'old', Introtext: null }, '1.0': { Title: 'Now', Alias: 'now', Introtext: 'Text now' } } });
    const compared = await f.service.compare(ARTICLE_ID, '2.0', '1.0');
    assert.equal(compared.status, 'compared');
    assert.equal(compared.fields.find(field => field.field === 'title').state, 'different');
    assert.equal(compared.fields.find(field => field.field === 'introtext').state, 'different');
    assert.equal(compared.fields.find(field => field.field === 'introtext').left, null);
    assert.equal(compared.fields.find(field => field.field === 'introtext').right, 'Text now');
    assert.equal(compared.fields.find(field => field.field === 'fulltext').state, 'absent');
    assert.equal(compared.fields.find(field => field.field === 'introtext').leftExists, true);
    assert.equal(compared.fields.find(field => field.field === 'introtext').rightExists, true);
    assert.equal(compared.fields.find(field => field.field === 'fulltext').leftExists, false);
    assert.equal(compared.fields.find(field => field.field === 'fulltext').rightExists, false);
  }
  {
    const f = fixture({ historyFields: { '2.0': { Title: 'same', Alias: 'same', Introtext: null }, '1.0': { Title: 'same', Alias: 'same', Introtext: null } } });
    const compared = await f.service.compare(ARTICLE_ID, '2.0', '1.0');
    const introtext = compared.fields.find(field => field.field === 'introtext');
    assert.equal(introtext.state, 'equal');
    assert.equal(introtext.leftExists, true);
    assert.equal(introtext.rightExists, true);
    assert.equal(introtext.left, null);
    assert.equal(introtext.right, null);
  }
  {
    const f = fixtureFromTypedValues();
    const restored = await f.service.restore({ id: ARTICLE_ID, versionId: 1024, confirm: true, expectedEtag: TAG(1) });
    assert.equal(restored.status, 'restored', JSON.stringify(restored));
    assert.equal(f.writes[0].patch.title, 'R03 phase0 synthetic version probe');
    assert.equal(f.writes[0].patch.featured, true);
    assert.equal(f.writes[0].patch.categoryId, 7);
    assert.equal(f.writes[0].patch.publishUp, '2026-12-13T19:00:00Z');
    assert.equal(f.writes[0].patch.attribsJson, '{"sample":"synthetic","count":1}');
    assert.equal(restored.acknowledgment, 'bodyless');
  }
  {
    const f = fixtureFromTypedValues({ omitFeatured: true });
    const restored = await f.service.restore({ id: ARTICLE_ID, versionId: 1024, confirm: true, expectedEtag: TAG(1) });
    assert.equal(restored.status, 'restored');
    assert.ok(!Object.hasOwn(f.writes[0].patch, 'featured')); // missing history field stays omitted; normalizer default removed
  }
  {
    const f = fixture();
    const restored = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) });
    assert.equal(restored.status, 'restored', JSON.stringify(restored));
    assert.equal(f.state.writes.length, 1);
    assert.deepEqual(f.state.writes[0].options, { etag: TAG(1) });
    assert.equal(f.state.writes[0].patch.title, 'value');
    for (const key of ['id', 'etag', 'created', 'modified']) assert.ok(!Object.hasOwn(f.state.writes[0].patch, key));
    assert.equal(restored.etag, TAG(2));
    assert.equal(restored.verification, 'readback-match-not-causal-proof');
  }
  {
    const f = fixture({ historyFields: { '2.0': { Title: 'old', Alias: 'old', Introtext: null } } });
    const result = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'restored', JSON.stringify(result));
    assert.deepEqual(Object.keys(f.state.writes[0].patch).sort(), ['alias', 'introtext', 'title']);
    assert.equal(f.state.writes[0].patch.introtext, null);
    assert.ok(!Object.hasOwn(f.state.writes[0].patch, 'fulltext')); // absent wire field stays absent from patch
  }
  {
    const f = fixture({
      historyFields: { '2.0': { Title: 'old', Alias: 'old', Featured: null, AttribsJson: null } },
      normalizeArticleInputOverride(input, { partial }) {
        const output = Object.fromEntries(Object.entries(input));
        if (partial && input.featured === null) output.featured = false;
        if (partial && input.attribsJson === null) output.attribsJson = '';
        return output;
      }
    });
    const result = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'validation-failed');
    assert.match(result.message, /featured/);
    assert.equal(f.state.writes.length, 0);
  }
  {
    const f = fixture({
      historyFields: { '2.0': { Title: 'old', Alias: 'old', Tags: null } },
      normalizeArticleInputOverride(input) { return { ...input, tags: [] }; }
    });
    const result = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'restored', 'null tags and an empty form selection represent no tags');
    assert.deepEqual(f.state.writes[0].patch.tags, []);
  }
  {
    const f = realNormalizerFixture();
    const restored = await f.service.restore({ id: ARTICLE_ID, versionId: '512', confirm: true, expectedEtag: TAG(1) });
    assert.equal(restored.status, 'restored', JSON.stringify({ status: restored.status, message: restored.message }));
    assert.equal(f.state.writes.length, 1);
    assert.deepEqual(f.state.writes[0].options, { etag: TAG(1) });
    assert.deepEqual(Object.keys(f.state.writes[0].patch).sort(), ARTICLE_HISTORY_EDITABLE_FIELDS.map(({ key }) => key).sort());
    for (const key of ['author', 'authorAlias', 'language', 'note', 'versionNote', 'metaDescription', 'metaKeywords', 'attribsJson', 'tags']) {
      assert.equal(f.state.writes[0].patch[key], '');
    }
    assert.equal(restored.acknowledgment, 'bodyless');
    assert.equal(restored.verification, 'readback-match-not-causal-proof');
    assert.notEqual(restored.etag, TAG(1));
  }
  {
    const fields = { Title: 'Historical title', Alias: 'historical-alias', Introtext: null, Fulltext: null };
    for (const { key, internalName } of ARTICLE_HISTORY_EDITABLE_FIELDS) {
      if (!['title', 'alias', 'introtext', 'fulltext'].includes(key)) continue;
      if (key === 'title' || key === 'alias') continue;
      fields[internalName] = null;
    }
    const current = { ...ARTICLE, title: 'Current title', alias: 'current-alias', introtext: '', fulltext: '' };
    let etag = TAG(1);
    const writes = [];
    const articles = {
      async get() { const record = { ...current }; Object.defineProperty(record, 'etag', { value: etag }); return record; },
      async update(_id, patch, options) { writes.push({ patch: { ...patch }, options }); Object.assign(current, patch); etag = TAG(2); return { ...current }; }
    };
    const versions = { async list() { return { items: [] }; }, async fields() { return fields; } };
    const result = await createArticleHistoryService({ articles, versions, normalizeArticleInput: (input) => ({ ...input }) })
      .restore({ id: ARTICLE_ID, versionId: '512', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'restored');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].patch.introtext, null);
    assert.equal(writes[0].patch.fulltext, null);
  }
  {
    const f = realNormalizerFixture({ versionOverrides: { Featured: null } });
    const result = await f.service.restore({ id: ARTICLE_ID, versionId: '512', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'validation-failed'); // production Boolean(null) -> false is not history-preserving
    assert.equal(f.state.writes.length, 0);
  }
  {
    const f = realNormalizerFixture({ versionOverrides: { Language: null } });
    const result = await f.service.restore({ id: ARTICLE_ID, versionId: '512', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'restored'); // production optionalText null -> '' preserves no language override
    assert.equal(f.state.writes.length, 1);
    assert.equal(f.state.writes[0].patch.language, '');
  }
  {
    const scenarios = [
      { name: 'featured null to false', fields: { Featured: null }, key: 'featured', changed: false },
      { name: 'language null to fallback', fields: { Language: null }, key: 'language', changed: 'pt-BR' },
      { name: 'tags null to non-empty', fields: { Tags: null }, key: 'tags', changed: ['historic-tag'] },
      { name: 'json null to non-empty', fields: { AttribsJson: null }, key: 'attribsJson', changed: '{"enabled":true}' },
      { name: 'date null to concrete', fields: { PublishUp: null }, key: 'publishUp', changed: '2026-12-13T19:00:00Z' }
    ];
    for (const scenario of scenarios) {
      const f = fixture({
        historyFields: { '2.0': { Title: 'old', Alias: 'old', ...scenario.fields } },
        normalizeArticleInputOverride(input) { return { ...input, [scenario.key]: scenario.changed }; }
      });
      const result = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) });
      assert.equal(result.status, 'validation-failed', scenario.name);
      assert.equal(f.state.writes.length, 0, scenario.name);
    }
  }
  {
    const jsonScenarios = [
      { input: '{ "enabled" : true, "count": 1 }', normalized: '{"count":1,"enabled":true}', shouldRestore: true },
      { input: '{}', normalized: '', shouldRestore: true },
      { input: '', normalized: '{}', shouldRestore: true },
      { input: null, normalized: '{}', shouldRestore: true },
      { input: '{"enabled":true}', normalized: '{"enabled":false}', shouldRestore: false },
      { input: '{"enabled":true}', normalized: '{"enabled":1}', shouldRestore: false },
      { input: '{"enabled":true}', normalized: '{"enabled":true,"extra":0}', shouldRestore: false },
      { input: '{}', normalized: '{"enabled":true}', shouldRestore: false },
      { input: 'null', normalized: '', shouldRestore: false },
      { input: '[]', normalized: '', shouldRestore: false },
      { input: '1', normalized: '', shouldRestore: false }
    ];
    for (const scenario of jsonScenarios) {
      const f = fixture({
        historyFields: { '2.0': { Title: 'old', Alias: 'old', AttribsJson: scenario.input } },
        normalizeArticleInputOverride(input) { return { ...input, attribsJson: scenario.normalized }; }
      });
      const result = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) });
      assert.equal(result.status === 'restored', scenario.shouldRestore, 'JSON equivalence classification');
      assert.equal(f.state.writes.length, scenario.shouldRestore ? 1 : 0);
    }
  }
  {
    const hiddenData = {};
    Object.defineProperty(hiddenData, 'hiddenValue', { value: 'non-empty data', enumerable: false });
    const symbolData = { visible: true, [Symbol('hidden')]: 'non-json data' };
    const accessorData = {};
    let getterCalls = 0;
    Object.defineProperty(accessorData, 'value', { enumerable: true, get() { getterCalls++; throw new Error('must not invoke accessor'); } });
    const cyclicData = {};
    cyclicData.self = cyclicData;
    const customPrototypeData = Object.assign(Object.create({ inherited: true }), { own: true });
    const scenarios = [
      { name: 'non-enumerable own data', value: hiddenData, normalized: '{}' },
      { name: 'symbol own data', value: symbolData },
      { name: 'accessor own property', value: accessorData },
      { name: 'cyclic object', value: cyclicData },
      { name: 'unexpected prototype', value: customPrototypeData }
    ];
    for (const scenario of scenarios) {
      const historyValue = scenario.value;
      const f = fixture({
        historyFields: { '2.0': { Title: 'old', Alias: 'old', AttribsJson: '"sanitized-json-carrier"' } },
        normalizeArticleInputOverride(input) { return { ...input, attribsJson: scenario.normalized ?? historyValue }; }
      });
      const result = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) });
      assert.equal(result.status, 'validation-failed', scenario.name);
      assert.equal(f.state.writes.length, 0, scenario.name);
    }
    assert.equal(getterCalls, 0, 'descriptor validation must not execute JSON accessors');
  }
  {
    const f = fixture({
      historyFields: { '2.0': { Title: 'old', Alias: 'old' } },
      normalizeArticleInputOverride(input) { return { ...input, language: 'pt-BR' }; }
    });
    const result = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'validation-failed');
    assert.equal(f.state.writes.length, 0);
  }
  {
    const f = realNormalizerFixture({ omitReadbackKeyAfterWrite: 'language' });
    const result = await f.service.restore({ id: ARTICLE_ID, versionId: '512', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'uncertain');
    assert.equal(f.state.writes.length, 1);
  }
  {
    const f = realNormalizerFixture({ readbackFailure: true });
    const result = await f.service.restore({ id: ARTICLE_ID, versionId: '512', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'uncertain');
    assert.equal(f.state.writes.length, 1);
  }
  {
    const f = realNormalizerFixture({ updateError: Object.assign(new Error('stale'), { status: 412 }) });
    const result = await f.service.restore({ id: ARTICLE_ID, versionId: '512', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'concurrency-conflict');
    assert.equal(f.state.writes.length, 1);
    assert.equal(f.state.readsAfterWrite, 0); // stale ETag has no post-conflict readback
    assert.deepEqual(f.state.writes[0].options, { etag: TAG(1) });
  }
  {
    const f = fixture({
      historyFields: { '2.0': { Title: 'old', Alias: 'old', PublishUp: '2026-12-13T19:00:00.000Z', AttribsJson: '{ "sample" : "synthetic", "count": 1 }' } },
      normalizeArticleInputOverride(input) {
        return { ...input, publishUp: new Date(input.publishUp).toISOString(), attribsJson: JSON.stringify(JSON.parse(input.attribsJson)) };
      }
    });
    const result = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'restored', JSON.stringify(result)); // proven date/JSON canonicalizations preserve meaning
    assert.equal(f.state.writes[0].patch.publishUp, '2026-12-13T19:00:00.000Z');
    assert.equal(f.state.writes[0].patch.attribsJson, '{"sample":"synthetic","count":1}');
  }
  {
    const f = fixture();
    const opaqueEtag = '  W/opaque\tvalue  ';
    const restored = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: opaqueEtag });
    assert.equal(restored.status, 'restored', JSON.stringify(restored));
    assert.equal(f.state.writes[0].options.etag, opaqueEtag); // exact bytes pass through CRUD contract
    for (const rejected of ['', '  ', '*', ' * ']) {
      const invalid = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: rejected });
      assert.equal(invalid.status, 'validation-failed');
    }
  }
  {
    const f = fixture({ updateError: Object.assign(new Error('stale'), { status: 412 }) });
    assert.equal((await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) })).status, 'concurrency-conflict');
    assert.equal(f.state.writes.length, 1);
  }
  {
    const f = fixture({ readback: true, updateAck: null });
    f.articles.get = async () => { throw new Error('GET unavailable'); };
    // Initial snapshot is served once, readback fails after the one dispatch.
    let reads = 0;
    f.articles.get = async () => { reads++; if (reads === 1) { const record = { ...ARTICLE }; Object.defineProperty(record, 'etag', { value: TAG(1) }); return record; } throw new Error('GET unavailable'); };
    assert.equal((await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) })).status, 'uncertain');
    assert.equal(f.state.writes.length, 1);
  }
  {
    const f = fixture({ updateError: Object.assign(new Error('stale'), { status: 412 }) });
    const result = await f.service.restore({ id: ARTICLE_ID, versionId: '2.0', confirm: true, expectedEtag: TAG(1) });
    assert.equal(result.status, 'concurrency-conflict');
    assert.equal(f.state.writes.length, 1);
    assert.equal(f.state.reads, 0); // stale ETag is not retried or read back
  }
  {
    const f = fixture();
    const missing = Object.assign(new Error('version missing'), { status: 404 });
    f.state.fieldsError = missing;
    const result = await f.service.compare(ARTICLE_ID, '404', '2.0');
    assert.equal(result.status, 'version-not-found');
    assert.equal(f.state.writes.length, 0);
  }
  console.log('R03 article history checks: 1 passed (read-only history fixtures; restore uses injected normalizer and exact ETag).');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) await runR03ArticleHistoryTests();
