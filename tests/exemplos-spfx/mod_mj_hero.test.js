import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { parseCanonicalManifest as parseJoomlaManifest } from './migrated-helpers.js';

const moduleDirectory = fileURLToPath(new URL('.', import.meta.url));
const sourceRoot = join(moduleDirectory, '..', '..', 'src');
const importModuleFile = () => import(pathToFileURL(join(sourceRoot, 'modules', 'mod_articles_showcase', 'mod_articles_showcase.js')).href);

const module = (await importModuleFile()).default;
const xml = readFileSync(join(sourceRoot, 'modules', 'mod_articles_showcase', 'mod_articles_showcase.xml'), 'utf8');
const css = readFileSync(join(sourceRoot, 'media', 'mod_articles_showcase', 'css', 'hero.css'), 'utf8');

/* --- XML válido no parser real --- */
const manifestOptions = { baseUrl: '/x/releases/0.25.0/', manifestPath: 'modules/mod_articles_showcase/mod_articles_showcase.xml' };
const manifest = parseJoomlaManifest(xml, manifestOptions);

test('mod_mj_hero: XML válido no parser real', () => {
  assert.equal(manifest.key, 'mod_articles_showcase');
  assert.equal(manifest.type, 'Module');
  assert.equal(manifest.version, '1.0.0');
  assert.equal(manifest.entryPointUrl, '/x/releases/0.25.0/modules/mod_articles_showcase/mod_articles_showcase.js');
  assert.deepEqual([...manifest.styles], ['/x/releases/0.25.0/media/mod_articles_showcase/css/hero.css']);
  assert.ok(manifest.requiredFiles.includes('modules/mod_articles_showcase/mod_articles_showcase.js'));
  assert.ok(manifest.requiredFiles.includes('media/mod_articles_showcase/css/hero.css'));
});

test('mod_mj_hero: defaults do XML = settings do module.js', () => {
  assert.equal(manifest.params.find((param) => param.name === 'categoryAlias')?.default, module.settings.categoryAlias);
  assert.equal(manifest.params.find((param) => param.name === 'title')?.default, module.settings.title);
  assert.equal(manifest.params.find((param) => param.name === 'showCollage')?.default, module.settings.showCollage);
  assert.equal(manifest.params.find((param) => param.name === 'showAllHero')?.default, module.settings.showAllHero);
  assert.equal(manifest.params.find((param) => param.name === 'isPaginated')?.default, module.settings.isPaginated);
  assert.equal(manifest.params.find((param) => param.name === 'totalShow')?.default, module.settings.totalShow);
  assert.equal(manifest.params.find((param) => param.name === 'hideFirstPageJump')?.default, module.settings.hideFirstPageJump);
  assert.equal(manifest.params.find((param) => param.name === 'hideLastPageJump')?.default, module.settings.hideLastPageJump);
  const names = manifest.params.map((param) => param.name);
  assert.deepEqual(module.settingsSchema.map((entry) => entry.name), names);
});

/* --- Fixtures de formato real --- */
function articleFixture(overrides = {}) {
  return {
    id: 1,
    title: 'Título',
    alias: 'titulo',
    introtext: '<p>Texto de introdução</p>',
    fulltext: '',
    categoryId: 1,
    categoryAlias: 'destaques',
    featured: false,
    publishUp: '2026-01-01T00:00:00Z',
    publishDown: null,
    created: '2026-01-01T00:00:00Z',
    modified: '2026-01-01T00:00:00Z',
    author: 'Pessoa Exemplo 1',
    authorAlias: 'Pessoa Exemplo 1',
    language: 'pt-BR',
    attribsJson: {},
    tags: [],
    ...overrides
  };
}

const CONTEXT = {
  settings: { categoryAlias: 'destaques' },
  articles: [articleFixture()],
  articleLink: (alias) => `#/article/${encodeURIComponent(alias)}`
};

