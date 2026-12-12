import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const moduleDir = join(root, 'extensions', 'exemplos-spfx', 'modules', 'mod_mj_news');

const mod = await import('file://' + join(moduleDir, 'module.js').replace(/\\/g, '/'));
const {
  default: modMjNews, selectNews, newsCard, clampNumber, validHeight, shortDate, reorderElements, renderNews
} = mod;

const xmlText = readFileSync(join(moduleDir, 'mod_mj_news.xml'), 'utf8');
const cssText = readFileSync(join(root, 'extensions', 'exemplos-spfx', 'media', 'mod_mj_news', 'css', 'news.css'), 'utf8');
const { parseJoomlaManifest } = await import('file://' + join(root, 'src', 'libraries', 'minijoomla', 'application', 'joomla-manifest.js').replace(/\\/g, '/'));

const descriptor = parseJoomlaManifest(xmlText, {
  baseUrl: '/sites/example/SiteAssets/packages/exemplos-spfx',
  manifestPath: 'modules/mod_mj_news/mod_mj_news.xml'
});

test('XML valido no parser real', () => {
  assert.equal(descriptor.key, 'mod_mj_news');
  assert.equal(descriptor.type, 'Module');
  assert.equal(descriptor.version, '0.4.0');
  assert.ok(descriptor.styles.length === 1, 'CSS do modulo declarado no media');
});

test('defaults do XML = settings do module.js', () => {
  for (const definition of modMjNews.settingsSchema) {
    const xmlParam = descriptor.params.find((param) => param.name === definition.name);
    assert.ok(xmlParam, `parametro ${definition.name} existe no XML`);
    const xmlDefault = typeof xmlParam.default === 'boolean' ? (xmlParam.default ? '1' : '0') : String(xmlParam.default ?? '');
    assert.equal(xmlDefault, String(modMjNews.settings[definition.name] ?? ''), `default de ${definition.name} igual`);
  }
});

function fixtureArticles() {
  return [
    { id: 301, title: 'Plano diretor publicado <script>alert(1)</script>', alias: 'plano-diretor', introtext: '<p>Detalhes do plano diretor.</p>', categoryAlias: 'noticias', featured: true, publishUp: '2026-12-08T07:00:00Z', created: '2026-12-08T07:00:00Z', authorAlias: 'Pessoa Exemplo 1', attribsJson: JSON.stringify({ images: { image_intro: 'https://exemplo.invalid/p1.jpg' }, urls: { urla: 'https://exemplo.invalid/plano' } }) },
    { id: 302, title: 'Destaques de novembro', alias: 'destaques-novembro', introtext: 'Resumo do mes.', categoryAlias: 'noticias', featured: false, publishUp: '2026-12-05T09:00:00Z', created: '2026-12-05T09:00:00Z', authorAlias: 'Pessoa Exemplo 2', attribsJson: JSON.stringify({ images: { image_intro: 'javascript:alert(1)' } }) },
    { id: 303, title: 'Nota da engenharia', alias: 'nota-engenharia', introtext: 'Nota técnica.', categoryAlias: 'engenharia', featured: false, publishUp: '2026-12-07T12:00:00Z', created: '2026-12-07T12:00:00Z', author: 'Pessoa Exemplo 3', attribsJson: '' },
    { id: 304, title: 'Edital em destaque', alias: 'edital-destaque', introtext: 'Edital publicado.', categoryAlias: 'noticias', featured: true, publishUp: '2026-12-01T08:00:00Z', created: '2026-12-01T08:00:00Z', authorAlias: 'Pessoa Exemplo 1', attribsJson: JSON.stringify({ urls: { urla: 'javascript:alert(1)' } }) }
  ];
}

const CONTEXT = { articleLink: (alias) => `#/article/${alias}`, timezone: 'America/Sao_Paulo', categories: [
  { id: '1', title: 'Notícias', alias: 'noticias' }, { id: '2', title: 'Engenharia', alias: 'engenharia' }
] };

