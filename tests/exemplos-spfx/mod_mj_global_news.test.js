import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { parseCanonicalManifest as parseJoomlaManifest } from './migrated-helpers.js';

const moduleDirectory = fileURLToPath(new URL('.', import.meta.url));
const modulesRoot = join(moduleDirectory, '..', '..', 'src', 'modules');
const mediaRoot = join(moduleDirectory, '..', '..', 'src', 'media');

const { default: module, buildNewsUrl, normalizePagesize, normalizeSources, normalizeArticle, parseNewsResponse, formatPublishedDate, bindGlobalNews, normalizeEndpoint, stripTags, parseRssDocument, parseFeedPayload, stripTitleTexts, parseTitleStripLines, sortArticlesByDateDesc, isRedundantDescription } = await import(pathToFileURL(join(modulesRoot, 'mod_news_external', 'mod_news_external.js')).href);
const { parseXml } = await import(pathToFileURL(join(moduleDirectory, '..', '..', 'src', 'libraries', 'vendor', 'parse-xml', 'parse-xml.js')).href);
const xml = readFileSync(join(modulesRoot, 'mod_news_external', 'mod_news_external.xml'), 'utf8');
const css = readFileSync(join(mediaRoot, 'mod_news_external', 'css', 'global-news.css'), 'utf8');

const manifestOptions = { baseUrl: '/x/releases/0.25.0', manifestPath: 'modules/mod_news_external/mod_news_external.xml' };

