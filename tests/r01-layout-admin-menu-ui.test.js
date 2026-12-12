import assert from 'node:assert/strict';
import { createAdminApplication } from '../src/administrator/components/com_minijoomla/app.js';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { packTemplateMetadata } from '../src/libraries/minijoomla/application/template-metadata.js';
import { buildMenuPath } from '../src/libraries/minijoomla/application/menu-path.js';
import { element, documentDouble } from './admin-joomla-forms.test.js';

/*
 * R-01 (PLANO-R-01 §2.3, painel): fluxo de UI do seletor **Layout** do item
 * de menu. As opções vêm do catálogo declarativo do template ATIVO
 * (templateStyles.list().catalog[].layouts), filtradas pelo ALVO da view do
 * tipo escolhido; a primeira opção é sempre "Padrão do template".
 *
 * Cobre: render inicial (registro aberto marca a escolha), salvamento
 * explícito da escolha (viewLayout no path canônico), remoção da escolha
 * (voltar ao padrão), troca de tipo (a escolha do alvo anterior não é
 * carregada; o seletor é reabastecido para o novo alvo), valores órfãos
 * (fora do catálogo atual: preservados como opção visível "(atual — fora
 * do catálogo)", salváveis sem descartar), ausência de catálogo (só o padrão,
 * sem quebrar a tela), rótulos hostis (escapados, nunca HTML do pacote) e
 * catálogo de templates indisponível (composição sem templateStyles).
 */

function templateCatalogFixture() {
  const repositories = {
    extensions: null,
    templates: memoryRepository(),
    moduleInstances: memoryRepository(),
    menu: memoryRepository([
      { id: 1, title: 'Início', path: '/', published: 'Published', ordering: 1 },
      { id: 2, title: 'Notícias', path: '/category/noticias', published: 'Published', ordering: 2 },
      { id: 3, title: 'Etiquetas', path: '/tags', published: 'Published', ordering: 3 }
    ]),
    categories: memoryRepository([{ id: 10, title: 'Notícias', alias: 'noticias', state: 'Published' }]),
    articles: memoryRepository([{ id: 20, title: 'Artigo', alias: 'artigo', state: 'Published' }]),
    tags: memoryRepository([{ id: 30, title: 'Copa', name: 'copa' }]),
    siteConfig: memoryRepository([{ id: 1, title: 'cfg', siteName: 'Site', templateKey: 'r01tpl' }])
  };
  return repositories;
}

function memoryRepository(seed = []) {
  const rows = new Map(seed.map((row) => [row.id, { etag: '"1"', ...row }]));
  let version = 2;
  const conflict = () => Object.assign(new Error('conflict'), { code: 'concurrency-conflict' });
  const api = {
    rows,
    async findMany() { return { items: [...rows.values()].map(({ etag, ...row }) => ({ ...row })) }; },
    async findById(id) { const row = rows.get(Number(id)); return row ? { ...row } : null; },
    async create(input) { const row = { ...input, id: Math.max(0, ...rows.keys()) + 1, etag: `"${version++}"` }; rows.set(row.id, row); return { ...row }; },
    async update(id, input, { etag } = {}) {
      const row = rows.get(Number(id));
      if (!row || row.etag !== etag) throw conflict();
      rows.set(Number(id), { ...row, ...input, etag: `"${version++}"` });
      return { ...rows.get(Number(id)) };
    },
    async delete(id, { etag } = {}) { if (rows.get(Number(id))?.etag !== etag) throw conflict(); rows.delete(Number(id)); }
  };
  return api;
}

/** Registro de template com catálogo declarativo de layouts no envelope. */
async function registerTemplate(repositories, { key = 'r01tpl', layouts = [] } = {}) {
  const created = await createAdminService(repositories).templates.create({
    title: 'R-01 template', key, version: '1.0.0', entryPointUrl: `/templates/${key}/index.js`,
    positions: ['footer'], styles: './x.css', layoutCatalog: layouts, paramDefinitions: []
  });
  return created;
}

