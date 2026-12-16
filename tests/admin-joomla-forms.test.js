import assert from 'node:assert/strict';
import { createAdminApplication } from '../src/administrator/components/com_minijoomla/app.js';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { createMediaUploadService } from '../src/libraries/minijoomla/application/media-upload-service.js';
import { createContentPages } from '../src/administrator/components/com_minijoomla/content-pages.js';
import { renderArticleAdminForm } from '../src/administrator/components/com_minijoomla/render-article-form.js';
import { ARTICLE_FIELDS, ARTICLE_EDITOR_LAYOUT } from '../src/administrator/components/com_minijoomla/field-schemas.js';
import { buildMenuPath, parseMenuPath, MENU_TYPES } from '../src/administrator/components/com_minijoomla/menu-types.js';
import { MiniJoomlaArticles, MiniJoomlaCategories, MiniJoomlaTags } from '../src/libraries/minijoomla/infrastructure/spmiddle-schemas.js';
import { Router } from '../src/libraries/minijoomla/core/router.js';
import { createDemoRepositories } from '../examples/demo-repositories.js';

export function element(extra = {}) {
  const handlers = new Map();
  const attrs = {};
  return { value: '', textContent: '', disabled: false, ...extra,
    setAttribute: (name, value) => { attrs[name] = value; }, getAttribute: (name) => attrs[name],
    addEventListener(name, callback) { handlers.set(name, callback); },
    dispatch(name, event = {}) { return handlers.get(name)?.({ preventDefault() {}, ...event }); }
  };
}