test('mod_mj_hero: render com dados reais', () => {
  const html = module.render(CONTEXT);
  assert.match(html, /class="mod-mj-hero"/);
  assert.match(html, /data-mj-module="mod_mj_hero"/);
  assert.match(html, /href="#\/article\/titulo"/);
  assert.doesNotMatch(html, /<script/i);
});

test('mod_mj_hero: estado vazio devolve \'\' (sem categoria, sem artigos)', () => {
  assert.equal(module.render({ settings: {}, articles: [articleFixture()] }), '');
  assert.equal(module.render({ ...CONTEXT, articles: [] }), '');
  const outraCategoria = module.render({ ...CONTEXT, articles: [articleFixture({ categoryAlias: 'outra' })] });
  assert.equal(outraCategoria, '');
});

test('mod_mj_hero: resumo é texto puro, imagem de introdução inline validada', () => {
  const source = articleFixture({
    introtext: '<p>Matérias <strong>de capa</strong> do site.</p>',
    attribsJson: { images: { image_intro: 'https://exemplo.invalid/capa.jpg' }, urls: { urla: 'https://exemplo.invalid/materia', urlatext: 'Matéria', targeta: '_blank' } }
  });
  const html = module.render({ ...CONTEXT, articles: [source] });
  assert.match(html, /background-image:url\('https:\/\/exemplo\.invalid\/capa\.jpg'\)/);
  assert.match(html, /href="https:\/\/exemplo\.invalid\/materia"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.ok(html.includes('Matérias de capa do site.'));
  assert.doesNotMatch(html, /<strong>/);
});

test('mod_mj_hero: sem imagem de introdução, fundo neutro (sem url() inválida)', () => {
  const html = module.render({ ...CONTEXT, articles: [articleFixture({ attribsJson: undefined })] });
  assert.doesNotMatch(html, /background-image:url\(''\)/);
  assert.match(html, /background-color:/);
});

test('mod_mj_hero: imagem embutida no texto vira fundo quando image_intro esta vazio', () => {
  const source = articleFixture({
    introtext: '<p>O evento ocorreu. <img src="/teams/camap-agp/SiteAssets/minijoomla/uploads/img-9f4c.jpg" alt="Foto do evento"></p>',
    fulltext: '',
    attribsJson: {}
  });
  const html = module.render({ ...CONTEXT, articles: [source] });
  assert.match(html, /background-image:url\('\/teams\/camap-agp\/SiteAssets\/minijoomla\/uploads\/img-9f4c\.jpg'\)/, 'primeira <img> do introtext como fundo');
});

test('mod_mj_hero: image_intro declarado vence a <img> do texto; fulltext quando introtext vazio', () => {
  const declared = module.render({ ...CONTEXT, articles: [articleFixture({
    introtext: '<p><img src="/uploads/no-texto.jpg" alt="ignorada"></p>',
    attribsJson: { images: { image_intro: '/uploads/capa.jpg' } }
  })] });
  assert.ok(declared.includes("background-image:url('/uploads/capa.jpg')"), 'image_intro declarado vence');
  assert.ok(!declared.includes('/uploads/no-texto.jpg'));
  const fromFull = module.render({ ...CONTEXT, articles: [articleFixture({
    introtext: '', fulltext: '<p><img src="/uploads/full.jpg" alt="Do fulltext"></p>', attribsJson: {}
  })] });
  assert.ok(fromFull.includes("background-image:url('/uploads/full.jpg')"), 'introtext vazio cai no fulltext');
});

test('mod_mj_hero: data-src nao e lido; entidades ⇒ fundo neutro', () => {
  const lazy = module.render({ ...CONTEXT, articles: [articleFixture({
    introtext: '<p><img data-src="/uploads/lazy.jpg" alt="tardio"></p>', attribsJson: {}
  })] });
  assert.ok(!lazy.includes('/uploads/lazy.jpg'), 'data-src nunca vira fundo');
  assert.match(lazy, /background-color:/, 'sem imagem real usa fundo neutro');
  const hostile = module.render({ ...CONTEXT, articles: [articleFixture({
    introtext: '<p><img src="&#106;avascript:alert(1)" alt="x"></p>', attribsJson: {}
  })] });
  assert.doesNotMatch(hostile, /javascript:/i, 'entidade decodificada e recusada');
  assert.match(hostile, /background-color:/);
});

test('mod_mj_hero: título com <script> é escapado', () => {
  const html = module.render({ ...CONTEXT, articles: [articleFixture({ title: '<script>alert(1)</script>Destaques' })] });
  assert.doesNotMatch(html, /<script>alert/);
  assert.ok(html.includes('&lt;script&gt;'));
});

test('mod_mj_hero: URL javascript: bloqueada (imagem e Link A)', () => {
  const html = module.render({ ...CONTEXT, articles: [articleFixture({
    attribsJson: { images: { image_intro: 'javascript:alert(1)' }, urls: { urla: 'javascript:alert(1)' } }
  })] });
  assert.doesNotMatch(html, /javascript:/);
  /* Link A inválido cai na rota real do artigo. */
  assert.match(html, /href="#\/article\/titulo"/);
  const imageHtml = module.render({ ...CONTEXT, articles: [articleFixture({ attribsJson: { images: { image_intro: 'javascript:alert(1)' } } })] });
  assert.doesNotMatch(imageHtml, /javascript:/);
  assert.match(imageHtml, /background-color:/);
});

test('mod_mj_hero: ordenação mais recentes primeiro (publishUp desc)', () => {
  const antiga = articleFixture({ id: 1, title: 'Antiga', alias: 'antiga', publishUp: '2026-01-01T00:00:00Z', created: '2026-01-01T00:00:00Z' });
  const nova = articleFixture({ id: 2, title: 'Nova', alias: 'nova', publishUp: '2026-06-01T00:00:00Z', created: '2026-06-01T00:00:00Z' });
  const items = module.render({ ...CONTEXT, articles: [antiga, nova], settings: { ...CONTEXT.settings, showAllHero: true } });
  assert.ok(items.indexOf('Nova') < items.indexOf('Antiga'));
});

test('mod_mj_hero: layouts — colagem e grade; totalShow limita sem showAllHero', () => {
  const many = [1, 2, 3, 4, 5, 6, 7].map((id) => articleFixture({ id, title: `Item ${id}`, alias: `item-${id}` }));
  const grid = module.render({ ...CONTEXT, articles: many });
  assert.match(grid, /mod-mj-hero__grid/);
  assert.doesNotMatch(grid, /mod-mj-hero__collage/);
  assert.equal((grid.match(/mod-mj-hero__item/g) ?? []).length, 5);
  const collage = module.render({ ...CONTEXT, articles: many, settings: { ...CONTEXT.settings, showCollage: true } });
  assert.match(collage, /mod-mj-hero__collage/);
  assert.ok(collegeHasBodyAttribute(collage), 'colagem marca o body para o bind');
  const all = module.render({ ...CONTEXT, articles: many, settings: { ...CONTEXT.settings, showAllHero: true } });
  assert.ok((all.match(/data-page=/g) ?? []).length >= 7);
});

function collegeHasBodyAttribute(html) {
  return /class="mod-mj-hero__collage" data-hero-body/.test(html);
}

test('mod_mj_hero: variante da grade reflete a contagem da página exibida (R3)', async () => {
  const { gridVariant } = await importModuleFile();
  assert.equal(gridVariant(1), ' mod-mj-hero__grid--one');
  assert.equal(gridVariant(3), ' mod-mj-hero__grid--three');
  assert.equal(gridVariant(2), '');
  assert.equal(gridVariant(5), '');
  /* Render paginado: 7 itens / 3 por página — a PRIMEIRA página (3 itens)
   * define a variante, não o total. */
  const many = [1, 2, 3, 4, 5, 6, 7].map((id) => articleFixture({ id, title: `Item ${id}`, alias: `item-${id}` }));
  const html = module.render({ ...CONTEXT, articles: many, settings: { categoryAlias: 'destaques', showAllHero: true, isPaginated: true, totalShow: 3 } });
  assert.match(html, /class="mod-mj-hero__grid mod-mj-hero__grid--three" data-hero-body data-hero-total="7"/, 'variante pela primeira página (3 itens)');
  /* Render paginado começando com 1 item (total 1, perPage 3): --one. */
  const single = module.render({ ...CONTEXT, articles: [articleFixture()], settings: { categoryAlias: 'destaques', showAllHero: true, isPaginated: true, totalShow: 3 } });
  assert.match(single, /mod-mj-hero__grid--one/);
  /* Sem paginação: variante pelo total (como antes). */
  const notPaginated = module.render({ ...CONTEXT, articles: [articleFixture(), articleFixture({ id: 2, title: 'Outro', alias: 'outro' })], settings: { categoryAlias: 'destaques', showAllHero: true, totalShow: 1 } });
  assert.doesNotMatch(notPaginated, /mod-mj-hero__grid--(one|three)/);
});

test('mod_mj_hero: paginação — data-page, hidden nas páginas 2+, botões com aria-label', () => {
  const many = [1, 2, 3, 4, 5, 6, 7].map((id) => articleFixture({ id, title: `Item ${id}`, alias: `item-${id}` }));
  const html = module.render({ ...CONTEXT, articles: many, settings: { categoryAlias: 'destaques', showAllHero: true, isPaginated: true, totalShow: 3, hideFirstPageJump: true } });
  /* 7 itens / 3 por página = 3 páginas. */
  assert.equal((html.match(/data-page="1"/g) ?? []).length, 3);
  assert.equal((html.match(/data-page="2"/g) ?? []).length, 3);
  assert.equal((html.match(/data-page="3"/g) ?? []).length, 1);
  assert.ok(html.includes(' hidden'));
  assert.match(html, /aria-label="Página anterior"/);
  assert.match(html, /aria-label="Próxima página"/);
  assert.match(html, /aria-label="Última página"/);
  /* hideFirstPageJump: sem botão primeira página. */
  assert.doesNotMatch(html, /aria-label="Primeira página"/);
  assert.doesNotMatch(html, /data-hero-page="1"/);
  /* Sem paginação (isPaginated off) todos os itens ficam na página 1, sem hidden. */
  const notPaginated = module.render({ ...CONTEXT, articles: many, settings: { categoryAlias: 'destaques', showAllHero: true, totalShow: 3 } });
  assert.doesNotMatch(notPaginated, / hidden/);
  const noShowAll = module.render({ ...CONTEXT, articles: many, settings: { categoryAlias: 'destaques', isPaginated: true } });
  assert.doesNotMatch(noShowAll, /mod-mj-hero__pagination/);
});

test('mod_mj_hero: funções puras — buildHeroItems/pageCount/normalizeTotalShow', async () => {
  const { buildHeroItems, pageCount, normalizeTotalShow } = await importModuleFile();
  const items = buildHeroItems({ settings: { categoryAlias: 'destaques' }, articles: [articleFixture()], articleLink: CONTEXT.articleLink });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Título');
  assert.equal(items[0].href, '#/article/titulo');
  assert.equal(pageCount(7, 3), 3);
  assert.equal(pageCount(0, 3), 1);
  assert.equal(pageCount(5, 0), 1);
  assert.equal(normalizeTotalShow({ totalShow: '3' }), 3);
  assert.equal(normalizeTotalShow({ totalShow: '999' }), 50);
  assert.equal(normalizeTotalShow({}), 5);
  assert.equal(normalizeTotalShow({ totalShow: 'abc' }), 5);
  /* Não publicado fora. */
  const unpublished = buildHeroItems({ settings: { categoryAlias: 'destaques' }, articles: [articleFixture({ state: 0, published: 0 })], articleLink: CONTEXT.articleLink });
  assert.equal(unpublished.length, 0);
});

/* --- bind com DOM falso mínimo --- */
function fakeHeroDom(html) {
  const itemPattern = /<(a)[^>]*data-page="(\d+)"([^>]*)>([\s\S]*?)<\/\1>/g;
  let match;
  const items = [];
  while ((match = itemPattern.exec(html)) !== null) {
    const source = match[0];
    const hiddenFlag = match[3].includes('hidden');
    items.push({
      attributes: {},
      _hidden: hiddenFlag,
      getAttribute(name) { const found = /data-page="(\d+)"/.exec(source); if (name === 'data-page') return found ? found[1] : null; return null; },
      hasAttribute(name) { return name === 'hidden' ? this._hidden : false; },
      removeAttribute(name) { if (name === 'hidden') this._hidden = false; },
      setAttribute(name, value) { if (name === 'hidden') this._hidden = true; void value; }
    });
  }
  const perPage = Number.parseInt(/data-hero-per-page="(\d+)"/.exec(html)?.[1] ?? '5', 10) || 5;
  const pagesAttr = Number.parseInt(/data-hero-pages="(\d+)"/.exec(html)?.[1] ?? '1', 10) || 1;
  const totalAttr = Number.parseInt(/data-hero-total="(\d+)"/.exec(html)?.[1] ?? String(items.length), 10) || items.length;
  const variantInHtml = /class="mod-mj-hero__grid( mod-mj-hero__grid--(one|three))?"/.exec(html);
  const body = {
    classes: new Set((variantInHtml?.[1] ?? '').trim().split(/\s+/).filter(Boolean)),
    get classList() {
      return {
        contains: (name) => body.classes.has(name),
        remove: (...names) => { for (const name of names) body.classes.delete(name); },
        add: (...names) => { for (const name of names) body.classes.add(name); }
      };
    }
  };
  const root = {
    queries: {},
    querySelector(selector) { return this.queries[selector] ?? null; },
    querySelectorAll(selector) {
      if (selector === '[data-page]') return items;
      if (selector === '[data-mj-module="mod_mj_hero"]') return [this];
      if (selector === '[data-hero-page]') return Object.values(this.queries).filter((entry) => entry && entry.hasJumpTarget);
      return [];
    },
    getAttribute(name) {
      if (name === 'data-hero-per-page') return String(perPage);
      if (name === 'data-hero-pages') return String(pagesAttr);
      if (name === 'data-hero-total') return String(totalAttr);
      return null;
    }
  };
  return { root, items, body };
}

test('mod_mj_hero: bind liga paginação e oculta páginas 2+', async () => {
  const { bindHero } = await importModuleFile();
  const many = [1, 2, 3, 4, 5, 6, 7].map((id) => articleFixture({ id, title: `Item ${id}`, alias: `item-${id}` }));
  const html = module.render({ ...CONTEXT, articles: many, settings: { categoryAlias: 'destaques', showAllHero: true, isPaginated: true, totalShow: 3 } });
  const { root, items, body } = fakeHeroDom(html);
  const mkButton = (label, jumpTarget = null) => {
    const button = {
      label, disabled: false, listeners: [], jumpTarget,
      hasJumpTarget: jumpTarget !== null,
      getAttribute(name) { return name === 'data-hero-page' ? String(this.jumpTarget) : null; },
      addEventListener(type, listener) { this.listeners.push([type, listener]); },
      removeEventListener(type, listener) { this.listeners = this.listeners.filter(([t, l]) => t !== type || l !== listener); },
      click() { for (const [, listener] of this.listeners) listener(); }
    };
    return button;
  };
  const first = mkButton('Primeira página', 1);
  const prev = mkButton('Página anterior');
  const next = mkButton('Próxima página');
  const last = mkButton('Última página', 3);
  const status = { textContent: '' };
  root.queries['[data-hero-body]'] = body;
  root.queries['[data-hero-page="1"]'] = first;
  root.queries['[data-hero-page-prev]'] = prev;
  root.queries['[data-hero-page-next]'] = next;
  root.queries['[data-hero-page="3"]'] = last;
  root.queries['[data-hero-status]'] = status;

  /* Sem JS o markup mantém a página 1 visível (hidden só nas páginas 2+). */
  assert.ok(items.slice(0, 3).every((item) => item._hidden === false), 'página 1 visível no markup sem JS');

  const cleanup = bindHero(root);
  assert.equal(status.textContent, 'Página 1 de 3');
  assert.equal(first.disabled, true);
  assert.equal(prev.disabled, true);
  assert.equal(next.disabled, false);
  /* Variante inicial = contagem da primeira página (3 itens): --three. */
  assert.ok(body.classes.has('mod-mj-hero__grid--three'), 'variante inicial pela primeira página');

  next.click();
  assert.equal(status.textContent, 'Página 2 de 3');
  assert.equal(first.disabled, false);
  assert.equal(prev.disabled, false);
  const pageTwo = items.filter((item) => item.hasAttribute('hidden') === false);
  assert.equal(pageTwo.length, 3);

  cleanup();
  next.click();
  assert.equal(status.textContent, 'Página 2 de 3');
});

test('mod_mj_hero: bind — última página com 1 item troca a variante para --one (R3)', async () => {
  const { bindHero } = await importModuleFile();
  /* 7 itens / 3 por página = 3 páginas; a última tem 1 item. */
  const many = [1, 2, 3, 4, 5, 6, 7].map((id) => articleFixture({ id, title: `Item ${id}`, alias: `item-${id}` }));
  const html = module.render({ ...CONTEXT, articles: many, settings: { categoryAlias: 'destaques', showAllHero: true, isPaginated: true, totalShow: 3 } });
  const { root, items, body } = fakeHeroDom(html);
  const mkButton = (jumpTarget = null) => ({
    disabled: false, listeners: [], jumpTarget, hasJumpTarget: jumpTarget !== null,
    getAttribute(name) { return name === 'data-hero-page' ? String(this.jumpTarget) : null; },
    addEventListener(type, listener) { this.listeners.push([type, listener]); },
    removeEventListener() {},
    click() { for (const [, listener] of this.listeners) listener(); }
  });
  const first = mkButton(1);
  const last = mkButton(3);
  const prev = mkButton();
  const next = mkButton();
  const status = { textContent: '' };
  root.queries['[data-hero-body]'] = body;
  root.queries['[data-hero-page="1"]'] = first;
  root.queries['[data-hero-page="3"]'] = last;
  root.queries['[data-hero-page-prev]'] = prev;
  root.queries['[data-hero-page-next]'] = next;
  root.queries['[data-hero-status]'] = status;

  const cleanup = bindHero(root);
  assert.ok(body.classes.has('mod-mj-hero__grid--three'), 'página 1 (3 itens) usa --three');

  last.click();
  assert.equal(status.textContent, 'Página 3 de 3');
  const visible = items.filter((item) => item.hasAttribute('hidden') === false);
  assert.equal(visible.length, 1, 'última página exibe 1 item');
  assert.ok(body.classes.has('mod-mj-hero__grid--one'), 'última página com 1 item troca para --one');
  assert.ok(!body.classes.has('mod-mj-hero__grid--three'), '--three removida');
  assert.equal(last.disabled, true);

  first.click();
  assert.equal(status.textContent, 'Página 1 de 3');
  assert.ok(body.classes.has('mod-mj-hero__grid--three'), 'voltar à página 1 restaura --three');
  assert.ok(!body.classes.has('mod-mj-hero__grid--one'), '--one removida');

  cleanup();
});

/* --- CSS --- */
test('mod_mj_hero: colagem sem overlay — título sempre visível (pedido 3)', () => {
  const many = [1, 2, 3, 4, 5, 6, 7].map((id) => articleFixture({ id, title: `Item ${id}`, alias: `item-${id}`, introtext: '<p>Descrição do item.</p>' }));
  /* Markup: colagem não emite overlay nem info; título permanece. */
  const collage = module.render({ ...CONTEXT, articles: many, settings: { ...CONTEXT.settings, showCollage: true } });
  assert.match(collage, /mod-mj-hero__collage/);
  assert.doesNotMatch(collage, /mod-mj-hero__overlay/, 'colagem sem overlay de texto');
  assert.doesNotMatch(collage, /mod-mj-hero__info/, 'colagem sem descrição');
  assert.match(collage, /mod-mj-hero__title/, 'colagem mantém o Título');
  assert.ok((collage.match(/mod-mj-hero__title/g) ?? []).length >= 5, 'todo item da colagem tem Título');
  /* Grade fora da colagem: nada muda (overlay + título + info). */
  const grid = module.render({ ...CONTEXT, articles: many });
  assert.match(grid, /mod-mj-hero__overlay/, 'grade mantém o overlay');
  assert.match(grid, /mod-mj-hero__info/, 'grade mantém a descrição');
  assert.match(grid, /mod-mj-hero__title/, 'grade mantém o Título');
  /* CSS: título não some no hover da colagem; overlay só fora da colagem. */
  assert.doesNotMatch(css, /\.mod-mj-hero__item:hover \.mod-mj-hero__title/, 'sem regra que suma o título na colagem');
  const hideTitle = /\.mod-mj-hero__item:not\(\.mod-mj-hero__item--collage\):hover \.mod-mj-hero__title/.exec(css);
  assert.ok(hideTitle, 'título some no hover só fora da colagem');
  assert.doesNotMatch(css, /\n\.mod-mj-hero__overlay\s*\{/, 'estilo do overlay restrito a itens não-colagem');
  assert.match(css, /\.mod-mj-hero__item:not\(\.mod-mj-hero__item--collage\) \.mod-mj-hero__overlay\s*\{/, 'seletor do overlay com :not(--collage)');
  /* Animação de hover do cartão mantida para a colagem (sem :not). */
  const hoverCard = /\.mod-mj-hero__item:hover,\s*\.mod-mj-hero__item:focus-visible\s*\{[^}]*\}/.exec(css);
  assert.ok(hoverCard, 'hover do cartão presente');
  assert.match(hoverCard[0], /transform:\s*scale\(1\.02\)/, 'escala do hover mantida');
});

test('mod_mj_hero: CSS sem url(), @import, !important; seletores pela raiz', () => {
  assert.doesNotMatch(css, /url\(/i);
  assert.doesNotMatch(css, /@import/i);
  assert.doesNotMatch(css, /!important/);
  /* Bloqueante R3: o display:flex do item anula o [hidden] do UA;
   * a regra de autor .mod-mj-hero__item[hidden] { display: none } é exigida. */
  const hiddenRule = /\.mod-mj-hero__item\[hidden\]\s*\{[^}]*\}/.exec(css);
  assert.ok(hiddenRule, 'regra .mod-mj-hero__item[hidden] presente no CSS');
  assert.match(hiddenRule[0], /display:\s*none/, '[hidden] aplica display none');
  assert.ok(!/!important/.test(hiddenRule[0]), 'sem !important na regra [hidden]');
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...withoutComments.matchAll(/([^{}]+)\{/g)].map((match) => match[1].trim()).filter((selector) => selector && !selector.startsWith('@'));
  assert.ok(selectors.length > 0);
  for (const selector of selectors) {
    const parts = selector.split(',').map((part) => part.trim()).filter(Boolean);
    for (const part of parts) assert.ok(part.startsWith('.mod-mj-hero'), `seletor fora da raiz: ${part}`);
  }
});

test('mod_mj_hero: regra 2 do lote 4 — botões de paginação com ≥ 2 classes', () => {
  /* O template tem `.camap-v3-template button` (0,1,1); regra com uma classe
   * (0,1,0) PERDE (fundos azuis medidos no site). Os botões de paginação do
   * hero são prefixados pela raiz e definem o próprio visual. */
  const buttonSelectors = [
    '.mod-mj-hero__page-jump',
    '.mod-mj-hero__page-nav',
    '.mod-mj-hero__page-jump:hover:not(:disabled)',
    '.mod-mj-hero__page-nav:hover:not(:disabled)',
    '.mod-mj-hero__page-jump:disabled',
    '.mod-mj-hero__page-nav:disabled'
  ];
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const selector of buttonSelectors) {
    assert.ok(withoutComments.includes(`.mod-mj-hero ${selector}`), `regra de botão ${selector} prefixada pela raiz (≥ 2 classes)`);
  }
  assert.ok(!/(^|\n|,)\s*\.mod-mj-hero__page-(?:jump|nav)[^,{]*\s*\{/.test(withoutComments.replace(/\.mod-mj-hero \.mod-mj-hero__page-(jump|nav)/g, '')), 'nenhuma regra de paginação sem prefixo');
});

test('mod_mj_hero: botões de paginação lêem as variáveis padrão --mj-button-… com o valor anterior como reserva (padronização 12/12)', () => {
  /* Padrões = exatamente os valores de HEAD (git show); sem nenhuma opção do
   * grupo "Botões" preenchida, o visual não muda. */
  const rule = /\.mod-mj-hero \.mod-mj-hero__page-jump,\s*\.mod-mj-hero \.mod-mj-hero__page-nav\s*\{([^}]*)\}/.exec(css);
  assert.ok(rule, 'regra base da paginação presente');
  assert.match(rule[1], /border: 1px solid var\(--mj-button-border-color, var\(--mj-line, #d9dee5\)\);/, 'borda por variável');
  assert.match(rule[1], /border-radius: var\(--mj-button-radius, 4px\);/, 'raio por variável');
  assert.match(rule[1], /background-color: var\(--mj-button-bg, var\(--mj-surface, #ffffff\)\);/, 'fundo por variável');
  assert.match(rule[1], /color: var\(--mj-button-color, var\(--mj-ink, #1f2933\)\);/, 'texto por variável');
  assert.match(rule[1], /font-size: var\(--mj-button-font-size, 1rem\);/, 'letra por variável');
  assert.match(rule[1], /font-weight: var\(--mj-button-font-weight, 400\);/, 'peso por variável');
  assert.match(rule[1], /text-transform: var\(--mj-button-text-transform, none\);/, 'caixa por variável');
  const hoverRule = /\.mod-mj-hero \.mod-mj-hero__page-jump:hover:not\(:disabled\),\s*\.mod-mj-hero \.mod-mj-hero__page-nav:hover:not\(:disabled\)\s*\{([^}]*)\}/.exec(css);
  assert.ok(hoverRule, 'regra do hover presente');
  assert.match(hoverRule[1], /background-color: var\(--mj-button-hover-bg, var\(--mj-surface, #ffffff\)\);/, 'fundo do hover por variável');
  assert.match(hoverRule[1], /border-color: var\(--mj-button-hover-color, var\(--mj-accent, #0b6e4f\)\);/, 'borda do hover por variável');
  assert.match(hoverRule[1], /color: var\(--mj-button-hover-color, var\(--mj-accent, #0b6e4f\)\);/, 'texto do hover por variável');
  assert.doesNotMatch(css, /--mj-button-[a-z-]+\s*:/, 'nenhuma custom property declarada no CSS');
});
