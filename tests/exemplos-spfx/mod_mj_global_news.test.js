import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';

const moduleDirectory = fileURLToPath(new URL('.', import.meta.url));
const extensionRoot = join(moduleDirectory, '..', '..', 'extensions', 'exemplos-spfx');

const { default: module, buildNewsUrl, normalizePagesize, normalizeSources, normalizeArticle, parseNewsResponse, formatPublishedDate, bindGlobalNews } = await import(pathToFileURL(join(extensionRoot, 'modules', 'mod_mj_global_news', 'module.js')).href);
const xml = readFileSync(join(extensionRoot, 'modules', 'mod_mj_global_news', 'mod_mj_global_news.xml'), 'utf8');
const css = readFileSync(join(extensionRoot, 'media', 'mod_mj_global_news', 'css', 'global-news.css'), 'utf8');

const manifestOptions = { baseUrl: '/x/', manifestPath: 'modules/mod_mj_global_news/mod_mj_global_news.xml' };

test('mod_mj_global_news: XML válido no parser real', () => {
  const manifest = parseJoomlaManifest(xml, manifestOptions);
  assert.equal(manifest.key, 'mod_mj_global_news');
  assert.equal(manifest.type, 'Module');
  assert.deepEqual([...manifest.styles], ['/x/media/mod_mj_global_news/css/global-news.css']);
  const byName = Object.fromEntries(manifest.params.map((param) => [param.name, param]));
  assert.equal(byName.category.options.length, 8, 'categoria: 7 opções + Todas');
  assert.equal(byName.country.options.length, 55, 'país: 54 + Todos');
  assert.equal(byName.language.options.length, 14, 'idioma: 13 + Todos');
  /* Sem parâmetro de chave/token/segredo (proibido). */
  assert.ok(!manifest.params.some((param) => /api|key|token|secret/i.test(param.name)));
});

test('mod_mj_global_news: defaults XML = settings do module.js', () => {
  const manifest = parseJoomlaManifest(xml, manifestOptions);
  const byName = Object.fromEntries(manifest.params.map((param) => [param.name, param.default]));
  assert.equal(byName.endpoint, module.settings.endpoint);
  assert.equal(byName.title, module.settings.title);
  assert.equal(byName.viewOption, module.settings.viewOption);
  assert.equal(byName.pagesize, module.settings.pagesize);
  assert.equal(byName.query, module.settings.query);
  assert.equal(byName.queryTitleOnly, module.settings.queryTitleOnly);
  assert.equal(byName.category, module.settings.category);
  assert.equal(byName.country, module.settings.country);
  assert.equal(byName.language, module.settings.language);
  assert.equal(byName.sources, module.settings.sources);
  assert.equal(byName.domains, module.settings.domains);
  assert.equal(byName.excludeDomains, module.settings.excludeDomains);
  assert.deepEqual(module.settingsSchema.map((entry) => entry.name), manifest.params.map((param) => param.name));
});

test('mod_mj_global_news: sem endpoint https, render devolve \'\'', () => {
  assert.equal(module.render({ settings: { endpoint: '' } }), '');
  assert.equal(module.render({ settings: {} }), '');
  assert.equal(module.render({ settings: { endpoint: 'http://inseguro.invalid/api' } }), '');
  assert.equal(module.render({ settings: { endpoint: 'javascript:alert(1)' } }), '');
  assert.equal(module.render({ settings: { endpoint: 'ftp://exemplo.invalid' } }), '');
});

test('mod_mj_global_news: render entrega raiz hidden com endereço montado', () => {
  const html = module.render({ settings: { endpoint: 'https://proxy.invalid/news', title: 'Notícias' } });
  assert.match(html, /class="mod-mj-global-news"/);
  assert.match(html, /data-mj-module="mod_mj_global_news"/);
  assert.match(html, /hidden/);
  assert.match(html, /data-news-url="https:\/\/proxy\.invalid\/news\?pageSize=12"/);
  assert.match(html, /<h2[^>]*>Notícias<\/h2>/);
  assert.doesNotMatch(html, /<script/i);
  /* Sem título ⇒ sem h2, seção continua (haverá dados). */
  const untitled = module.render({ settings: { endpoint: 'https://proxy.invalid/news' } });
  assert.doesNotMatch(untitled, /<h2/);
});

test('mod_mj_global_news: viewOption tiles muda a classe da raiz', () => {
  const tiles = module.render({ settings: { endpoint: 'https://proxy.invalid/news', viewOption: 'tiles' } });
  assert.match(tiles, /mod-mj-global-news--tiles/);
  const list = module.render({ settings: { endpoint: 'https://proxy.invalid/news', viewOption: 'list' } });
  assert.doesNotMatch(list, /mod-mj-global-news--tiles/);
});

