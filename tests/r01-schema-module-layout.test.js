import assert from 'node:assert/strict';
import { createMapper, createRepository } from '../../SPMIDDLE/packages/data-core/src/index.js';
import { createSharePointListClient } from '../../SPMIDDLE/packages/sharepoint-rest-browser/src/index.js';
import { createProvisioningManager } from '../../SPMIDDLE/packages/sharepoint-provisioning/src/index.js';
import { MiniJoomlaModuleInstances, MINIJOOMLA_SCHEMAS } from '../src/libraries/minijoomla/infrastructure/spmiddle-schemas.js';
import { MODULE_LAYOUT_COLUMN, probeModuleLayoutColumn } from '../src/libraries/minijoomla/infrastructure/sharepoint-installation.js';
import { createMiniJoomlaSPMiddleRepositories, MINIJOOMLA_FIELD_MAPPINGS } from '../src/libraries/minijoomla/infrastructure/spmiddle-repositories.js';
import { createMiniJoomlaAdminApp } from '../src/libraries/minijoomla/composition/createMiniJoomlaAdminApp.js';
import { createSchemaMemoryTransport } from './schema-migration.test.js';

/*
 * R-01 aditivo (PLANO-R-01 "Aditivo — armazenamento seguro do layout de
 * módulo", aprovado em 11/12/2026): provisionamento ADITIVO e IDEMPOTENTE da
 * coluna `ModuleLayout` (texto opcional, sem índice nem valor padrão) em
 * listas EXISTENTES de MiniJoomlaModuleInstances, com checagem ESTRITA de
 * tipo e Required ANTES e APÓS a criação (o provisionador do SPMIDDLE só
 * verifica PRESENÇA — o readback estrito é obrigatório) e FAIL-SAFE para
 * incompatibilidade, erro parcial, concorrência e permissões. Nenhuma rede:
 * transporte em memória real (createSchemaMemoryTransport) + mapper/
 * repository/provisioningManager/probe REAIS.
 *
 * O mesmo arquivo cobre o FAIL-CLOSED de escrita do repositório
 * (`moduleLayoutColumn` em createMiniJoomlaSPMiddleRepositories): sem a
 * PROVA EXPLÍCITA, `moduleLayout` é descartado do POST/MERGE (site 0.21.0
 * sem a coluna continua salvando as demais edições; a escolha não
 * persiste) e a LEITURA permanece tolerante (valor pré-existente/órfão
 * preservado). Com a prova, a gravação persiste na coluna dedicada.
 */

const WEB_URL = '/sites/r01-schema-local';
const TITLE = MINIJOOMLA_SCHEMAS.moduleInstances.displayName;
const LAYOUT_FIELD_REST = 'Text';

/** Lista legada 0.21.0+ (v2 completa, SEM a coluna ModuleLayout do R-01). */
const V2_FIELDS = [
  { InternalName: 'Title', TypeAsString: 'Text', Required: true },
  { InternalName: 'ExtensionKey', TypeAsString: 'Text', Required: true },
  { InternalName: 'Position', TypeAsString: 'Text', Required: false },
  { InternalName: 'Ordering', TypeAsString: 'Number', Required: false },
  { InternalName: 'SettingsJson', TypeAsString: 'Note', Required: false },
  { InternalName: 'Enabled', TypeAsString: 'Boolean', Required: false },
  { InternalName: 'ScopeKind', TypeAsString: 'Choice', Required: false, Choices: ['All', 'Route'] },
  { InternalName: 'ScopeRoute', TypeAsString: 'Text', Required: false },
  { InternalName: 'ScopeCategoryAlias', TypeAsString: 'Text', Required: false },
  { InternalName: 'ShowTitle', TypeAsString: 'Boolean', Required: false },
  { InternalName: 'PublishUp', TypeAsString: 'DateTime', Required: false },
  { InternalName: 'PublishDown', TypeAsString: 'DateTime', Required: false },
  { InternalName: 'Trashed', TypeAsString: 'Boolean', Required: false },
  { InternalName: 'Assignment', TypeAsString: 'Choice', Required: false, Choices: ['all', 'none', 'only', 'except'] },
  { InternalName: 'AssignmentJson', TypeAsString: 'Note', Required: false },
  { InternalName: 'Note', TypeAsString: 'Text', Required: false }
];

/** Coluna ModuleLayout compatível com o passo de inspeção pré-existente ao readback estrito posterior. */
const COMPATIBLE_LAYOUT_FIELD = { InternalName: 'ModuleLayout', TypeAsString: 'Text', Required: false, Indexed: false, EnforceUniqueValues: false, DefaultValue: null };