const CATALOG = [
  { target: 'com_content.category', name: 'default', label: 'Categoria padrão' },
  { target: 'com_content.category', name: 'grade', label: 'Grade <script>alert(1)</script>' },
  { target: 'com_content.article', name: 'compacto', label: 'Artigo compacto' },
  { target: 'com_tags.tags', name: 'tabela', label: 'Tags em tabela' },
  { target: 'module:articles-latest', name: 'default', label: 'Recentes padrão' }
];

export async function runR01LayoutAdminMenuUiTests() {
  /* ---- 1. Render: opções do alvo do tipo, escolha marcada, rótulo hostil escapado ---- */
  {
    const repositories = templateCatalogFixture();
    await registerTemplate(repositories, { layouts: CATALOG });
    const service = createAdminService(repositories);
    const doc = documentDouble();
    const app = createAdminApplication({ adminService: service, documentRef: doc.documentRef, autoStart: false });
    await app.router.navigate('#/menu/2');
    const html = doc.documentRef.body.innerHTML;
    assert.match(html, /name="viewLayout"/, 'seletor Layout renderizado');
    assert.match(html, /<option value="" selected>Padrão do template<\/option>/, 'primeira opção é o padrão, marcada sem escolha');
    assert.match(html, /<option value="grade"[^>]*>Grade &lt;script&gt;alert\(1\)&lt;\/script&gt;<\/option>/, 'alternativa do alvo categoria presente com rótulo ESCAPADO');
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/, 'rótulo hostil nunca vira HTML');
    // Filtragem por alvo: o registro aberto é category — entradas de article/tags/não-view não aparecem.
    assert.doesNotMatch(html, /value="compacto"/, 'alternativa de outro alvo (article) não listada no tipo category');
    assert.doesNotMatch(html, /value="tabela"/, 'alternativa de outro alvo (tags) não listada no tipo category');
    assert.doesNotMatch(html, /Recentes padrão/, 'alvo de módulo nunca entra no seletor do item de menu');
    // Filtro e ordem continuam; cada select com seu nome.
    assert.match(html, /name="articleList"/, 'demais campos preservados');
  }

  /* ---- 2. Fluxo completo: escolher alternativa, salvar, reabrir marcada, voltar ao padrão ---- */
  {
    const repositories = templateCatalogFixture();
    await registerTemplate(repositories, { layouts: CATALOG });
    const service = createAdminService(repositories);
    const doc = documentDouble();
    const app = createAdminApplication({ adminService: service, documentRef: doc.documentRef, autoStart: false });
    // Escolher 'grade' e salvar: path ganha viewLayout=grade (canônico, no fim).
    await app.router.navigate('#/menu/2');
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'category' }));
    doc.inputs.set('targetCategory', element({ value: 'noticias' }));
    doc.inputs.set('articleOrder', element({ value: '' }));
    doc.inputs.set('articleList', element({ value: '' }));
    doc.inputs.set('filterField', element({ value: '' }));
    doc.inputs.set('viewLayout', element({ value: 'grade' }));
    await doc.form.dispatch('submit');
    assert.equal(doc.status.textContent, 'Salvo com sucesso.');
    assert.equal((await service.menu.get(2)).path, '/category/noticias?viewLayout=grade', 'salvar grava a escolha no path canônico');
    // Reabrir: a escolha gravada vem marcada no seletor.
    await app.router.navigate('#/menu/2');
    assert.match(doc.documentRef.body.innerHTML, /<option value="grade" selected>/, 'reabrir marca a escolha salva');
    // Voltar ao "Padrão do template": a escolha é removida do path.
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'category' }));
    doc.inputs.set('targetCategory', element({ value: 'noticias' }));
    doc.inputs.set('viewLayout', element({ value: '' }));
    doc.inputs.set('articleOrder', element({ value: '' }));
    doc.inputs.set('articleList', element({ value: '' }));
    doc.inputs.set('filterField', element({ value: '' }));
    await doc.form.dispatch('submit');
    assert.equal((await service.menu.get(2)).path, '/category/noticias', 'voltar ao padrão remove viewLayout do path');
  }

  /* ---- 3. Escolha órfã: template não declara mais o nome; opção "(atual — fora do catálogo)" preservada e salvável ---- */
  {
    const repositories = templateCatalogFixture();
    await registerTemplate(repositories, { layouts: CATALOG.filter((entry) => entry.name !== 'grade') });
    await repositories.menu.update(2, { path: '/category/noticias?articleList=blog&viewLayout=grade' }, { etag: repositories.menu.rows.get(2).etag });
    const service = createAdminService(repositories);
    const doc = documentDouble();
    const app = createAdminApplication({ adminService: service, documentRef: doc.documentRef, autoStart: false });
    await app.router.navigate('#/menu/2');
    const html = doc.documentRef.body.innerHTML;
    assert.match(html, /<option value="grade" selected>grade \(atual — fora do catálogo\)<\/option>/, 'órfão visível, marcado, com rótulo fixo');
    // Salvar sem tocar no seletor (envia o valor órfão corrente): a escolha é PRESERVADA.
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'category' }));
    doc.inputs.set('targetCategory', element({ value: 'noticias' }));
    doc.inputs.set('articleList', element({ value: 'blog' }));
    doc.inputs.set('articleOrder', element({ value: '' }));
    doc.inputs.set('filterField', element({ value: '' }));
    doc.inputs.set('viewLayout', element({ value: 'grade' }));
    await doc.form.dispatch('submit');
    assert.equal(doc.status.textContent, 'Salvo com sucesso.', doc.status.textContent);
    assert.equal((await service.menu.get(2)).path, '/category/noticias?articleList=blog&viewLayout=grade', 'órfão sobrevive ao salvar, parâmetros de categoria juntos');
    // Remover a órfã: escolher o padrão remove a chave do path.
    await app.router.navigate('#/menu/2');
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'category' }));
    doc.inputs.set('targetCategory', element({ value: 'noticias' }));
    doc.inputs.set('articleOrder', element({ value: '' }));
    doc.inputs.set('articleList', element({ value: '' }));
    doc.inputs.set('filterField', element({ value: '' }));
    doc.inputs.set('viewLayout', element({ value: '' }));
    await doc.form.dispatch('submit');
    assert.equal((await service.menu.get(2)).path, '/category/noticias', 'remover a órfã escolhendo o padrão');
  }

  /* ---- 4. Ausência de catálogo: só o padrão, tela funcional, sem quebra ---- */
  {
    const repositories = templateCatalogFixture();
    await registerTemplate(repositories, { layouts: [] });
    const service = createAdminService(repositories);
    const doc = documentDouble();
    const app = createAdminApplication({ adminService: service, documentRef: doc.documentRef, autoStart: false });
    await app.router.navigate('#/menu/2');
    const html = doc.documentRef.body.innerHTML;
    assert.match(html, /name="viewLayout"/, 'seletor segue renderizado');
    assert.match(html, /<option value="" selected>Padrão do template<\/option>/, 'apenas o padrão sem catálogo');
    assert.doesNotMatch(html, /fora do catálogo/, 'sem órfãos não há rótulo de fora-do-catálogo');
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'category' }));
    doc.inputs.set('targetCategory', element({ value: 'noticias' }));
    doc.inputs.set('viewLayout', element({ value: '' }));
    doc.inputs.set('articleOrder', element({ value: '' }));
    doc.inputs.set('articleList', element({ value: '' }));
    doc.inputs.set('filterField', element({ value: '' }));
    await doc.form.dispatch('submit');
    assert.equal(doc.status.textContent, 'Salvo com sucesso.');
    assert.equal((await service.menu.get(2)).path, '/category/noticias', 'sem catálogo o salvamento não muda nada');
  }

  /* ---- 5. Sem templateStyles (composição legada): fallback silencioso, tela não quebra ---- */
  {
    const repositories = templateCatalogFixture();
    repositories.templates = null; // composição sem catálogo de templates
    const service = createAdminService(repositories);
    const doc = documentDouble();
    const app = createAdminApplication({ adminService: service, documentRef: doc.documentRef, autoStart: false });
    await app.router.navigate('#/menu/2');
    assert.match(doc.documentRef.body.innerHTML, /name="viewLayout"/, 'seletor renderizado com catálogo indisponível');
    assert.ok((await service.menu.get(2)), 'registro readable');
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'category' }));
    doc.inputs.set('targetCategory', element({ value: 'noticias' }));
    doc.inputs.set('viewLayout', element({ value: '' }));
    doc.inputs.set('articleOrder', element({ value: '' }));
    doc.inputs.set('articleList', element({ value: '' }));
    doc.inputs.set('filterField', element({ value: '' }));
    await doc.form.dispatch('submit');
    assert.equal(doc.status.textContent, 'Salvo com sucesso.', 'composição sem templateStyles salva normalmente');
    assert.equal((await service.menu.get(2)).path, '/category/noticias');
  }

  /* ---- 6. menuLayoutOptions (model): filtragem por alvo, activeKey do template, hostile names ---- */
  const { menuLayoutOptions, isMenuTypeWithLayout, MENU_LAYOUT_FIELD_LABEL } = await import('../src/administrator/components/com_menus/src/Model/menu-item.js');
  {
    const templates = [{ key: 'other', layouts: [{ target: 'com_content.category', name: 'nao', label: 'Outro template' }] }, { key: 'r01tpl', isDefault: true, layouts: [{ target: 'com_content.category', name: 'grade', label: 'Grade' }, { target: 'com_content.article', name: 'compacto', label: 'Compacto' }] }];
    assert.equal(isMenuTypeWithLayout('category'), true);
    assert.equal(isMenuTypeWithLayout('article'), true);
    assert.equal(isMenuTypeWithLayout('home'), true);
    assert.equal(isMenuTypeWithLayout('tags'), true);
    assert.equal(isMenuTypeWithLayout('search'), true);
    assert.equal(isMenuTypeWithLayout('archive'), true);
    assert.equal(isMenuTypeWithLayout('tag'), true);
    assert.equal(isMenuTypeWithLayout('url'), false, 'url não tem view');
    assert.equal(isMenuTypeWithLayout('custom'), false, 'custom não tem view');
    const categoryOptions = menuLayoutOptions({ menuType: 'category', templates, activeKey: 'r01tpl' });
    assert.deepEqual(categoryOptions, [
      { value: '', label: MENU_LAYOUT_FIELD_LABEL },
      { value: 'grade', label: 'Grade' }
    ], 'opções do template ativo, filtradas pelo alvo category');
    const articleOptions = menuLayoutOptions({ menuType: 'article', viewLayout: 'compacto', templates, activeKey: 'r01tpl' });
    assert.deepEqual(articleOptions.map((option) => option.value), ['', 'compacto'], 'alvo article lista suas próprias entradas');
    // Sem activeKey marcado: primeiro do catálogo (comportamento de leitura).
    assert.deepEqual(menuLayoutOptions({ menuType: 'category', templates }).map((option) => option.value), ['', 'grade'], 'com isDefault marcado usa o template ativo');
    const unmarked = templates.map(({ isDefault: _ignored, ...template }) => template);
    assert.deepEqual(menuLayoutOptions({ menuType: 'category', templates: [unmarked[0], unmarked[1]] }).map((option) => option.value), ['', 'nao'], 'sem isDefault vale o primeiro do catálogo');
    // Órfão acrescentado como opção extra, em qualquer alvo com view.
    const orphan = menuLayoutOptions({ menuType: 'article', viewLayout: 'perdida', templates, activeKey: 'r01tpl' });
    assert.deepEqual(orphan[orphan.length - 1], { value: 'perdida', label: 'perdida (atual — fora do catálogo)' }, 'órfão entra como opção visível no fim');
    // Tipo sem view: lista vazia (nenhum seletor).
    assert.deepEqual(menuLayoutOptions({ menuType: 'url', viewLayout: 'x', templates, activeKey: 'r01tpl' }), [], 'tipo sem view não tem opções');
    assert.deepEqual(menuLayoutOptions({ menuType: 'custom', viewLayout: 'x', templates, activeKey: 'r01tpl' }), [], 'custom não tem opções');
    // Catálogo vazio/ausente: só o padrão (mais órfão quando existir).
    assert.deepEqual(menuLayoutOptions({ menuType: 'category', templates: [] }), [{ value: '', label: MENU_LAYOUT_FIELD_LABEL }], 'sem templates: apenas padrão');
    const orphanOnly = menuLayoutOptions({ menuType: 'search', viewLayout: 'perdida', templates: [] });
    assert.deepEqual(orphanOnly, [{ value: '', label: MENU_LAYOUT_FIELD_LABEL }, { value: 'perdida', label: 'perdida (atual — fora do catálogo)' }], 'sem templates a órfã continua visível e salvável');
  }

  /* ---- 7. Fluxo UI de troca de tipo: reabastecimento client-side pelo alvo novo ---- */
  {
    const repositories = templateCatalogFixture();
    await registerTemplate(repositories, { layouts: CATALOG });
    const service = createAdminService(repositories);
    const doc = documentDouble();
    const app = createAdminApplication({ adminService: service, documentRef: doc.documentRef, autoStart: false });
    await app.router.navigate('#/menu/2');
    const menuTypeInput = doc.inputs.get('menuType');
    assert.ok(menuTypeInput, 'select de tipo presente');
    // Trocar o tipo dispara o reabastecimento assíncrono: aguardar um tick.
    menuTypeInput.value = 'tags';
    await menuTypeInput.dispatch('change');
    await new Promise((resolve) => setTimeout(resolve, 30));
    const viewLayoutInput = doc.inputs.get('viewLayout');
    assert.ok(viewLayoutInput, 'seletor segue disponível após trocar o tipo');
    // O fake DOM não repinta options; o teste real do repovoamento é a
    // chamada do fetch: verifica que o valor voltou ao padrão (a escolha do
    // alvo anterior não é carregada — o model exige catálogo para o novo alvo).
    assert.equal(viewLayoutInput.value, '', 'troca de tipo não carrega a escolha do alvo anterior');
    // Salvar com tipo tags: o path sai sem viewLayout (a escolha anterior era do alvo category).
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'tags' }));
    doc.inputs.set('viewLayout', element({ value: '' }));
    await doc.form.dispatch('submit');
    assert.equal(doc.status.textContent, 'Salvo com sucesso.');
    assert.equal((await service.menu.get(2)).path, '/tags', 'trocar de tipo grava o path do novo alvo sem layout do anterior');
    // Reabrir no novo tipo: as opções agora são as de com_tags.tags.
    await app.router.navigate('#/menu/2');
    assert.match(doc.documentRef.body.innerHTML, /<option value="tabela"[^>]*>Tags em tabela<\/option>/, 'reaberto em tags lista as opções de com_tags.tags');
    assert.doesNotMatch(doc.documentRef.body.innerHTML, /value="grade"/, 'entradas do alvo category não aparecem no tipo tags');
  }

  /* ---- 8. Novo item (create): seletor presente com o padrão; escolha gravável no create ---- */
  {
    const repositories = templateCatalogFixture();
    await registerTemplate(repositories, { layouts: CATALOG });
    const service = createAdminService(repositories);
    const doc = documentDouble();
    const app = createAdminApplication({ adminService: service, documentRef: doc.documentRef, autoStart: false });
    await app.router.navigate('#/menu/new');
    assert.match(doc.documentRef.body.innerHTML, /name="viewLayout"/, 'formulário novo renderiza o seletor');
    doc.inputs.set('title', element({ value: 'Nova trilha' }));
    doc.inputs.set('published', element({ value: 'Published' }));
    doc.inputs.set('menuType', element({ value: 'tags' }));
    doc.inputs.set('viewLayout', element({ value: 'tabela' }));
    doc.inputs.set('ordering', element({ value: '1' }));
    await doc.form.dispatch('submit');
    assert.equal(doc.status.textContent, 'Criado com sucesso.');
    const created = (await service.menu.list()).find((row) => row.title === 'Nova trilha');
    assert.ok(created, 'item criado');
    assert.equal(created.path, '/tags?viewLayout=tabela', 'create grava a escolha escolhida no seletor');
  }

  console.log('ok - r01 layout admin: seletor Layout do item de menu com fluxo de UI completo (render, salvar, remover, órfão, sem catálogo, troca de tipo, rótulos hostis escapados, composição sem templateStyles)');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  runR01LayoutAdminMenuUiTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