test('mod_mj_global_news: buildNewsUrl — filtros viram parâmetros de query', () => {
  /* query + queryTitleOnly (qInTitle). */
  const qInTitle = buildNewsUrl({ endpoint: 'https://proxy.invalid/news', query: 'energia', queryTitleOnly: '1' });
  assert.match(qInTitle, /qInTitle=energia/);
  assert.doesNotMatch(qInTitle, /(\?|&)q=/);
  const q = buildNewsUrl({ endpoint: 'https://proxy.invalid/news', query: 'energia solar' });
  assert.match(q, /q=energia\+solar/);
  /* category, country, language, sources (limite 20), domains, excludeDomains, pageSize. */
  const all = buildNewsUrl({
    endpoint: 'https://proxy.invalid/news?origem=corp',
    category: 'technology',
    country: 'br',
    language: 'pt',
    sources: 'globo, uol, estadao',
    domains: 'globo.com, uol.com.br',
    excludeDomains: 'spam.example',
    pagesize: '20',
    query: 'pix'
  });
  assert.match(all, /origem=corp/);
  assert.match(all, /category=technology/);
  assert.match(all, /country=br/);
  assert.match(all, /language=pt/);
  /* URLSearchParams codifica a vírgula como %2C — o servidor decodifica. */
  assert.match(all, /sources=globo%2Cuol%2Cestadao|sources=globo,uol,estadao/);
  assert.match(all, /domains=globo\.com%2Cuol\.com\.br|domains=globo\.com,uol\.com\.br/);
  assert.match(all, /excludeDomains=spam\.example/);
  assert.match(all, /pageSize=20/);
  /* country=ALL e language=all NÃO viram parâmetro (valor "todos"). */
  const neutral = buildNewsUrl({ endpoint: 'https://proxy.invalid/news', country: 'ALL', language: 'all' });
  assert.doesNotMatch(neutral, /country=/);
  assert.doesNotMatch(neutral, /language=/);
  /* Sources com muitos ids: só os 20 primeiros. */
  const many = Array.from({ length: 30 }, (_, index) => `s${index + 1}`).join(', ');
  const limited = buildNewsUrl({ endpoint: 'https://proxy.invalid/news', sources: many });
  const sourcesParam = new URL(limited).searchParams.get('sources');
  assert.equal(sourcesParam.split(',').length, 20);
});

test('mod_mj_global_news: normalizePagesize dentro de 3–100 (default 12)', () => {
  assert.equal(normalizePagesize({ pagesize: '50' }), 50);
  assert.equal(normalizePagesize({ pagesize: '2' }), 3);
  assert.equal(normalizePagesize({ pagesize: '999' }), 100);
  assert.equal(normalizePagesize({}), 12);
  assert.equal(normalizePagesize({ pagesize: 'abc' }), 12);
});

test('mod_mj_global_news: normalizeArticle — imagem só https, texto puro', () => {
  const article = normalizeArticle({
    source: { name: 'Correio Exemplo' },
    author: 'Pessoa Exemplo 1',
    title: 'Manchete',
    description: 'Resumo',
    url: 'https://exemplo.invalid/materia',
    urlToImage: 'https://exemplo.invalid/img.jpg',
    publishedAt: '2026-12-01T10:00:00Z'
  });
  assert.equal(article.image, 'https://exemplo.invalid/img.jpg');
  assert.equal(article.source, 'Correio Exemplo');
  /* Imagem http (não https) e javascript: são descartadas. */
  assert.equal(normalizeArticle({ url: 'https://x.invalid/a', urlToImage: 'http://x.invalid/i.jpg', title: 't' }).image, '');
  assert.equal(normalizeArticle({ url: 'https://x.invalid/a', urlToImage: 'javascript:alert(1)', title: 't' }).image, '');
  /* URL javascript: no link do artigo ⇒ item descartado na montagem (safeUrl '#'). */
  assert.equal(normalizeArticle({ url: 'javascript:alert(1)', title: 't' }).url, '#');
  /* Sem source.name usa author. */
  assert.equal(normalizeArticle({ url: 'https://x.invalid/a', title: 't', source: {}, author: 'Pessoa Exemplo 2' }).source, 'Pessoa Exemplo 2');
});

test('mod_mj_global_news: parseNewsResponse — status de erro/JSON inválido/lista vazia ⇒ []', () => {
  const payload = {
    status: 'ok',
    articles: [
      { source: { name: 'A' }, title: 'Notícia 1', description: 'd', url: 'https://a.invalid/n1', urlToImage: '', publishedAt: '2026-12-01T10:00:00Z' },
      { source: { name: 'B' }, title: 'Notícia 2', url: 'https://b.invalid/n2', publishedAt: '' }
    ]
  };
  assert.equal(parseNewsResponse(payload).length, 2);
  assert.deepEqual(parseNewsResponse({ status: 'error', message: 'x' }), []);
  assert.deepEqual(parseNewsResponse({ status: 'ok', articles: [] }), []);
  assert.deepEqual(parseNewsResponse(null), []);
  assert.deepEqual(parseNewsResponse('json'), []);
  assert.deepEqual(parseNewsResponse([1, 2]), []);
});