/** Máquina de provisionamento usada pelo deploy (mesma do deploy-sharepoint.mjs). */
function columnProvisioner(transport) {
  const instances = MINIJOOMLA_SCHEMAS.moduleInstances;
  const singleFieldSchema = { ...instances, fields: instances.fields.filter((field) => field.internalName === MODULE_LAYOUT_COLUMN.internalName), indexes: [] };
  return createProvisioningManager({ schema: singleFieldSchema, transport });
}

/** Repositórios reais com a lista de instâncias sobre o transporte em memória. */
function repositoriesFor(transport, options) {
  const client = createSharePointListClient({ transport, listPath: `lists/getbytitle('${TITLE}')` });
  return createMiniJoomlaSPMiddleRepositories({ domains: ['moduleInstances'], getListClient: () => client }, options);
}

const fieldPosts = (transport) => transport.state.requests.filter((request) => request.method === 'POST' && request.path.endsWith('/fields'));
const columnOf = (transport) => transport.state.fields.find((field) => field.InternalName === MODULE_LAYOUT_COLUMN.internalName);

export async function runR01SchemaModuleLayoutTests() {
  /* ---- 1. Coluna AUSENTE: probe read-only vê ausência; criação pelo mecanismo suportado + readback ESTRITO após ---- */
  {
    const transport = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS] });
    // Registro legado pré-existente — nenhum dado pode ser alterado pelo fluxo.
    const repository = repositoriesFor(transport).moduleInstances;
    const legacy = await repository.create({ title: 'Instância legada', extensionKey: 'articles-latest', position: 'sidebar' });
    const legacyRow = transport.state.items.get(legacy.id);

    const before = await probeModuleLayoutColumn({ transport, webUrl: WEB_URL });
    assert.equal(before.reason, 'field-missing', 'inspeção somente leitura antes da criação');
    assert.equal(fieldPosts(transport).length, 0, 'o probe nunca escreve');
    assert.equal(transport.state.fields.length, V2_FIELDS.length, 'nada criado só de inspecionar');

    // Criação PELO MECANISMO SUPORTADO (deploy: createProvisioningManager
    // sobre schema derivado SOMENTE da coluna) + readback estrito.
    const manager = columnProvisioner(transport);
    const inspected = await manager.inspect();
    assert.equal(inspected.missing, undefined, 'a lista JÁ existe; o provisioner não pode adotar/criar a lista');
    assert.deepEqual(inspected.actions.filter((action) => action.kind === 'field').map((action) => action.target), [MODULE_LAYOUT_COLUMN.internalName]);
    const applied = await manager.apply({ confirm: true });
    assert.equal(applied.status, 'complete');
    const created = columnOf(transport);
    assert.ok(created, 'coluna criada');
    assert.equal(created.TypeAsString, LAYOUT_FIELD_REST);
    assert.equal(created.Required, false);

    // Readback ESTRITO (nome interno, tipo, Required; sem índice/choices/default que
    // o POST do provisioner não enviou mas o contrato exige ausentes).
    const after = await probeModuleLayoutColumn({ transport, webUrl: WEB_URL });
    assert.equal(after.reason, 'compatible');
    assert.equal(after.evidence.internalName, 'ModuleLayout');
    assert.equal(after.evidence.typeAsString, 'Text');
    assert.equal(after.evidence.required, false);
    assert.equal(after.evidence.defaultValue, '', 'sem valor padrão');

    // Gravação com a PROVA explícita persiste a coluna dedicada; o item legado
    // nunca foi migrado nem reescrito pelo provisionamento.
    const proven = repositoriesFor(transport, { moduleLayoutColumn: true }).moduleInstances;
    const row = await proven.create({ title: 'Com layout', extensionKey: 'articles-latest', position: 'footer', moduleLayout: 'compacto' });
    assert.equal(row.moduleLayout, 'compacto', 'leitura devolve a escolha da COLUNA');
    assert.deepEqual(transport.state.items.get(legacy.id), legacyRow, 'instância legada intacta');
    console.log('ok - r01 schema: coluna ausente criada pelo mecanismo suportado com readback estrito (tipo Text, Required=false, sem default) e gravação com a prova persistindo a escolha; instância legada intacta');
  }

  /* ---- 2. REPETIR é idempotente: segunda rodada sem POST algum; probe estável ---- */
  {
    const transport = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS] });
    const manager = columnProvisioner(transport);
    await manager.apply({ confirm: true });
    const postsAfterFirst = fieldPosts(transport).length;
    const first = await probeModuleLayoutColumn({ transport, webUrl: WEB_URL });
    const secondApply = await manager.apply({ confirm: true });
    assert.equal(secondApply.plan.actions.filter((action) => action.kind === 'field').length, 0, 'nenhuma ação pendente');
    assert.equal((await columnProvisioner(transport).inspect()).actions.length, 0);
    assert.equal(fieldPosts(transport).length, postsAfterFirst, 'nenhum segundo POST de campo');
    const second = await probeModuleLayoutColumn({ transport, webUrl: WEB_URL });
    assert.deepEqual(second.field, first.field, 'readback estável entre rodadas');
    console.log('ok - r01 schema: repetição idempotente (nenhum POST duplicado, readback estável)');
  }

  /* ---- 3. Coluna PREEXISTENTE COMPATÍVEL: nem criação, nem alteração ---- */
  {
    const transport = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS, { ...COMPATIBLE_LAYOUT_FIELD }] });
    const manager = columnProvisioner(transport);
    assert.equal((await manager.inspect()).actions.length, 0, 'coluna presente não gera ação');
    const applied = await manager.apply({ confirm: true });
    assert.ok(applied.results.every((result) => result.status !== 'applied'), 'nada aplicado');
    assert.equal((await probeModuleLayoutColumn({ transport, webUrl: WEB_URL })).reason, 'compatible');
    // PATCH com a prova funciona direto na coluna já existente.
    const repository = repositoriesFor(transport, { moduleLayoutColumn: true }).moduleInstances;
    const created = await repository.create({ title: 'Direto', extensionKey: 'articles-latest', position: 'sidebar', moduleLayout: 'grade' });
    assert.equal(created.moduleLayout, 'grade');
    console.log('ok - r01 schema: coluna preexistente compatível não é recriada nem alterada');
  }

  /* ---- 4. Coluna PREEXISTENTE INCOMPATÍVEL (tipo errado) → recusa sem alterá-la ---- */
  for (const [label, mutation, expectedIssues] of [
    ['tipo Note (Multiline) em vez de Text', (field) => { field.TypeAsString = 'Note'; }, ['type']],
    ['Required=true', (field) => { field.Required = true; }, ['required']],
    ['Indexed=true', (field) => { field.Indexed = true; }, ['indexed']],
    ['EnforceUniqueValues=true', (field) => { field.EnforceUniqueValues = true; }, ['unique']],
    ['valor padrão preenchido', (field) => { field.DefaultValue = 'grade'; }, ['defaultValue']]
  ]) {
    const transport = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS] });
    const manager = columnProvisioner(transport);
    await manager.apply({ confirm: true });
    const created = columnOf(transport);
    mutation(created);
    // Snapshot do estado INCOMPATÍVEL: nenhuma etapa pode "consertar" nem
    // alterar a coluna preexistente (interromper sem alterá-la).
    const snapshot = JSON.parse(JSON.stringify(created));
    const probe = await probeModuleLayoutColumn({ transport, webUrl: WEB_URL });
    assert.equal(probe.reason, 'incompatible', `${label}: probe recusa`);
    assert.deepEqual(probe.issues, expectedIssues, `${label}: issues estritas`);
    // O provisioner de presença ACREDITARIA compatível (limite real do
    // SPMIDDLE); o deploy decide pela EVIDÊNCIA estrita, sem alterar.
    const verified = await manager.verify();
    assert.equal(verified.compatible, true, 'limite documentado: presence-based verify não detecta a divergência');
    const postsBefore = fieldPosts(transport).length;
    const reApply = await manager.apply({ confirm: true });
    assert.equal(fieldPosts(transport).length, postsBefore, `${label}: nenhuma nova tentativa de escrever a coluna incompatível`);
    assert.ok(reApply.results.every((result) => result.status !== 'applied'), `${label}: nada aplicado`);
    const still = columnOf(transport);
    for (const key of ['InternalName', 'TypeAsString', 'Required']) assert.equal(still[key], snapshot[key], `${label}: coluna permanece intocada`);
    assert.equal(Object.hasOwn(transport.state, 'deletedFields'), false);
  }
  console.log('ok - r01 schema: coluna incompatível (tipo/Required/indexed/unique/defaultValue) recusada SEM alteração, apesar do verify por presença');

  /* ---- 5. FALHA PARCIAL na criação (503): recusa com estado reinspecionado; retomada aditiva ---- */
  {
    const transport = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS] });
    transport.state.failFieldOnce = MODULE_LAYOUT_COLUMN.internalName; // injeta 503 uma única vez
    const manager = columnProvisioner(transport);
    const applied = await manager.apply({ confirm: true });
    assert.equal(applied.status, 'failed');
    // Sequência do deploy: releitura estrita decide — ainda ausente → recusa
    // (o chamador não deve assumir sucesso nem "consertar" a coluna).
    const after = await probeModuleLayoutColumn({ transport, webUrl: WEB_URL });
    assert.equal(after.reason, 'field-missing', 'falha parcial: coluna continua ausente; recusa segura');
    // Retomada APÓS nova inspeção do estado: cria com sucesso; nenhuma duplicação.
    const retried = await manager.apply({ confirm: true });
    assert.equal(retried.status, 'complete');
    assert.equal(new Set(transport.state.fields.map((field) => field.InternalName)).size, transport.state.fields.length, 'nenhum campo duplicado');
    assert.equal((await probeModuleLayoutColumn({ transport, webUrl: WEB_URL })).reason, 'compatible');
    console.log('ok - r01 schema: falha parcial recusada com releitura e retomada aditiva sem duplicação');
  }

  /* ---- 6. CORRIDA: coluna criada por outro ator entre inspeção e POST ---- */
  {
    const base = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS] });
    // No instante do POST de criação, um segundo ator JÁ criou a MESMA coluna
    // (compatível): o POST colide ("Campo já existe" 400) e o apply falha; a
    // EVIDÊNCIA da releitura estrita é o único desfecho aceito — criação
    // concorrente benigna é CONFIRMADA por leitura, nunca presumida.
    const transport = {
      webUrl: base.webUrl,
      state: base.state,
      async request(path, options = {}) {
        const method = String(options.method ?? 'GET').toUpperCase();
        if (method === 'POST' && path.endsWith('/fields') && options.body?.InternalName === MODULE_LAYOUT_COLUMN.internalName) {
          base.state.fields.push({ ...COMPATIBLE_LAYOUT_FIELD });
        }
        return base.request(path, options);
      }
    };
    const manager = columnProvisioner(transport);
    const applied = await manager.apply({ confirm: true });
    assert.equal(applied.status, 'failed', 'POST colide com a criação concorrente');
    assert.equal(applied.results.filter((result) => result.status === 'failed').length, 1);
    const after = await probeModuleLayoutColumn({ transport, webUrl: WEB_URL });
    assert.equal(after.reason, 'compatible', 'releitura estrita aceita a criação concorrente compatível');
    assert.equal(new Set(transport.state.fields.map((field) => field.InternalName)).size, transport.state.fields.length, 'nenhuma duplicação');
    console.log('ok - r01 schema: corrida de criação concorrente resolvida pela releitura estrita, sem duplicação');
  }

  /* ---- 6b. CORRIDA maligna: criação concorrente INCOMPATÍVEL → recusa sem alterar ---- */
  {
    const base = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS] });
    const transport = {
      webUrl: base.webUrl,
      state: base.state,
      async request(path, options = {}) {
        const method = String(options.method ?? 'GET').toUpperCase();
        if (method === 'POST' && path.endsWith('/fields') && options.body?.InternalName === MODULE_LAYOUT_COLUMN.internalName) {
          base.state.fields.push({ InternalName: 'ModuleLayout', TypeAsString: 'Number', Required: false, Indexed: false, EnforceUniqueValues: false, DefaultValue: null });
        }
        return base.request(path, options);
      }
    };
    const manager = columnProvisioner(transport);
    const applied = await manager.apply({ confirm: true });
    assert.equal(applied.status, 'failed');
    const after = await probeModuleLayoutColumn({ transport, webUrl: WEB_URL });
    assert.equal(after.reason, 'incompatible');
    assert.deepEqual(after.issues, ['type']);
    assert.equal(columnOf(transport).TypeAsString, 'Number', 'coluna concorrente incompatível permanece intocada');
    assert.equal(new Set(transport.state.fields.map((field) => field.InternalName)).size, transport.state.fields.length, 'nenhuma duplicação');
    console.log('ok - r01 schema: corrida com criação concorrente incompatível recusada sem alteração');
  }

  /* ---- 7. PERMISSÕES: POST recusado (403) → releitura ausente → recusa segura, sem repetição automática ---- */
  {
    const base = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS] });
    // Transporte com a permissão de GERENCIAR LISTAS negada: qualquer POST em
    // /fields devolve 403 com a mensagem real do tenant (leitura segue).
    const transport = {
      webUrl: base.webUrl,
      state: base.state,
      async request(path, options = {}) {
        if (String(options.method ?? 'GET').toUpperCase() === 'POST' && path.endsWith('/fields')) {
          const error = new Error(`Acesso negado. Você não tem permissões para gerenciar a lista '${TITLE}'.`);
          error.status = 403;
          base.state.requests.push({ path, method: 'POST', body: options.body, etag: options.etag });
          throw error;
        }
        return base.request(path, options);
      }
    };
    const manager = columnProvisioner(transport);
    const applied = await manager.apply({ confirm: true });
    assert.equal(applied.status, 'failed');
    const failed = applied.results.find((result) => result.status === 'failed');
    assert.equal(failed.error.status, 403, 'status de permissão preservado na causa');
    const after = await probeModuleLayoutColumn({ transport, webUrl: WEB_URL });
    assert.equal(after.reason, 'field-missing');
    assert.equal(fieldPosts(base).length, 1, 'nenhuma repetição automática');
    console.log('ok - r01 schema: permissão negada (403) exposta na causa, releitura ausente e recusa sem repetição automática');
  }

  /* ---- 8. PATCH ANTES de criar a coluna: FAIL-CLOSED do repositório ---- */
  {
    const transport = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS] });
    // SEM a prova (default de qualquer composição legada): o campo é
    // DESCARTADO do POST/MERGE — as demais edições salvam normalmente em
    // site 0.21.0 sem a coluna; nada de HTTP 400 "property does not exist".
    const closedRepository = repositoriesFor(transport).moduleInstances;
    const created = await closedRepository.create({ title: 'Sem prova', extensionKey: 'articles-latest', position: 'sidebar', moduleLayout: 'compacto' });
    assert.equal('moduleLayout' in created, false, 'a escolha não persiste sem a coluna/prova');
    assert.equal(Object.hasOwn(transport.state.items.get(created.id), 'ModuleLayout'), false, 'nenhum POST transportou a coluna');
    const wireCreate = transport.state.requests.find((request) => request.method === 'POST' && request.path.endsWith(`/items`) && JSON.stringify(request.body).includes('"Title":"Sem prova"'));
    assert.equal(JSON.stringify(wireCreate.body).includes('ModuleLayout'), false, 'corpo enviado ao SharePoint sem ModuleLayout');
    // PATCH posterior continua salvando as DEMAIS edições (fail-closed não trava nada).
    const relido = await closedRepository.findById(created.id);
    await closedRepository.update(created.id, { title: 'Sem prova 2', moduleLayout: 'grade' }, { etag: relido.etag });
    const updated = await closedRepository.findById(created.id);
    assert.equal(updated.title, 'Sem prova 2', 'as demais edições salvam normalmente');
    assert.equal('moduleLayout' in updated, false, 'a escolha segue indisponível (não persistiu)');

    // COM a prova mas a coluna AUSENTE (estado inconsistente — a prova deve
    // refletir leitura real): a escrita falha ALTO com o 400 do SharePoint; NENHUM
    // item parcial é criado (fail-safe real da API, sem contorno).
    const proven = repositoriesFor(transport, { moduleLayoutColumn: true }).moduleInstances;
    await assert.rejects(
      () => proven.create({ title: 'Inconsistente', extensionKey: 'articles-latest', position: 'sidebar', moduleLayout: 'compacto' }),
      (error) => error.status === 400 && /ModuleLayout.*does not exist/.test(error.message)
    );
    assert.equal(transport.state.items.size, 1, 'nenhum item parcial pela tentativa rejeitada');
    console.log('ok - r01 schema: PATCH antes de criar — sem prova o campo é descartado e as demais edições salvam (site 0.21.0 sem coluna); com prova e coluna ausente o 400 real falha alto sem item parcial');
  }

  /* ---- 9. LEITURA tolerante: valor/lixo/ausência; órfão preservado; roundtrip da escolha ---- */
  {
    const transport = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS] });
    const manager = columnProvisioner(transport);
    await manager.apply({ confirm: true });
    // Linha PRÉ-EXISTENTE com valor órfão na coluna: leitura preserva sem validar catálogo.
    transport.state.items.set(9, { Id: 9, Title: 'Órfã', ExtensionKey: 'articles-latest', Position: 'sidebar', Enabled: true, ModuleLayout: 'removido-do-catalogo', '@odata.etag': '"1"' });
    const closed = repositoriesFor(transport).moduleInstances;
    const orphan = await closed.findById(9);
    assert.equal(orphan.moduleLayout, 'removido-do-catalogo', 'leitura tolerante preserva o valor da coluna');
    // PATCH SEM a prova e SEM moduleLayout: órfão INTACTO (drop seletivo).
    await closed.update(9, { title: 'Órfã 2' }, { etag: orphan.etag });
    assert.equal(transport.state.items.get(9).ModuleLayout, 'removido-do-catalogo', 'update sem a escolha nunca apaga a coluna');
    // COM a prova: gravar '' limpa; gravar valor novo permanece.
    const proven = repositoriesFor(transport, { moduleLayoutColumn: true }).moduleInstances;
    const relido = await proven.findById(9);
    await proven.update(9, { moduleLayout: '' }, { etag: relido.etag });
    assert.equal(transport.state.items.get(9).ModuleLayout, '', 'gravação de "" limpa a coluna (volta ao padrão)');
    console.log('ok - r01 schema: leitura tolerante com órfão preservado; update sem a escolha nunca apaga a coluna; "" com a prova limpa');
  }

  /* ---- 10. ROLLBACK/0.21.0: mapper LEGADO (sem moduleLayout) edita registros com a coluna sem apagá-la ---- */
  {
    const transport = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS, { ...COMPATIBLE_LAYOUT_FIELD }] });
    transport.state.items.set(1, { Id: 1, Title: 'Editada na 0.21.0', ExtensionKey: 'articles-latest', Position: 'sidebar', Enabled: true, ModuleLayout: 'compacto', '@odata.etag': '"1"' });
    // Mapper EXATAMENTE como a 0.21.0 publicava (mapping sem moduleLayout):
    // a release antiga não conhece a coluna; editar o registro não envia e não
    // apaga o valor (o MERGE parcial só altera o que trafega).
    const legacyMapping = { ...MINIJOOMLA_FIELD_MAPPINGS.moduleInstances };
    delete legacyMapping.moduleLayout;
    const client = createSharePointListClient({ transport, listPath: `lists/getbytitle('${TITLE}')` });
    const legacyMapper = createMapper({ mapping: legacyMapping });
    const legacyRepository = createRepository({ source: 'moduleInstances', schema: { ...MiniJoomlaModuleInstances, fields: MiniJoomlaModuleInstances.fields.filter((field) => field.internalName !== 'ModuleLayout') }, mapper: legacyMapper, client });
    const row = await legacyRepository.findById(1);
    assert.equal('moduleLayout' in row, false, 'a 0.21.0 não expõe a coluna');
    await legacyRepository.update(1, { title: 'Título novo' }, { etag: row.etag });
    assert.equal(transport.state.items.get(1).Title, 'Título novo', 'edição legada salva');
    assert.equal(transport.state.items.get(1).ModuleLayout, 'compacto', 'o valor da coluna permanece após a edição legada (rollback 0.21.0 sem perda)');
    console.log('ok - r01 schema: rollback/0.21.0 — mapper legado edita o registro sem expor, enviar ou apagar o valor da coluna');
  }

  /* ---- 11. Opção do repositório: PROVA explícita validada; fail-closed é o default ---- */
  {
    const transport = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS] });
    for (const bad of ['true', 1, null, {}, () => true]) {
      assert.throws(() => repositoriesFor(transport, { moduleLayoutColumn: bad }), TypeError, `moduleLayoutColumn inválido recusado: ${JSON.stringify(bad)}`);
    }
    // Omissão e false são a MESMA barreira (a prova é exatamente true).
    for (const omission of [{}, { moduleLayoutColumn: false }, { moduleLayoutColumn: undefined }]) {
      const repository = repositoriesFor(transport, omission).moduleInstances;
      const created = await repository.create({ title: 'Barreira', extensionKey: 'articles-latest', position: 'sidebar', moduleLayout: 'x' });
      assert.equal('moduleLayout' in created, false, `${JSON.stringify(omission)}: sem a prova exata true, o campo não persiste`);
    }
    console.log('ok - r01 schema: prova do repositório exige exatamente boolean true (default fail-closed)');
  }

  /* ---- 12. Composição completa do painel encaminha a prova até o repositório ---- */
  {
    const transport = createSchemaMemoryTransport({ webUrl: WEB_URL, title: TITLE, fields: [...V2_FIELDS, { ...COMPATIBLE_LAYOUT_FIELD }] });
    const listPath = `lists/getbytitle('${TITLE}')`;
    const app = createMiniJoomlaAdminApp({
      webUrl: WEB_URL,
      transportFactory: () => transport,
      lists: { articles: { listPath }, categories: { listPath }, moduleInstances: { listPath } },
      moduleLayoutColumn: true
    });
    const created = await app.repositories.moduleInstances.create({
      title: 'Composição com prova', extensionKey: 'articles-latest', position: 'sidebar', moduleLayout: 'compact'
    });
    assert.equal(created.moduleLayout, 'compact', 'a composição do painel propaga a prova para o repositório');
    assert.equal(transport.state.items.get(created.id).ModuleLayout, 'compact', 'a escolha usa a coluna dedicada no POST');
    console.log('ok - r01 schema: createMiniJoomlaAdminApp encaminha a prova explícita até a gravação do repositório');
  }

  /* ---- 13. TENANT REAL: GET individual de coluna ausente devolve 400 (não 404); o probe NUNCA o consulta e prova ausência pela COLEÇÃO por GUID ---- */
  {
    /*
     * Modelo fiel à evidência do tenant (verificação do coordenador, 11/12/2026):
     * `fields/getbyinternalnameortitle('ModuleLayout')` responde HTTP 400 com
     * corpo code -2147024809 / System.ArgumentException e mensagem
     * "Column 'ModuleLayout' does not exist. It may have been deleted by
     * another user." — com ou sem $select. A coleção `fields` da lista POR
     * GUID responde 200 e comprova a ausência. O probe corrigido endereça a
     * coleção por GUID (nunca o endpoint individual) e nenhum 400 é
     * classificado como ausência: este cenário repr o aborto real do
     * preparo de 0.22.0 e a correção.
     */
    const individualCalls = [];
    const guid = '11111111-2222-4333-8444-555555555555';
    const tenantTransport = {
      webUrl: WEB_URL,
      state: { requests: [] },
      async request(path, options = {}) {
        this.state.requests.push({ path, method: String(options.method ?? 'GET') });
        const method = String(options.method ?? 'GET').toUpperCase();
        if (method === 'GET' && path === `${WEB_URL}/_api/web/lists/getbytitle('${TITLE}')?$select=Id,Title`) {
          return { data: { Id: guid, Title: TITLE }, status: 200 };
        }
        if (path.includes(`lists(guid'${guid}')`) && path.includes('/fields/getbyinternalnameortitle')) {
          individualCalls.push(path);
          if (method === 'GET' && path.includes('ModuleLayout')) {
            const error = new Error("Column 'ModuleLayout' does not exist. It may have been deleted by another user.");
            error.code = '-2147024809, System.ArgumentException';
            error.status = 400;
            throw error;
          }
        }
        if (method === 'GET' && path === `${WEB_URL}/_api/web/lists(guid'${guid}')/fields?$select=${'InternalName,Title,TypeAsString,Required,Indexed,EnforceUniqueValues,Choices,DefaultValue'}`) {
          return { data: { value: [...V2_FIELDS.map((field) => ({ ...field }))] }, status: 200 };
        }
        throw new Error(`Unexpected tenant transport request: ${method} ${path}`);
      }
    };
    // Ausência real do tenant: o probe devolve field-missing SEM tocar o
    // endpoint individual (que devolveria 400) — a coleção por GUID (200)
    // é a única fonte de ausência.
    const absent = await probeModuleLayoutColumn({ transport: tenantTransport, webUrl: WEB_URL });
    assert.equal(absent.reason, 'field-missing', 'tenant real: ausência provada pela coleção por GUID (200), não pelo individual 400');
    assert.deepEqual(individualCalls, [], 'o probe corrige jamais consulta getbyinternalnameortitle para a coluna');
    assert.ok(tenantTransport.state.requests.every((request) => !request.path.includes('getbyinternalnameortitle')), 'nenhuma requisição ao endpoint individual');

    // Com a coluna presente e compatível, a MESMA coleção sustenta o readback estrito.
    const presentTransport = {
      ...tenantTransport,
      async request(path, options = {}) {
        if (String(options.method ?? 'GET').toUpperCase() === 'GET' && path === `${WEB_URL}/_api/web/lists/getbytitle('${TITLE}')?$select=Id,Title`) {
          return { data: { Id: guid, Title: TITLE }, status: 200 };
        }
        if (path === `${WEB_URL}/_api/web/lists(guid'${guid}')/fields?$select=${'InternalName,Title,TypeAsString,Required,Indexed,EnforceUniqueValues,Choices,DefaultValue'}`) {
          return { data: { value: [...V2_FIELDS.map((field) => ({ ...field })), { ...COMPATIBLE_LAYOUT_FIELD }] }, status: 200 };
        }
        throw new Error(`Unexpected tenant transport request: ${path}`);
      }
    };
    const present = await probeModuleLayoutColumn({ transport: presentTransport, webUrl: WEB_URL });
    assert.equal(present.reason, 'compatible', 'tenant real com coluna: readback estrito pela coleção por GUID');
    assert.equal(present.evidence.typeAsString, 'Text');
    assert.equal(present.evidence.required, false);

    // Endereço CONFIRMADO por GUID, mas coleção paginada (coluna ausente em
    // página futura): ausência só é afirmada após TODAS as páginas.
    const firstPageUrl = `${WEB_URL}/_api/web/lists(guid'${guid}')/fields?$select=${'InternalName,Title,TypeAsString,Required,Indexed,EnforceUniqueValues,Choices,DefaultValue'}`;
    const secondPageUrl = `${WEB_URL}/_api/web/lists(guid'${guid}')/fields?$select=${'InternalName,Title,TypeAsString,Required,Indexed,EnforceUniqueValues,Choices,DefaultValue'}&$skiptoken=Paged=TRUE`;
    const pagedTransport = {
      webUrl: WEB_URL,
      state: { requests: [] },
      async request(path) {
        this.state.requests.push({ path });
        if (path === `${WEB_URL}/_api/web/lists/getbytitle('${TITLE}')?$select=Id,Title`) return { data: { Id: guid, Title: TITLE }, status: 200 };
        if (path === firstPageUrl) return { data: { value: [...V2_FIELDS.map((field) => ({ ...field }))], 'odata.nextLink': secondPageUrl }, status: 200 };
        if (path === secondPageUrl) return { data: { value: [] }, status: 200 };
        throw new Error(`Unexpected paged transport request: ${path}`);
      }
    };
    const paged = await probeModuleLayoutColumn({ transport: pagedTransport, webUrl: WEB_URL });
    assert.equal(paged.reason, 'field-missing', 'ausência afirmada somente após percorrer TODAS as páginas da coleção');
    assert.ok(pagedTransport.state.requests.some((request) => request.path === secondPageUrl), 'a segunda página foi lida');

    for (const marker of [{ complete: false }, { truncated: true }]) {
      const incompleteVerbose = {
        webUrl: WEB_URL,
        async request(path) {
          if (path.includes('getbytitle')) return { data: { Id: guid, Title: TITLE }, status: 200 };
          if (path === firstPageUrl) return { data: { d: { results: [], __next: secondPageUrl } }, status: 200 };
          if (path === secondPageUrl) return { data: { d: { results: [], ...marker } }, status: 200 };
          throw new Error(`Unexpected paged transport request: ${path}`);
        }
      };
      await assert.rejects(() => probeModuleLayoutColumn({ transport: incompleteVerbose, webUrl: WEB_URL }), /não pôde ser verificada|incomplete-collection/, 'página OData incompleta nunca comprova ausência');
    }

    // Erros de transporte (403 na coleção, 500 na lista) continuam PROPAGANDO:
    // nunca são classificados como ausência (fail-closed real).
    const forbidden = {
      webUrl: WEB_URL,
      async request(path) {
        if (path.includes('getbytitle')) return { data: { Id: guid, Title: TITLE }, status: 200 };
        const error = new Error('Acesso negado à coleção de campos.');
        error.status = 403;
        throw error;
      }
    };
    await assert.rejects(() => probeModuleLayoutColumn({ transport: forbidden, webUrl: WEB_URL }), (error) => error.status === 403, '403 na coleção propaga, não vira ausência nem compatível');
    const brokenList = {
      webUrl: WEB_URL,
      async request() { throw Object.assign(new Error('Falha transitória.'), { status: 503 }); }
    };
    await assert.rejects(() => probeModuleLayoutColumn({ transport: brokenList, webUrl: WEB_URL }), (error) => error.status === 503, '503 na lista propaga (fail-closed)');
    // Uma resposta 200 com coleção malformada (value não-array) é erro, não ausência.
    const malformed = {
      webUrl: WEB_URL,
      async request(path) {
        if (path.includes('getbytitle')) return { data: { Id: guid, Title: TITLE }, status: 200 };
        return { data: { value: null }, status: 200 };
      }
    };
    await assert.rejects(() => probeModuleLayoutColumn({ transport: malformed, webUrl: WEB_URL }), /não pôde ser verificada|incomplete-collection/, 'coleção malformada é erro estrito, nunca ausência presumida');
    console.log('ok - r01 schema tenant real: GET individual 400 jamais consultado/classificado; ausência provada pela coleção por GUID com TODAS as páginas; 403/503/malformado propagam sem virar ausência');
  }

  console.log('r01 schema module layout: 13 cenários locais aprovados; nenhuma rede, nenhuma produção, nenhum dado apagado');
}

if (import.meta.url === `file:///${process.argv[1]?.replaceAll('\\', '/')}`) runR01SchemaModuleLayoutTests().catch((error) => { console.error(error); process.exitCode = 1; });
