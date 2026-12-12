import assert from 'node:assert/strict';
import { ARTICLE_ORDER_KEYS, buildMenuPath, normalizeViewLayoutName, parseMenuPath } from '../src/libraries/minijoomla/application/menu-path.js';
import { menuPathKey } from '../src/libraries/minijoomla/application/module-assignment.js';

/*
 * R-01 (PLANO-R-01 §2.3): persistência da escolha `viewLayout` no `path`
 * canônico do item de menu. Serialização canônica, leitura estrita (round-trip
 * exato), legado `layout=list` intocado, links externos/caminhos customizados
 * preservados byte a byte e formas não canônicas continuam `custom`.
 */

const VIEW_TYPES = Object.freeze([['home', {}], ['article', { article: 'a b' }], ['category', { category: 'a b' }], ['tag', { tag: 'copa 2026' }], ['tags', {}], ['search', {}], ['archive', {}]]);
const canName = 'alternativo';

export function runMenuPathViewLayoutTests() {
  // normalizeViewLayoutName: ^[a-z][a-z0-9-]{0,39}$ — 1 a 40 caracteres, minúscula inicial.
  assert.equal(normalizeViewLayoutName(canName), canName);
  assert.equal(normalizeViewLayoutName('a'), 'a');
  assert.equal(normalizeViewLayoutName('a'.repeat(40)), 'a'.repeat(40), '40 caracteres é o máximo válido');
  assert.equal(normalizeViewLayoutName('a'.repeat(41)), '', '41 caracteres é inválido');
  assert.equal(normalizeViewLayoutName('default'), 'default', 'default é um nome válido do catálogo');
  for (const invalid of ['', null, undefined, 0, {}, 'Grade', '1a', '-a', 'a b', 'a_b', 'a.b', 'ç', '-ab', ' A']) {
    assert.equal(normalizeViewLayoutName(invalid), '', `inválido: ${String(invalid)}`);
  }
  assert.equal(normalizeViewLayoutName('  alternativo  '), canName, 'com trim como os campos do painel');

  // Round-trip canônico por tipo com view: build gera `viewLayout=<nome>`; parse devolve os mesmos
  // campos e rebuild devolve o mesmo caminho (round-trip estrito, byte a byte).
  for (const [type, input] of VIEW_TYPES) {
    const built = buildMenuPath({ type, ...input, viewLayout: canName });
    assert.ok(built?.includes(`?viewLayout=${canName}`), `${type} serializa viewLayout: ${built}`);
    const parsed = parseMenuPath(built);
    assert.equal(parsed.type, type, `${type} parse type`);
    assert.equal(parsed.viewLayout, canName, `${type} parse viewLayout`);
    assert.equal(buildMenuPath({ type: parsed.type, article: parsed.article, category: parsed.category, tag: parsed.tag, viewLayout: parsed.viewLayout }), built, `${type} roundtrip estrito`);
  }

  // Vazio/ausente/inválido é OMITIDO no build (nunca gera `viewLayout=`); o resto do path não muda.
  for (const viewLayout of [undefined, null, '', '   ']) {
    assert.equal(buildMenuPath({ type: 'category', category: 'x', viewLayout }), '/category/x', `omite vazio: ${String(viewLayout)}`);
    assert.equal(buildMenuPath({ type: 'home', viewLayout }), '/', `omite vazio em home: ${String(viewLayout)}`);
  }
  for (const invalid of ['Grade', '1a', '-a', 'a b', 'a_b', 'a'.repeat(41), 'ç']) {
    assert.equal(buildMenuPath({ type: 'category', category: 'x', viewLayout: invalid }), '/category/x', `omite inválido: ${invalid}`);
    assert.equal(buildMenuPath({ type: 'article', article: 'a', viewLayout: invalid }), '/article/a', `omite inválido em article: ${invalid}`);
  }
  // Parâmetros atuais preservados: viewLayout entra DEPOIS de orderBy, articleList e filterField.
  assert.equal(buildMenuPath({ type: 'category', category: 'x', articleOrder: 'title-asc', articleList: 'blog', filterField: 'show', viewLayout: canName }), '/category/x?orderBy=title-asc&articleList=blog&filterField=show&viewLayout=alternativo');
  assert.equal(buildMenuPath({ type: 'category', category: 'x', viewLayout: canName }), '/category/x?viewLayout=alternativo');
  assert.equal(buildMenuPath({ type: 'category', category: 'x', articleList: 'table', viewLayout: canName }), '/category/x?articleList=table&viewLayout=alternativo');

  // Idas e voltas com TODAS as combinações de category: viewLayout por último, sempre canônico.
  for (const order of ['', ...ARTICLE_ORDER_KEYS]) {
    for (const articleList of ['', 'blog', 'table']) for (const filterField of ['', 'show']) for (const viewLayout of ['', canName]) {
      const built = buildMenuPath({ type: 'category', category: 'a b', articleOrder: order, articleList, filterField, viewLayout });
      const query = new URLSearchParams(built.split('?')[1] ?? '');
      const keys = [...query.keys()];
      assert.deepEqual(keys.filter((key) => key === 'viewLayout'), viewLayout ? ['viewLayout'] : [], `viewLayout presente só quando escolhido (ordem=${order} lista=${articleList} filtro=${filterField} layout=${viewLayout})`);
      if (viewLayout) assert.equal(keys[keys.length - 1], 'viewLayout', `viewLayout por último (ordem=${order} lista=${articleList} filtro=${filterField} layout=${viewLayout})`);
      const parsed = parseMenuPath(built);
      assert.equal(parsed.category, 'a b');
      assert.equal(parsed.articleOrder ?? '', order);
      assert.equal(parsed.articleList ?? '', articleList);
      assert.equal(parsed.filterField ?? '', filterField);
      assert.equal(parsed.viewLayout ?? '', viewLayout);
      assert.equal(buildMenuPath({ type: 'category', category: parsed.category, articleOrder: parsed.articleOrder, articleList: parsed.articleList, filterField: parsed.filterField, viewLayout: parsed.viewLayout }), built);
    }
  }

  // Legado EXATO `layout=list` (0.17.36/0.17.37) permanece legado: nunca ganha viewLayout no build,
  // é lido como antes e um `layout=list` com viewLayout não é forma canônica nem legada.
  assert.equal(buildMenuPath({ type: 'category', category: 'a', articleList: 'table', viewLayout: canName }), '/category/a?articleList=table&viewLayout=alternativo', 'legado nunca vira layout=list');
  assert.ok(!buildMenuPath({ type: 'category', category: 'a', viewLayout: canName }).includes('layout='));
  assert.deepEqual(parseMenuPath('/category/a?layout=list'), { type: 'category', category: 'a', articleList: '', filterField: '' });
  assert.deepEqual(parseMenuPath('/category/a?layout=list&articleList=show'), { type: 'category', category: 'a', articleList: 'table', filterField: '' });
  assert.deepEqual(parseMenuPath('/category/a?layout=list&viewLayout=alternativo'), { type: 'custom' }, 'legado + viewLayout não é canônico: preservado byte a byte');

  // Links externos NUNCA recebem viewLayout no build e permanecem `url` byte a byte com qualquer query.
  assert.equal(buildMenuPath({ type: 'url', url: 'https://example.org/x', viewLayout: canName }), 'https://example.org/x');
  assert.deepEqual(parseMenuPath('https://example.org/x?viewLayout=alternativo'), { type: 'url', url: 'https://example.org/x?viewLayout=alternativo' }, 'url externa preservada byte a byte');
  assert.equal(buildMenuPath({ type: 'url', url: 'javascript:alert(1)', viewLayout: canName }), null);

  // Query duplicada, fora da ordem canônica, com nome inválido ou com chaves extras caem como custom.
  for (const path of [
    '/category/a?viewLayout=alternativo&viewLayout=alternativo',
    '/category/a?viewLayout=alternativo&articleList=blog',
    '/category/a?viewLayout=alternativo&orderBy=title-asc',
    '/category/a?viewLayout=Alternativo',
    '/category/a?viewLayout=',
    '/category/a?viewLayout=alternativo&x=1',
    '/article/a?viewLayout=alternativo&x=1',
    '/article/a?viewLayout=Alternativo',
    '/article/a?viewLayout=alternativo&viewLayout=alternativo',
    '/article/a?x=1',
    '/tag/t?viewLayout=Alternativo',
    '/?viewLayout=Alternativo',
    '/?viewLayout=a b',
    '/?viewLayout=alternativo&x=1',
    '/?layout=list&viewLayout=alternativo',
    '/tags?viewLayout=alternativo&x=1',
    '/search?x=1',
    '/archive?viewLayout=alternativo&viewLayout=alternativo'
  ]) {
    assert.deepEqual(parseMenuPath(path), { type: 'custom' }, `não canônico preservado: ${path}`);
  }

  // Nome no limite (40 caracteres) é canônico nos dois sentidos; alias codificado volta decodificado.
  const max = 'a'.repeat(40);
  assert.equal(buildMenuPath({ type: 'home', viewLayout: max }), `/?viewLayout=${max}`);
  assert.deepEqual(parseMenuPath(`/?viewLayout=${max}`), { type: 'home', viewLayout: max });
  assert.equal(buildMenuPath({ type: 'article', article: 'a b', viewLayout: canName }), '/article/a%20b?viewLayout=alternativo');
  assert.deepEqual(parseMenuPath('/article/a%20b?viewLayout=alternativo'), { type: 'article', article: 'a b', viewLayout: canName });
  assert.equal(buildMenuPath({ type: 'tag', tag: 'copa 2026', viewLayout: canName }), '/tag/copa%202026?viewLayout=alternativo');
  assert.deepEqual(parseMenuPath('/tag/copa%202026?viewLayout=alternativo'), { type: 'tag', tag: 'copa 2026', viewLayout: canName });

  // Sem viewLayout o comportamento de menu-path é o de antes (regressão mínima dos tipos simples).
  for (const [path, expected] of [['/', 'home'], ['/tags', 'tags'], ['/search', 'search'], ['/archive', 'archive'], ['/article/a', 'article'], ['/tag/t', 'tag']]) {
    const parsed = parseMenuPath(path);
    assert.equal(parsed.type, expected, `regressão: ${path}`);
    assert.equal('viewLayout' in parsed, false, `sem chave viewLayout quando ausente: ${path}`);
  }

  // menuPathKey (0.17.39, inalterado): viewLayout não muda o item ativo — em /category/ descarta toda
  // a query; nos demais caminhos descarta a query que não seja layout=list.
  assert.equal(menuPathKey('/category/x?articleList=blog&viewLayout=alternativo'), '/category/x');
  assert.equal(menuPathKey('/article/a?viewLayout=alternativo'), '/article/a');
  assert.equal(menuPathKey('/?viewLayout=alternativo'), '/');
  assert.equal(menuPathKey('/tags?viewLayout=alternativo'), '/tags');

  console.log('ok - menu-path viewLayout (R-01 §2.3): serialização canônica por tipo com view, round-trip estrito, legado layout=list intocado, url/custom preservados, não canônico continua custom');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  try { runMenuPathViewLayoutTests(); } catch (error) { console.error(error); process.exitCode = 1; }
}
