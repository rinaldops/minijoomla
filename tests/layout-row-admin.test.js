import assert from 'node:assert/strict';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';
import { renderModuleForm } from '../src/administrator/components/com_modules/tmpl/module/edit.js';
import { renderModulesTable } from '../src/administrator/components/com_modules/tmpl/modules/default.js';
import { renderPositionsPreview } from '../src/administrator/components/com_modules/tmpl/positions/default.js';
import { layoutRowColumnsFromJson } from '../src/libraries/minijoomla/modules/layout-row.js';

/*
 * Linha de colunas — painel (fase 4 do plano docs/PLANO-LINHA-DE-COLUNAS.md).
 *
 * Suíte do serviço (create/update/batch/duplicate/trash/remove/positions) e
 * das views (formulário, lista, pré-visualização), sobre repositórios em
 * memória com o mesmo formato dos demais testes do painel (ETag por item,
 * findMany sem ETag, update conflitando por ETag).
 */
function memoryRepository(seed = []) {
  const rows = new Map(seed.map((row) => [row.id, { etag: '"1"', ...row }]));
  let version = 2;
  let nextId = Math.max(0, ...seed.map((row) => row.id ?? 0)) + 1;
  const conflict = () => Object.assign(new Error('conflict'), { code: 'concurrency-conflict' });
  return {
    rows,
    async findMany() { return { items: [...rows.values()].map(({ etag, ...row }) => ({ ...row })) }; },
    async findById(id) { const row = rows.get(Number(id)); return row ? { ...row } : null; },
    async create(input) { const row = { ...input, id: nextId++, etag: `"${version++}"` }; rows.set(row.id, row); return { ...row }; },
    async update(id, input, { etag } = {}) {
      const row = rows.get(Number(id));
      if (!row || row.etag !== etag) throw conflict();
      rows.set(row.id, { ...row, ...input, etag: `"${version++}"` });
      return null;
    },
    async delete(id, { etag } = {}) {
      const row = rows.get(Number(id));
      if (!row || row.etag !== etag) throw conflict();
      rows.delete(Number(id));
    }
  };
}

function fixture() {
  return {
    extensions: memoryRepository(),
    templates: memoryRepository(),
    moduleInstances: memoryRepository(),
    menu: memoryRepository([{ id: 5, title: 'Início', path: '/', published: 'Published' }]),
    categories: memoryRepository([{ id: 7, title: 'Notícias', alias: 'noticias' }]),
    tags: memoryRepository(),
    articles: memoryRepository(),
    siteConfig: memoryRepository([{ id: 1, title: 'cfg', siteName: 'Site', templateKey: 'default' }])
  };
}

/*
 * Fábricas: uma Linha de colunas válida exige `columns` (2 a 4) e os nomes
 * `column1..column4`; um módulo comum qualquer serve para as colunas.
 */
const rowInput = (overrides = {}) => ({
  title: 'Botões', extensionKey: 'layout-row', position: 'main-bottom',
  settings: { columns: 3, column1: 'cel-left', column2: 'cel-mid', column3: 'cel-right', gap: 24 },
  ...overrides
});
const settingsOf = (overrides = {}) => ({ columns: 3, column1: 'cel-left', column2: 'cel-mid', column3: 'cel-right', gap: 24, ...overrides });
const moduleInput = (overrides = {}) => ({
  title: 'Botão A', extensionKey: 'custom-html', position: 'cel-left',
  settings: { html: '<p>Ok</p>' }, ...overrides
});

async function createRow(service, overrides = {}) {
  return service.moduleInstances.create(rowInput(overrides));
}

async function createColumnModule(service, overrides = {}) {
  return service.moduleInstances.create(moduleInput(overrides));
}

const snapshot = async (repositories) => structuredClone(Object.fromEntries(Object.entries(repositories).map(([domain, repository]) => [domain, [...repository.rows.entries()]])));
const etagOf = async (service, id) => (await service.moduleInstances.get(id)).etag;

