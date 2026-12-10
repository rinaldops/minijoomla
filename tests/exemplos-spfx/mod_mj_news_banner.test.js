import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const moduleDir = join(root, 'extensions', 'exemplos-spfx', 'modules', 'mod_mj_news_banner');

const mod = await import('file://' + join(moduleDir, 'module.js').replace(/\\/g, '/'));
const {
  default: modMjNewsBanner, selectBannerArticles, bannerItem, longDate, renderNewsBanner
} = mod;

const xmlText = readFileSync(join(moduleDir, 'mod_mj_news_banner.xml'), 'utf8');
const cssText = readFileSync(join(root, 'extensions', 'exemplos-spfx', 'media', 'mod_mj_news_banner', 'css', 'news-banner.css'), 'utf8');
const { parseJoomlaManifest } = await import('file://' + join(root, 'src', 'libraries', 'minijoomla', 'application', 'joomla-manifest.js').replace(/\\/g, '/'));

const descriptor = parseJoomlaManifest(xmlText, {
  baseUrl: '/sites/example/SiteAssets/packages/exemplos-spfx',
  manifestPath: 'modules/mod_mj_news_banner/mod_mj_news_banner.xml'
});

test('XML valido no parser real', () => {
  assert.equal(descriptor.key, 'mod_mj_news_banner');
  assert.equal(descriptor.type, 'Module');
  assert.equal(descriptor.version, '0.3.0');
});

test('defaults do XML = settings do module.js', () => {
  for (const definition of modMjNewsBanner.settingsSchema) {
    const xmlParam = descriptor.params.find((param) => param.name === definition.name);
    assert.ok(xmlParam, `parametro ${definition.name} existe no XML`);
    const xmlDefault = typeof xmlParam.default === 'boolean' ? (xmlParam.default ? '1' : '0') : String(xmlParam.default ?? '');
    assert.equal(xmlDefault, String(modMjNewsBanner.settings[definition.name] ?? ''), `default de ${definition.name} igual`);
  }
});

function fixtureArticles() {
  return [
    { id: 201, title: 'Seminário de inovação <script>alert(1)</script>', alias: 'seminario-inovacao', introtext: '<p>Programação completa do seminário.</p>', categoryAlias: 'noticias', publishUp: '2026-12-07T09:00:00Z', created: '2026-12-07T09:00:00Z', attribsJson: JSON.stringify({ images: { image_intro: 'https://exemplo.invalid/a.jpg' }, urls: { urla: 'https://exemplo.invalid/seminario' } }) },
    { id: 202, title: 'Comitê se reúne em dezembrão', alias: 'comite-dezembro', introtext: 'Pauta da reunião mensal.', categoryAlias: 'noticias', publishUp: '2026-12-03T08:00:00Z', created: '2026-12-03T08:00:00Z', attribsJson: JSON.stringify({ images: { image_intro: 'javascript:alert(1)' } }) },
    { id: 203, title: 'Balanço do ano', alias: 'balanco-do-ano', introtext: 'Números do fechamento.', categoryAlias: 'outra', publishUp: '2026-12-08T07:00:00Z', created: '2026-12-08T07:00:00Z', attribsJson: '' },
    { id: 204, title: 'Sem data antiga', alias: 'sem-titulo', introtext: 'x', categoryAlias: 'noticias', publishUp: '2026-12-06T10:00:00Z', created: '2026-12-06T10:00:00Z', attribsJson: '' }
  ];
}

const CONTEXT = { articleLink: (alias) => `#/article/${alias}`, timezone: 'America/Sao_Paulo' };

test('selectBannerArticles filtra categoria, limita 3-20, mais recentes primeiro', () => {
  const selected = selectBannerArticles({ settings: { categoryAlias: 'noticias', numberItems: '6' }, articles: fixtureArticles() });
  assert.deepEqual(selected.map((a) => a.id), [201, 204, 202], 'mais recentes primeiro dentro da categoria');
  const unfiltered = selectBannerArticles({ settings: {}, articles: fixtureArticles() });
  assert.equal(unfiltered.length, 4, 'sem alias = todas as categorias');
  const clampLow = selectBannerArticles({ settings: { numberItems: '1' }, articles: fixtureArticles() });
  assert.equal(clampLow.length, 3, 'minimo 3 itens');
});

