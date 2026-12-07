import assert from 'node:assert/strict';
import { MENU_TYPES, buildMenuPath, parseMenuPath } from '../src/administrator/components/com_minijoomla/menu-types.js';
import * as model from '../src/administrator/components/com_menus/src/Model/menu-item.js';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';
import { COMPONENT_OPTIONS } from '../src/libraries/minijoomla/application/component-options.js';

export function runAdminMenuModelTests() {
  assert.equal(MENU_TYPES, model.MENU_TYPES);
  assert.equal(buildMenuPath, model.buildMenuPath);
  assert.equal(parseMenuPath, model.parseMenuPath);
  assert.deepEqual(model.ARTICLE_ORDER_KEYS, ['publishUp-desc', 'publishUp-asc', 'title-asc']);
  assert.equal(Object.isFrozen(model.ARTICLE_ORDER_KEYS), true);
  // articleOrderOptions() deriva rótulos/valores das opções reais de orderBy em com_content.
  const contentOrderBy = COMPONENT_OPTIONS.find((component) => component.key === 'content').params.find((param) => param.name === 'orderBy');
  assert.deepEqual(model.articleOrderOptions(), contentOrderBy.options.map(({ value, label }) => ({ value, label })));
  assert.deepEqual(model.articleOrderOptions().map((option) => option.label), ['Mais recentes primeiro', 'Mais antigos primeiro', 'Título (A-Z)']);
  // Build e parse dos caminhos de categoria: blog e lista, cada um sem ordem e com cada uma das 3 chaves.
  for (const order of ['', ...model.ARTICLE_ORDER_KEYS]) {
    const expectedBlog = `/category/a%20b${order ? `?orderBy=${order}` : ''}`;
    const expectedList = `/category/a%20b?layout=list${order ? `&orderBy=${order}` : ''}`;
    for (const [type, expected] of [['category-blog', expectedBlog], ['category-list', expectedList]]) {
      const built = model.buildMenuPath({ type, category: 'a b', articleOrder: order });
      assert.equal(built, expected, `build ${type} ordem=${order}`);
      const parsed = model.parseMenuPath(built);
      assert.equal(parsed.type, type, `parse type ${type} ordem=${order}`);
      assert.equal(parsed.category, 'a b', `parse category ${type} ordem=${order}`);
      assert.equal(parsed.articleOrder ?? '', order, `parse ordem=${order} ${type}`);
      assert.equal(model.buildMenuPath({ type: parsed.type, category: parsed.category, articleOrder: parsed.articleOrder }), built, `roundtrip ${type} ordem=${order}`);
    }
  }
  assert.equal(model.buildMenuPath({ type: 'category-blog', category: 'a b', articleOrder: 'publishUp-asc' }), '/category/a%20b?orderBy=publishUp-asc');
  assert.equal(model.buildMenuPath({ type: 'category-list', category: 'a b', articleOrder: 'title-asc' }), '/category/a%20b?layout=list&orderBy=title-asc');
  assert.equal(model.parseMenuPath('/category/a%20b?layout=list&orderBy=title-asc').articleOrder, 'title-asc', 'alias codificado com ordem');
  // Ordem inválida/ausente nunca vira orderBy; demais tipos ignoram articleOrder.
  for (const order of [null, undefined, '', 'x', 'orderBy', 'publishUp']) {
    assert.equal(model.buildMenuPath({ type: 'category-blog', category: 'a', articleOrder: order }), '/category/a', `blog ignora ordem inválida: ${order}`);
    assert.equal(model.buildMenuPath({ type: 'category-list', category: 'a', articleOrder: order }), '/category/a?layout=list', `lista ignora ordem inválida: ${order}`);
  }
  for (const [type, input, expected] of [['article', { article: 'a' }, '/article/a'], ['tag', { tag: 't' }, '/tag/t'], ['url', { url: 'https://example.org/x' }, 'https://example.org/x']]) {
    assert.equal(model.buildMenuPath({ type, ...input, articleOrder: 'title-asc' }), expected, `${type} ignora ordem`);
  }
  // Não canônico vira custom, preservado byte a byte.
  for (const path of ['/category/a?orderBy=publishUp-asc&layout=list', '/category/a?orderBy=x', '/category/a?layout=list&orderBy=title-asc&x=1', '/category/a?layout=grid', '/category/a?layout=list&layout=list', '/category/a?orderBy=publishUp-asc&orderBy=title-asc']) {
    assert.deepEqual(model.parseMenuPath(path), { type: 'custom' }, `custom: ${path}`);
  }
  assert.equal(model.toMenuFormValues().articleOrder, '');
  assert.equal(model.toMenuFormValues({}).articleOrder, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a' }).articleOrder, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a?layout=list' }).articleOrder, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a?orderBy=publishUp-asc' }).articleOrder, 'publishUp-asc');
  assert.equal(model.toMenuFormValues({ path: '/category/a?layout=list&orderBy=title-asc' }).articleOrder, 'title-asc');
  assert.equal(model.toMenuFormValues().menuType, 'category-blog');
  assert.equal(model.toMenuFormValues().targetCategory, 'noticias');
  for (const path of ['/', '/tags', '/search', '/archive', '/category/a', '/category/a?layout=list', '/category/a?orderBy=publishUp-asc', '/category/a?layout=list&orderBy=title-asc', '/article/a%20b', '/tag/c%20d', 'https://example.org/x']) {
    const record = Object.freeze(Object.defineProperty({ id: 7, title: 'Menu', path }, 'etag', { value: '"captured"' }));
    const values = model.toMenuFormValues(record);
    assert.equal(model.prepareMenuFormValues(values, record).path, path, `roundtrip via form: ${path}`);
    assert.equal(record.etag, '"captured"');
    assert.equal('etag' in values, false);
  }
  for (const path of ['/old/path?a=b#item', '/article/%broken', '/category/a?legacy=1']) {
    const record = Object.freeze({ path });
    const values = Object.freeze({ ...model.toMenuFormValues(record), title: 'Renomeado', path: '/tampered' });
    const input = model.prepareMenuFormValues(values, record);
    assert.equal(input.path, path, 'custom path is the captured record, not an editable forged path');
    assert.equal(input.title, 'Renomeado');
    for (const name of ['menuType', 'targetCategory', 'targetArticle', 'targetTag', 'targetUrl', 'articleOrder']) assert.equal(name in input, false);
    assert.equal(model.menuTypeOptions(values).at(-1).value, 'custom');
  }
  assert.ok(!model.menuTypeOptions(model.toMenuFormValues({ path: '/' })).some(({ value }) => value === 'custom'));
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category-list', targetCategory: 'a b' }), { title: 'X', path: '/category/a%20b?layout=list' });
  // articleOrder válido entra só no path; inválido é recusado; artigo ignora a ordem.
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category-list', targetCategory: 'a b', articleOrder: 'title-asc' }), { title: 'X', path: '/category/a%20b?layout=list&orderBy=title-asc' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category-blog', targetCategory: 'a', articleOrder: 'publishUp-asc' }), { title: 'X', path: '/category/a?orderBy=publishUp-asc' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category-blog', targetCategory: 'a', articleOrder: '' }), { title: 'X', path: '/category/a' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'article', targetArticle: 'z', articleOrder: 'title-asc' }), { title: 'X', path: '/article/z' });
  assert.throws(() => model.prepareMenuFormValues({ title: 'X', menuType: 'category-blog', targetCategory: 'a', articleOrder: 'invalid' }), (error) => error instanceof ValidationError && error.message === 'Ordem dos artigos inválida.');
  for (const values of [{ menuType: 'custom' }, { menuType: 'article' }, { menuType: 'unknown' }, { menuType: 'url', targetUrl: 'javascript:alert(1)' }]) assert.throws(() => model.prepareMenuFormValues(values), ValidationError);
  console.log('ok - com_menus model: canonical/legacy identity, typed roundtrips, per-item article order and exact custom-path preservation');
}