test('mod_mj_global_news: XML válido no parser real', () => {
  const manifest = parseJoomlaManifest(xml, manifestOptions);
  assert.equal(manifest.key, 'mod_news_external');
  assert.equal(manifest.type, 'Module');
  assert.deepEqual([...manifest.styles], ['/x/releases/0.25.0/media/mod_news_external/css/global-news.css']);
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

test('mod_mj_global_news: sem endpoint válido, render devolve \'\'', () => {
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
function fakeNewsDom(url, { tiles = false, source = '', admin = '', pagesize = '', titleStrip = null } = {}) {
  const children = { list: { innerHTML: '' } };
  if (admin) children.admin = { hidden: true, removeAttribute(name) { if (name === 'hidden') this.hidden = false; } };
  const instance = {
    hidden: true,
    attributes: { 'data-news-url': url, 'data-news-kind': url.startsWith('/') ? 'site' : 'https', ...(source ? { 'data-news-source': source } : {}), ...(pagesize !== '' ? { 'data-news-pagesize': String(pagesize) } : {}), ...(titleStrip !== null ? { 'data-news-titlestrip': String(titleStrip) } : {}) },
    _tiles: tiles,
    getAttribute(name) { return this.attributes[name] ?? null; },
    removeAttribute(name) { if (name === 'hidden') this.hidden = false; },
    classList: { contains(name) { return name === 'mod-mj-global-news--tiles' ? this._tiles : false; } },
    list: children.list,
    admin: children.admin ?? null,
    querySelector(selector) { return selector === '[data-news-list]' ? this.list : selector === '[data-news-admin]' ? this.admin : null; }
  };
  const root = { querySelectorAll: (selector) => (selector === '[data-mj-module="mod_mj_global_news"]' ? [instance] : []) };
  return { root, instance };
}

/* Fake DOMParser: adapta o parse-xml real (usado pelo host) à mesma
 * interface do DOMParser do navegador que o módulo consome. */
function fakeXmlParser(text) {
  let docRoot = null;
  let parseFailed = false;
  try { docRoot = parseXml(text).root; } catch { parseFailed = true; }
  const tagName = (node) => node?.name ?? '';
  const isElement = (node) => !!node && node.type === 'element';
  const textContent = (node) => {
    if (!node) return '';
    const walk = (current) => String(current.text ?? '');
    return walk(node);
  };
  const descendants = (node) => {
    const out = [];
    const stack = [...(node?.children ?? [])];
    while (stack.length) {
      const current = stack.shift();
      if (!isElement(current)) continue;
      out.push(current);
      stack.push(...(current.children ?? []));
    }
    return out;
  };
  const findFirst = (node, name) => descendants(node).find((child) => tagName(child) === name) ?? null;
  const wrappedCache = new Map();
  const wrap = (node) => {
    if (!node) return null;
    if (!wrappedCache.has(node)) {
      wrappedCache.set(node, {
        nodeName: tagName(node),
        name: tagName(node),
        type: node.type,
        textContent: textContent(node),
        attributes: node.attributes,
        getAttribute: (attributeName) => node.attributes?.[attributeName] ?? null,
        /* XML é case-sensitive; o fake compara o seletor exato (como o
         * DOMParser do navegador em text/xml); '*' devolve todos. */
        querySelector: (selector) => wrap(findFirst(node, selector)),
        querySelectorAll: (selector) => descendants(node).filter((child) => (selector === '*' ? true : tagName(child) === selector)).map((child) => wrap(child))
      });
    }
    return wrappedCache.get(node);
  };
  if (parseFailed) {
    return {
      querySelector: (selector) => (selector === 'parsererror' ? { parsererror: true } : null),
      querySelectorAll: () => []
    };
  }
  const wrappedRoot = wrap(docRoot);
  return wrap(docRoot);
}

const fakeParser = { parseFromString: fakeXmlParser };

const rssFixture = `
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Agência Exemplo</title>
    <link>https://exemplo.invalid/</link>
    <description>Feed de exemplo</description>
    <item>
      <title>Manchete &amp; resumo</title>
      <link>https://exemplo.invalid/materia-1</link>
      <pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate>
      <description>&lt;p&gt;Texto com &lt;a href="https://exemplo.invalid"&gt;link&lt;/a&gt; e &lt;b&gt;negrito&lt;/b&gt;.&lt;/p&gt;</description>
      <source url="https://fonte.invalid">Fonte Externa</source>
      <enclosure url="https://exemplo.invalid/capa-1.jpg" type="image/jpeg" />
    </item>
    <item>
      <title>Segunda notícia</title>
      <link>https://exemplo.invalid/materia-2</link>
      <pubDate>data inválida de propósito</pubDate>
      <description><![CDATA[<p>Descrição <em>com HTML</em> e <script>alert(1)</script> escondido.</p>]]></description>
      <media:content url="https://exemplo.invalid/capa-2.jpg" medium="image" />
    </item>
  </channel>
</rss>`.trim();

test('mod_mj_global_news: bind busca com credentials omit, popula e revela a raiz', async () => {
  const calls = [];
  const payload = { status: 'ok', articles: [{ source: { name: 'Correio Exemplo' }, title: 'Manchete', description: 'Resumo', url: 'https://a.invalid/n1', urlToImage: 'https://a.invalid/i.jpg', publishedAt: '2026-12-01T10:00:00Z' }] };
  const fetchImpl = (url, options) => {
    calls.push({ url, options });
    return Promise.resolve({ ok: true, text: () => Promise.resolve(JSON.stringify(payload)), headers: { get: () => 'application/json' } });
  };
  const { root, instance } = fakeNewsDom('https://proxy.invalid/news?pageSize=12');
  const cleanup = bindGlobalNews(root, {}, { fetchImpl });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, 1, 'uma busca por instância');
  assert.equal(calls[0].url, 'https://proxy.invalid/news?pageSize=12');
  assert.equal(calls[0].options.credentials, 'omit', 'https ⇒ sem credenciais');
  assert.ok(calls[0].options.signal, 'AbortController no fetch');
  assert.ok(/application\/json/.test(calls[0].options.headers.Accept), 'Aceita JSON');
  assert.ok(instance.list.innerHTML.includes('Manchete'), 'título montado');
  assert.match(instance.list.innerHTML, /rel="noopener noreferrer"/);
  assert.match(instance.list.innerHTML, /src="https:\/\/a\.invalid\/i\.jpg"/);
  assert.match(instance.list.innerHTML, /1 de dezembro de 2026/);
  assert.equal(instance.hidden, false, 'raiz revelada após montar');
  cleanup();
  assert.equal(typeof cleanup, 'function');
});

test('mod_mj_global_news: JSON newsapi com HTML no título/descrição ⇒ só texto', async () => {
  const payload = { status: 'ok', articles: [{ source: { name: 'Correio Exemplo' }, title: 'Manchete <b>forte</b>', description: 'Resumo com <a href="x">link</a>', url: 'https://a.invalid/n1', publishedAt: '2026-12-01T10:00:00Z' }] };
  const fetchImpl = () => Promise.resolve({ ok: true, text: () => Promise.resolve(JSON.stringify(payload)), headers: { get: () => 'application/json' } });
  const { root, instance } = fakeNewsDom('https://proxy.invalid/news');
  bindGlobalNews(root, {}, { fetchImpl });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(instance.list.innerHTML.includes('Manchete forte'), 'tags do título removidas');
  assert.doesNotMatch(instance.list.innerHTML, /<b>forte<\/b>/, 'sem HTML cru');
  assert.ok(instance.list.innerHTML.includes('Resumo com link'));
});

test('mod_mj_global_news: falha/status não-200/JSON inválido/lista vazia ⇒ raiz continua oculta', async () => {
  const scenarios = [
    { fetchImpl: () => Promise.reject(new Error('rede fora')) },
    { fetchImpl: () => Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve('{}'), headers: { get: () => 'application/json' } }) },
    { fetchImpl: () => Promise.resolve({ ok: true, text: () => Promise.resolve('não é objeto'), headers: { get: () => 'application/json' } }) },
    { fetchImpl: () => Promise.resolve({ ok: true, text: () => Promise.resolve(JSON.stringify({ status: 'ok', articles: [] })), headers: { get: () => 'application/json' } }) },
    { fetchImpl: () => Promise.resolve({ ok: true, text: () => Promise.resolve(JSON.stringify({ status: 'error' })), headers: { get: () => 'application/json' } }) }
  ];
  for (const { fetchImpl } of scenarios) {
    const { root, instance } = fakeNewsDom('https://proxy.invalid/news');
    bindGlobalNews(root, {}, { fetchImpl });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(instance.hidden, true, 'raiz permanece oculta em falha');
    assert.equal(instance.list.innerHTML, '', 'lista permanece vazia');
  }
});

test('mod_mj_global_news: normalizeEndpoint aceita https e caminho do site; recusa o resto', () => {
  /* https (como hoje). */
  assert.deepEqual(normalizeEndpoint('https://proxy.invalid/news', '/teams/x'), { kind: 'https', url: 'https://proxy.invalid/news' });
  assert.equal(normalizeEndpoint('http://inseguro.invalid/api', '/teams/x'), null);
  assert.equal(normalizeEndpoint('https://user:senha@x.invalid/', '/teams/x'), null);
  assert.equal(normalizeEndpoint('ftp://exemplo.invalid', '/teams/x'), null);
  /* Caminho server-relative do próprio site (legítimo ⇒ aceito). */
  assert.deepEqual(normalizeEndpoint('/teams/camap-agp/SiteAssets/minijoomla/feeds/agencia-petrobras.json', '/teams/camap-agp'), { kind: 'site', url: '/teams/camap-agp/SiteAssets/minijoomla/feeds/agencia-petrobras.json' });
  /* Fora do site ⇒ recusado. */
  assert.equal(normalizeEndpoint('/outro-site/SiteAssets/feed.json', '/teams/camap-agp'), null);
  assert.equal(normalizeEndpoint('/SiteAssets/feed.json', '/teams/camap-agp'), null);
  /* Travessas, //, esquema e relativo ⇒ recusado. */
  assert.equal(normalizeEndpoint('/teams/camap-agp/../segredo/feed.json', '/teams/camap-agp'), null);
  assert.equal(normalizeEndpoint('/teams/camap-agp/./segredo/feed.json', '/teams/camap-agp'), null, 'segmento "." recusado');
  assert.equal(normalizeEndpoint('//evil.invalid/feed.json', '/teams/camap-agp'), null);
  assert.equal(normalizeEndpoint('javascript:alert(1)', '/teams/camap-agp'), null);
  assert.equal(normalizeEndpoint('SiteAssets/feed.json', '/teams/camap-agp'), null, 'relativo sem / não é aceito');
  assert.equal(normalizeEndpoint('/teams/camap-agp\\outro/segredo.json', '/teams/camap-agp'), null, 'barra invertida recusada');
  assert.equal(normalizeEndpoint('/teams/camap-agp/\u0007segredo.json', '/teams/camap-agp'), null, 'caractere de controle recusado');
  /* site na raiz (fora do SharePoint, webUrl '/'): qualquer caminho /… vale. */
  assert.deepEqual(normalizeEndpoint('/SiteAssets/feed.json', '/'), { kind: 'site', url: '/SiteAssets/feed.json' });
  /* Vazio ⇒ null. */
  assert.equal(normalizeEndpoint('', '/teams/camap-agp'), null);
});

test('mod_mj_global_news: normalizeEndpoint recusa travessia codificada (%2e, dupla e afins) — B1', () => {
  const web = '/teams/camap-agp';
  const feed = '/teams/camap-agp/SiteAssets/minijoomla/feeds/agencia-petrobras.json';
  /* Codificada simples: %2e/%2E (ponto), %2e%2e/..%2e/.%2e (ponto-ponto),
   * %2f (barra) e %5c (barra invertida) — o fetch do navegador trataria
   * `%2e%2e`/`.%2e`/`%2e.` como segmento ".." e sairia do site. */
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/%2e%2e/%2e%2e/%2e%2e/teams/OUTRO-SITE/SiteAssets/segredo.json', web), null, '%2e%2e repetido');
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/%2E%2E/segredo.json', web), null, '%2E%2E maiúsculo');
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/.%2e/segredo.json', web), null, '.%2e');
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/%2e./segredo.json', web), null, '%2e.');
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/%2e%2e/segredo.json', web), null, '%2e%2e simples');
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/%2e/segredo.json', web), null, '%2e (segmento ".")');
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/feed.json%2f%2e%2e/segredo.json', web), null, '%2f no nome do arquivo');
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/feed.json%5c..%5csegredo.json', web), null, '%5c barra invertida');
  /* Codificação dupla: %252e decodifica em camadas até %2e e depois ".". */
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/%252e%252e/segredo.json', web), null, '%252e%252e duplo');
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/%252e./segredo.json', web), null, '%252e. duplo');
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/%252f%252e%252e/segredo.json', web), null, '%252f/%252e%252e duplo');
  /* O caminho legítimo continua aceito nessas mesmas condições. */
  assert.equal(normalizeEndpoint(feed, web)?.kind, 'site');
  /* Percent-encoding inofensivo (não decodifica para . / \) continua
   * aceito — sempre na forma canônica, que é o que o fetch recebe. */
  assert.deepEqual(normalizeEndpoint('/teams/camap-agp/SiteAssets/ag%C3%AAncia.json', web), { kind: 'site', url: '/teams/camap-agp/SiteAssets/ag%C3%AAncia.json' });
  /* Sequência percent malformada (ex.: %EA de cp1252, fora do UTF-8) ⇒
   * decodeURIComponent falha ⇒ recusado (nunca ambíguo no fetch). */
  assert.equal(normalizeEndpoint('/teams/camap-agp/SiteAssets/ag%EAncia.json', web), null, 'percent malformado recusado');
});

test('mod_mj_global_news: render grava em data-news-url o caminho canônico do próprio site', () => {
  const settings = { endpoint: '/teams/camap-agp/SiteAssets/minijoomla/feeds/agencia-petrobras.json', title: 'Notícias', pagesize: '40', country: 'br' };
  const html = module.render({ settings, webUrl: '/teams/camap-agp' });
  assert.match(html, /data-news-kind="site"/);
  assert.match(html, /data-news-url="\/teams\/camap-agp\/SiteAssets\/minijoomla\/feeds\/agencia-petrobras\.json"/);
  /* Filtros newsapi NÃO entram no caminho do site (só newsapi os recebe). */
  assert.doesNotMatch(html, /pageSize=/);
  assert.doesNotMatch(html, /country=/);
  /* Endpoint com travessia codificada ⇒ render devolve '' (o módulo nem
   * chega ao DOM; nenhuma string crua vira destino de fetch). */
  assert.equal(module.render({ settings: { endpoint: '/teams/camap-agp/SiteAssets/%2e%2e/segredo.json' }, webUrl: '/teams/camap-agp' }), '');
});

test('mod_mj_global_news: bind sempre busca o caminho canônico validado (nunca a string original)', async () => {
  /* Entrada legítima com codificação inofensiva: o fetch recebe a forma
   * canônica produzida pela validação (não a string digitada). */
  const calls = [];
  const fetchImpl = (url, options) => {
    calls.push({ url, options });
    return Promise.resolve({ ok: true, text: () => Promise.resolve(JSON.stringify({ status: 'ok', articles: [] })), headers: { get: () => 'application/json' } });
  };
  const { root } = fakeNewsDom('/teams/camap-agp/SiteAssets/ag%C3%AAncia.json');
  bindGlobalNews(root, {}, { fetchImpl, parser: fakeParser });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/teams/camap-agp/SiteAssets/ag%C3%AAncia.json');
  assert.equal(calls[0].options.credentials, 'same-origin');
});

test('mod_mj_global_news: render com endpoint fora do site devolve \'\'', () => {
  assert.equal(module.render({ settings: { endpoint: '/outro-site/feed.json' }, webUrl: '/teams/camap-agp' }), '');
  assert.equal(module.render({ settings: { endpoint: 'https://proxy.invalid/news' }, webUrl: '/x' }).includes('data-mj-module'), true);
});

test('mod_mj_global_news: stripTags remove tags, scripts e entidades', () => {
  assert.equal(stripTags('<p>Texto <b>negrito</b></p>'), 'Texto negrito');
  assert.equal(stripTags('<script>alert(1)</script>Corpo'), 'Corpo');
  assert.equal(stripTags('&lt;a&gt; &amp; &quot;x&quot; &nbsp;fim'), '<a> & "x" fim');
  assert.equal(stripTags('linha1\nlinha2  espaços'), 'linha1 linha2 espaços');
  assert.equal(stripTags('&#39;aspas&#39;'), "'aspas'");
});

test('mod_mj_global_news: parseRssDocument lê itens válidos (título, texto, imagem, fonte, data)', () => {
  const doc = fakeXmlParser(rssFixture);
  const items = parseRssDocument(doc, { fallbackSource: '' });
  assert.equal(items.length, 2, 'dois itens');
  const first = items[0];
  assert.equal(first.title, 'Manchete & resumo');
  assert.equal(first.url, 'https://exemplo.invalid/materia-1');
  assert.equal(first.description, 'Texto com link e negrito.', 'descrição sem HTML');
  assert.equal(first.image, 'https://exemplo.invalid/capa-1.jpg', 'enclosure https como imagem');
  assert.equal(first.source, 'Fonte Externa', 'source do item prevalece');
  assert.equal(formatPublishedDate(first.publishedAt), '9 de dezembro de 2026');
  const second = items[1];
  assert.equal(second.title, 'Segunda notícia');
  assert.equal(second.image, 'https://exemplo.invalid/capa-2.jpg', 'media:content https como imagem');
  assert.equal(second.source, 'Agência Exemplo', 'sem source no item ⇒ channel title');
  assert.equal(formatPublishedDate(second.publishedAt), '', 'data inválida tolerada');
  /* sourceName do painel prevalece sobre o título do canal. */
  const named = parseRssDocument(fakeXmlParser(rssFixture), { fallbackSource: 'Nome do Painel' });
  assert.equal(named[1].source, 'Nome do Painel');
});

test('mod_mj_global_news: parseRssDocument com parsererror ou sem channel ⇒ []', () => {
  const broken = fakeXmlParser('<rss><channel><item><title>x</title>');
  assert.deepEqual(parseRssDocument(broken), [], 'parsererror ⇒ []');
  assert.deepEqual(parseRssDocument(fakeXmlParser('<html><body>oi</body></html>')), [], 'sem channel ⇒ []');
  assert.deepEqual(parseRssDocument(null), []);
});

test('mod_mj_global_news: parseFeedPayload detecta JSON e XML pela resposta', () => {
  /* JSON pelo content-type. */
  const jsonPayload = JSON.stringify({ status: 'ok', articles: [{ source: { name: 'A' }, title: 'N1', url: 'https://a.invalid/1' }] });
  const jsonByType = parseFeedPayload({ text: jsonPayload, contentType: 'application/json', parser: fakeParser, fallbackSource: '' });
  assert.equal(jsonByType.kind, 'json');
  assert.equal(jsonByType.articles.length, 1);
  /* XML declarado pelo content-type (texto pode vir sem declaração). */
  const xmlNoDecl = rssFixture.replace(/^<\?xml[^?]*\?>\s*/i, '');
  const xmlByType = parseFeedPayload({ text: xmlNoDecl, contentType: 'application/rss+xml', parser: fakeParser, fallbackSource: '' });
  assert.equal(xmlByType.kind, 'xml');
  assert.equal(xmlByType.articles.length, 2);
  /* Texto começando com "<" por último, mesmo sem content-type. */
  const xmlByLeading = parseFeedPayload({ text: xmlNoDecl, contentType: '', parser: fakeParser, fallbackSource: '' });
  assert.equal(xmlByLeading.kind, 'xml');
  assert.equal(xmlByLeading.articles.length, 2);
  /* Nada reconhecível ⇒ null. */
  assert.equal(parseFeedPayload({ text: 'texto solto', contentType: 'text/plain', parser: fakeParser, fallbackSource: '' }), null);
});

test('mod_mj_global_news: bind com arquivo RSS do próprio site usa credentials same-origin', async () => {
  const calls = [];
  const fetchImpl = (url, options) => {
    calls.push({ url, options });
    return Promise.resolve({ ok: true, text: () => Promise.resolve(rssFixture), headers: { get: () => 'application/rss+xml' } });
  };
  const { root, instance } = fakeNewsDom('/teams/camap-agp/SiteAssets/minijoomla/feeds/agencia-petrobras.json', { source: 'Agência Petrobras' });
  bindGlobalNews(root, {}, { fetchImpl, parser: fakeParser });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/teams/camap-agp/SiteAssets/minijoomla/feeds/agencia-petrobras.json');
  assert.equal(calls[0].options.credentials, 'same-origin', 'caminho do site ⇒ credenciais da mesma origem');
  assert.equal(instance.hidden, false, 'raiz revelada com itens RSS');
  assert.ok(instance.list.innerHTML.includes('Manchete &amp; resumo'), 'título montado e escapado');
  assert.ok(instance.list.innerHTML.includes('9 de dezembro de 2026'), 'data formatada');
  assert.ok(instance.list.innerHTML.includes('Fonte Externa'), 'fonte por item');
  assert.match(instance.list.innerHTML, /src="https:\/\/exemplo\.invalid\/capa-1\.jpg"/);
});

test('mod_mj_global_news: RSS do próprio site gravado pelo fluxo Power Automate (JSON newsapi) continua funcionando', async () => {
  const feed = JSON.stringify({
    status: 'ok',
    totalResults: 2,
    articles: [
      { source: { id: 'agencia-petrobras', name: 'Agência Petrobras' }, title: 'Título da notícia', url: 'https://news.google.com/rss/articles/xyz', publishedAt: '2026-12-10T12:00:00Z', description: 'Resumo em texto' },
      { source: { id: 'agencia-petrobras', name: 'Agência Petrobras' }, title: 'Segunda', url: 'https://news.google.com/rss/articles/abc', publishedAt: '2026-12-09T10:00:00Z', description: 'Outro resumo' }
    ]
  });
  const fetchImpl = () => Promise.resolve({ ok: true, text: () => Promise.resolve(feed), headers: { get: () => 'application/json' } });
  const { root, instance } = fakeNewsDom('/teams/camap-agp/SiteAssets/minijoomla/feeds/agencia-petrobras.json');
  bindGlobalNews(root, {}, { fetchImpl, parser: fakeParser });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(instance.hidden, false);
  assert.ok(instance.list.innerHTML.includes('Título da notícia'));
  assert.ok(instance.list.innerHTML.includes('Agência Petrobras'));
  assert.ok(instance.list.innerHTML.includes('10 de dezembro de 2026'));
});

test('mod_mj_global_news: parsererror no XML ⇒ mensagem amigável; raiz segue oculta', async () => {
  const fetchImpl = () => Promise.resolve({ ok: true, text: () => Promise.resolve('<rss><channel><item><title>x</title>'), headers: { get: () => 'application/rss+xml' } });
  const { root, instance } = fakeNewsDom('/teams/x/feeds/feed.xml', { admin: 'Não foi possível ler as notícias desta fonte.' });
  bindGlobalNews(root, {}, { fetchImpl, parser: fakeParser });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(instance.hidden, true, 'raiz segue oculta');
  assert.equal(instance.admin.hidden, false, 'mensagem de administrador revelada');
  assert.equal(instance.list.innerHTML, '');
});

test('mod_mj_global_news: falha de rede ⇒ sem mensagem de administrador', async () => {
  const fetchImpl = () => Promise.reject(new Error('Failed to fetch'));
  const { root, instance } = fakeNewsDom('https://news.google.invalid/rss', { admin: 'Mensagem configurada' });
  bindGlobalNews(root, {}, { fetchImpl, parser: fakeParser });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(instance.hidden, true);
  assert.equal(instance.admin.hidden, true, 'falha de rede não revela a mensagem');
});

test('mod_mj_global_news: links do RSS fora de https são descartados', () => {
  const fixture = '<rss><channel><title>F</title><item><title>Ok</title><link>https://ok.invalid/1</link></item><item><title>Mau</title><link>javascript:alert(1)</link></item><item><title>Inseguro</title><link>http://inseguro.invalid/2</link></item><item><title>Sem link</title></item></channel></rss>';
  const items = parseRssDocument(fakeXmlParser(fixture), {});
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Ok');
  assert.equal(items[0].url, 'https://ok.invalid/1');
});

test('mod_mj_global_news: itens sem título são descartados no meio de válidos (lote 4, acréscimo 2)', () => {
  /* JSON newsapi: item do meio sem título (só link) não sobrevive. */
  const payload = {
    status: 'ok',
    articles: [
      { source: { name: 'A' }, title: 'Notícia 1', url: 'https://a.invalid/1' },
      { source: { name: 'B' }, title: '   ', url: 'https://b.invalid/2' },
      { source: { name: 'B' }, title: '<p></p>', url: 'https://b.invalid/4' },
      { source: { name: 'C' }, title: 'Notícia 3', url: 'https://c.invalid/3' }
    ]
  };
  const kept = parseNewsResponse(payload);
  assert.equal(kept.length, 2, 'só os dois com título sobrevivem');
  assert.deepEqual(kept.map((article) => article.title), ['Notícia 1', 'Notícia 3']);
  /* RSS 2.0: mesmo descarte com <title> vazio no meio de dois válidos. */
  const fixture = '<rss><channel><title>Canal</title><item><title>Primeira</title><link>https://a.invalid/1</link></item><item><title></title><link>https://b.invalid/2</link></item><item><title>   </title><link>https://e.invalid/5</link></item><item><title>Última</title><link>https://c.invalid/3</link></item></channel></rss>';
  const items = parseRssDocument(fakeXmlParser(fixture), {});
  assert.equal(items.length, 2, 'itens sem título (vazio ou só espaços) descartados');
  assert.deepEqual(items.map((item) => item.title), ['Primeira', 'Última']);
});

test('mod_mj_global_news: titleStrip remove textos do início e do fim do título (lote 4, acréscimo 5)', () => {
  const field = '- Agência Petrobras de Notícias\nAviso de Pauta - \nNota à imprensa -';
  /* Caso do pedido: prefixo e sufixo casam juntos. */
  assert.equal(stripTitleTexts('AVISO DE PAUTA - Petrobras convida X - Agência Petrobras de Notícias', field), 'Petrobras convida X', 'prefixo e sufixo saem em rodadas');
  assert.equal(stripTitleTexts('Nota à Imprensa - Y', field), 'Y');
  /* Acentos e maiúsculas não diferenciam. */
  assert.equal(stripTitleTexts('AVISO DE PAUTA —  Petrobras anuncia', 'Aviso de pauta'), 'Petrobras anuncia');
  assert.equal(stripTitleTexts('Petrobras anuncia - agência petrobras de notícias', 'Agência Petrobras de Notícias'), 'Petrobras anuncia', 'fim com acentos/caixa diferentes');
  /* O meio do título nunca é alterado. */
  assert.equal(stripTitleTexts('Petrobras cita aviso de pauta no meio', 'Aviso de pauta'), 'Petrobras cita aviso de pauta no meio');
  /* Título que ficaria vazio devolve '' (descartado pelo bind — acréscimo 6). */
  assert.equal(stripTitleTexts('AVISO DE PAUTA -', 'Aviso de Pauta'), '', 'título que fica vazio devolve vazio');
  /* Campo vazio não muda nada. */
  assert.equal(stripTitleTexts('Aviso de Pauta - Título', ''), 'Aviso de Pauta - Título');
  assert.equal(stripTitleTexts('Aviso de Pauta - Título', null), 'Aviso de Pauta - Título');
  assert.equal(stripTitleTexts('', ''), '');
  /* Linhas do textarea: aparadas e sem separadores nas pontas; vazias puladas. */
  assert.deepEqual(parseTitleStripLines('- Agência Petrobras de Notícias\n  Aviso de Pauta -  \n\n  \nNota à imprensa -'), ['Agência Petrobras de Notícias', 'Aviso de Pauta', 'Nota à imprensa'], 'linhas purificadas');
  assert.deepEqual(parseTitleStripLines('---'), [], 'linha só com separadores é descartada');
  /* Dois-pontos como separador (ex.: pauta interna). */
  assert.equal(stripTitleTexts('Aviso de pauta: Petrobras publica edital', 'Aviso de Pauta'), 'Petrobras publica edital');
});

test('mod_mj_global_news: bind aplica ordem por data + titleStrip + descarte de vazios + pagesize (lote 4, acréscimos 3–6)', async () => {
  /* Feed com datas fora de ordem, um 'AVISO DE PAUTA -' puro (some) e
   * textos de prefixo/sufixo: o bind entregar as 2 mais recentes, limpas. */
  const feed = JSON.stringify({
    status: 'ok',
    articles: [
      { source: { name: 'A' }, title: 'Mais antiga - Agência Petrobras de Notícias', url: 'https://a.invalid/1', publishedAt: '2026-12-01T10:00:00Z' },
      { source: { name: 'A' }, title: 'AVISO DE PAUTA -', url: 'https://a.invalid/2', publishedAt: '2026-12-10T10:00:00Z' },
      { source: { name: 'A' }, title: 'AVISO DE PAUTA - Mais nova', url: 'https://a.invalid/3', publishedAt: '2026-12-09T10:00:00Z' },
      { source: { name: 'A' }, title: 'Do meio', url: 'https://a.invalid/4', publishedAt: '2026-12-05T10:00:00Z' }
    ]
  });
  const fetchImpl = () => Promise.resolve({ ok: true, text: () => Promise.resolve(feed), headers: { get: () => 'application/json' } });
  const { root, instance } = fakeNewsDom('/teams/x/feeds/feed.json', { pagesize: 2, titleStrip: 'Aviso de Pauta\nAgência Petrobras de Notícias' });
  bindGlobalNews(root, {}, { fetchImpl, parser: fakeParser });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const html = instance.list.innerHTML;
  assert.equal(instance.hidden, false, 'raiz revelada');
  const count = (html.match(/<article class="mod-mj-global-news__item">/g) ?? []).length;
  assert.equal(count, 2, 'o vazio descartado deixa 3 válidos e o limite 2 preenche com notícias válidas');
  assert.ok(html.includes('Mais nova'), 'a mais recente exibida vem limpa (título sem prefixo)');
  assert.ok(!html.includes('AVISO DE PAUTA'), 'prefixo removido');
  assert.ok(!html.includes('AVISO'), 'notícia só com o texto removido não aparece');
  /* Render expõe os textos na raiz (quebras de linha ficam no atributo, o
   * HTML preserva); vazio não emite o atributo. */
  const markup = module.render({ settings: { ...module.settings, endpoint: '/teams/x/feeds/feed.json', titleStrip: 'Aviso de Pauta - \n- Agência Petrobras de Notícias' } });
  assert.match(markup, /data-news-titlestrip="Aviso de Pauta - \n- Agência Petrobras de Notícias"/, 'textos na raiz');
  const noStrip = module.render({ settings: { ...module.settings, endpoint: '/teams/x/feeds/feed.json', titleStrip: '' } });
  assert.ok(!noStrip.includes('data-news-titlestrip'), 'sem atributo quando vazio');
  /* Defaults XML = settings (parâmetro novo, default vazio). */
  const manifest = parseJoomlaManifest(xml, manifestOptions);
  const byName = Object.fromEntries(manifest.params.map((param) => [param.name, param.default]));
  assert.equal(byName.titleStrip, module.settings.titleStrip, 'default do XML = settings');
});

test('mod_mj_global_news: pagesize limita a exibição em qualquer fonte (lote 4, acréscimo 3)', async () => {
  /* Render expõe o limite na raiz (faixa 3–100 já validada). */
  const html = module.render({ settings: { ...module.settings, endpoint: '/teams/x/feeds/feed.json', pagesize: 4 } });
  assert.match(html, /data-news-pagesize="4"/, 'limite na raiz');
  assert.match(module.render({ settings: { ...module.settings, endpoint: '/teams/x/feeds/feed.json', pagesize: 999 } }), /data-news-pagesize="100"/, 'acima do máximo usa 100');
  assert.match(module.render({ settings: { ...module.settings, endpoint: '/teams/x/feeds/feed.json', pagesize: 2 } }), /data-news-pagesize="3"/, 'abaixo do mínimo usa 3');
  /* Bind: 10 itens no feed, pagesize 4 ⇒ apenas 4 renderizados. */
  const articles = Array.from({ length: 10 }, (_, index) => ({ source: { name: 'A' }, title: `Notícia ${index + 1}`, url: `https://a.invalid/${index + 1}` }));
  const feed = JSON.stringify({ status: 'ok', articles });
  const fetchImpl = () => Promise.resolve({ ok: true, text: () => Promise.resolve(feed), headers: { get: () => 'application/json' } });
  const { root, instance } = fakeNewsDom('/teams/x/feeds/feed.json', { pagesize: 4 });
  bindGlobalNews(root, {}, { fetchImpl, parser: fakeParser });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(instance.hidden, false, 'raiz revelada');
  const count = (instance.list.innerHTML.match(/<article class="mod-mj-global-news__item">/g) ?? []).length;
  assert.equal(count, 4, 'pagesize 4 corta os 10 itens em 4');
  assert.ok(instance.list.innerHTML.includes('Notícia 4'), 'último exibido é o 4º');
  assert.ok(!instance.list.innerHTML.includes('Notícia 5'), '5º em diante ficam fora');
  /* Mesma fonte com RSS também é limitada. */
  const rssFeed = `<rss><channel><title>C</title>${Array.from({ length: 10 }, (_, index) => `<item><title>R${index + 1}</title><link>https://r.invalid/${index + 1}</link></item>`).join('')}</channel></rss>`;
  const rssFetch = () => Promise.resolve({ ok: true, text: () => Promise.resolve(rssFeed), headers: { get: () => 'application/rss+xml' } });
  const rssDom = fakeNewsDom('/teams/x/feeds/feed.xml', { pagesize: 4 });
  bindGlobalNews(rssDom.root, {}, { fetchImpl: rssFetch, parser: fakeParser });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal((rssDom.instance.list.innerHTML.match(/<article/g) ?? []).length, 4, 'RSS também limitado pelo pagesize');
  /* Sem o atributo (instância antiga): não limita. */
  const openDom = fakeNewsDom('/teams/x/feeds/feed.json');
  bindGlobalNews(openDom.root, {}, { fetchImpl, parser: fakeParser });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal((openDom.instance.list.innerHTML.match(/<article/g) ?? []).length, 10, 'sem data-news-pagesize mantém tudo');
});

test('mod_mj_global_news: bind SEM fetchImpl usa globalThis.fetch corrigido (lote 4, acréscimo 1)', async () => {
  /* Defeito do site real (10/12): a expressão antiga chamava
   * fetch(undefined) na hora e guardava a Promise; doFetch(...) lançava
   * TypeError e o catch silencioso ocultava o módulo. Corrigido: sem
   * fetchImpl, o bind só monta a função e chama globalThis.fetch quando a
   * busca acontece — com a URL certa. */
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = (url, options) => {
    calls.push({ url, options });
    return Promise.resolve({ ok: true, text: () => Promise.resolve(JSON.stringify({ status: 'ok', articles: [{ source: { name: 'A' }, title: 'Notícia global', url: 'https://a.invalid/1' }] })), headers: { get: () => 'application/json' } });
  };
  try {
    const { root, instance } = fakeNewsDom('/teams/camap-agp/SiteAssets/minijoomla/feeds/agencia-petrobras.json');
    bindGlobalNews(root, {}, { parser: fakeParser });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(calls.length, 1, 'globalThis.fetch chamado uma vez');
    assert.equal(calls[0].url, '/teams/camap-agp/SiteAssets/minijoomla/feeds/agencia-petrobras.json', 'a URL do data-news-url é a buscada');
    assert.equal(calls[0].options.credentials, 'same-origin', 'credenciais da mesma origem para arquivo do site');
    assert.equal(instance.hidden, false, 'raiz revelada com os itens');
    assert.ok(instance.list.innerHTML.includes('Notícia global'), 'item montado');
  } finally {
    if (realFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = realFetch;
  }
});

test('mod_mj_global_news: ordem por data (mais nova primeiro; sem data no fim) antes do limite (lote 4, acréscimo 4a)', () => {
  /* Função pura: datas fora de ordem ficam descrescentes; sem data no fim,
   * mantendo a ordem original entre si (ordenação estável). */
  const articles = [
    { title: 'A', publishedAt: '2026-12-01T10:00:00Z' },
    { title: 'B', publishedAt: '2026-12-10T10:00:00Z' },
    { title: 'C-sem-data', publishedAt: '' },
    { title: 'D', publishedAt: '2026-12-05T10:00:00Z' },
    { title: 'E-invalida', publishedAt: 'nao-data' }
  ];
  const sorted = sortArticlesByDateDesc(articles);
  assert.deepEqual(sorted.map((article) => article.title), ['B', 'D', 'A', 'C-sem-data', 'E-invalida'], 'mais nova primeiro, sem data no fim em ordem original');
  /* A lista original não é mutada. */
  assert.deepEqual(articles.map((article) => article.title), ['A', 'B', 'C-sem-data', 'D', 'E-invalida']);
  assert.deepEqual(sortArticlesByDateDesc([]), []);
});

test('mod_mj_global_news: defaults XML = settings inclui sourceName e adminMessage', () => {
  const manifest = parseJoomlaManifest(xml, manifestOptions);
  const byName = Object.fromEntries(manifest.params.map((param) => [param.name, param.default]));
  assert.equal(byName.sourceName, module.settings.sourceName);
  assert.equal(byName.adminMessage, module.settings.adminMessage);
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

test('mod_mj_global_news 0.3.1: resumo que só repete título e fonte some; sem imagem, nenhum retângulo', async () => {
  /* Forma real do RSS do Google Notícias (10/12): descrição = <a>título</a> + nome do veículo, sem imagem. */
  const titulo = 'AVISO DE PAUTA - Petrobras convida para evento de entrega de melhorias - Agência Petrobras de Notícias';
  const descricao = 'Petrobras convida para evento de entrega de melhorias - Agência Petrobras de Notícias  Agência Petrobras de Notícias';
  assert.equal(isRedundantDescription(descricao, { titles: [titulo, 'Petrobras convida para evento de entrega de melhorias'], source: 'Agência Petrobras', stripLines: ['Agência Petrobras de Notícias', 'Aviso de Pauta'] }), true, 'resumo do Google é redundante');
  assert.equal(isRedundantDescription('A estatal anunciou hoje investimentos de R$ 10 bilhões em novas plataformas no pré-sal.', { titles: ['Petrobras anuncia investimentos'], source: 'Agência' }), false, 'resumo de verdade fica');
  assert.equal(isRedundantDescription('', { titles: ['X'] }), true, 'vazio é redundante');
  const feed = JSON.stringify({ status: 'ok', articles: [
    { source: { name: 'Agência Petrobras' }, title: titulo, url: 'https://a.invalid/1', publishedAt: '2026-12-10T12:00:00Z', description: titulo + '  Agência Petrobras de Notícias' },
    { source: { name: 'Agência Petrobras' }, title: 'Petrobras anuncia investimentos', url: 'https://a.invalid/2', publishedAt: '2026-12-09T12:00:00Z', description: 'A estatal anunciou hoje investimentos de R$ 10 bilhões em novas plataformas no pré-sal.' }
  ] });
  const fetchImpl = () => Promise.resolve({ ok: true, text: () => Promise.resolve(feed), headers: { get: () => 'application/json' } });
  const { root, instance } = fakeNewsDom('/teams/x/feeds/feed.json', { pagesize: 4, titleStrip: 'Agência Petrobras de Notícias\nAviso de Pauta' });
  bindGlobalNews(root, {}, { fetchImpl, parser: fakeParser });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const html = instance.list.innerHTML;
  assert.equal((html.match(/mod-mj-global-news__description/g) ?? []).length, 1, 'só o resumo de verdade aparece');
  assert.ok(html.includes('A estatal anunciou hoje'), 'resumo real exibido');
  assert.ok(!html.includes('__image--empty') && !html.includes('<img'), 'sem imagem ⇒ nenhum espaço de imagem');
});