test('bannerItem mapeia artigo para item do banner com sanitizacao', () => {
  const first = bannerItem(fixtureArticles()[0]);
  const second = bannerItem(fixtureArticles()[1]);
  const third = bannerItem(fixtureArticles()[2]);
  assert.equal(first.title, 'Seminário de inovação <script>alert(1)</script>');
  assert.equal(first.description, 'Programação completa do seminário.');
  assert.equal(first.imageUrl, 'https://exemplo.invalid/a.jpg');
  assert.equal(first.linkUrl, 'https://exemplo.invalid/seminario');
  assert.equal(second.imageUrl, '', 'imagem javascript: descartada');
  assert.equal(third.linkUrl, '', 'sem Link A');
});

test('bannerItem: imagem embutida no texto aparece quando image_intro esta vazio', () => {
  const article = {
    id: 210, title: 'Seminário com foto no texto', alias: 'seminario-foto-texto', categoryAlias: 'noticias',
    publishUp: '2026-12-07T09:00:00Z', created: '2026-12-07T09:00:00Z', attribsJson: '',
    introtext: '<p>O evento ocorreu em dezembro. <img src="/teams/camap-agp/SiteAssets/minijoomla/uploads/img-51d1.jpg" alt="Auditório lotado"></p>', fulltext: ''
  };
  const item = bannerItem(article);
  assert.equal(item.imageUrl, '/teams/camap-agp/SiteAssets/minijoomla/uploads/img-51d1.jpg', 'primeira <img> do introtext vira a imagem');
  assert.equal(item.imageAlt, 'Auditório lotado', 'alt da <img> embutida');
});

test('bannerItem: image_intro declarado vence a <img> do texto', () => {
  const article = {
    id: 211, title: 'Com image_intro', alias: 'com-image-intro', categoryAlias: 'noticias',
    publishUp: '2026-12-08T09:00:00Z', created: '2026-12-08T09:00:00Z',
    attribsJson: JSON.stringify({ images: { image_intro: '/uploads/intro.jpg', image_intro_alt: 'Intro da capa' } }),
    introtext: '<p>Texto com <img src="/uploads/no-texto.jpg" alt="Não deve ser usada"></p>', fulltext: ''
  };
  const item = bannerItem(article);
  assert.equal(item.imageUrl, '/uploads/intro.jpg', 'image_intro declarado vence');
  assert.equal(item.imageAlt, 'Intro da capa');
});

test('bannerItem: data-src nao e lido como src; entidades ⇒ sem imagem', () => {
  const lazy = bannerItem({
    id: 212, title: 'Só data-src', alias: 'so-data-src', categoryAlias: 'noticias',
    publishUp: '2026-12-08T10:00:00Z', created: '2026-12-08T10:00:00Z', attribsJson: '',
    introtext: '<p><img data-src="/uploads/lazy.jpg" alt="carregamento tardio"></p>', fulltext: ''
  });
  assert.equal(lazy.imageUrl, '', 'data-src nunca vira src');
  assert.equal(lazy.imageAlt, '');
  const hostile = bannerItem({
    id: 213, title: 'Entidade hostil', alias: 'entidade-hostil', categoryAlias: 'noticias',
    publishUp: '2026-12-08T11:00:00Z', created: '2026-12-08T11:00:00Z', attribsJson: '',
    introtext: '<p><img src="&#106;avascript:alert(1)" alt="x"></p>', fulltext: ''
  });
  assert.equal(hostile.imageUrl, '', 'entidade decodificada e recusada pelo safeUrl');
  assert.equal(hostile.imageAlt, '');
});

test('bannerItem: sem imagem em lugar nenhum ⇒ sem <img> no banner', () => {
  const articles = [{
    id: 214, title: 'Sem imagem', alias: 'sem-imagem', categoryAlias: 'noticias',
    publishUp: '2026-12-08T12:00:00Z', created: '2026-12-08T12:00:00Z', attribsJson: '',
    introtext: 'Somente texto.', fulltext: ''
  }];
  const html = renderNewsBanner({ settings: { ...modMjNewsBanner.settings, categoryAlias: 'noticias', numberItems: '3' }, articles, ...CONTEXT });
  assert.ok(!html.includes('<img'), 'sem imagem real nao renderiza <img>');
  assert.ok(html.includes('mod-mj-news-banner__image--empty'), 'fallback de imagem vazia');
});

test('bannerItem: introtext vazio cai no fulltext para a imagem', () => {
  const item = bannerItem({
    id: 215, title: 'Foto no fulltext', alias: 'foto-fulltext', categoryAlias: 'noticias',
    publishUp: '2026-12-08T13:00:00Z', created: '2026-12-08T13:00:00Z', attribsJson: '',
    introtext: '', fulltext: '<p><img src="/uploads/full.jpg" alt="Do texto completo"></p>'
  });
  assert.equal(item.imageUrl, '/uploads/full.jpg');
  assert.equal(item.imageAlt, 'Do texto completo');
});