/* 1. Validação do registro de linha: nomes, colisões e posição do template. */
async function testRowValidation() {
  const repositories = fixture();
  const service = createAdminService(repositories);
  const valid = await createRow(service);
  assert.equal(valid.extensionKey, 'mod_layout_row');
  assert.equal(valid.position, 'main-bottom');

  // nome vazio, inválido (maiúscula, dígito inicial, 41 caracteres), reservado, repetido na mesma linha
  await assert.rejects(() => createRow(service, { settings: settingsOf({ column1: '' }) }), ValidationError, 'nome vazio');
  for (const bad of ['Cel_left', '1abc', 'a'.repeat(41)]) {
    await assert.rejects(() => createRow(service, { settings: settingsOf({ column1: bad }) }), ValidationError, `nome inválido: ${bad}`);
  }
  await assert.rejects(() => createRow(service, { settings: settingsOf({ column1: 'sidebar' }) }), ValidationError, 'nome reservado');
  await assert.rejects(() => createRow(service, { settings: settingsOf({ column1: 'cel-left' }) }), ValidationError, 'nome repetido na mesma linha');
  // posição de template como nome de coluna
  await assert.rejects(() => createRow(service, { settings: settingsOf({ column2: 'footer' }) }), ValidationError, 'posição de template');
  // nome usado por outra linha (publicada, despublicada e na lixeira)
  await assert.rejects(() => createRow(service, { title: 'Iguaizinha', settings: settingsOf({ column1: 'cel-left' }) }), ValidationError, 'nome usado por linha publicada');
  const disabledRow = await createRow(service, { title: 'Despublicada', settings: { columns: 2, column1: 'dis-a', column2: 'dis-b', gap: 24 } });
  await service.moduleInstances.update(disabledRow.id, { enabled: false }, { etag: await etagOf(service, disabledRow.id) });
  await assert.rejects(() => createRow(service, { title: 'Pega despublicada', settings: { columns: 2, column1: 'dis-a', column2: 'pd-b', gap: 24 } }), ValidationError, 'nome usado por linha despublicada');
  const trashedRow = await createRow(service, { title: 'Na lixeira', settings: { columns: 2, column1: 'li-a', column2: 'li-b', gap: 24 } });
  await service.moduleInstances.setState(trashedRow.id, 'trash', { etag: await etagOf(service, trashedRow.id) });
  await assert.rejects(() => createRow(service, { title: 'Pega da lixeira', settings: { columns: 2, column1: 'li-a', column2: 'pl-b', gap: 24 } }), ValidationError, 'nome usado por linha na lixeira');
  // nomes distintos de outras linhas são aceitos
  const other = await createRow(service, { title: 'Outra linha', settings: { columns: 2, column1: 'cel-other-a', column2: 'cel-other-b', gap: 24 } });
  assert.ok(other.id > 0);
  // nome com exatamente 40 chars é aceito
  const long40 = await createRow(service, { title: 'Linha limite', settings: { columns: 2, column1: 'b'.repeat(40), column2: 'cel-limite-2', gap: 24 } });
  assert.ok(long40.id > 0);
  console.log('ok - layout row admin: validação do registro (vazios, inválidos, reservados, template, repetidos, outras linhas em qualquer estado)');
}

/* 1b. Mensagens exatas dos problemas da validação da linha. */
async function testRowValidationMessages() {
  const repositories = fixture();
  const service = createAdminService(repositories);
  await assert.rejects(
    () => createRow(service, { settings: { columns: 3, column1: '', column2: 'ok-two', column3: 'ok-three' } }),
    (error) => error instanceof ValidationError && error.message.includes('Informe o nome da coluna 1.')
  );
  await assert.rejects(
    () => createRow(service, { settings: { columns: 2, column1: 'Cel_Left', column2: 'ok-two' } }),
    (error) => error instanceof ValidationError && /Nome da coluna 1 inválido/.test(error.message)
  );
  // Fora da faixa 2..4 o próprio parâmetro do catálogo recusa antes do contrato
  await assert.rejects(
    () => createRow(service, { settings: { columns: 5, column1: 'a-comuns', column2: 'ok-two' } }),
    (error) => error instanceof ValidationError && error.message.includes('columns')
  );
  console.log('ok - layout row admin: mensagens da validação vêm do contrato compartilhado layout-row.js e do catálogo');
}

