import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';

const moduleDirectory = fileURLToPath(new URL('.', import.meta.url));
const extensionRoot = join(moduleDirectory, '..', '..', 'extensions', 'exemplos-spfx');

const { default: module, buildNewsUrl, normalizePagesize, normalizeSources, normalizeArticle, parseNewsResponse, formatPublishedDate, bindGlobalNews, normalizeEndpoint, stripTags, parseRssDocument, parseFeedPayload } = await import(pathToFileURL(join(extensionRoot, 'modules', 'mod_mj_global_news', 'module.js')).href);
const { parseXml } = await import(pathToFileURL(join(moduleDirectory, '..', '..', 'src', 'libraries', 'vendor', 'parse-xml', 'parse-xml.js')).href);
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
function fakeNewsDom(url, { tiles = false, source = '', admin = '' } = {}) {
  const children = { list: { innerHTML: '' } };
  if (admin) children.admin = { hidden: true, removeAttribute(name) { if (name === 'hidden') this.hidden = false; } };
  const instance = {
    hidden: true,
    attributes: { 'data-news-url': url, 'data-news-kind': url.startsWith('/') ? 'site' : 'https', ...(source ? { 'data-news-source': source } : {}) },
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