test('selectNews: all/featured/category, mais recentes primeiro, maxNews', () => {
  const all = selectNews({ settings: { source: 'all', maxNews: '10' }, articles: fixtureArticles() });
  assert.deepEqual(all.map((a) => a.id), [301, 303, 302, 304], 'mais recentes primeiro');
  const featured = selectNews({ settings: { source: 'featured' }, articles: fixtureArticles() });
  assert.deepEqual(featured.map((a) => a.id), [301, 304], 'somente destaques');
  const category = selectNews({ settings: { source: 'category', categoryAliases: 'engenharia' }, articles: fixtureArticles() });
  assert.deepEqual(category.map((a) => a.id), [303], 'categoria por alias');
  const multi = selectNews({ settings: { source: 'category', categoryAliases: 'noticias, engenharia' }, articles: fixtureArticles() });
  assert.equal(multi.length, 4, 'multiplos aliases por virgula');
  const limited = selectNews({ settings: { source: 'all', maxNews: '2' }, articles: fixtureArticles() });
  assert.equal(limited.length, 2, 'maxNews limita');
  const invalid = selectNews({ settings: { source: 'estranho' }, articles: fixtureArticles() });
  assert.equal(invalid.length, 4, 'source invalido cai em all');
});

test('clampNumber e validHeight', () => {
  assert.equal(clampNumber('3', 2, 1, 5), 3);
  assert.equal(clampNumber('99', 2, 1, 5), 5, 'clamp no maximo');
  assert.equal(clampNumber('0', 2, 1, 5), 1, 'clamp no minimo');
  assert.equal(clampNumber('abc', 2, 1, 5), 2, 'fallback');
  assert.equal(validHeight('320px'), '320px');
  assert.equal(validHeight('100%'), '100%');
  assert.equal(validHeight('80vh'), '80vh');
  assert.equal(validHeight('calc(100vh - 60px)'), 'calc(100vh - 60px)');
  assert.equal(validHeight('javascript:x'), '100%', 'altura valida cai no padrao');
  assert.equal(validHeight('', 'auto'), 'auto');
});

test('newsCard: mapeia artigo com Link A, imagem, autor e rota; javascript: descartado', () => {
  const [card1, card2, card3, card4] = fixtureArticles().map((a) => newsCard(a, CONTEXT, CONTEXT.categories));
  assert.equal(card1.linkUrl, 'https://exemplo.invalid/plano', 'Link A valido');
  assert.equal(card1.articleUrl, '#/article/plano-diretor');
  assert.equal(card1.author, 'Pessoa Exemplo 1');
  assert.equal(card1.category, 'Notícias', 'titulo da categoria');
  assert.equal(card2.imageUrl, '', 'imagem javascript: descartada');
  assert.equal(card3.author, 'Pessoa Exemplo 3', 'author com fallback author');
  assert.equal(card4.linkUrl, '', 'Link A javascript: descartado');
  assert.equal(card4.articleUrl, '#/article/edital-destaque', 'sem Link A usa a rota do artigo');
  assert.equal(card1.description, 'Detalhes do plano diretor.', 'resumo em texto puro');
});

test('newsCard: imagem embutida no texto aparece quando image_intro esta vazio', () => {
  const article = {
    id: 305, title: 'Evento com foto no texto', alias: 'evento-foto-texto', categoryAlias: 'noticias',
    publishUp: '2026-12-09T09:00:00Z', created: '2026-12-09T09:00:00Z', authorAlias: 'Pessoa Exemplo 1', attribsJson: '',
    introtext: '<p>A programmeção completa. <img src="/teams/camap-agp/SiteAssets/minijoomla/uploads/img-7c2e.jpg" alt="Palestrante no palco"></p>', fulltext: ''
  };
  const card = newsCard(article, CONTEXT, CONTEXT.categories);
  assert.equal(card.imageUrl, '/teams/camap-agp/SiteAssets/minijoomla/uploads/img-7c2e.jpg', 'primeira <img> do introtext');
  assert.equal(card.imageAlt, 'Palestrante no palco', 'alt da <img> embutida');
});