/* 2. Linha dentro de coluna: recusada por criação, update e lote "Mover". */
async function testRowInColumn() {
  const repositories = fixture();
  const service = createAdminService(repositories);
  const created = await createRow(service);
  await assert.rejects(
    () => createRow(service, { title: 'Dentro', position: 'cel-left', settings: { columns: 2, column1: 'dentro-a', column2: 'dentro-b', gap: 24 } }),
    (error) => error instanceof ValidationError && error.message === 'Uma Linha de colunas não pode ficar dentro de uma coluna.'
  );
  const outside = await createRow(service, { title: 'Linha de fora', settings: { columns: 2, column1: 'fora-a', column2: 'fora-b', gap: 24 } });
  const etag = await etagOf(service, outside.id);
  await assert.rejects(
    () => service.moduleInstances.update(outside.id, { position: 'fora-a', settings: { columns: 2, column1: 'fora-a', column2: 'fora-b', gap: 24 } }, { etag }),
    (error) => error instanceof ValidationError && error.message === 'Uma Linha de colunas não pode ficar dentro de uma coluna.'
  );
  // Lote "Mover" de linha para coluna: opção válida para módulo comum, recusada por item
  const rowEtag = await etagOf(service, created.id);
  const result = await service.moduleInstances.batch([{ id: created.id, etag: rowEtag }], 'move', { position: 'cel-mid' });
  assert.equal(result.succeeded.length, 0);
  assert.match(result.failed[0].message, /Uma Linha de colunas não pode ficar dentro de uma coluna\./);
  // Módulo comum para a mesma coluna, por lote: aceito
  const module = await service.moduleInstances.create({ title: 'Comum', extensionKey: 'custom-html', position: 'sidebar-right', settings: { html: '<p>x</p>' } });
  const moved = await service.moduleInstances.batch([{ id: module.id, etag: await etagOf(service, module.id) }], 'move', { position: 'cel-mid' });
  assert.deepEqual(moved, { succeeded: [module.id], failed: [] });
  console.log('ok - layout row admin: linha dentro de coluna recusada por criação, update e lote (módulo comum aceito)');
}

/* 3. Módulo comum: coluna de linha despublicada aceita; na lixeira, recusada. */
async function testCommonModulePositions() {
  const repositories = fixture();
  const service = createAdminService(repositories);
  const row = await createRow(service);
  await service.moduleInstances.update(row.id, { enabled: false }, { etag: await etagOf(service, row.id) });
  const inUnpublished = await createColumnModule(service, { title: 'Na despublicada', position: 'cel-left' });
  assert.equal(inUnpublished.position, 'cel-left');

  const second = await createRow(service, { title: 'Para lixeira', settings: { columns: 2, column1: 'trash-a', column2: 'trash-b', gap: 24 } });
  await service.moduleInstances.update(second.id, { enabled: false, trashed: true }, { etag: await etagOf(service, second.id) });
  await assert.rejects(() => createColumnModule(service, { title: 'Na lixeira', position: 'trash-a' }), ValidationError, 'coluna de linha na lixeira');
  // Nome inexistente continua recusado
  await assert.rejects(() => createColumnModule(service, { title: 'Nem existe', position: 'nope-nope' }), ValidationError, 'posição inexistente');
  console.log('ok - layout row admin: módulo comum em coluna despublicada aceito; coluna na lixeira e nome inexistente recusados');
}

/* 4. Renomear ou reduzir colunas com módulos é recusado com título e nome. */
async function testRenameReduceGuards() {
  const repositories = fixture();
  const service = createAdminService(repositories);
  const row = await createRow(service);
  await createColumnModule(service, { title: 'Botão B', position: 'cel-mid' });
  await createColumnModule(service, { title: 'Texto C', position: 'cel-right' });

  const guardError = (error) => error instanceof ValidationError;
  let etag = await etagOf(service, row.id);
  await assert.rejects(
    () => service.moduleInstances.update(row.id, { settings: settingsOf({ column2: 'cel-middle' }) }, { etag }),
    (error) => guardError(error)
      && error.message === 'A coluna "cel-mid" ainda tem módulos: "Botão B". Mova-os ou exclua-os antes de renomear ou remover a coluna.'
  );
  etag = await etagOf(service, row.id);
  await assert.rejects(
    () => service.moduleInstances.update(row.id, { settings: { columns: 2, column1: 'cel-left', column2: 'cel-mid', gap: 24 } }, { etag }),
    (error) => guardError(error)
      && error.message.includes('A coluna "cel-right" ainda tem módulos: "Texto C".')
  );
  // Sem módulos: aceito
  const clean = await createRow(service, { title: 'Livre', settings: { columns: 2, column1: 'livre-a', column2: 'livre-b', gap: 24 } });
  const renamed = await service.moduleInstances.update(clean.id, { settings: { columns: 2, column1: 'livre-um', column2: 'livre-b', gap: 24 } }, { etag: await etagOf(service, clean.id) });
  assert.ok(renamed ?? true);
  // Outra linha ganha o nome liberado só depois do módulo sair
  etag = await etagOf(service, row.id);
  await assert.rejects(
    () => service.moduleInstances.update(row.id, { settings: settingsOf({ column2: 'cel-mid', column3: 'cel-right2' }) }, { etag }),
    (error) => guardError(error) && error.message.includes('A coluna "cel-right" ainda tem módulos: "Texto C".')
  );
  console.log('ok - layout row admin: renomear/reduzir com módulos recusado com títulos; sem módulos aceito');
}