test('mod_mj_global_news: data formatada em pt-BR (yyyy inválido ⇒ vazia)', () => {
  const formatted = formatPublishedDate('2026-12-01T10:00:00Z');
  assert.equal(formatted, '1 de dezembro de 2026');
  assert.equal(formatPublishedDate(''), '');
  assert.equal(formatPublishedDate('não-data'), '');
  assert.equal(formatPublishedDate(undefined), '');
});

/* --- bind com fetch falso --- */
function fakeNewsDom(url, { tiles = false } = {}) {
  const instance = {
    hidden: true,
    attributes: { 'data-news-url': url },
    _tiles: tiles,
    getAttribute(name) { return this.attributes[name] ?? null; },
    removeAttribute(name) { if (name === 'hidden') this.hidden = false; },
    classList: { contains(name) { return name === 'mod-mj-global-news--tiles' ? this._tiles : false; } },
    querySelector(selector) { return selector === '[data-news-list]' ? this.list : null; }
  };
  instance.list = { innerHTML: '' };
  const root = { querySelectorAll: (selector) => (selector === '[data-mj-module="mod_mj_global_news"]' ? [instance] : []) };
  return { root, instance };
}

test('mod_mj_global_news: bind busca com credentials omit, popula e revela a raiz', async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, options) => {
    calls.push({ url, options });
    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ status: 'ok', articles: [{ source: { name: 'Correio Exemplo' }, title: 'Manchete <b>forte</b>', description: 'Resumo', url: 'https://a.invalid/n1', urlToImage: 'https://a.invalid/i.jpg', publishedAt: '2026-12-01T10:00:00Z' }] })
    });
  };
  try {
    const { root, instance } = fakeNewsDom('https://proxy.invalid/news?pageSize=12');
    const cleanup = bindGlobalNews(root, {});
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(calls.length, 1, 'uma busca por instância');
    assert.equal(calls[0].url, 'https://proxy.invalid/news?pageSize=12');
    assert.equal(calls[0].options.credentials, 'omit', 'sem credenciais');
    assert.ok(calls[0].options.signal, 'AbortController no fetch');
    assert.equal(calls[0].options.headers.Accept, 'application/json');
    assert.ok(instance.list.innerHTML.includes('Manchete &lt;b&gt;forte&lt;/b&gt;'), 'título escapado');
    assert.match(instance.list.innerHTML, /rel="noopener noreferrer"/);
    assert.match(instance.list.innerHTML, /src="https:\/\/a\.invalid\/i\.jpg"/);
    assert.match(instance.list.innerHTML, /1 de dezembro de 2026/);
    assert.equal(instance.hidden, false, 'raiz revelada após montar');
    cleanup();
    assert.equal(typeof cleanup, 'function');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('mod_mj_global_news: falha/status não-200/JSON inválido/lista vazia ⇒ raiz continua oculta', async () => {
  const realFetch = globalThis.fetch;
  const scenarios = [
    () => Promise.reject(new Error('rede fora')),
    () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) }),
    () => Promise.resolve({ ok: true, json: () => Promise.resolve('não é objeto') }),
    () => Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'ok', articles: [] }) }),
    () => Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'error' }) })
  ];
  try {
    for (const scenario of scenarios) {
      globalThis.fetch = () => scenario();
      const { root, instance } = fakeNewsDom('https://proxy.invalid/news');
      bindGlobalNews(root, {});
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(instance.hidden, true, 'raiz permanece oculta em falha');
      assert.equal(instance.list.innerHTML, '', 'lista permanece vazia');
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('mod_mj_global_news: CSS sem url(), @import, !important; seletores pela raiz', () => {
  assert.doesNotMatch(css, /url\(/i);
  assert.doesNotMatch(css, /@import/i);
  assert.doesNotMatch(css, /!important/);
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...withoutComments.matchAll(/([^{}]+)\{/g)].map((match) => match[1].trim()).filter((selector) => selector && !selector.startsWith('@'));
  assert.ok(selectors.length > 0);
  for (const selector of selectors) {
    for (const part of selector.split(',').map((entry) => entry.trim()).filter(Boolean)) {
      assert.ok(part.startsWith('.mod-mj-global-news'), `seletor fora da raiz: ${part}`);
    }
  }
});