test('newsCard: image_intro declarado vence a <img> do texto', () => {
  const article = {
    id: 306, title: 'Com image_intro', alias: 'com-image-intro', categoryAlias: 'noticias',
    publishUp: '2026-12-09T10:00:00Z', created: '2026-12-09T10:00:00Z', authorAlias: '', attribsJson: '',
    introtext: '', fulltext: '',
    attribsJson: JSON.stringify({ images: { image_intro: '/uploads/capa.jpg', image_intro_alt: 'Capa declarada' } })
  };
  article.introtext = '<p><img src="/uploads/no-texto.jpg" alt="Não deve ser usada"></p>';
  const card = newsCard(article, CONTEXT, CONTEXT.categories);
  assert.equal(card.imageUrl, '/uploads/capa.jpg', 'image_intro declarado vence');
  assert.equal(card.imageAlt, 'Capa declarada');
});

test('newsCard: data-src nao e lido; entidades ⇒ sem imagem; sem imagem ⇒ sem <img>', () => {
  const lazy = newsCard({
    id: 307, title: 'Só data-src', alias: 'so-data-src', categoryAlias: 'noticias',
    publishUp: '2026-12-09T11:00:00Z', created: '2026-12-09T11:00:00Z', attribsJson: '',
    introtext: '<p><img data-src="/uploads/lazy.jpg" alt="tardio"></p>', fulltext: ''
  }, CONTEXT, CONTEXT.categories);
  assert.equal(lazy.imageUrl, '', 'data-src nunca vira src');
  const hostile = newsCard({
    id: 308, title: 'Entidade hostil', alias: 'entidade-hostil', categoryAlias: 'noticias',
    publishUp: '2026-12-09T12:00:00Z', created: '2026-12-09T12:00:00Z', attribsJson: '',
    introtext: '<p><img src="&#106;avascript:alert(1)" alt="x"></p>', fulltext: ''
  }, CONTEXT, CONTEXT.categories);
  assert.equal(hostile.imageUrl, '', 'entidade decodificada e recusada');
  const none = newsCard({
    id: 309, title: 'Sem imagem', alias: 'sem-imagem', categoryAlias: 'noticias',
    publishUp: '2026-12-09T13:00:00Z', created: '2026-12-09T13:00:00Z', attribsJson: '',
    introtext: 'Somente texto.', fulltext: ''
  }, CONTEXT, CONTEXT.categories);
  assert.equal(none.imageUrl, '');
  const html = renderNews({ settings: modMjNews.settings, articles: [none], ...CONTEXT });
  assert.ok(!html.includes('<img'), 'sem imagem real nao renderiza <img>');
  assert.ok(html.includes('mod-mj-news-card__image--empty'), 'fallback de imagem vazia');
});

test('newsCard: introtext vazio cai no fulltext para a imagem', () => {
  const card = newsCard({
    id: 310, title: 'Foto no fulltext', alias: 'foto-fulltext', categoryAlias: 'noticias',
    publishUp: '2026-12-09T14:00:00Z', created: '2026-12-09T14:00:00Z', attribsJson: '',
    introtext: '', fulltext: '<p><img src="/uploads/full.jpg" alt="Do texto completo"></p>'
  }, CONTEXT, CONTEXT.categories);
  assert.equal(card.imageUrl, '/uploads/full.jpg');
  assert.equal(card.imageAlt, 'Do texto completo');
});

test('shortDate: data curta pt-BR e vazia para invalida', () => {
  assert.equal(shortDate('', 'UTC'), '');
  assert.equal(shortDate('nao-data', 'UTC'), '');
  assert.ok(shortDate('2026-12-08T07:00:00Z', 'UTC').length > 0);
});

test('render: cada layout com a classe certa e cards', () => {
  for (const [layout, marker] of [
    ['feature', 'mod-mj-news--feature'], ['filmstrip', 'mod-mj-news--filmstrip'],
    ['grid', 'mod-mj-news--grid'], ['list', 'mod-mj-news--list'],
    ['marquee', 'mod-mj-news--marquee'], ['masonry', 'mod-mj-news--masonry']
  ]) {
    const html = renderNews({ settings: { ...modMjNews.settings, layout }, articles: fixtureArticles(), ...CONTEXT });
    assert.ok(html.includes(marker), `layout ${layout}`);
    assert.ok(html.includes('data-mj-module="mod_mj_news"'));
    assert.ok(html.includes('mod-mj-news-card__title'));
  }
});

