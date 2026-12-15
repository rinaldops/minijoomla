import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createApplication } from '../src/libraries/minijoomla/index.js';
import { createMiniJoomlaSiteApplication } from '../src/libraries/minijoomla/composition/createMiniJoomlaSiteApplication.js';

function documentDouble() {
  return { body: { innerHTML: '', querySelectorAll: () => [], querySelector: () => null }, documentElement: {}, title: '', baseURI: 'https://fixture.invalid/', head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, addEventListener() {}, remove() {} }) };
}
function adapter(overrides = {}) {
  return { listMenus: async () => [], listArticles: async () => ({ items: [] }), listTags: async () => [], listCategories: async () => [], getArticle: async alias => ({ id: 1, alias, title: alias, fulltext: 'rendered body', published: true }), getCategory: async () => null, getCategoryPath: async () => [], listSimilarArticles: async () => [], listArchive: async () => [], ...overrides };
}
function fixture(options = {}) {
  const documentRef = documentDouble();
  const app = createApplication({ documentRef, autoStart: false, adapter: adapter(), ...options });
  app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }, { name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
  return { app, documentRef };
}
export async function runR06PostRenderHookTests() {
  const calls = [];
  const session = { id: 23, name: 'Fixture' };
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const success = fixture({ config: { session }, onPageRendered(payload) { calls.push({ payload, dom: success.documentRef.body.innerHTML }); return pending; } });
  try {
    await success.app.router.navigate('#/article/guia?private=query');
    assert.deepEqual(calls[0].payload, { route: '/article/guia', session });
    assert.match(calls[0].dom, /rendered body/);
    assert.equal(calls.length, 1);
  } finally { success.app.stop(); release(); }
  console.log('ok - R06 post-DOM canonical payload and non-awaited callback');

  const absent = fixture();
  try { await absent.app.router.navigate('#/'); } finally { absent.app.stop(); }
  for (const scope of ['header', 'footer']) {
    assert.throws(() => fixture({ scope, onPageRendered: () => assert.fail('partial scope callback') }), /Escopos parciais foram aposentados/);
  }
  const failed = fixture({ adapter: adapter({ listMenus: async () => { throw new Error('load failure'); } }), onPageRendered: () => assert.fail('load failure callback') });
  try { await failed.app.router.navigate('#/'); assert.match(failed.documentRef.body.innerHTML, /Não foi possível carregar/); } finally { failed.app.stop(); }
  console.log('ok - R06 absent callback, partial scopes and load failure');

  for (const asynchronous of [false, true]) {
    const warnings = [];
    const oldWarn = console.warn;
    console.warn = (...args) => warnings.push(args);
    const failing = fixture({ onPageRendered() { if (asynchronous) return Promise.reject(new Error('private')); throw new Error('private'); } });
    try {
      await failing.app.router.navigate('#/');
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(warnings, [['MINIJOOMLA: falha em observador de renderização.']]);
    } finally { failing.app.stop(); console.warn = oldWarn; }
  }
  console.log('ok - R06 synchronous and asynchronous fail-open diagnostics');

  const routes = [];
  let releaseSlow;
  const stale = fixture({ adapter: adapter({ getArticle: async alias => { if (alias === 'slow') await new Promise(resolve => { releaseSlow = resolve; }); return { id: 1, alias, title: alias, fulltext: alias, published: true }; } }), onPageRendered: ({ route }) => routes.push(route) });
  try {
    const older = stale.app.router.navigate('#/article/slow');
    while (!releaseSlow) await new Promise(resolve => setImmediate(resolve));
    await stale.app.router.navigate('#/article/current');
    releaseSlow(); await older;
    assert.deepEqual(routes, ['/article/current']);
  } finally { stale.app.stop(); }
  let releaseStopped;
  const stopped = fixture({ adapter: adapter({ listMenus: async () => { await new Promise(resolve => { releaseStopped = resolve; }); return []; } }), onPageRendered: () => assert.fail('stopped callback') });
  const navigation = stopped.app.router.navigate('#/');
  while (!releaseStopped) await new Promise(resolve => setImmediate(resolve));
  stopped.app.stop(); releaseStopped(); await navigation;
  console.log('ok - R06 stale navigation and stop fencing');

  for (const bindFailure of [false, true]) {
    const oldWarn = console.warn;
    console.warn = () => {};
    const template = fixture({ template: 'fixture', getTemplate: async () => [{ key: 'fixture', enabled: true, entryPointUrl: '/fixture.js', styles: [] }], importModule: async () => ({ renderShell() { if (!bindFailure) throw new Error('render failure'); return '<main>committed fixture</main>'; }, bindShell() { if (bindFailure) throw new Error('bind failure'); return () => {}; } }), onPageRendered: () => assert.fail('template failure callback') });
    try {
      if (bindFailure) { await assert.rejects(template.app.router.navigate('#/'), /bind failure/); assert.match(template.documentRef.body.innerHTML, /committed fixture/); }
      else { await template.app.router.navigate('#/'); assert.match(template.documentRef.body.innerHTML, /Não foi possível carregar/); }
    } finally { template.app.stop(); console.warn = oldWarn; }
  }
  console.log('ok - R06 render fallback and bind failure exclusion');

  const composedCalls = [], requests = [];
  const site = await createMiniJoomlaSiteApplication({ webUrl: '/sites/fixture', lists: { articles: { listPath: "lists/getbytitle('Articles')" }, categories: { listPath: "lists/getbytitle('Categories')" } }, config: { session }, documentRef: documentDouble(), autoStart: false, transportFactory: () => ({ webUrl: '/sites/fixture', async request(path) { requests.push(path); return { status: 200, data: { value: [] } }; } }), onPageRendered: payload => composedCalls.push(payload) });
  assert.equal(requests.length, 0);
  site.application.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
  try { await site.application.router.navigate('#/'); assert.deepEqual(composedCalls, [{ route: '/', session }]); assert.ok(requests.length > 0); } finally { site.application.stop(); }
  console.log('ok - R06 real composition plumbing and lazy transport');
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await runR06PostRenderHookTests();
}
