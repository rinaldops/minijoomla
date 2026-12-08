import assert from 'node:assert/strict';
import { createAdminService, aliasSlug } from '../src/libraries/minijoomla/application/admin-service.js';
import { createAdminApplication } from '../src/administrator/components/com_minijoomla/app.js';
import { ARTICLE_FIELDS, CATEGORY_FIELDS, TAG_FIELDS } from '../src/administrator/components/com_minijoomla/field-schemas.js';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';

/*
 * Alias automático (0.17.38): artigos, categorias e tags aceitam alias
 * vazio — o serviço gera um slug único a partir do título/nome ANTES de
 * gravar. Alias preenchido continua gravado como veio (aparado), agora com
 * validação de duplicidade case-insensitive contra TODOS os registros do
 * domínio, inclusive os da lixeira. Fake no formato de createRepository:
 * findMany nunca devolve etag; update/delete exigem etag.
 */
function fakeRepository(seed = []) {
  const items = new Map(seed.map((item) => [item.id, { etag: '"1"', ...item }]));
  let nextId = Math.max(0, ...seed.map((item) => item.id)) + 1;
  let version = 2;
  const api = {
    reads: 0, writes: [],
    async findMany() { return { items: [...items.values()].map(({ etag, ...rest }) => ({ ...rest })) }; },
    async findById(id) { const item = items.get(id); if (!item) throw Object.assign(new Error('not found'), { code: 'not-found', status: 404 }); api.reads++; api.lastRead = { ...item }; return { ...item }; },
    async create(input) { const id = nextId++; const item = { id, etag: `"${version++}"`, ...input }; items.set(id, item); api.writes.push(['create', input]); return { ...item }; },
    async update(id, input, { etag } = {}) { const item = items.get(id); if (!item) throw Object.assign(new Error('not found'), { code: 'not-found', status: 404 }); if (etag !== item.etag) throw Object.assign(new Error('etag'), { code: 'concurrency-conflict' }); items.set(id, { ...item, ...input, etag: `"${version++}"` }); api.writes.push(['update', input]); return null; },
    async delete(id, { etag } = {}) { const item = items.get(id); if (etag !== item.etag) throw Object.assign(new Error('etag'), { code: 'concurrency-conflict' }); items.delete(id); }
  };
  return api;
}

function build(repositories) {
  return createAdminService(repositories);
}

function element(extra = {}) {
  const handlers = new Map();
  return { value: '', textContent: '', disabled: false, ...extra,
    addEventListener(name, callback) { handlers.set(name, callback); },
    dispatch(name, event = {}) { return handlers.get(name)?.({ preventDefault() {}, ...event }); }
  };
}