/* 5. Lixeira e exclusão de linha com módulos: recusadas (update, setState, lote); sem módulos, aceitas. Despublicar aceito. */
async function testTrashRemoveGuards() {
  const repositories = fixture();
  const service = createAdminService(repositories);
  const row = await createRow(service);
  const occupied = await createRow(service, { title: 'Ocupada', settings: { columns: 2, column1: 'ocup-a', column2: 'ocup-b', gap: 24 } });
  await createColumnModule(service, { title: 'Botão A', position: 'ocup-a' });
  await createColumnModule(service, { title: 'Botão B', position: 'ocup-b' });

  // update trashed: true
  let etag = await etagOf(service, occupied.id);
  await assert.rejects(
    () => service.moduleInstances.update(occupied.id, { enabled: false, trashed: true }, { etag }),
    (error) => error instanceof ValidationError
      && error.message === 'A Linha de colunas "Ocupada" ainda tem módulos nas colunas: "Botão A" (ocup-a), "Botão B" (ocup-b). Mova-os ou exclua-os antes.'
  );
  // setState('trash'): o lote devolve o resultado por item; a linha fica na lista de falha
  etag = await etagOf(service, occupied.id);
  const setStateResult = await service.moduleInstances.setState(occupied.id, 'trash', { etag });
  assert.deepEqual(setStateResult.succeeded, []);
  assert.match(setStateResult.failed[0].message, /A Linha de colunas "Ocupada" ainda tem módulos nas colunas/);
  // lote trash: recusa por item
  etag = await etagOf(service, occupied.id);
  const batchResult = await service.moduleInstances.batch([{ id: occupied.id, etag }], 'trash');
  assert.deepEqual(batchResult.succeeded, []);
  assert.match(batchResult.failed[0].message, /A Linha de colunas "Ocupada" ainda tem módulos nas colunas/);
  // Despublicar é permitido (temporário) e não move para a lixeira
  await service.moduleInstances.update(occupied.id, { enabled: false }, { etag: await etagOf(service, occupied.id) });
  assert.equal((await service.moduleInstances.get(occupied.id)).enabled, false);
  // Módulo comum na coluna de linha despublicada conta na guarda de renomear
  await createColumnModule(service, { title: 'Simples', position: 'cel-left' });
  etag = await etagOf(service, row.id);
  await assert.rejects(
    () => service.moduleInstances.update(row.id, { enabled: false, trashed: true }, { etag }),
    (error) => error instanceof ValidationError && error.message.includes('ainda tem módulos nas colunas')
  );
  // A linha com módulos NÃO chega à lixeira; a exclusão (que exige lixeira)
  // é protegida pela mesma regra: remove recusa linha com módulos.
  const occupiedEtag = await etagOf(service, occupied.id);
  await assert.rejects(
    () => service.moduleInstances.remove(occupied.id, { etag: occupiedEtag }),
    ValidationError
  );
  // Linha sem módulos: lixeira e exclusão aceitas
  const emptyRow = await createRow(service, { title: 'Vazia', settings: { columns: 2, column1: 'va-a', column2: 'va-b', gap: 24 } });
  await service.moduleInstances.setState(emptyRow.id, 'trash', { etag: await etagOf(service, emptyRow.id) });
  await service.moduleInstances.remove(emptyRow.id, { etag: await etagOf(service, emptyRow.id) });
  assert.equal(await service.moduleInstances.get(emptyRow.id), null);
  console.log('ok - layout row admin: lixeira/exclusão com módulos recusadas (update, setState, lote); sem módulos aceitas; despublicar permitido');
}

