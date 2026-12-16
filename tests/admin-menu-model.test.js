import assert from 'node:assert/strict';
import { MENU_TYPES, buildMenuPath, parseMenuPath } from '../src/administrator/components/com_minijoomla/menu-types.js';
import * as model from '../src/administrator/components/com_menus/src/Model/menu-item.js';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';
import { COMPONENT_OPTIONS } from '../src/libraries/minijoomla/application/component-options.js';
import { menuPathKey, resolveActiveMenuItemId } from '../src/libraries/minijoomla/application/module-assignment.js';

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
  // articleListOptions() (0.17.39): Blog e Tabela; filterFieldOptions() continua só Mostrar.
  assert.deepEqual(model.ARTICLE_LIST_KEYS, ['blog', 'table']);
  assert.equal(Object.isFrozen(model.ARTICLE_LIST_KEYS), true);
  assert.deepEqual(model.articleListOptions(), [{ value: 'blog', label: 'Blog' }, { value: 'table', label: 'Tabela' }]);
  assert.deepEqual(model.FILTER_FIELD_KEYS, ['show']);
  assert.equal(Object.isFrozen(model.FILTER_FIELD_KEYS), true);
  assert.deepEqual(model.filterFieldOptions(), [{ value: 'show', label: 'Mostrar' }]);
  // Um único tipo Categoria (0.17.39) no lugar de category-blog/category-list.
  assert.deepEqual(MENU_TYPES.map((type) => type.key), ['home', 'category', 'article', 'tag', 'tags', 'search', 'archive', 'url', 'component']);
  // Ida e volta canônica: todas as combinações de orderBy (com/sem), articleList (''/blog/table)
  // e filterField (''/show), sempre na ordem orderBy, articleList, filterField, sem layout.
  for (const order of ['', ...model.ARTICLE_ORDER_KEYS]) {
    for (const articleList of ['', 'blog', 'table']) for (const filterField of ['', 'show']) {
      const expected = `/category/a%20b${order || articleList || filterField ? `?${[order ? `orderBy=${order}` : '', articleList === 'blog' || articleList === 'table' ? `articleList=${articleList}` : '', filterField === 'show' ? 'filterField=show' : ''].filter(Boolean).join('&')}` : ''}`;
      const built = model.buildMenuPath({ type: 'category', category: 'a b', articleOrder: order, articleList, filterField });
      assert.equal(built, expected, `build ordem=${order} lista=${articleList} filtro=${filterField}`);
      assert.ok(!built.includes('layout'), `sem layout ordem=${order} lista=${articleList} filtro=${filterField}`);
      const parsed = model.parseMenuPath(built);
      assert.equal(parsed.type, 'category', `parse type ordem=${order} lista=${articleList} filtro=${filterField}`);
      assert.equal(parsed.category, 'a b', `parse category ordem=${order} lista=${articleList} filtro=${filterField}`);
      assert.equal(parsed.articleOrder ?? '', order, `parse ordem=${order} lista=${articleList} filtro=${filterField}`);
      assert.equal(parsed.articleList ?? '', articleList, `parse lista=${articleList} ordem=${order} filtro=${filterField}`);
      assert.equal(parsed.filterField ?? '', filterField, `parse filtro=${filterField} ordem=${order} lista=${articleList}`);
      assert.equal(model.buildMenuPath({ type: 'category', category: parsed.category, articleOrder: parsed.articleOrder, articleList: parsed.articleList, filterField: parsed.filterField }), built, `roundtrip ordem=${order} lista=${articleList} filtro=${filterField}`);
    }
  }
  assert.equal(model.buildMenuPath({ type: 'category', category: 'a b', articleOrder: 'publishUp-asc' }), '/category/a%20b?orderBy=publishUp-asc');
  assert.equal(model.parseMenuPath('/category/a%20b?orderBy=title-asc').articleOrder, 'title-asc', 'alias codificado com ordem');
  // Ordem inválida/ausente nunca vira orderBy; os demais tipos ignoram articleOrder.
  for (const order of [null, undefined, '', 'x', 'orderBy', 'publishUp']) {
    assert.equal(model.buildMenuPath({ type: 'category', category: 'a', articleOrder: order }), '/category/a', `ignora ordem inválida: ${order}`);
  }
  // Lista/filtro inválidos ou ausentes nunca viram parâmetros; os demais tipos ignoram ambos.
  for (const articleList of [null, undefined, '', 'x', 'show', 'articleList']) {
    assert.equal(model.buildMenuPath({ type: 'category', category: 'a', articleList }), '/category/a', `ignora lista inválida: ${articleList}`);
  }
  for (const filterField of [null, undefined, '', 'x', 'hide', 'filterField']) {
    assert.equal(model.buildMenuPath({ type: 'category', category: 'a', filterField }), '/category/a', `ignora filtro inválido: ${filterField}`);
  }
  for (const [type, input, expected] of [['article', { article: 'a' }, '/article/a'], ['tag', { tag: 't' }, '/tag/t'], ['url', { url: 'https://example.org/x' }, 'https://example.org/x']]) {
    assert.equal(model.buildMenuPath({ type, ...input, articleOrder: 'title-asc' }), expected, `${type} ignora ordem`);
    assert.equal(model.buildMenuPath({ type, ...input, articleList: 'table', filterField: 'show' }), expected, `${type} ignora lista e filtro`);
  }
  // Não canônico vira custom, preservado byte a byte. Sem leitura legada de blog:
  // qualquer ?layout=list é legado de lista; ordens trocadas, chaves repetidas ou
  // valores fora do contrato continuam custom.
  for (const path of ['/category/a?orderBy=publishUp-asc&layout=list', '/category/a?orderBy=x', '/category/a?layout=list&orderBy=title-asc&x=1', '/category/a?layout=grid', '/category/a?layout=list&layout=list', '/category/a?orderBy=publishUp-asc&orderBy=title-asc',
    '/category/a?articleList=table&orderBy=title-asc', '/category/a?articleList=blog&articleList=blog', '/category/a?filterField=show&articleList=blog', '/category/a?orderBy=title-asc&filterField=show&articleList=table']) {
    assert.deepEqual(model.parseMenuPath(path), { type: 'custom' }, `custom: ${path}`);
  }
  assert.equal(model.toMenuFormValues().articleOrder, '');
  assert.equal(model.toMenuFormValues({}).articleOrder, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a' }).articleOrder, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a?orderBy=publishUp-asc' }).articleOrder, 'publishUp-asc');
  // toMenuFormValues devolve articleList (''/blog/table) e filterField (''/show) do canônico novo.
  assert.equal(model.toMenuFormValues().articleList, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a' }).articleList, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a?articleList=blog' }).articleList, 'blog');
  assert.equal(model.toMenuFormValues({ path: '/category/a?orderBy=title-asc&articleList=table' }).articleList, 'table');
  assert.equal(model.toMenuFormValues().filterField, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a' }).filterField, '');
  assert.equal(model.toMenuFormValues({ path: '/category/a?filterField=show' }).filterField, 'show');
  assert.equal(model.toMenuFormValues({ path: '/category/a?articleList=table&filterField=show' }).filterField, 'show');
  // Formas legadas EXATAS (0.17.36/0.17.37) são lidas como category; salvar grava o canônico novo
  // (sem layout, articleList=show vira table, filterField=hide vira '' e show permanece show).
  assert.deepEqual(model.parseMenuPath('/category/a?layout=list'), { type: 'category', category: 'a', articleList: '', filterField: '' });
  assert.deepEqual(model.parseMenuPath('/category/a?layout=list&articleList=show'), { type: 'category', category: 'a', articleList: 'table', filterField: '' });
  assert.deepEqual(model.parseMenuPath('/category/a?layout=list&filterField=show'), { type: 'category', category: 'a', articleList: '', filterField: 'show' });
  assert.deepEqual(model.parseMenuPath('/category/a?layout=list&articleList=show&filterField=show'), { type: 'category', category: 'a', articleList: 'table', filterField: 'show' });
  assert.deepEqual(model.parseMenuPath('/category/a?layout=list&orderBy=title-asc&articleList=show&filterField=show'), { type: 'category', category: 'a', articleOrder: 'title-asc', articleList: 'table', filterField: 'show' });
  assert.deepEqual(model.parseMenuPath('/category/a?layout=list&filterField=hide'), { type: 'category', category: 'a', articleList: '', filterField: '' }, 'legado 0.17.36 hide vira padrão oculto');
  assert.deepEqual(model.parseMenuPath('/category/a?layout=list&orderBy=publishUp-asc&filterField=hide'), { type: 'category', category: 'a', articleOrder: 'publishUp-asc', articleList: '', filterField: '' });
  const legacySaved = (path) => { const values = model.toMenuFormValues({ path }); return model.prepareMenuFormValues({ title: 'X', menuType: values.menuType, targetCategory: values.targetCategory, articleOrder: values.articleOrder, articleList: values.articleList, filterField: values.filterField }).path; };
  assert.equal(legacySaved('/category/a?layout=list'), '/category/a');
  assert.equal(legacySaved('/category/a?layout=list&articleList=show'), '/category/a?articleList=table');
  assert.equal(legacySaved('/category/a?layout=list&filterField=show'), '/category/a?filterField=show');
  assert.equal(legacySaved('/category/a?layout=list&articleList=show&filterField=show'), '/category/a?articleList=table&filterField=show');
  assert.equal(legacySaved('/category/a?layout=list&orderBy=title-asc&articleList=show&filterField=show'), '/category/a?orderBy=title-asc&articleList=table&filterField=show');
  assert.equal(legacySaved('/category/a?layout=list&filterField=hide'), '/category/a');
  assert.equal(legacySaved('/category/a?layout=list&orderBy=publishUp-asc&filterField=hide'), '/category/a?orderBy=publishUp-asc');
  // menuPathKey (0.17.39): em /category/... devolve só a base; o destaque do item atual
  // vale com ou sem os parâmetros no endereço.
  assert.equal(menuPathKey('/category/x?articleList=blog'), '/category/x');
  assert.equal(menuPathKey('/category/x?layout=list&articleList=show'), '/category/x');
  assert.equal(resolveActiveMenuItemId([{ id: 9, title: 'Tabela', path: '/category/x?articleList=table', published: true }], '/category/x'), 9, 'resolveActiveMenuItemId acha o item pelo caminho base');
  assert.equal(model.toMenuFormValues().menuType, 'category');
  assert.equal(model.toMenuFormValues().targetCategory, 'noticias');
  for (const path of ['/', '/tags', '/search', '/archive', '/category/a', '/category/a?orderBy=publishUp-asc', '/category/a?articleList=blog', '/category/a?articleList=table&filterField=show', '/category/a?orderBy=publishUp-asc&articleList=table&filterField=show', '/article/a%20b', '/tag/c%20d', 'https://example.org/x']) {
    const record = Object.freeze(Object.defineProperty({ id: 7, title: 'Menu', path }, 'etag', { value: '"captured"' }));
    const values = model.toMenuFormValues(record);
    assert.equal(model.prepareMenuFormValues(values, record).path, path, `roundtrip via form: ${path}`);
    assert.equal(record.etag, '"captured"');
    assert.equal('etag' in values, false);
  }
  assert.ok(!model.menuTypeOptions(model.toMenuFormValues({ path: '/' })).some(({ value }) => value === 'custom'));
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a b' }), { title: 'X', path: '/category/a%20b' });
  // articleOrder válido entra só no path; inválido é recusado; artigo ignora a ordem.
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a b', articleOrder: 'title-asc' }), { title: 'X', path: '/category/a%20b?orderBy=title-asc' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a', articleOrder: '' }), { title: 'X', path: '/category/a' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'article', targetArticle: 'z', articleOrder: 'title-asc' }), { title: 'X', path: '/article/z' });
  assert.throws(() => model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a', articleOrder: 'invalid' }), (error) => error instanceof ValidationError && error.message === 'Ordem dos artigos inválida.');
  // articleList/filterField válidos entram só no path, nessa ordem; os demais tipos ignoram; inválidos são recusados.
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a b', articleList: 'blog' }), { title: 'X', path: '/category/a%20b?articleList=blog' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a b', articleList: 'table' }), { title: 'X', path: '/category/a%20b?articleList=table' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a b', articleList: 'table', filterField: 'show' }), { title: 'X', path: '/category/a%20b?articleList=table&filterField=show' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a b', articleOrder: 'title-asc', articleList: 'blog', filterField: 'show' }), { title: 'X', path: '/category/a%20b?orderBy=title-asc&articleList=blog&filterField=show' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a b', articleList: '' }), { title: 'X', path: '/category/a%20b' });
  assert.deepEqual(model.prepareMenuFormValues({ title: 'X', menuType: 'article', targetArticle: 'z', articleList: 'blog', filterField: 'show' }), { title: 'X', path: '/article/z' });
  assert.throws(() => model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a', articleList: 'show' }), (error) => error instanceof ValidationError && error.message === 'Lista de artigos inválida.');
  assert.throws(() => model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a', articleList: 'x' }), (error) => error instanceof ValidationError && error.message === 'Lista de artigos inválida.');
  assert.throws(() => model.prepareMenuFormValues({ title: 'X', menuType: 'category', targetCategory: 'a', filterField: 'hide' }), (error) => error instanceof ValidationError && error.message === 'Campo de filtro inválido.');
  for (const values of [{ menuType: 'custom' }, { menuType: 'article' }, { menuType: 'unknown' }, { menuType: 'url', targetUrl: 'javascript:alert(1)' }]) assert.throws(() => model.prepareMenuFormValues(values), ValidationError);
  console.log('ok - com_menus model 0.17.39: tipo único Categoria, ida/volta canônica blog|table, legados 0.17.36/0.17.37 salvos canônicos, seleção pelo item de menu');
}
