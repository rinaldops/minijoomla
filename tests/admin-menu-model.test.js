import assert from 'node:assert/strict';
import { MENU_TYPES, buildMenuPath, parseMenuPath } from '../src/administrator/components/com_minijoomla/menu-types.js';
import * as model from '../src/administrator/components/com_menus/src/Model/menu-item.js';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';
import { COMPONENT_OPTIONS } from '../src/libraries/minijoomla/application/component-options.js';
import { menuPathKey } from '../src/libraries/minijoomla/application/module-assignment.js';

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
  // articleListOptions()/filterFieldOptions() (0.17.37) expõem a única escolha possível: Mostrar.
  assert.deepEqual(model.ARTICLE_LIST_KEYS, ['show']);
  assert.equal(Object.isFrozen(model.ARTICLE_LIST_KEYS), true);
  assert.deepEqual(model.articleListOptions(), [{ value: 'show', label: 'Mostrar' }]);
  assert.deepEqual(model.FILTER_FIELD_KEYS, ['show']);
  assert.equal(Object.isFrozen(model.FILTER_FIELD_KEYS), true);
  assert.deepEqual(model.filterFieldOptions(), [{ value: 'show', label: 'Mostrar' }]);
  // Build e parse dos caminhos de categoria: blog e lista, cada um sem ordem e com cada uma das 3 chaves,
  // crossed com as 4 combinações de articleList/filterField (0.17.37): só a lista grava, sempre nessa ordem.
  for (const order of ['', ...model.ARTICLE_ORDER_KEYS]) {
    const expectedBlog = `/category/a%20b${order ? `?orderBy=${order}` : ''}`;
    {
      // Blog nunca grava lista/filtro; parse continua reconhecendo só a ordem.
      const built = model.buildMenuPath({ type: 'category-blog', category: 'a b', articleOrder: order, articleList: 'show', filterField: 'show' });
      assert.equal(built, expectedBlog, `build category-blog ordem=${order} ignora lista e filtro`);
      const parsed = model.parseMenuPath(built);
      assert.equal(parsed.type, 'category-blog', `parse type category-blog ordem=${order}`);
      assert.equal(parsed.category, 'a b', `parse category blog ordem=${order}`);
      assert.equal(parsed.articleOrder ?? '', order, `parse ordem blog=${order}`);
      assert.equal(parsed.articleList, undefined, `parse blog nunca devolve lista ordem=${order}`);
      assert.equal(parsed.filterField, undefined, `parse blog nunca devolve filtro ordem=${order}`);
      assert.equal(model.buildMenuPath({ type: parsed.type, category: parsed.category, articleOrder: parsed.articleOrder, articleList: parsed.articleList, filterField: parsed.filterField }), built, `roundtrip blog ordem=${order}`);
    }
    for (const articleList of ['', 'show']) for (const filterField of ['', 'show']) {
      const expectedList = `/category/a%20b?layout=list${order ? `&orderBy=${order}` : ''}${articleList ? '&articleList=show' : ''}${filterField ? '&filterField=show' : ''}`;
      const built = model.buildMenuPath({ type: 'category-list', category: 'a b', articleOrder: order, articleList, filterField });
      assert.equal(built, expectedList, `build category-list ordem=${order} lista=${articleList} filtro=${filterField}`);
      const parsed = model.parseMenuPath(built);
      assert.equal(parsed.type, 'category-list', `parse type category-list ordem=${order} lista=${articleList} filtro=${filterField}`);
      assert.equal(parsed.category, 'a b', `parse category ordem=${order} lista=${articleList} filtro=${filterField}`);
      assert.equal(parsed.articleOrder ?? '', order, `parse ordem=${order} lista=${articleList} filtro=${filterField}`);
      assert.equal(parsed.articleList ?? '', articleList, `parse lista=${articleList} ordem=${order} filtro=${filterField}`);
      assert.equal(parsed.filterField ?? '', filterField, `parse filtro=${filterField} ordem=${order} lista=${articleList}`);
      assert.equal(model.buildMenuPath({ type: parsed.type, category: parsed.category, articleOrder: parsed.articleOrder, articleList: parsed.articleList, filterField: parsed.filterField }), built, `roundtrip ordem=${order} lista=${articleList} filtro=${filterField}`);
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
  // Filtro/lista inválidos ou ausentes nunca viram parâmetros; demais tipos ignoram ambos.
  for (const articleList of [null, undefined, '', 'x', 'hide', 'articleList']) {
    assert.equal(model.buildMenuPath({ type: 'category-blog', category: 'a', articleList }), '/category/a', `blog ignora lista inválida: ${articleList}`);
    assert.equal(model.buildMenuPath({ type: 'category-list', category: 'a', articleList }), '/category/a?layout=list', `lista ignora lista inválida: ${articleList}`);
  }
  for (const filterField of [null, undefined, '', 'x', 'hide', 'filterField']) {
    assert.equal(model.buildMenuPath({ type: 'category-blog', category: 'a', filterField }), '/category/a', `blog ignora filtro inválido: ${filterField}`);
    assert.equal(model.buildMenuPath({ type: 'category-list', category: 'a', filterField }), '/category/a?layout=list', `lista ignora filtro inválido: ${filterField}`);
  }
  for (const [type, input, expected] of [['article', { article: 'a' }, '/article/a'], ['tag', { tag: 't' }, '/tag/t'], ['url', { url: 'https://example.org/x' }, 'https://example.org/x']]) {
    assert.equal(model.buildMenuPath({ type, ...input, articleOrder: 'title-asc' }), expected, `${type} ignora ordem`);
    assert.equal(model.buildMenuPath({ type, ...input, articleList: 'show', filterField: 'show' }), expected, `${type} ignora lista e filtro`);
  }
  // Não canônico vira custom, preservado byte a byte.
  for (const path of ['/category/a?orderBy=publishUp-asc&layout=list', '/category/a?orderBy=x', '/category/a?layout=list&orderBy=title-asc&x=1', '/category/a?layout=grid', '/category/a?layout=list&layout=list', '/category/a?orderBy=publishUp-asc&orderBy=title-asc',
    // articleList/filterField (0.17.37): ordem invertida, sem layout=list, valor inválido ou repetido.
    '/category/a?layout=list&filterField=show&articleList=show', '/category/a?articleList=show', '/category/a?layout=list&articleList=x', '/category/a?layout=list&articleList=show&articleList=show',
    '/category/a?layout=list&filterField=show&orderBy=title-asc', '/category/a?filterField=show', '/category/a?layout=list&filterField=x', '/category/a?layout=list&filterField=show&filterField=show']) {
    assert.deepEqual(model.parseMenuPath(path), { type: 'custom' }, `custom: ${path}`);
  }
  assert.equal(model.toMenuFormValues().articleOrder, '');
  assert.equal(model.toMenuFormValues({}).articleOrder, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a' }).articleOrder, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a?layout=list' }).articleOrder, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a?orderBy=publishUp-asc' }).articleOrder, 'publishUp-asc');
  assert.equal(model.toMenuFormValues({ path: '/category/a?layout=list&orderBy=title-asc' }).articleOrder, 'title-asc');
  // toMenuFormValues devolve articleList e filterField ('' ou 'show') a partir do path canônico;
  // o legado &filterField=hide (0.17.36) é lido como padrão oculto ('') e o salvamento grava o canônico sem o sufixo.
  assert.equal(model.toMenuFormValues().articleList, '');
  assert.equal(model.toMenuFormValues({}).articleList, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a' }).articleList, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a?layout=list' }).articleList, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a?layout=list&articleList=show' }).articleList, 'show');
  assert.equal(model.toMenuFormValues({ path: '/category/a?layout=list&orderBy=title-asc&articleList=show' }).articleList, 'show');
  assert.equal(model.toMenuFormValues().filterField, '');
  assert.equal(model.toMenuFormValues({}).filterField, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a' }).filterField, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a?layout=list' }).filterField, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a?layout=list&filterField=show' }).filterField, 'show');
  assert.equal(model.toMenuFormValues({ path: '/category/a?layout=list&articleList=show&filterField=show' }).filterField, 'show');
  assert.deepEqual(model.parseMenuPath('/category/estrutura?layout=list&filterField=hide'), { type: 'category-list', category: 'estrutura' }, 'legado filterField=hide é reconhecido como category-list');
  assert.equal(model.toMenuFormValues({ path: '/category/estrutura?layout=list&filterField=hide' }).filterField, '', 'legado hide vira o padrão oculto');
  assert.equal(model.toMenuFormValues({ path: '/category/estrutura?layout=list&filterField=hide' }).articleList, '', 'legado hide não habilita a lista');
  assert.equal(model.prepareMenuFormValues(model.toMenuFormValues({ path: '/category/estrutura?layout=list&filterField=hide' })).path, '/category/estrutura?layout=list', 'salvar o legado grava o canônico sem o sufixo');
  assert.deepEqual(model.parseMenuPath('/category/estrutura?layout=list&orderBy=title-asc&filterField=hide'), { type: 'category-list', category: 'estrutura', articleOrder: 'title-asc' }, 'legado com orderBy também é reconhecido');
  assert.equal(model.prepareMenuFormValues(model.toMenuFormValues({ path: '/category/estrutura?layout=list&orderBy=title-asc&filterField=hide' })).path, '/category/estrutura?layout=list&orderBy=title-asc', 'salvar o legado com orderBy grava o canônico');
  // menuPathKey descarta a query (exceto layout=list): o item de menu com os parâmetros novos continua destacado.
  assert.equal(menuPathKey('/category/estrutura?layout=list&articleList=show&filterField=show'), menuPathKey('/category/estrutura?layout=list'), 'menuPathKey ignora articleList/filterField');
  assert.equal(menuPathKey('/category/estrutura?layout=list&filterField=hide'), menuPathKey('/category/estrutura?layout=list'), 'menuPathKey ignora o legado filterField=hide');
  assert.equal(model.toMenuFormValues().menuType, 'category-blog');
  assert.equal(model.toMenuFormValues().targetCategory, 'noticias');
  for (const path of ['/', '/tags', '/search', '/archive', '/category/a', '/category/a?layout=list', '/category/a?orderBy=publishUp-asc', '/category/a?layout=list&orderBy=title-asc', '/category/a?layout=list&articleList=show', '/category/a?layout=list&articleList=show&filterField=show', '/article/a%20b', '/tag/c%20d', 'https://example.org/x']) {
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
    for (const name of ['menuType', 'targetCategory', 'targetArticle', 'targetTag', 'targetUrl', 'articleOrder', 'articleList', 'filterField']) assert.equal(name in input, false);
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
  // articleList/filterField válidos entram só no path da lista, nessa ordem; blog e demais tipos ignoram; inválidos são recusados.
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category-list', targetCategory: 'a b', articleList: 'show' }), { title: 'X', path: '/category/a%20b?layout=list&articleList=show' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category-list', targetCategory: 'a b', articleList: 'show', filterField: 'show' }), { title: 'X', path: '/category/a%20b?layout=list&articleList=show&filterField=show' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category-list', targetCategory: 'a b', articleOrder: 'title-asc', articleList: 'show', filterField: 'show' }), { title: 'X', path: '/category/a%20b?layout=list&orderBy=title-asc&articleList=show&filterField=show' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category-list', targetCategory: 'a b', articleList: '' }), { title: 'X', path: '/category/a%20b?layout=list' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category-blog', targetCategory: 'a', articleList: 'show', filterField: 'show' }), { title: 'X', path: '/category/a' }, 'blog nunca grava articleList/filterField');
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'article', targetArticle: 'z', articleList: 'show', filterField: 'show' }), { title: 'X', path: '/article/z' });
  assert.throws(() => model.prepareMenuFormValues({ title: 'X', menuType: 'category-list', targetCategory: 'a', articleList: 'hide' }), (error) => error instanceof ValidationError && error.message === 'Lista de artigos inválida.');
  assert.throws(() => model.prepareMenuFormValues({ title: 'X', menuType: 'category-list', targetCategory: 'a', filterField: 'hide' }), (error) => error instanceof ValidationError && error.message === 'Campo de filtro inválido.');
  for (const values of [{ menuType: 'custom' }, { menuType: 'article' }, { menuType: 'unknown' }, { menuType: 'url', targetUrl: 'javascript:alert(1)' }]) assert.throws(() => model.prepareMenuFormValues(values), ValidationError);
  console.log('ok - com_menus model: canonical/legacy identity, typed roundtrips, per-item article order, optional list/filter elements and exact custom-path preservation');
}