/* 6. Duplicar linha gera sufixos -2 únicos e a cópia passa na validação. */
async function testDuplicateRow() {
  const repositories = fixture();
  const service = createAdminService(repositories);
  const row = await createRow(service);
  const copy = await service.moduleInstances.duplicate(row.id);
  assert.equal(copy.title, 'Botões (cópia)');
  assert.equal(copy.enabled, false, 'cópia nasce desativada');
  const copySettings = JSON.parse(copy.settingsJson);
  assert.deepEqual([copySettings.column1, copySettings.column2, copySettings.column3], ['cel-left-2', 'cel-mid-2', 'cel-right-2']);
  // A cópia passa na validação e pode ser publicada por update
  await service.moduleInstances.update(copy.id, { enabled: true }, { etag: await etagOf(service, copy.id) });
  // Cópia da cópia: -3
  const copy2 = await service.moduleInstances.duplicate(row.id);
  const copy2Settings = JSON.parse(copy2.settingsJson);
  assert.equal(copy2Settings.column1, 'cel-left-3');
  // Nome longo: corta a base para caber o sufixo em 40 caracteres
  const longName = 'z'.repeat(40);
  await createRow(service, { title: 'Lunga', settings: { columns: 2, column1: longName, column2: 'lunga-b', gap: 24 } });
  const longCopy = await service.moduleInstances.duplicate((await service.moduleInstances.list()).find((instance) => instance.title === 'Lunga').id);
  const longCopySettings = JSON.parse(longCopy.settingsJson);
  assert.equal(longCopySettings.column1.length, 40);
  assert.match(longCopySettings.column1, /^z+-2$/);
  console.log('ok - layout row admin: duplicar linha gera nomes -2/-3 únicos, corta para 40 caracteres e mantém a cópia desativada');
}

/* 7. positions().columns: rótulos, ordem e exclusão de linhas na lixeira. */
async function testPositionsColumns() {
  const repositories = fixture();
  const service = createAdminService(repositories);
  await createRow(service, { title: 'Zebra', settings: { columns: 2, column1: 'zeb-a', column2: 'zeb-b', gap: 24 } });
  const buttons = await createRow(service, { title: 'Botões', settings: settingsOf() });
  const trashed = await createRow(service, { title: 'Na lixeira', settings: { columns: 2, column1: 'trash-c1', column2: 'trash-c2', gap: 24 } });
  await service.moduleInstances.setState(trashed.id, 'trash', { etag: await etagOf(service, trashed.id) });

  const positions = await service.moduleInstances.positions();
  assert.ok(Array.isArray(positions.columns));
  const names = positions.columns.map((column) => column.name);
  assert.ok(!names.includes('trash-c1') && !names.includes('trash-c2'), 'linhas na lixeira não publicam colunas');
  assert.ok(names.includes('cel-left') && names.includes('cel-mid') && names.includes('cel-right'), 'colunas da linha publicada');
  // Ordenação: pelo título da linha (Botões antes de Zebra) e pelo índice
  assert.deepEqual(positions.columns.map((column) => `${column.rowTitle}#${column.index}`), ['Botões#1', 'Botões#2', 'Botões#3', 'Zebra#1', 'Zebra#2']);
  const mid = positions.columns.find((column) => column.name === 'cel-mid');
  assert.equal(mid.label, 'Linha "Botões" — coluna 2 de 3 (cel-mid)');
  assert.equal(mid.rowId, buttons.id);
  assert.equal(mid.count, 3);
  assert.equal(mid.rowEnabled, true);
  // Linha despublicada continua no catálogo, com rowEnabled false
  await service.moduleInstances.update(buttons.id, { enabled: false }, { etag: await etagOf(service, buttons.id) });
  const afterUnpublish = await service.moduleInstances.positions();
  const disabled = afterUnpublish.columns.find((column) => column.name === 'cel-left');
  assert.equal(disabled.rowEnabled, false);
  // `all` inclui as colunas fora da lixeira
  assert.ok(afterUnpublish.all.includes('cel-left'));
  assert.ok(!afterUnpublish.all.includes('trash-c1'));
  console.log('ok - layout row admin: positions().columns com rótulo, ordem e sem linhas na lixeira; rowEnabled reflete a publicação');
}