// Só os controles renderizados existem (como num formulário real); apenas o despacho de eventos é simulado.
export function documentDouble(extra = {}) {
  let html = '';
  const inputs = new Map();
  const status = element();
  const imageStatus = element();
  const form = element({
    querySelector: (selector) => {
      if (selector === '[data-admin-image-status]') return imageStatus;
      const named = selector.match(/^\[(?:name|data-admin-image-file|data-admin-image-preview)="(.+)"\]$/);
      if (selector.startsWith('[data-admin-image-file')) return extra.fileInput ?? null;
      if (selector.startsWith('[data-admin-image-preview')) return extra.preview ?? null;
      return named ? inputs.get(named[1]) ?? null : null;
    },
    querySelectorAll: (selector) => selector === '[data-admin-image-upload]' ? (extra.uploadButtons ?? []) : []
  });
  const body = {
    get innerHTML() { return html; },
    set innerHTML(value) {
      html = value;
      inputs.clear();
      for (const match of value.matchAll(/<(input|textarea|select)\b([^>]*\bname="([^"]+)"[^>]*)>([\s\S]*?)(?:<\/\1>|(?=<))/g)) {
        inputs.set(match[3], element({ disabled: /\bdisabled\b/.test(match[2]), value: /\bvalue="([^"]*)"/.exec(match[2])?.[1] ?? '', checked: /\bchecked\b/.test(match[2]), selectedOptions: [] }));
      }
    },
    querySelector: (selector) => selector === '[data-admin-form]' ? form : selector === '.admin-form-status' ? status : null,
    querySelectorAll: () => []
  };
  return { documentRef: { body }, form, inputs, status, imageStatus };
}

export async function runAdminJoomlaFormsTests() {
  // 1. Schema: Trashed provisionado; colunas novas de categorias/tags com padrão Published.
  assert.ok(MiniJoomlaArticles.fields.find((field) => field.internalName === 'State').choices.includes('Trashed'));
  assert.deepEqual(MiniJoomlaCategories.fields.find((field) => field.internalName === 'State').choices, ['Published', 'Unpublished', 'Trashed']);
  assert.equal(MiniJoomlaCategories.fields.find((field) => field.internalName === 'State').defaultValue, 'Published');
  for (const name of ['Description', 'ParentId', 'State']) assert.ok(MiniJoomlaTags.fields.some((field) => field.internalName === name), `tags.${name}`);

  // 2. Menu: tipos geram o path existente e o inverso reconhece; desconhecidos viram "custom".
  assert.equal(buildMenuPath({ type: 'home' }), '/');
  assert.equal(buildMenuPath({ type: 'category', category: 'noticias' }), '/category/noticias');
  assert.equal(buildMenuPath({ type: 'article', article: 'a b' }), '/article/a%20b');
  assert.equal(buildMenuPath({ type: 'tag', tag: 'copa 2026' }), '/tag/copa%202026');
  assert.equal(buildMenuPath({ type: 'url', url: 'javascript:alert(1)' }), null, 'URL externa só http(s)');
  assert.equal(buildMenuPath({ type: 'url', url: 'https://example.org/x' }), 'https://example.org/x');
  assert.equal(buildMenuPath({ type: 'article' }), null, 'sem alvo não gera caminho');
  // Ordem por item de menu: caminho canônico com orderBy, sem layout.
  assert.equal(buildMenuPath({ type: 'category', category: 'noticias', articleOrder: 'publishUp-asc' }), '/category/noticias?orderBy=publishUp-asc');
  assert.equal(buildMenuPath({ type: 'category', category: 'noticias', articleOrder: 'invalido' }), '/category/noticias', 'ordem fora das chaves não vira orderBy');
  // Lista de artigos e campo de filtro (0.17.39): Blog/Tabela no path, na ordem orderBy, articleList, filterField.
  assert.equal(buildMenuPath({ type: 'category', category: 'noticias', articleList: 'blog' }), '/category/noticias?articleList=blog');
  assert.equal(buildMenuPath({ type: 'category', category: 'noticias', articleList: 'table' }), '/category/noticias?articleList=table');
  assert.equal(buildMenuPath({ type: 'category', category: 'noticias', articleList: 'table', filterField: 'show' }), '/category/noticias?articleList=table&filterField=show');
  assert.equal(buildMenuPath({ type: 'category', category: 'noticias', articleOrder: 'title-asc', articleList: 'table', filterField: 'show' }), '/category/noticias?orderBy=title-asc&articleList=table&filterField=show');
  assert.equal(buildMenuPath({ type: 'category', category: 'noticias', filterField: 'show' }), '/category/noticias?filterField=show');
  assert.equal(buildMenuPath({ type: 'category', category: 'noticias', articleList: 'show' }), '/category/noticias', 'valor fora de blog/table não vira parâmetro');
  for (const path of ['/', '/tags', '/search', '/archive', '/category/a', '/category/a?orderBy=publishUp-asc', '/category/a?articleList=blog', '/category/a?articleList=table&filterField=show', '/category/a?orderBy=publishUp-asc&articleList=table&filterField=show', '/article/b', '/tag/c%20d', 'https://x.test/y']) assert.equal(buildMenuPath({ type: parseMenuPath(path).type, ...Object.fromEntries(Object.entries(parseMenuPath(path))) }), path, path);
  assert.equal(parseMenuPath('/qualquer/coisa').type, 'custom');
  for (const path of ['/category/a?orderBy=publishUp-asc&layout=list', '/category/a?orderBy=x', '/category/a?layout=list&orderBy=title-asc&x=1', '/category/a?layout=grid',
    '/category/a?articleList=show&articleList=show', '/category/a?articleList=show', '/category/a?articleList=x',
    '/category/a?filterField=show&articleList=blog', '/category/a?filterField=x', '/category/a?layout=list&filterField=show&filterField=show']) assert.deepEqual(parseMenuPath(path), { type: 'custom' }, `não canônico preservado: ${path}`);
  // Legados 0.17.36/0.17.37 (layout=list): reconhecidos como category; salvar grava o canônico novo.
  assert.deepEqual(parseMenuPath('/category/a?layout=list&filterField=hide'), { type: 'category', category: 'a', articleList: '', filterField: '' });
  assert.deepEqual(parseMenuPath('/category/a?layout=list&orderBy=title-asc&filterField=hide'), { type: 'category', category: 'a', articleOrder: 'title-asc', articleList: '', filterField: '' });
  assert.deepEqual(parseMenuPath('/category/a?layout=list&articleList=show&filterField=show'), { type: 'category', category: 'a', articleList: 'table', filterField: 'show' });
  for (const path of ['/category/a?layout=list&filterField=hide&orderBy=title-asc', '/category/a?filterField=hide', '/category/a?layout=list&filterField=hide&filterField=hide']) assert.deepEqual(parseMenuPath(path), { type: 'custom' }, `legado não canônico preservado: ${path}`);
  assert.deepEqual(MENU_TYPES.map((type) => type.key), ['home', 'category', 'article', 'tag', 'tags', 'search', 'archive', 'url', 'component']);

  const storage = new Map();
  const repositories = createDemoRepositories({ storage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) } });
  const service = createAdminService(repositories);
  const category = (await service.categories.list())[0];
  const custom = await service.menu.create({ title: 'Legado', path: '/legado/personalizado', published: 'Published' });
  const typed = await service.menu.create({ title: 'Tipado', path: '/category/noticias', published: 'Published' });
  const doc = documentDouble();
  const app = createAdminApplication({ adminService: service, documentRef: doc.documentRef, autoStart: false });
  const componentManifest = {
    version: '1.0.0', element: 'com_menu_demo', routes: [{ path: 'detail', view: 'display', menu: true }],
    services: [], requires: [], adminPages: [], params: [],
    miniJoomla: { profile: 'joomla-xml-v1', key: 'menu.demo', identity: 'component:site::com_menu_demo', element: 'com_menu_demo', client: 'site', group: '' }
  };
  const component = await service.extensions.create({
    title: 'Menu demo', key: 'menu.demo', type: 'Component', entryPointUrl: '/menu/demo.js', enabled: true,
    manifestJson: JSON.stringify(componentManifest)
  });
  const componentMenu = await service.menu.create({ title: 'Rota literal', path: '/c/com_menu_demo/detail', published: 'Published' });
  const unknownSettings = '  {"legacy":{"keep":[1,false,{"byte":"exact"}]}}\n';
  const readStoredState = () => JSON.parse(storage.get('minijoomla-demo-v1'));
  const writeStoredMenuData = (id, settingsJson) => {
    const state = readStoredState();
    Object.assign(state.domains.menu.find((row) => row.id === id), { settingsJson });
    storage.set('minijoomla-demo-v1', JSON.stringify(state));
  };
  writeStoredMenuData(componentMenu.id, unknownSettings);
  await app.router.navigate(`#/menu/${custom.id}`);
  assert.match(doc.documentRef.body.innerHTML, /<option value="custom" selected>Caminho existente \(preservado\): \/legado\/personalizado<\/option>|<option value="custom"[^>]*>Caminho existente/);
  doc.inputs.set('published', element({ value: 'Published' }));
  doc.inputs.set('menuType', element({ value: 'custom' }));
  doc.inputs.set('title', element({ value: 'Legado 2' }));
  await doc.form.dispatch('submit');
  assert.equal(doc.status.textContent, 'Salvo com sucesso.');
  const keptCustom = await service.menu.get(custom.id);
  assert.equal(keptCustom.path, '/legado/personalizado', 'caminho existente preservado na edição');
  assert.equal(keptCustom.title, 'Legado 2');
  await app.router.navigate(`#/menu/${componentMenu.id}`);
  assert.match(doc.documentRef.body.innerHTML, /<option value="component" selected>Componente externo<\/option>/);
  assert.match(doc.documentRef.body.innerHTML, /<option value="\/c\/com_menu_demo\/detail" selected>Menu demo — \/detail<\/option>/);
  doc.inputs.set('title', element({ value: 'Rota literal editada' }));
  doc.inputs.set('published', element({ value: 'Published' }));
  doc.inputs.set('menuType', element({ value: 'component' }));
  doc.inputs.set('componentPath', element({ value: '/c/com_menu_demo/detail' }));
  await doc.form.dispatch('submit');
  assert.equal((await service.menu.get(componentMenu.id)).path, '/c/com_menu_demo/detail', 'path literal usa route path e nunca view id');
  assert.equal(JSON.parse((await service.menu.get(componentMenu.id)).settingsJson).legacy.keep[2].byte, 'exact');
  assert.equal(readStoredState().domains.menu.find((row) => row.id === componentMenu.id).settingsJson, unknownSettings, 'settings desconhecidas sobrevivem byte a byte');

  const activeComponent = await service.extensions.get(component.id);
  await service.extensions.update(component.id, { enabled: false }, { etag: activeComponent.etag });
  await app.router.navigate(`#/menu/${componentMenu.id}`);
  assert.match(doc.documentRef.body.innerHTML, /<option value="\/c\/com_menu_demo\/detail" selected>\/c\/com_menu_demo\/detail \(atual — componente indisponível\)<\/option>/);
  doc.inputs.set('title', element({ value: 'Componente desabilitado' }));
  doc.inputs.set('published', element({ value: 'Published' }));
  doc.inputs.set('menuType', element({ value: 'component' }));
  doc.inputs.set('componentPath', element({ value: '/c/com_menu_demo/detail' }));
  await doc.form.dispatch('submit');
  assert.equal((await service.menu.get(componentMenu.id)).path, '/c/com_menu_demo/detail', 'menu de componente desabilitado continua editável sem virar home');
  assert.equal(readStoredState().domains.menu.find((row) => row.id === componentMenu.id).settingsJson, unknownSettings, 'edição preserva bytes desconhecidos depois de desabilitar');

  const orphanMenu = await service.menu.create({ title: 'Rota órfã', path: '/c/com_removido/rota-antiga', published: 'Published' });
  writeStoredMenuData(orphanMenu.id, ' {"future":"preservar"} ');
  await app.router.navigate(`#/menu/${orphanMenu.id}`);
  assert.match(doc.documentRef.body.innerHTML, /<option value="component" selected>Componente externo<\/option>/);
  assert.match(doc.documentRef.body.innerHTML, /<option value="\/c\/com_removido\/rota-antiga" selected>\/c\/com_removido\/rota-antiga \(atual — componente indisponível\)<\/option>/);
  doc.inputs.set('published', element({ value: 'Published' }));
  doc.inputs.set('menuType', element({ value: 'component' }));
  doc.inputs.set('componentPath', element({ value: '/c/com_removido/rota-antiga' }));
  await doc.form.dispatch('submit');
  assert.equal((await service.menu.get(orphanMenu.id)).path, '/c/com_removido/rota-antiga', 'rota sem provider também permanece editável');
  assert.equal(readStoredState().domains.menu.find((row) => row.id === orphanMenu.id).settingsJson, ' {"future":"preservar"} ');
  await app.router.navigate(`#/menu/${typed.id}`);
  doc.inputs.set('published', element({ value: 'Published' }));
  doc.inputs.set('menuType', element({ value: 'category' }));
  doc.inputs.set('targetCategory', element({ value: category.alias }));
  doc.inputs.set('articleList', element({ value: 'table' }));
  await doc.form.dispatch('submit');
  assert.equal((await service.menu.get(typed.id)).path, `/category/${category.alias}?articleList=table`);
  // Ordem por item de menu no formulário: articleOrder entra no path e não é gravado como campo.
  await app.router.navigate(`#/menu/${typed.id}`);
  doc.inputs.set('published', element({ value: 'Published' }));
  doc.inputs.set('menuType', element({ value: 'category' }));
  doc.inputs.set('targetCategory', element({ value: category.alias }));
  doc.inputs.set('articleOrder', element({ value: 'publishUp-asc' }));
  doc.inputs.set('articleList', element({ value: '' }));
  await doc.form.dispatch('submit');
  const ordered = await service.menu.get(typed.id);
  assert.equal(ordered.path, `/category/${category.alias}?orderBy=publishUp-asc`);
  assert.equal('articleOrder' in ordered, false, 'articleOrder nunca é persistido como campo do registro');
  assert.equal(ordered.articleOrder, undefined);
  await app.router.navigate(`#/menu/${typed.id}`);
  doc.inputs.set('published', element({ value: 'Published' }));
  doc.inputs.set('menuType', element({ value: 'article' }));
  doc.inputs.set('targetArticle', element({ value: '' }));
  doc.inputs.set('articleList', element({ value: '' }));
  await doc.form.dispatch('submit');
  assert.match(doc.status.textContent, /Escolha o destino/);
  assert.equal((await service.menu.get(typed.id)).path, `/category/${category.alias}?orderBy=publishUp-asc`, 'sem alvo nada é gravado');

  // 2b. Ordem dos artigos: opções e rótulos do select vêm das opções de orderBy de com_content.
  {
    const { articleOrderOptions, ARTICLE_ORDER_KEYS } = await import('../src/administrator/components/com_menus/src/Model/menu-item.js');
    const { COMPONENT_OPTIONS: CONTENT_OPTIONS } = await import('../src/libraries/minijoomla/application/component-options.js');
    const contentOrderBy = CONTENT_OPTIONS.find((component) => component.key === 'content').params.find((param) => param.name === 'orderBy');
    assert.deepEqual(articleOrderOptions(), contentOrderBy.options.map(({ value, label }) => ({ value, label })));
    assert.deepEqual(articleOrderOptions().map((option) => option.label), ['Mais recentes primeiro', 'Mais antigos primeiro', 'Título (A-Z)']);
    assert.deepEqual([...ARTICLE_ORDER_KEYS], ['publishUp-desc', 'publishUp-asc', 'title-asc']);
    // O formulário do item de menu renderiza o campo "Ordem dos artigos" com a opção padrão do site.
    await app.router.navigate(`#/menu/${typed.id}`);
    assert.match(doc.documentRef.body.innerHTML, /name="articleOrder"/);
    assert.match(doc.documentRef.body.innerHTML, /Padrão do site \(Opções dos componentes\)/);
    assert.match(doc.documentRef.body.innerHTML, /Ordem dos artigos/);
  }

  // 2c. Lista de artigos e campo de filtro (0.17.39): Blog/Tabela entram só no path do tipo Categoria e não são gravados como campo.
  {
    const { articleListOptions, filterFieldOptions, ARTICLE_LIST_KEYS, FILTER_FIELD_KEYS } = await import('../src/administrator/components/com_menus/src/Model/menu-item.js');
    assert.deepEqual([...ARTICLE_LIST_KEYS], ['blog', 'table']);
    assert.deepEqual(articleListOptions(), [{ value: 'blog', label: 'Blog' }, { value: 'table', label: 'Tabela' }]);
    assert.deepEqual([...FILTER_FIELD_KEYS], ['show']);
    assert.deepEqual(filterFieldOptions(), [{ value: 'show', label: 'Mostrar' }]);
    // O formulário do item de menu renderiza "Lista de artigos" (Nenhum padrão) e "Campo de filtro" (Oculto padrão).
    await app.router.navigate(`#/menu/${typed.id}`);
    assert.match(doc.documentRef.body.innerHTML, /name="articleList"/);
    assert.match(doc.documentRef.body.innerHTML, /Nenhum \(padrão\)/);
    assert.match(doc.documentRef.body.innerHTML, /Lista de artigos/);
    assert.match(doc.documentRef.body.innerHTML, /<option value="blog"[^>]*>Blog<\/option>|<option value="blog">Blog<\/option>/);
    assert.match(doc.documentRef.body.innerHTML, /<option value="table"[^>]*>Tabela<\/option>|<option value="table">Tabela<\/option>/);
    assert.match(doc.documentRef.body.innerHTML, /name="filterField"/);
    assert.match(doc.documentRef.body.innerHTML, /Campo de filtro/);
    assert.match(doc.documentRef.body.innerHTML, /Ocultar \(padrão\)/);
    // O campo "Lista de artigos" vem imediatamente antes de "Campo de filtro" no schema.
    const { MENU_FIELDS } = await import('../src/administrator/components/com_minijoomla/field-schemas.js');
    assert.equal(MENU_FIELDS.findIndex((field) => field.name === 'articleList'), MENU_FIELDS.findIndex((field) => field.name === 'filterField') - 1, 'articleList antes de filterField');
    // Um único tipo "Categoria" no select; sem category-blog/category-list.
    assert.match(doc.documentRef.body.innerHTML, /<option value="category"[^>]*>Categoria<\/option>/);
    assert.doesNotMatch(doc.documentRef.body.innerHTML, /category-blog|category-list/);
    // Enviar com Tabela + filtro grava os parâmetros no path e nunca como campo do registro.
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'category' }));
    doc.inputs.set('targetCategory', element({ value: category.alias }));
    doc.inputs.set('articleOrder', element({ value: '' }));
    doc.inputs.set('articleList', element({ value: 'table' }));
    doc.inputs.set('filterField', element({ value: 'show' }));
    await doc.form.dispatch('submit');
    const filtered = await service.menu.get(typed.id);
    assert.equal(filtered.path, `/category/${category.alias}?articleList=table&filterField=show`);
    for (const name of ['articleList', 'filterField']) { assert.equal(name in filtered, false, `${name} nunca é persistido como campo do registro`); assert.equal(filtered[name], undefined); }
    // Reabrir o formulário devolve os selects marcados (salvar e reabrir mantém os valores) e o caminho gerado canônico.
    await app.router.navigate(`#/menu/${typed.id}`);
    assert.match(doc.documentRef.body.innerHTML, /<option value="table" selected>Tabela<\/option>/);
    assert.match(doc.documentRef.body.innerHTML, /<option value="show" selected>Mostrar<\/option>/);
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'category' }));
    doc.inputs.set('targetCategory', element({ value: category.alias }));
    doc.inputs.set('articleOrder', element({ value: 'title-asc' }));
    doc.inputs.set('articleList', element({ value: 'blog' }));
    doc.inputs.set('filterField', element({ value: '' }));
    await doc.form.dispatch('submit');
    assert.equal((await service.menu.get(typed.id)).path, `/category/${category.alias}?orderBy=title-asc&articleList=blog`, 'sem o filtro o path sai sem filterField');
    // Voltar a "Nenhum (padrão)" devolve o path limpo; ordem e alvo continuam no path.
    await app.router.navigate(`#/menu/${typed.id}`);
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'category' }));
    doc.inputs.set('targetCategory', element({ value: category.alias }));
    doc.inputs.set('articleOrder', element({ value: '' }));
    doc.inputs.set('articleList', element({ value: '' }));
    doc.inputs.set('filterField', element({ value: '' }));
    await doc.form.dispatch('submit');
    assert.equal((await service.menu.get(typed.id)).path, `/category/${category.alias}`, 'sem escolhas o path sai sem articleList/filterField');
    // Legado 0.17.37 (layout=list&articleList=show&filterField=show): abre como Tabela + filtro e salva canônico.
    await service.menu.update(typed.id, { path: `/category/${category.alias}?layout=list&articleList=show&filterField=show` }, { etag: (await service.menu.get(typed.id)).etag });
    await app.router.navigate(`#/menu/${typed.id}`);
    assert.match(doc.documentRef.body.innerHTML, /<option value="table" selected>Tabela<\/option>/, 'legado 0.17.37 abre como Tabela');
    assert.match(doc.documentRef.body.innerHTML, /<option value="show" selected>Mostrar<\/option>/, 'legado 0.17.37 abre com filtro');
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'category' }));
    doc.inputs.set('targetCategory', element({ value: category.alias }));
    doc.inputs.set('articleOrder', element({ value: '' }));
    doc.inputs.set('articleList', element({ value: 'table' }));
    doc.inputs.set('filterField', element({ value: 'show' }));
    await doc.form.dispatch('submit');
    assert.equal((await service.menu.get(typed.id)).path, `/category/${category.alias}?articleList=table&filterField=show`, 'salvar o legado grava o canônico novo');
    // Valores inválidos são recusados pelo formulário: articleList show/x e filterField hide.
    // (Reabrir o formulário primeiro: depois de um salvamento com sucesso o app
    // volta para a listagem e o listener do formulário deixa de estar corrente.)
    await app.router.navigate(`#/menu/${typed.id}`);
    for (const articleList of ['show', 'x']) {
      doc.inputs.set('published', element({ value: 'Published' }));
      doc.inputs.set('menuType', element({ value: 'category' }));
      doc.inputs.set('targetCategory', element({ value: category.alias }));
      doc.inputs.set('articleOrder', element({ value: '' }));
      doc.inputs.set('articleList', element({ value: articleList }));
      await doc.form.dispatch('submit');
      assert.match(doc.status.textContent, /Lista de artigos inválida\./, `articleList=${articleList} recusado`);
    }
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'category' }));
    doc.inputs.set('targetCategory', element({ value: category.alias }));
    doc.inputs.set('articleOrder', element({ value: '' }));
    doc.inputs.set('articleList', element({ value: 'table' }));
    doc.inputs.set('filterField', element({ value: 'hide' }));
    await doc.form.dispatch('submit');
    assert.match(doc.status.textContent, /Campo de filtro inválido\./, 'filterField=hide recusado');
  }

  // 3. Formulário de artigo: abas, metadados editáveis, informações somente leitura.
  const html = renderArticleAdminForm({ formId: 'articles', fields: ARTICLE_FIELDS, values: { id: 7, title: 'T', alias: 't', created: '2026-01-02T03:04:05Z', modified: 'x<b>', attribsJson: '{"images":{"image_intro":"/uploads/a.png"}}' }, layout: ARTICLE_EDITOR_LAYOUT, imageUpload: true });
  for (const key of ['content', 'images', 'options', 'publishing', 'metadata']) assert.match(html, new RegExp(`id="admin-article-tab-articles-${key}-label"`));
  assert.match(html, /name="images:image_intro"[^>]*value="\/uploads\/a\.png"/);
  assert.match(html, /data-admin-image-upload="images:image_fulltext"/);
  assert.match(html, /<img class="admin-image-preview"[^>]*src="\/uploads\/a\.png"/);
  assert.doesNotMatch(renderArticleAdminForm({ formId: 'articles', fields: ARTICLE_FIELDS, values: { id: 1 }, layout: ARTICLE_EDITOR_LAYOUT }), /data-admin-image-upload/, 'sem serviço de mídia não há controle de envio');
  assert.match(html, /<dt>ID<\/dt><dd>7<\/dd>/);
  assert.match(html, /modified|Modificado em<\/dt><dd>x&lt;b&gt;/);
  assert.doesNotMatch(html, /name="metaDescription" readonly/);

  // 4. Salvar imagens/links: só as chaves editadas mudam; attribs e chaves desconhecidas de images persistem.
  const article = await service.articles.create({ title: 'Com imagem', alias: 'com-imagem', attribsJson: JSON.stringify({ show_title: 1, future: { keep: true }, images: { image_intro: '/uploads/old.png', float_intro: 'left' } }) });
  const uploads = [];
  const media = createMediaUploadService({ uploadFile: async (input) => { uploads.push(input); return { data: { ServerRelativeUrl: `/sites/x/uploads/${input.fileName}` } }; } }, { now: () => 1 });
  const fileInput = element({ files: [{ type: 'image/png', size: 4, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer }] });
  const preview = element({ hidden: true, src: '' });
  const uploadButton = element({ dataset: { adminImageUpload: 'images:image_fulltext' } });
  const articleDoc = documentDouble({ fileInput, preview, uploadButtons: [uploadButton] });
  const articleApp = createAdminApplication({ adminService: service, mediaService: media, documentRef: articleDoc.documentRef, autoStart: false });
  await articleApp.router.navigate(`#/articles/${article.id}`);
  articleDoc.inputs.clear();
  articleDoc.inputs.set('images:image_fulltext', element({ value: '' }));
  await uploadButton.dispatch('click');
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].folderPath, 'uploads');
  assert.match(uploads[0].fileName, /^img-1-\d+\.png$/);
  const uploadedUrl = `/sites/x/uploads/${uploads[0].fileName}`;
  assert.equal(articleDoc.inputs.get('images:image_fulltext').value, uploadedUrl, 'A URL confirmada pelo upload preenche o campo, independentemente de uploads anteriores');
  assert.equal(preview.hidden, false);
  assert.match(articleDoc.imageStatus.textContent, /Salve o artigo/);
  fileInput.files = [{ type: 'application/pdf', size: 4, arrayBuffer: async () => new ArrayBuffer(4) }];
  await uploadButton.dispatch('click');
  assert.equal(uploads.length, 1, 'tipo não suportado nunca chega ao serviço');
  assert.match(articleDoc.imageStatus.textContent, /não suportado/);

  articleDoc.inputs.set('images:image_intro_alt', element({ value: 'Texto alt' }));
  articleDoc.inputs.set('urls:urla', element({ value: 'https://example.org/a' }));
  articleDoc.inputs.set('attribs:icon', element({ value: 'calendar' }));
  await articleDoc.form.dispatch('submit');
  const saved = JSON.parse((await service.articles.get(article.id)).attribsJson);
  assert.deepEqual(saved.images, { image_intro: '/uploads/old.png', float_intro: 'left', image_fulltext: uploadedUrl, image_intro_alt: 'Texto alt' });
  assert.deepEqual(saved.urls, { urla: 'https://example.org/a' });
  assert.equal(saved.icon, 'calendar', 'seletor do artigo grava o nome em attribsJson.icon');
  assert.equal(saved.show_title, 1);
  assert.deepEqual(saved.future, { keep: true });
  // Relê: o formulário reaberto traz o ícone persistido marcado no seletor.
  await articleApp.router.navigate(`#/articles/${article.id}`);
  assert.match(articleDoc.documentRef.body.innerHTML, /data-icon-picker="attribs:icon"/);
  assert.match(articleDoc.documentRef.body.innerHTML, /<input type="hidden" name="attribs:icon" value="calendar">/);
  articleDoc.inputs.clear();
  articleDoc.inputs.set('attribs:icon', element({ value: 'nao-existe' }));
  await articleDoc.form.dispatch('submit');
  assert.match(articleDoc.status.textContent, /Ícone/, 'nome fora da biblioteca é recusado no save do artigo');
  assert.equal(JSON.parse((await service.articles.get(article.id)).attribsJson).icon, 'calendar', 'valor inválido não persiste');
  articleDoc.inputs.clear();
  articleDoc.inputs.set('attribs:icon', element({ value: '' }));
  await articleDoc.form.dispatch('submit');
  assert.equal(JSON.parse((await service.articles.get(article.id)).attribsJson).icon, undefined, '"Sem ícone" remove a chave');
  await articleApp.router.navigate(`#/articles/${article.id}`);
  articleDoc.inputs.clear();
  articleDoc.inputs.set('images:image_intro', element({ value: 'javascript:alert(1)' }));
  await articleDoc.form.dispatch('submit');
  assert.match(articleDoc.status.textContent, /caminho iniciado por/, 'URL de imagem insegura é recusada');
  assert.equal(JSON.parse((await service.articles.get(article.id)).attribsJson).images.image_intro, '/uploads/old.png');
  await articleApp.router.navigate(`#/articles/${article.id}`);
  articleDoc.inputs.clear();
  articleDoc.inputs.set('images:image_intro', element({ value: '' }));
  await articleDoc.form.dispatch('submit');
  const cleared = JSON.parse((await service.articles.get(article.id)).attribsJson);
  assert.equal(cleared.images.image_intro, undefined);
  assert.equal(cleared.images.float_intro, 'left');
  await articleApp.router.navigate(`#/articles/${article.id}`);
  articleDoc.inputs.clear();
  articleDoc.inputs.set('metaDescription', element({ value: 'Nova meta' }));
  articleDoc.inputs.set('metaKeywords', element({ value: 'a, b' }));
  await articleDoc.form.dispatch('submit');
  const meta = await service.articles.get(article.id);
  assert.equal(meta.metaDescription, 'Nova meta');
  assert.equal(meta.metaKeywords, 'a, b');
  assert.equal(meta.attribsJson, JSON.stringify(cleared), 'metadados não alteram attribsJson');

  // 5. Excluir só da lixeira no formulário de artigo.
  await articleApp.router.navigate(`#/articles/${article.id}`);
  articleDoc.inputs.clear();
  assert.doesNotMatch(articleDoc.documentRef.body.innerHTML, /data-admin-delete/);
  const fresh = await service.articles.get(article.id);
  await service.articles.update(article.id, { state: 'Trashed' }, { etag: fresh.etag });
  await articleApp.router.navigate(`#/articles/${article.id}`);
  articleDoc.inputs.clear();
  assert.match(articleDoc.documentRef.body.innerHTML, /data-admin-delete/);

  // 5b. Categorias/tags: estado e pai em árvore sem o próprio item/descendentes; excluir só da lixeira.
  const parent = await service.categories.create({ title: 'Pai', alias: 'pai' });
  const kid = await service.categories.create({ title: 'Filho', alias: 'filho', parentId: parent.id });
  await articleApp.router.navigate(`#/categories/${parent.id}`);
  const categoryHtml = articleDoc.documentRef.body.innerHTML;
  assert.match(categoryHtml, /name="state"/);
  assert.doesNotMatch(categoryHtml, new RegExp(`<option value="${kid.id}"[^>]*>— Filho`), 'descendente não é opção de pai (evita ciclo)');
  assert.doesNotMatch(categoryHtml, /data-admin-delete/);
  await articleApp.router.navigate('#/tags/new');
  assert.match(articleDoc.documentRef.body.innerHTML, /name="parentId"[\s\S]*name="description"[\s\S]*value="Trashed"/);

  // 6. Mídia: listar, prévia segura, copiar URL, excluir com confirmação somente se o cliente permitir.
  const files = [{ Name: 'b<i>.png', ServerRelativeUrl: '/sites/x/uploads/b.png', Length: '2048', TimeLastModified: '2026-02-01T00:00:00Z' }, { Name: 'doc.pdf', ServerRelativeUrl: '/sites/x/uploads/doc.pdf', Length: '5', TimeLastModified: '2026-01-01T00:00:00Z' }];
  const removed = [];
  const withDelete = createMediaUploadService({ uploadFile: async () => ({}), listFiles: async (options) => { assert.equal(options.folderPath, 'uploads'); return { data: { value: files } }; }, deleteFile: async (input) => { removed.push(input.fileName); } });
  const listed = await withDelete.list();
  assert.deepEqual(listed.map((file) => [file.name, file.isImage, file.size]), [['b<i>.png', true, 2048], ['doc.pdf', false, 5]]);
  assert.equal(withDelete.canDelete, true);
  await assert.rejects(() => withDelete.remove('../x.png'), /inválido/);
  await withDelete.remove('doc.pdf');
  assert.deepEqual(removed, ['doc.pdf']);
  const withoutDelete = createMediaUploadService({ uploadFile: async () => ({}), listFiles: async () => ({ data: { value: files } }) });
  assert.equal(withoutDelete.canDelete, false);
  const router = new Router({ base: '' });
  const shell = ({ bodyHtml }) => bodyHtml;
  const mediaDoc = documentDouble();
  const mediaPages = createContentPages({ adminService: service, documentRef: mediaDoc.documentRef, router, shell, mediaService: withDelete });
  const mediaView = await mediaPages.render({ path: '/media', params: {} });
  assert.match(mediaView.html, /<img src="\/sites\/x\/uploads\/b\.png" alt=""/);
  assert.match(mediaView.html, /b&lt;i&gt;\.png/);
  assert.doesNotMatch(mediaView.html, /<i>/);
  assert.match(mediaView.html, /data-ext-action="copy"/);
  assert.match(mediaView.html, /data-ext-action="delete"/);
  assert.match(mediaView.html, /type="file"[^>]*accept="image\/png,image\/jpeg,image\/gif,image\/webp"/);
  assert.match(mediaView.html, /role="status" aria-live="polite"/);
  const noDeleteView = await createContentPages({ adminService: service, documentRef: mediaDoc.documentRef, router, shell, mediaService: withoutDelete }).render({ path: '/media', params: {} });
  assert.doesNotMatch(noDeleteView.html, /data-ext-action="delete"/);
  assert.match(noDeleteView.html, /Exclusão indisponível/);
  assert.match((await createContentPages({ adminService: service, documentRef: mediaDoc.documentRef, router, shell }).render({ path: '/media', params: {} })).html, /não configurado/);

  console.log('ok - admin joomla forms: tipos de menu, aba Imagens e links com upload, metadados editáveis, attribs preservados, exclusão só da lixeira e gerenciador de mídia');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) await runAdminJoomlaFormsTests();