test('render: marquee vertical e horizontal aplicam a direcao', () => {
  const vertical = renderNews({ settings: { ...modMjNews.settings, layout: 'marquee', marqueeDirection: 'vertical' }, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(vertical.includes('mod-mj-news-marquee--vertical'));
  const horizontal = renderNews({ settings: { ...modMjNews.settings, layout: 'marquee', marqueeDirection: 'horizontal' }, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(horizontal.includes('mod-mj-news-marquee--horizontal'));
});

test('render: showAuthorDate=0 omite autor/data; bodyLines=0 omite corpo; showShare=0 omite botao', () => {
  const off = renderNews({ settings: { ...modMjNews.settings, showAuthorDate: '0', bodyLines: '0', showShare: '0' }, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(!off.includes('mod-mj-news-card__author'), 'sem autor');
  assert.ok(!off.includes('mod-mj-news-card__date'), 'sem data');
  assert.ok(!off.includes('mod-mj-news-card__body'), 'sem corpo');
  assert.ok(!off.includes('mod-mj-news-card__share'), 'sem botao de compartilhar');
  const on = renderNews({ settings: modMjNews.settings, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(on.includes('mod-mj-news-card__author'));
  assert.ok(on.includes('mod-mj-news-card__share'));
});

test('render: allowDrag=1 marca cards draggable e guarda ordem inicial', () => {
  const html = renderNews({ settings: { ...modMjNews.settings, allowDrag: '1' }, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(html.includes('draggable="true"'));
  assert.ok(html.includes('data-mj-drag="1"'));
  const off = renderNews({ settings: modMjNews.settings, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(off.includes('draggable="false"'));
});

test('render: escape de <script> no titulo e bloqueio de javascript: no href', () => {
  const html = renderNews({ settings: modMjNews.settings, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(!html.includes('<script>alert(1)'));
  assert.ok(html.includes('Plano diretor publicado &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('href="javascript:'), 'javascript: nunca vira href');
  assert.ok(!html.includes('src="javascript:'), 'javascript: nunca vira src');
});

test('render sem artigos devolve string vazia', () => {
  assert.equal(renderNews({ settings: modMjNews.settings, articles: [], ...CONTEXT }), '');
  assert.equal(renderNews({ settings: { ...modMjNews.settings, source: 'category', categoryAliases: 'nao-existe' }, articles: fixtureArticles(), ...CONTEXT }), '');
});

test('reorderElements: ordem persistida reaplica cards novos por id', () => {
  const cards = [301, 302, 303].map((id) => fakeCardElement(id));
  const reordered = reorderElements(cards, ['303', '301', '302']);
  assert.deepEqual(reordered.map((card) => card.getAttribute('data-mj-id')), ['303', '301', '302']);
  // Ids desconhecidos ficam no fim; ordem parcial preserva o resto.
  const partial = reorderElements(cards, ['302']);
  assert.deepEqual(partial.map((card) => card.getAttribute('data-mj-id')), ['302', '301', '303']);
  const unknown = reorderElements(cards, ['999']);
  assert.deepEqual(unknown.map((card) => card.getAttribute('data-mj-id')), ['301', '302', '303']);
});

test('bind: compartilhar usa navigator.share quando existe, senao clipboard', () => {
  const html = renderNews({ settings: modMjNews.settings, articles: fixtureArticles(), ...CONTEXT });
  const dom = fakeNewsRoot(html);
  const calls = [];
  dom.ownerDocument.defaultView.navigator = {
    share: (payload) => { calls.push(['share', payload]); return Promise.resolve(); }
  };
  const cleanup = modMjNews.bind(dom);
  const share = dom.shareButtons[0];
  share.listeners.click[0]();
  assert.equal(calls.length, 1, 'navigator.share chamado');
  assert.ok(calls[0][1].url.includes('#/article/'), 'URL absoluta montada com o hash do artigo');
  cleanup();
  // Sem navigator.share: usa clipboard.
  const dom2 = fakeNewsRoot(html);
  const copied = [];
  dom2.ownerDocument.defaultView.navigator = { clipboard: { writeText: (text) => { copied.push(text); return Promise.resolve(); } } };
  const cleanup2 = modMjNews.bind(dom2);
  dom2.shareButtons[0].listeners.click[0]();
  assert.equal(copied.length, 1, 'clipboard.writeText chamado');
  cleanup2();
});

test('bind: drag reordena e chama persistencia; limpeza remove listeners', () => {
  // Layout grid: cards filhos diretos na ordem mais-recentes-primeiro [301, 303, 302, 304].
  const html = renderNews({ settings: { ...modMjNews.settings, allowDrag: '1', layout: 'grid' }, articles: fixtureArticles(), ...CONTEXT });
  const dom = fakeNewsRoot(html);
  assert.deepEqual(dom.cards.map((card) => card.getAttribute('data-mj-id')), ['301', '303', '302', '304']);
  const saved = [];
  const storage = {
    getItem: () => null,
    setItem: (key, value) => { saved.push([key, value]); }
  };
  const original = globalThis.localStorage;
  globalThis.localStorage = storage;
  const cleanup = modMjNews.bind(dom);
  const first = dom.cards[0];
  const second = dom.cards[1];
  first.listeners.dragstart[0]({ dataTransfer: null });
  const dropEvent = { preventDefault: () => {}, dataTransfer: null, clientY: 999 };
  second.listeners.drop[0](dropEvent);
  first.listeners.dragend[0]();
  assert.equal(saved.length, 1, 'ordem persistida apos o drop');
  const order = JSON.parse(saved[0][1]);
  assert.deepEqual(order, ['303', '301', '302', '304'], 'card 301 ficou depois do 303');
  cleanup();
  globalThis.localStorage = original;
});

/* ---- DOM falso: so o que o bind usa ---- */

function fakeElement(classes = []) {
  const element = {
    fakeClasses: new Set(classes),
    attributes: {},
    listeners: {},
    innerText: '',
    parentNode: null,
    ownerDocument: { defaultView: { navigator: {}, location: { origin: 'https://site.exemplo', pathname: '/' } } },
    get className() { return [...element.fakeClasses].join(' '); },
    set className(value) { element.fakeClasses = new Set(String(value).split(/\s+/).filter(Boolean)); },
    get textContent() { return element.innerText; },
    set textContent(value) { element.innerText = String(value); },
    getAttribute(name) { return element.attributes[name] ?? null; },
    setAttribute(name, value) { element.attributes[name] = String(value); },
    addEventListener(type, handler) { (element.listeners[type] ??= []).push(handler); },
    removeEventListener(type, handler) { element.listeners[type] = (element.listeners[type] ?? []).filter((h) => h !== handler); },
    classList: null,
    contains() { return true; },
    focus() {},
    getBoundingClientRect() { return { top: 0, height: 100, left: 0, width: 100 }; },
    get nextSibling() {
      if (!element.parentNode || !Array.isArray(element.parentNode.children)) return null;
      const index = element.parentNode.children.indexOf(element);
      return index >= 0 ? element.parentNode.children[index + 1] ?? null : null;
    }
  };
  element.classList = {
    add: (name) => element.fakeClasses.add(name),
    remove: (name) => element.fakeClasses.delete(name),
    toggle: (name, force) => {
      const want = force === undefined ? !element.fakeClasses.has(name) : Boolean(force);
      if (want) element.fakeClasses.add(name);
      else element.fakeClasses.delete(name);
    }
  };
  return element;
}

function fakeCardElement(id) {
  const card = fakeElement(['mod-mj-news-card']);
  card.attributes['data-mj-id'] = String(id);
  return card;
}

function fakeNewsRoot(html) {
  const rawItems = html.match(/data-mj-news-items="([^"]*)"/)?.[1] ?? '[]';
  const decode = (value) => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const items = JSON.parse(decode(rawItems));
  const cardIds = [...html.matchAll(/data-mj-id="([^"]*)"/g)].map((match) => match[1]);
  const cards = cardIds.map((id) => fakeCardElement(id));
  const shareButtons = [];
  const shareAttrs = [...html.matchAll(/data-mj-share="([^"]*)"/g)].map((match) => match[1]);
  for (const attr of shareAttrs) {
    const button = fakeElement(['mod-mj-news-card__share']);
    button.attributes['data-mj-share'] = attr;
    shareButtons.push(button);
  }
  const container = fakeElement(['mod-mj-news']);
  const root = fakeElement(['mod-mj-news-root']);
  root.attributes['data-mj-module'] = 'mod_mj_news';
  root.attributes['data-mj-news-items'] = decode(rawItems);
  root.attributes['data-mj-layout'] = html.match(/data-mj-layout="([^"]*)"/)?.[1] ?? 'feature';
  root.attributes['data-mj-drag'] = html.match(/data-mj-drag="([^"]*)"/)?.[1] ?? '0';
  root.cards = cards;
  root.shareButtons = shareButtons;
  // drag parentNode real para insertBefore
  const parent = {
    children: [...cards],
    insertBefore: (node, ref) => {
      const existing = parent.children.indexOf(node);
      if (existing >= 0) parent.children.splice(existing, 1);
      const index = ref ? parent.children.indexOf(ref) : -1;
      if (index >= 0) parent.children.splice(index, 0, node);
      else parent.children.push(node);
      for (const card of parent.children) card.parentNode = parent;
    },
    appendChild: (node) => { parent.children.push(node); node.parentNode = parent; },
    querySelectorAll: () => [...parent.children]
  };
  for (const card of cards) card.parentNode = parent;
  container.querySelectorAll = () => [...parent.children];
  root.querySelectorAll = (selector) => {
    if (selector === '[data-mj-module="mod_mj_news"]') return [root];
    if (selector === '.mod-mj-news-card__share') return shareButtons;
    if (selector === '.mod-mj-news-card') return cards;
    return [];
  };
  root.querySelector = (selector) => (selector === '.mod-mj-news' ? container : null);
  root.items = items;
  root.parent = parent;
  return root;
}

test('CSS sem url(, @import, !important; seletores comecam pela raiz', () => {
  assert.ok(!cssText.includes('url('));
  assert.ok(!cssText.includes('@import'));
  assert.ok(!cssText.includes('!important'));
  for (const line of cssText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed === '}' || trimmed === '},') continue;
    if (trimmed.endsWith('{')) {
      const selector = trimmed.replace(/\{$/, '').trim();
      if (selector.startsWith('@media') || selector.startsWith('@keyframes') || /^[0-9.]+%$/.test(selector)) continue;
      if (selector) assert.ok(selector.startsWith('.mod-mj-news'), `seletor fora da raiz: ${selector}`);
    }
  }
});

test('regra 2 do lote 4 — botão "Compartilhar" com ≥ 2 classes', () => {
  /* O template tem `.camap-v3-template button` (0,1,1); regra com uma classe
   * (0,1,0) PERDE. O botão de compartilhar é prefixado pela raiz e define o
   * próprio visual (fundo transparente, raio 999px, fonte 12px). */
  const withoutComments = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const selector of ['.mod-mj-news-card__share', '.mod-mj-news-card__share:hover']) {
    assert.ok(withoutComments.includes(`.mod-mj-news ${selector}`), `regra ${selector} prefixada pela raiz (≥ 2 classes)`);
  }
  assert.ok(!/(^|\n|,)\s*\.mod-mj-news-card__share[^,{]*\{/.test(withoutComments.replace(/\.mod-mj-news \.mod-mj-news-card__share/g, '')), 'nenhuma regra do botão sem prefixo');
});

test('CSS: botão "Compartilhar" lê as variáveis padrão --mj-button-… com o valor anterior como reserva (padronização 12/12)', () => {
  /* Padrões = exatamente os valores de HEAD (git show); sem nenhuma opção do
   * grupo "Botões" preenchida, o visual não muda. */
  const shareRule = /\.mod-mj-news \.mod-mj-news-card__share \{([^}]*)\}/.exec(cssText);
  assert.ok(shareRule, 'regra base do botão presente');
  assert.match(shareRule[1], /font-size: var\(--mj-button-font-size, 12px\);/, 'letra por variável');
  assert.match(shareRule[1], /font-weight: var\(--mj-button-font-weight, 400\);/, 'peso por variável');
  assert.match(shareRule[1], /text-transform: var\(--mj-button-text-transform, none\);/, 'caixa por variável');
  assert.match(shareRule[1], /border: 1px solid var\(--mj-button-border-color, var\(--mj-line, #d9dee5\)\);/, 'borda por variável');
  assert.match(shareRule[1], /border-radius: var\(--mj-button-radius, 999px\);/, 'raio por variável');
  assert.match(shareRule[1], /background: var\(--mj-button-bg, transparent\);/, 'fundo por variável');
  assert.match(shareRule[1], /color: var\(--mj-button-color, var\(--mj-ink, #1f2933\)\);/, 'texto por variável');
  const shareHover = /\.mod-mj-news \.mod-mj-news-card__share:hover \{([^}]*)\}/.exec(cssText);
  assert.ok(shareHover, 'regra do hover do botão presente');
  assert.match(shareHover[1], /background: var\(--mj-button-hover-bg, transparent\)/, 'fundo do hover por variável');
  assert.match(shareHover[1], /border-color: var\(--mj-button-hover-color, var\(--mj-accent, #0b6e4f\)\)/, 'borda do hover por variável');
  assert.match(shareHover[1], /color: var\(--mj-button-hover-color, var\(--mj-accent, #0b6e4f\)\)/, 'texto do hover por variável');
  assert.doesNotMatch(cssText.replace(/\/\*[\s\S]*?\*\//g, ''), /--mj-button-[a-z-]+\s*:/, 'nenhuma custom property declarada no CSS');
});

test('CSS: hover do card com destaque do hero (scale + contorno + transicao) e focus-within', () => {
  const hoverRule = /\.mod-mj-news-card:hover,\s*\.mod-mj-news-card:focus-within\s*\{[^}]*\}/.exec(cssText);
  assert.ok(hoverRule, 'regra :hover/:focus-within do card presente');
  assert.match(hoverRule[0], /transform:\s*scale\(1\.02\)/, 'mesma transformacao do hero');
  assert.match(hoverRule[0], /outline:\s*2px solid var\(--mj-accent, #0b6e4f\)/, 'contorno do hero');
  assert.match(hoverRule[0], /outline-offset:\s*-2px/);
  assert.match(hoverRule[0], /transition:\s*transform 0\.4s ease/, 'mesma transicao do hero');
  assert.ok(!hoverRule[0].includes('opacity'), 'sem overlay de descricao (efeito do hero, nao do texto)');
  const reducedMotion = cssText.split('@media (prefers-reduced-motion: reduce)')[1] ?? '';
  assert.match(reducedMotion, /transition:\s*none/, 'transicao desligada em movimento reduzido');
  assert.match(reducedMotion, /\.mod-mj-news \.mod-mj-news-card/, 'card incluso na regra reduced-motion');
});

test('0.2.1: altura em % não vai ao contêiner (esticava o módulo dentro da posição); vazio = automática', () => {
  for (const height of ['100%', '50%', '']) {
    const html = renderNews({ settings: { ...modMjNews.settings, height }, articles: fixtureArticles(), ...CONTEXT });
    assert.doesNotMatch(html, /class="mod-mj-news-root"[^>]*style="[^"]*height:/, `height ${height || '(vazio)'} não pode ir ao contêiner`);
  }
  assert.equal(modMjNews.settings.height, '100%', 'padrão mantido (mudar o default bloqueia a atualização automática); % é ignorado');
  const vh = renderNews({ settings: { ...modMjNews.settings, height: '80vh' }, articles: fixtureArticles(), ...CONTEXT });
  assert.match(vh, /style="height:80vh;/);
});