function documentDouble() {
  let html = '';
  const inputs = new Map();
  const status = element();
  const form = element({
    querySelector: (selector) => {
      const named = /^\[(?:name|data-admin-image-file|data-admin-image-preview)="(.+)"\]$/.exec(selector);
      return named ? inputs.get(named[1]) ?? null : null;
    },
    querySelectorAll: () => []
  });
  const body = {
    get innerHTML() { return html; },
    set innerHTML(value) {
      html = value;
      inputs.clear();
      for (const match of value.matchAll(/<(input|textarea|select)\b([^>]*\bname="([^"]+)"[^>]*)>/g)) {
        inputs.set(match[3], element({ value: /\bvalue="([^"]*)"/.exec(match[2])?.[1] ?? '' }));
      }
    },
    querySelector: (selector) => selector === '[data-admin-form]' ? form : selector === '.admin-form-status' ? status : null,
    querySelectorAll: () => []
  };
  return { documentRef: { body }, form, inputs, status };
}

const slugOfTime = () => {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
};

async function hiddenDuplicatePatchRunsNoAliasValidation() {
  // Patch parcial (mover em lote) sem a chave alias: nada de validação de duplicidade.
  const articles = fakeRepository([{ id: 1, title: 'X', alias: 'x', categoryId: 3, state: 'Published' }]);
  const admin = build({ articles, categories: fakeRepository([{ id: 1, title: 'Sem título', alias: 'sem-titulo' }]) });
  await admin.articles.update(1, { categoryId: 1 }, { etag: '"1"' });
  assert.equal(articles.writes.length, 1);
  assert.equal('alias' in articles.writes[0][1], false, 'patch sem alias não grava nem valida alias');
  assert.equal((await admin.articles.get(1)).alias, 'x');
}

export async function runAliasAutoTests() {
  // 1. Criação de artigo sem alias, com '' e com só espaços: gera a partir do título.
  {
    const admin = build({ articles: fakeRepository([]), categories: fakeRepository([]) });
    const noKey = await admin.articles.create({ title: 'Operações em Poços' });
    assert.equal(noKey.alias, 'operacoes-em-pocos', 'alias ausente na criação gera do título');
    assert.equal(aliasSlug('Operações em Poços'), 'operacoes-em-pocos', 'stringURLSafe: NFD + minúsculas + [a-z0-9]+ → -');
    assert.equal(aliasSlug('  Acentuação, Çedilha & Símbolos!  '), 'acentuacao-cedilha-simbolos', 'pontas sem -');
    const emptyString = await admin.articles.create({ title: 'Operações em Poços', alias: '' });
    assert.equal(emptyString.alias, 'operacoes-em-pocos-2', 'alias vazio na criação gera com sufixo de unicidade');
    const spaces = await admin.articles.create({ title: 'Operações em Poços', alias: '   ' });
    assert.equal(spaces.alias, 'operacoes-em-pocos-3', 'alias só com espaços conta como vazio');
  }
  // 1b. Slug de data e hora local quando o título não deixa nada.
  {
    const before = slugOfTime();
    const admin = build({ articles: fakeRepository([{ id: 1, title: '***', alias: 'anterior' }]) });
    const article = await admin.articles.create({ title: '### $$$ %%%' });
    const after = slugOfTime();
    assert.match(article.alias, /^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/, 'título só com símbolos vira AAAA-MM-DD-HH-mm-ss');
    assert.ok(article.alias === before || article.alias === after, 'data e hora LOCAL (pode virar a hora/segundo na fronteira)');
  }
  // 2. Colisão: inclui lixeira e não diferencia caixa; sufixos -2, -3…
  {
    const admin = build({
      articles: fakeRepository([
        { id: 1, title: 'Poco A', alias: 'operacoes-em-pocos', state: 'Published' },
        { id: 2, title: 'Poco B', alias: 'operacoes-em-pocos-2', state: 'Trashed' },
        { id: 3, title: 'Poco C', alias: 'Operacoes-Em-Pocos', state: 'Draft' }
      ])
    });
    const article = await admin.articles.create({ title: 'Operações em Poços' });
    assert.equal(article.alias, 'operacoes-em-pocos-3', 'colisão conta lixeira e caixa; próximo sufixo livre');
  }
  // 2b. Sem colisão com o próprio registro na edição.
  {
    const admin = build({ articles: fakeRepository([{ id: 7, title: 'X', alias: 'x', state: 'Published' }]) });
    await admin.articles.update(7, { alias: '  ' }, { etag: '"1"' });
    assert.equal((await admin.articles.get(7)).alias, 'x', 'edição com alias limpo gera do título sem colidir consigo');
  }
  // 3. Alias preenchido: gravado aparado, sem transformação; duplicado recusa ANTES do repositório.
  {
    const articles = fakeRepository([{ id: 1, title: 'Um', alias: 'um' }]);
    const admin = build({ articles });
    const article = await admin.articles.create({ title: 'Dois', alias: '  Meu-Alias Personalizado  ' });
    assert.equal(article.alias, 'Meu-Alias Personalizado', 'alias preenchido é gravado aparado, sem transformação');
    const writesBefore = articles.writes.length;
    await assert.rejects(() => admin.articles.create({ title: 'Três', alias: 'UM' }), (error) => error instanceof ValidationError
      && error.message === 'Já existe um artigo com o alias "UM". Informe outro ou deixe o campo vazio para gerá-lo automaticamente.');
    assert.equal(articles.writes.length, writesBefore, 'alias duplicado nunca chega ao repositório');
    await assert.rejects(() => admin.articles.update(1, { alias: 'MEU-ALIAS PERSONALIZADO' }, { etag: '"1"' }), (error) => error instanceof ValidationError
      && error.message === 'Já existe um artigo com o alias "MEU-ALIAS PERSONALIZADO". Informe outro ou deixe o campo vazio para gerá-lo automaticamente.');
    assert.equal((await admin.articles.get(1)).alias, 'um', 'update recusado não altera o alias existente');
    // A edição mantendo o PRÓPRIO valor é permitida (o próprio registro não conta).
    await admin.articles.update(1, { alias: 'um' }, { etag: '"1"' });
    assert.equal((await admin.articles.get(1)).alias, 'um');
  }
  // 4. Mesmos contratos para categoria (título) e tag (nome).
  {
    const categories = fakeRepository([{ id: 1, title: 'Notícias', alias: 'noticias', parentId: null }, { id: 2, title: 'Lixeira', alias: 'operacao-em-poco', state: 'Trashed', parentId: null }]);
    const admin = build({ categories, articles: fakeRepository([]) });
    const created = await admin.categories.create({ title: 'Operação em Poço' });
    assert.equal(created.alias, 'operacao-em-poco-2', 'categoria: gera do título e cola com a lixeira');
    await assert.rejects(() => admin.categories.create({ title: 'Outra', alias: 'NOTICIAS' }), (error) => error instanceof ValidationError
      && error.message === 'Já existe uma categoria com o alias "NOTICIAS". Informe outro ou deixe o campo vazio para gerá-lo automaticamente.');
    await admin.categories.update(1, { alias: '' }, { etag: '"1"' });
    assert.equal((await admin.categories.get(1)).alias, 'noticias', 'categoria: edição com alias vazio regenera sem colidir consigo');
  }
  {
    const tags = fakeRepository([{ id: 1, name: 'Copa', alias: 'copa', state: 'Published' }]);
    const admin = build({ tags, articles: fakeRepository([]) });
    const created = await admin.tags.create({ name: 'Copa do Mundo' });
    assert.equal(created.alias, 'copa-do-mundo', 'tag: gera a partir do name');
    const noAliasBefore = await admin.tags.create({ name: 'Copa do Mundo' });
    assert.equal(noAliasBefore.alias, 'copa-do-mundo-2', 'tag sem a chave alias também gera');
    await assert.rejects(() => admin.tags.create({ name: 'Outra', alias: 'copa' }), (error) => error instanceof ValidationError
      && error.message === 'Já existe uma tag com o alias "copa". Informe outro ou deixe o campo vazio para gerá-lo automaticamente.');
    await admin.tags.update(1, { alias: '   ' }, { etag: '"1"' });
    assert.equal((await admin.tags.get(1)).alias, 'copa', 'tag: edição com alias vazio regenera sem colidir consigo');
    const symbols = await admin.tags.create({ name: '###' });
    assert.match(symbols.alias, /^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/, 'tag só com símbolos vira data e hora');
    const trimmed = await admin.tags.create({ name: 'Copa Dois', alias: '  Copa Dois  ' });
    assert.equal(trimmed.alias, 'Copa Dois', 'tag: alias preenchido gravado aparado, sem outra transformação');
  }

  await hiddenDuplicatePatchRunsNoAliasValidation();

  // 5. Painel: campo sem required, rótulo novo; submit com alias vazio cria com o alias gerado e o formulário reaberto mostra o valor.
  for (const [fields, name] of [[ARTICLE_FIELDS, 'alias'], [CATEGORY_FIELDS, 'alias'], [TAG_FIELDS, 'alias']]) {
    const aliasField = fields.find((field) => field.name === name);
    assert.equal(aliasField.required, undefined, 'Alias não é mais required');
  }
  assert.equal(ARTICLE_FIELDS.find((field) => field.name === 'alias').label, 'Alias (vazio = gerado a partir do título)');
  assert.equal(CATEGORY_FIELDS.find((field) => field.name === 'alias').label, 'Alias (vazio = gerado a partir do título)');
  assert.equal(TAG_FIELDS.find((field) => field.name === 'alias').label, 'Alias (vazio = gerado a partir do nome)');
  const repositories = { articles: fakeRepository([]), categories: fakeRepository([]), tags: fakeRepository([]), menu: fakeRepository([]), extensions: fakeRepository([]), moduleInstances: fakeRepository([]), siteConfig: fakeRepository([]) };
  const doc = documentDouble();
  const app = createAdminApplication({ adminService: createAdminService(repositories), documentRef: doc.documentRef, autoStart: false });
  try {
    await app.router.navigate('#/articles/new');
    const rendered = doc.documentRef.body.innerHTML;
    assert.doesNotMatch(rendered, /name="alias"[^>]*required/, 'o input alias não bloqueia o envio');
    assert.match(rendered, /Alias \(vazio = gerado a partir do título\)/);
    assert.equal(doc.inputs.get('alias').value, '', 'formulário novo abre com alias vazio');
    doc.inputs.set('title', element({ value: 'Operações em Poços' }));
    doc.inputs.set('alias', element({ value: '' }));
    doc.inputs.set('state', element({ value: 'Published' }));
    await doc.form.dispatch('submit');
    assert.equal(doc.status.textContent, 'Criado com sucesso.');
    const saved = (await createAdminService(repositories).articles.list())[0];
    assert.equal(saved.alias, 'operacoes-em-pocos', 'o serviço gera o alias a partir do título no fluxo real do formulário');
    // Reabrir o formulário da mesma linha mostra o alias gerado.
    await app.router.navigate(`#/articles/${saved.id}`);
    assert.equal(doc.inputs.get('alias').value, 'operacoes-em-pocos', 'o formulário reaberto mostra o alias gerado');
  } finally { app.stop(); }

  // 5b. Categoria e tag no painel: submit com alias vazio gera e reabre preenchido.
  {
    const repositories = { articles: fakeRepository([]), categories: fakeRepository([]), tags: fakeRepository([]), menu: fakeRepository([]), extensions: fakeRepository([]), moduleInstances: fakeRepository([]), siteConfig: fakeRepository([]) };
    const service = createAdminService(repositories);
    const catDoc = documentDouble();
    const catApp = createAdminApplication({ adminService: service, documentRef: catDoc.documentRef, autoStart: false });
    try {
      await catApp.router.navigate('#/categories/new');
      assert.match(catDoc.documentRef.body.innerHTML, /Alias \(vazio = gerado a partir do título\)/);
      assert.doesNotMatch(catDoc.documentRef.body.innerHTML, /name="alias"[^>]*required/);
      catDoc.inputs.set('title', element({ value: 'Operação em Poço' }));
      catDoc.inputs.set('alias', element({ value: '' }));
      catDoc.inputs.set('state', element({ value: 'Published' }));
      await catDoc.form.dispatch('submit');
      assert.equal(catDoc.status.textContent, 'Criado com sucesso.');
      const savedCategory = (await service.categories.list())[0];
      assert.equal(savedCategory.alias, 'operacao-em-poco');
      await catApp.router.navigate(`#/categories/${savedCategory.id}`);
      assert.equal(catDoc.inputs.get('alias').value, 'operacao-em-poco');
    } finally { catApp.stop(); }
    const tagDoc = documentDouble();
    const tagApp = createAdminApplication({ adminService: service, documentRef: tagDoc.documentRef, autoStart: false });
    try {
      await tagApp.router.navigate('#/tags/new');
      assert.match(tagDoc.documentRef.body.innerHTML, /Alias \(vazio = gerado a partir do nome\)/);
      assert.doesNotMatch(tagDoc.documentRef.body.innerHTML, /name="alias"[^>]*required/);
      tagDoc.inputs.set('name', element({ value: 'Copa do Mundo' }));
      tagDoc.inputs.set('alias', element({ value: '' }));
      tagDoc.inputs.set('state', element({ value: 'Published' }));
      await tagDoc.form.dispatch('submit');
      assert.equal(tagDoc.status.textContent, 'Criado com sucesso.');
      const savedTag = (await service.tags.list())[0];
      assert.equal(savedTag.alias, 'copa-do-mundo');
      await tagApp.router.navigate(`#/tags/${savedTag.id}`);
      assert.equal(tagDoc.inputs.get('alias').value, 'copa-do-mundo');
    } finally { tagApp.stop(); }
  }

  console.log('ok - alias automático (0.17.38): geração do título/nome, unicidade com lixeira/caixa, duplicado recusado antes do repositório, patch sem alias intacto e painel sem required');
}

if (import.meta.url === `file://${process.argv[1]}`.replace(/\\/g, '/')) {
  runAliasAutoTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