test('longDate formata data por extenso em pt-BR e devolve vazio para invalida', () => {
  assert.equal(longDate('', 'America/Sao_Paulo'), '');
  assert.equal(longDate('lixo', 'America/Sao_Paulo'), '');
  assert.ok(/dezembro|December/.test(longDate('2026-12-07T09:00:00Z', 'America/Sao_Paulo')));
});

test('render gera banner com overlay Link A e lista lateral', () => {
  const html = renderNewsBanner({ settings: { ...modMjNewsBanner.settings, categoryAlias: 'noticias' }, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(html.includes('data-mj-module="mod_mj_news_banner"'));
  assert.ok(html.includes('target="_blank"'), 'Link A externo em nova aba');
  assert.ok(html.includes('role="tablist"'));
  assert.ok(html.includes('mod-mj-news-banner__card--selected'));
  assert.ok(!html.includes('<script>'));
});

test('render com titleLink=0 aponta o titulo para a rota do artigo', () => {
  const html = renderNewsBanner({ settings: { ...modMjNewsBanner.settings, categoryAlias: 'noticias', titleLink: '0' }, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(html.includes('href="#/article/'), 'rota do artigo como destino');
  assert.ok(!html.includes('target="_blank"'));
});

test('render sem artigos devolve string vazia', () => {
  assert.equal(renderNewsBanner({ settings: modMjNewsBanner.settings, articles: [], ...CONTEXT }), '');
  assert.equal(renderNewsBanner({ settings: { ...modMjNewsBanner.settings, categoryAlias: 'inexistente' }, articles: fixtureArticles(), ...CONTEXT }), '');
});

test('render escapa titulo e descricao com <script>', () => {
  const html = renderNewsBanner({ settings: { ...modMjNewsBanner.settings, categoryAlias: 'noticias' }, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('Seminário de inovação &lt;script&gt;alert(1)&lt;/script&gt;'));
});

/* ---- DOM falso: so o que o bind usa ---- */

function fakeElement(classes = [], attributes = {}) {
  const element = {
    _classes: new Set(classes),
    attributes: { ...attributes },
    listeners: {},
    innerText: '',
    ownerDocument: { defaultView: { matchMedia: () => ({ matches: false }) } },
    get className() { return [...element._classes].join(' '); },
    set className(value) { element._classes = new Set(String(value).split(/\s+/).filter(Boolean)); },
    get textContent() { return element.innerText; },
    set textContent(value) { element.innerText = String(value); },
    getAttribute(name) { return element.attributes[name] ?? null; },
    setAttribute(name, value) { element.attributes[name] = String(value); },
    removeAttribute(name) { delete element.attributes[name]; },
    addEventListener(type, handler) { (element.listeners[type] ??= []).push(handler); },
    removeEventListener(type, handler) { element.listeners[type] = (element.listeners[type] ?? []).filter((h) => h !== handler); },
    contains() { return true; },
    focus() { element.focused = true; }
  };
  element.classList = {
    toggle: (name, force) => {
      const has = element._classes.has(name);
      const shouldHave = force === undefined ? !has : Boolean(force);
      if (shouldHave) element._classes.add(name);
      else element._classes.delete(name);
    }
  };
  return element;
}

function fakeRoot(html) {
  const rawItems = html.match(/data-mj-items="([^"]*)"/)?.[1] ?? '[]';
  const decode = (value) => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const items = JSON.parse(decode(rawItems));
  const cardCount = (html.match(/class="mod-mj-news-banner__card(?![a-z-])/g) ?? []).length;
  const cards = [];
  for (let index = 0; index < cardCount; index += 1) {
    const card = fakeElement(['mod-mj-news-banner__card', ...(index === 0 ? ['mod-mj-news-banner__card--selected'] : [])], { 'data-mj-index': String(index) });
    cards.push(card);
  }
  const title = fakeElement(['mod-mj-news-banner__title']);
  title.attributes.href = html.match(/mod-mj-news-banner__title" href="([^"]*)"/)?.[1] ?? '#';
  title.innerText = items[0]?.title ?? '';
  const image = fakeElement(['mod-mj-news-banner__image']);
  image.attributes.src = '';
  const root = fakeElement(['mod-mj-news-banner'], {
    'data-mj-module': 'mod_mj_news_banner',
    // Como um navegador real: getAttribute devolve o valor com entidades decodificadas.
    'data-mj-items': decode(rawItems),
    'data-mj-link-a': /data-mj-link-a="1"/.test(html) ? '1' : '0'
  });
  root.querySelectorAll = (selector) => (selector === '[data-mj-module="mod_mj_news_banner"]' ? [root] : selector === '.mod-mj-news-banner__card' ? [...cards] : selector === '.mod-mj-news-banner__title' ? [title] : selector === '.mod-mj-news-banner__image' ? [image] : []);
  root.querySelector = (selector) => root.querySelectorAll(selector)[0] ?? null;
  root.cards = cards;
  root.title = title;
  root.image = image;
  return root;
}

test('bind devolve funcao de limpeza e nao lanca sem instancias', () => {
  const emptyRoot = { querySelectorAll: () => [] };
  const cleanup = modMjNewsBanner.bind(emptyRoot, CONTEXT);
  assert.equal(typeof cleanup, 'function');
  cleanup();
});

test('bind seleciona card por clique e atualiza overlay; limpeza desliga listeners', () => {
  const articles = selectBannerArticles({ settings: { categoryAlias: 'noticias' }, articles: fixtureArticles() });
  const html = renderNewsBanner({ settings: { ...modMjNewsBanner.settings, categoryAlias: 'noticias' }, articles: fixtureArticles(), ...CONTEXT });
  const dom = fakeRoot(html);
  // Contrato do host: o bind recebe { webUrl, link, articleLink, ... } — sem os artigos.
  const cleanup = modMjNewsBanner.bind(dom, { ...CONTEXT });
  const card = dom.cards[dom.cards.length - 1];
  card.listeners.click[0]({ key: 'click' });
  assert.ok(card.className.includes('mod-mj-news-banner__card--selected'), 'card clicado fica selecionado');
  assert.equal(dom.title.textContent, 'Comitê se reúne em dezembrão', 'titulo do overlay atualizado');
  assert.equal(dom.title.getAttribute('href'), '#/article/comite-dezembro', 'href do overlay para rota do artigo');
  cleanup();
  // Depois da limpeza o listener foi removido: um novo clique no card 0 não
  // pode mudar a seleção, nem o título, nem o href do overlay.
  const titleBefore = dom.title.textContent;
  const hrefBefore = dom.title.getAttribute('href');
  const selectedBefore = [...dom.cards].map((c) => c.className.includes('mod-mj-news-banner__card--selected'));
  const clickHandlers = [...dom.cards[0].listeners.click];
  dom.cards[0].listeners.click = [];
  for (const handler of clickHandlers) handler({ key: 'click' });
  assert.deepEqual([...dom.cards].map((c) => c.className.includes('mod-mj-news-banner__card--selected')), selectedBefore, 'selecao nao muda sem listeners');
  assert.equal(dom.title.textContent, titleBefore, 'titulo do overlay nao muda sem listeners');
  assert.equal(dom.title.getAttribute('href'), hrefBefore, 'href do overlay nao muda sem listeners');
  // O card do comite continua selecionado (estado do clique anterior a limpeza).
  assert.ok(dom.cards[dom.cards.length - 1].className.includes('mod-mj-news-banner__card--selected'));
});

test('bind: setas do teclado movem a selecao', () => {
  const articles = selectBannerArticles({ settings: { categoryAlias: 'noticias' }, articles: fixtureArticles() });
  const html = renderNewsBanner({ settings: { ...modMjNewsBanner.settings, categoryAlias: 'noticias' }, articles: fixtureArticles(), ...CONTEXT });
  const dom = fakeRoot(html);
  const cleanup = modMjNewsBanner.bind(dom, { ...CONTEXT });
  dom.cards[0].listeners.keydown[0]({ key: 'ArrowDown', preventDefault: () => {} });
  assert.ok(dom.cards[1].className.includes('mod-mj-news-banner__card--selected'), 'seta move para o proximo card');
  cleanup();
});

test('CSS sem url(, @import, !important; seletores comecam pela raiz', () => {
  assert.ok(!cssText.includes('url('));
  assert.ok(!cssText.includes('@import'));
  assert.ok(!cssText.includes('!important'));
  for (const line of cssText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed === '}' || trimmed === '},') continue;
    if (trimmed.endsWith('{')) {
      const selector = trimmed.replace(/\{$/, '').trim();
      if (selector.startsWith('@media')) continue;
      if (selector) assert.ok(selector.startsWith('.mod-mj-news-banner'), `seletor fora da raiz: ${selector}`);
    }
  }
});