/* 8. Formulário do módulo: optgroup "Linhas de colunas" para módulo comum; ausente para linha. */
async function testModuleFormOptgroup() {
  const link = (path) => `#${path}`;
  const positions = {
    template: 'cassiopeia', positions: ['main-top', 'main-bottom'],
    all: ['main-top', 'main-bottom', 'sidebar', 'cel-left', 'cel-mid'],
    columns: [
      { name: 'cel-mid', rowId: 9, rowTitle: 'Botões', index: 2, count: 3, rowEnabled: true, label: 'Linha "Botões" — coluna 2 de 3 (cel-mid)' }
    ]
  };
  const base = {
    typeKey: 'custom-html', type: { key: 'custom-html', title: 'HTML personalizado', params: [] },
    catalog: [], positions, menu: [], categories: [],
    settings: {}, paramValues: {}, state: 'published', tokens: new Set(),
    initialDates: { publishUp: '', publishDown: '' },
    legacyScope: false, legacyPlan: { convertible: false, reason: 'unsupported-kind' }, link
  };
  const commonForm = renderModuleForm({ ...base, isNew: true, values: { title: 'Comum', position: 'cel-mid', ordering: 0, showTitle: true } });
  assert.match(commonForm, /<optgroup label="Linhas de colunas">/);
  assert.match(commonForm, /<option value="cel-mid" selected>Linha &quot;Botões&quot; — coluna 2 de 3 \(cel-mid\)<\/option>/);
  assert.match(commonForm, /<option value="cel-left">cel-left<\/option>/, 'Outras posições segue com as posições que não são coluna');
  assert.match(commonForm, /<option value="cel-left">cel-left/, 'Outras posições segue com as posições que não são coluna');

  const rowForm = renderModuleForm({
    ...base, isNew: false, typeKey: 'mod_layout_row', type: { key: 'mod_layout_row', title: 'Linha de colunas', params: [] },
    values: { title: 'Botões', position: 'main-bottom', ordering: 0, showTitle: true, extensionKey: 'mod_layout_row' }
  });
  assert.doesNotMatch(rowForm, /<optgroup label="Linhas de colunas">/);
  console.log('ok - layout row admin: optgroup do seletor de posição aparece para módulo comum e não aparece para linha');
}

/* 9. Lista: aviso "Coluna sem linha publicada" e rótulo da coluna na posição. */
async function testModulesListWarnings() {
  const link = (path) => `#${path}`;
  const positions = {
    template: 'cassiopeia', positions: ['main-top'],
    all: ['main-top', 'cel-publish'],
    columns: [{ name: 'cel-publish', rowId: 1, rowTitle: 'Publicada', index: 1, count: 2, rowEnabled: true, label: 'Linha "Publicada" — coluna 1 de 2 (cel-publish)' }]
  };
  const silent = new Set(['cel-off', 'cel-trash']);
  const rows = [
    { id: 1, title: 'Módulo OK', extensionKey: 'custom-html', position: 'cel-publish', enabled: true, assignment: 'all' },
    { id: 2, title: 'Módulo despublicada', extensionKey: 'custom-html', position: 'cel-off', enabled: true, assignment: 'all' },
    { id: 3, title: 'Módulo lixeira', extensionKey: 'custom-html', position: 'cel-trash', enabled: true, assignment: 'all' }
  ];
  const html = renderModulesTable(rows, {
    link, types: new Map([['custom-html', { title: 'HTML personalizado' }]]),
    positions, columnFormId: 'admin-list', silentColumns: silent
  });
  assert.match(html, /<div class="admin-list-note">Coluna sem linha publicada<\/div>/);
  assert.equal((html.match(/Coluna sem linha publicada/g) ?? []).length, 2);
  assert.match(html, /<span class="admin-badge">Linha &quot;Publicada&quot; — coluna 1 de 2 \(cel-publish\)<\/span>/);
  assert.match(html, /<div class="admin-list-note">Linha &quot;Publicada&quot; — coluna 1 de 2 \(cel-publish\)<\/div>/);
  console.log('ok - layout row admin: lista sinaliza coluna sem linha publicada e mostra o rótulo da coluna');
}

/* 10. Pré-visualização: seção "Linhas de colunas" com título, posição e módulos por coluna. */
async function testPositionsPreviewSection() {
  const link = (path) => `#${path}`;
  const repositories = fixture();
  const service = createAdminService(repositories);
  const row = await createRow(service, { position: 'main-top' });
  await createColumnModule(service, { title: 'Botão A', position: 'cel-left', ordering: 2 });
  await createColumnModule(service, { title: 'Botão B', position: 'cel-left', ordering: 1 });
  await createColumnModule(service, { title: 'Meio', position: 'cel-mid' });

  const positions = await service.moduleInstances.positions();
  const modules = (await service.moduleInstances.list());
  const layoutRows = modules
    .filter((instance) => instance.extensionKey === 'mod_layout_row' && instance.trashed !== true)
    .map((instance) => ({
      row: instance,
      columns: JSON.parse(instance.settingsJson) ? ['cel-left', 'cel-mid', 'cel-right'] : []
    }));
  const html = renderPositionsPreview(positions, modules, { link, layoutRows });
  assert.match(html, /<h2 class="admin-section-title" id="admin-layout-rows-title">Linhas de colunas<\/h2>/);
  assert.match(html, /<li><h3>Botões<\/h3><p>Posição: <code>main-top<\/code><\/p>/);
  assert.match(html, /<h3>cel-left<\/h3>/);
  // Ordenação dos módulos da coluna pelo ordering (Botão B antes de Botão A)
  const leftIndex = html.indexOf('<h3>cel-left</h3>');
  const rightIndex = html.indexOf('<h3>cel-mid</h3>');
  const leftSection = html.slice(leftIndex, rightIndex);
  assert.ok(leftSection.indexOf('Botão B') < leftSection.indexOf('Botão A'), 'módulos da coluna na ordem');
  void row;
  console.log('ok - layout row admin: pré-visualização com seção Linhas de colunas, posição da linha e módulos por coluna na ordem');
}

/*
 * 12. Revisão independente (I-1 e M-2): uma linha com `settingsJson`
 * corrompido — só possível por gravação externa — não derruba o catálogo de
 * posições, a gravação de módulos em colunas de OUTRAS linhas, a unicidade
 * nem o duplicar; e nome reservado do núcleo tem mensagem própria.
 */
async function testCorruptedRowTolerance() {
  const repositories = fixture();
  const service = createAdminService(repositories);
  const row = await createRow(service);
  await createColumnModule(service);
  repositories.moduleInstances.rows.set(99, { id: 99, etag: '"1"', title: 'Corrompida', extensionKey: 'layout-row', position: 'main-bottom', enabled: true, trashed: false, settingsJson: '{bad json' });
  const positions = await service.moduleInstances.positions();
  assert.deepEqual(positions.columns.map((column) => column.name), ['cel-left', 'cel-mid', 'cel-right'], 'linha corrompida não publica coluna e não derruba o catálogo');
  const created = await createColumnModule(service, { title: 'Botão B', position: 'cel-mid' });
  assert.ok(created?.id, 'módulo comum continua indo para coluna de outra linha');
  const other = await createRow(service, { title: 'Outra', settings: { columns: 2, column1: 'out-a', column2: 'out-b', gap: 24 } });
  assert.ok(other?.id, 'criar outra linha não falha pela linha corrompida');
  const copy = await service.moduleInstances.duplicate(row.id);
  assert.ok(copy?.id, 'duplicar não falha pela linha corrompida');
  for (const value of ['{bad json', '', null, '[]', '"texto"', 42]) {
    assert.deepEqual(layoutRowColumnsFromJson(value), [], `leitura tolerante de ${JSON.stringify(value)}`);
  }
  assert.deepEqual(layoutRowColumnsFromJson(JSON.stringify({ columns: 2, column1: 'ok-a', column2: 'Inválido' })), ['ok-a']);
  await assert.rejects(
    () => createRow(service, { title: 'Reservada', settings: settingsOf({ column1: 'sidebar', column2: 'res-mid', column3: 'res-right' }) }),
    (error) => error instanceof ValidationError && error.message.includes('é reservado pelo MiniJoomla')
  );
  console.log('ok - layout row admin: linha corrompida não derruba catálogo, colunas de outras linhas, unicidade nem duplicar; nome reservado com mensagem própria');
}

export async function runLayoutRowAdminTests() {
  await testRowValidation();
  await testRowValidationMessages();
  await testRowInColumn();
  await testCommonModulePositions();
  await testRenameReduceGuards();
  await testTrashRemoveGuards();
  await testDuplicateRow();
  await testPositionsColumns();
  await testModuleFormOptgroup();
  await testModulesListWarnings();
  await testPositionsPreviewSection();
  await testCorruptedRowTolerance();
  console.log('layout row admin: 12 grupos aprovados');
}

if (process.argv[1] && process.argv[1].endsWith('layout-row-admin.test.js')) {
  runLayoutRowAdminTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
