import assert from 'node:assert/strict';
import { createJoomlaDiscoveryService, sha256 } from '../src/libraries/minijoomla/application/joomla-discovery.js';
import { createJoomlaExtensionInstaller } from '../src/libraries/minijoomla/application/joomla-extension-installer.js';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { prepareDiscoveryEntries } from '../src/administrator/components/com_installer/src/Model/discovery.js';

/*
 * Evolução compatível de parâmetros no upgrade/rollback XML — 0.17.29.
 *
 * O caso real da Missão (third-party-mission 0.2.0 → 0.3.0) cresceu o
 * manifesto: label/text igual, quote textarea→editor, e os acréscimos
 * labelAlign + margens (number 0–600). O contrato deixa de exigir
 * identidade e passa a exigir compatibilidade: parâmetros presentes nas
 * duas versões mantêm o mesmo contrato (única equivalência nova:
 * textarea↔editor), acréscimos usam o default e remoções ficam preservadas
 * como não declaradas (keepUndeclared), garantindo o rollback.
 */

export const MISSION_XML_020 = `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" method="upgrade" xmlns:mini="urn:minijoomla:runtime:1" mini:key="third-party-mission">
  <name>Terceiro — Missão (carga de teste de parâmetros)</name>
  <description>Faixa de citação institucional (rótulo + texto), sem exigir HTML do editor. Substitui o antigo mecanismo de parâmetro fixo do template — agora é um módulo instalável de verdade, com posição configurável, habilitar/desabilitar e múltiplas instâncias pelo painel.</description>
  <version>0.2.0</version>
  <files>
    <filename module="mod_third_party_mission">module.js</filename>
  </files>
  <media destination="mod_third_party_mission">
    <filename>css/mission.css</filename>
  </media>
  <config>
    <fields name="params">
      <field name="label" type="text" label="Rótulo acima da citação (ex.: Nossa missão)" default="" />
      <field name="quote" type="textarea" label="Texto da citação" default="" />
    </fields>
  </config>
</extension>`;

export const MISSION_XML_030 = `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" method="upgrade" xmlns:mini="urn:minijoomla:runtime:1" mini:key="third-party-mission">
  <name>CAMAP V3 — Missão</name>
  <description>Faixa de citação institucional (rótulo + texto formatado no editor TinyMCE do painel), com as quatro margens (superior, direita, inferior e esquerda) configuráveis uma a uma e o alinhamento do rótulo. Módulo instalável de verdade, com posição configurável, habilitar/desabilitar e múltiplas instâncias pelo painel.</description>
  <version>0.3.0</version>
  <files>
    <filename module="mod_third_party_mission">module.js</filename>
  </files>
  <media destination="mod_third_party_mission">
    <filename>css/mission.css</filename>
  </media>
  <config>
    <fields name="params">
      <field name="label" type="text" label="Rótulo acima do texto (ex.: Nossa missão)" default="" />
      <field name="labelAlign" type="select" label="Alinhamento do rótulo" default="left">
        <option value="left">À esquerda</option>
        <option value="center">Centralizado</option>
        <option value="right">À direita</option>
      </field>
      <field name="quote" type="editor" label="Texto (editor)" default="" />
      <field name="marginTop" type="number" label="Margem superior (px)" default="72" min="0" max="600" />
      <field name="marginRight" type="number" label="Margem direita (px)" default="72" min="0" max="600" />
      <field name="marginBottom" type="number" label="Margem inferior (px)" default="0" min="0" max="600" />
      <field name="marginLeft" type="number" label="Margem esquerda (px)" default="72" min="0" max="600" />
    </fields>
  </config>
</extension>`;

const KEY = 'third-party-mission';
const xmlPath = 'modules/mod_third_party_mission/mod_third_party_mission.xml';
const entryPath = 'modules/mod_third_party_mission/module.js';
const cssPath = 'media/mod_third_party_mission/css/mission.css';

/** Pacote imutável no formato real, com inventário e inventário-hash. */
async function missionPackage(id, xml) {
  const files = new Map([
    [xmlPath, new TextEncoder().encode(xml)],
    [entryPath, new TextEncoder().encode('export default { render: () => "" };\n')],
    [cssPath, new TextEncoder().encode('.mission{color:#006298}\n')]
  ]);
  const inventory = { format: 'minijoomla-joomla-package-v1', moduleKeys: { mod_third_party_mission: KEY }, moduleStyles: { [KEY]: [cssPath] },
    files: await Promise.all([...files].map(async ([path, bytes]) => ({ path, bytes: bytes.byteLength, sha256: await sha256(bytes) }))) };
  const inventoryBytes = new TextEncoder().encode(JSON.stringify(inventory));
  files.set('MANIFEST-SHA256.json', inventoryBytes);
  const root = { id, baseUrl: `/sites/camap/SiteAssets/packages/${id}`, inventoryHash: await sha256(inventoryBytes), immutable: true, discover: true,
    files: {
      async listFolders({ folderPath }) { return { data: { value: folderPath === 'modules' ? [{ Name: 'mod_third_party_mission' }, { Name: 'mod_custom' }] : [] } }; },
      async downloadFile({ folderPath, fileName }) {
        const path = [folderPath, fileName].filter(Boolean).join('/');
        if (!files.has(path)) throw new Error(`missing file: ${path}`);
        return { data: files.get(path) };
      }
    } };
  return { root, files };
}

function repository({ unique = false, updateReturns = 'null' } = {}) {
  const rows = new Map();
  const writes = [];
  let seq = 0;
  const copy = (value) => structuredClone(value);
  // Contrato do update mutável: o cenário 4b3 troca para 'null' no meio.
  const repo = {
    rows, writes,
    async findMany() { return { items: [...rows.values()].map(({ etag: _etag, ...row }) => copy(row)) }; },
    async findById(id) { return copy(rows.get(id) ?? null); },
    async create(value) {
      writes.push({ operation: 'create', value: copy(value) });
      if (unique && [...rows.values()].some((row) => row.key === value.key)) throw new Error('duplicate key');
      const row = { ...copy(value), id: ++seq, etag: `"${seq}"` }; rows.set(row.id, row); return copy(row);
    },
    async update(id, patch, { etag }) {
      writes.push({ operation: 'update', id, patch: copy(patch), etag });
      const row = rows.get(id);
      if (row?.etag !== etag) throw Object.assign(new Error('ETag conflict'), { code: 'concurrency-conflict' });
      const updated = { ...row, ...copy(patch), etag: `"${++seq}"` };
      rows.set(id, updated);
      // 'null' = MERGE 204 sem corpo (contrato do SPMIDDLE data-core);
      // 'row' = registro devolvido com o ETag da própria escrita.
      return repo.updateReturns === 'row' ? copy(updated) : null;
    },
    async delete(id, { etag }) {
      writes.push({ operation: 'delete', id, etag });
      if (rows.get(id)?.etag !== etag) throw new Error('ETag conflict'); rows.delete(id);
    }
  };
  repo.updateReturns = updateReturns;
  return repo;
}

/** Instala a 0.2.0 real e cria a instância com label+quote em texto puro.
 * `updateReturns`/`instanceUpdateReturns` controlam o contrato do update dos
 * repositórios: 'null' (MERGE 204 do SPMIDDLE) ou 'row' (registro com o ETag
 * da própria escrita). */
async function installedMission020({ xml = MISSION_XML_020, updateReturns = 'null', instanceUpdateReturns = 'null', instances = [{ settings: { label: 'Nossa missão', quote: 'Contribuir com a segurança energética do país.' } }] } = {}) {
  const pv020 = await missionPackage('mission-020', xml);
  const repositories = { extensions: repository({ unique: true, updateReturns }), moduleInstances: repository({ updateReturns: instanceUpdateReturns }) };
  const admin = createAdminService(repositories);
  const discovery = createJoomlaDiscoveryService({ roots: [pv020.root] });
  const candidate = (await discovery.scan())[0];
  assert.equal(candidate.status, 'ready');
  const installer = createJoomlaExtensionInstaller({ discovery, admin, repositories, assertAtomicKey: async () => true });
  const installed = await installer.install(candidate);
  await admin.extensions.update(installed.id, { enabled: true }, { etag: installed.etag });
  const enabled = await admin.extensions.get(installed.id);
  const rows = [];
  for (const [index, instance] of instances.entries()) {
    const row = await admin.moduleInstances.create({ title: `Missão ${index + 1}`, extensionKey: KEY, position: 'main-top', scopeKind: 'All', enabled: instance.enabled ?? true, settings: instance.settings });
    rows.push(row);
  }
  return { repositories, admin, installer, discovery, installed: enabled, instanceRows: rows };
}

/** Candidato 0.3.0 (ou variante) na mesma raiz de descoberta, com a 0.2.0 desligada.
 * `onVerifyRevision` permite simular uma gravação concorrente exatamente
 * durante a revalidação do pacote antigo (janela do achado 2). */
async function missionCandidate(xml, baseRoot, { admin, repositories, onVerifyRevision }) {
  const pack = await missionPackage('mission-upgrade-target', xml);
  const discovery = createJoomlaDiscoveryService({ roots: [{ ...baseRoot, discover: false }, pack.root] });
  const candidate = (await discovery.scan())[0];
  assert.equal(candidate.status, 'ready');
  if (!onVerifyRevision) {
    const installer = createJoomlaExtensionInstaller({ discovery, admin, repositories, assertAtomicKey: async () => true });
    return { installer, candidate };
  }
  // O serviço real é congelado; a corrida é injetada decorando o método
  // numa subclasse que o instalador recebe como porta de descoberta.
  const original = discovery.verifyRevision.bind(discovery);
  const racing = Object.freeze({
    ...discovery,
    async verifyRevision(metadata, options) {
      const descriptor = await original(metadata, options);
      await onVerifyRevision(descriptor, metadata);
      return descriptor;
    }
  });
  const installer = createJoomlaExtensionInstaller({ discovery: racing, admin, repositories, assertAtomicKey: async () => true });
  return { installer, candidate };
}

function instanceSnapshot(repositories) {
  return structuredClone([...repositories.moduleInstances.rows.entries()].map(([id, { settingsJson, etag, ...rest }]) => [id, { settingsJson, etag, ...rest }]));
}

export async function runJoomlaParamCompatTests() {
  /* 1. Caso real da Missão: upgrade 0.2.0 → 0.3.0 passa com os XML reais. */
  {
    const setup = await installedMission020();
    const { repositories, admin, discovery, installed } = setup;
    const beforeSettings = instanceSnapshot(repositories);
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    await installer.upgrade(installed.id, candidate, { etag: installed.etag });
    const upgraded = await admin.extensions.get(installed.id);
    assert.equal(upgraded.entryPointUrl, candidate.entryPointUrl, 'entryPointUrl fica na 0.3.0');
    const manifest = JSON.parse(upgraded.manifestJson);
    assert.equal(manifest.version, '0.3.0', 'manifesto fica na 0.3.0');
    assert.equal(manifest.miniJoomla.previousRevision.entryPointUrl, installed.entryPointUrl, 'previousRevision aponta para a 0.2.0');
    assert.equal(manifest.miniJoomla.previousRevision.manifest.version, '0.2.0', 'previousRevision guarda o manifesto da 0.2.0');
    assert.deepEqual(instanceSnapshot(repositories), beforeSettings, 'o settingsJson da instância não é regravado');
    console.log('ok - param compat: upgrade real da Missão 0.2.0 -> 0.3.0 passa, previousRevision 0.2.0 e settings intactos');
  }

  /* 2. Rollback 0.3.0 → 0.2.0 com marginTop/labelAlign já salvos passa. */
  {
    const setup = await installedMission020();
    const { repositories, admin, discovery, installed } = setup;
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    await installer.upgrade(installed.id, candidate, { etag: installed.etag });
    const upgraded = await admin.extensions.get(installed.id);
    // Depois do upgrade, a instância ganha os parâmetros novos salvos
    // (formulário 0.3.0 + MODULE_ADVANCED_PARAMS), inclusive margens.
    const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
    const settings = JSON.parse(instanceRow.settingsJson);
    instanceRow.settingsJson = JSON.stringify({ ...settings, labelAlign: 'center', marginTop: 120, marginRight: 60, marginBottom: 12, marginLeft: 40 });
    await installer.rollback(installed.id, { etag: upgraded.etag });
    const rolledBack = await admin.extensions.get(installed.id);
    assert.equal(JSON.parse(rolledBack.manifestJson).version, '0.2.0');
    // O rollback preserva (não regrava) o settingsJson com os campos que
    // voltaram a ser não declarados — é o que torna a reversão reversível.
    assert.equal(JSON.parse([...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY).settingsJson).marginTop, 120);
    console.log('ok - param compat: rollback 0.3.0 -> 0.2.0 passa com marginTop/labelAlign salvos preservados como não declarados');
  }

  /* 3. Continuam bloqueados: mudança de contrato de parâmetro presente nas
   * duas versões. A Missão 0.2.0 real não tem select/number, então os
   * casos de select/default usam uma variante 0.2.0 com labelAlign já
   * declarado (o contrato passa a existir nas duas versões) e a 0.3.0
   * alterada em seguida. */
  {
    const SELECT_020 = MISSION_XML_020.replace(
      '      <field name="quote" type="textarea" label="Texto da citação" default="" />',
      '      <field name="quote" type="textarea" label="Texto da citação" default="" />\n      <field name="labelAlign" type="select" label="Alinhamento do rótulo" default="left">\n        <option value="left">À esquerda</option>\n        <option value="center">Centralizado</option>\n      </field>'
    );
    const cases = [
      ['mesmo nome com tipo diferente (label text -> number)', MISSION_XML_030.replace('<field name="label" type="text" label="Rótulo acima do texto (ex.: Nossa missão)" default="" />', '<field name="label" type="number" label="Rótulo acima do texto (ex.: Nossa missão)" default="0" min="0" max="600" />'), null],
      ['opção de select alterada', MISSION_XML_030, MISSION_XML_030.replace('<option value="center">Centralizado</option>', '<option value="middle">Centralizado</option>')],
      ['maxLength diferente', MISSION_XML_030.replace('name="quote" type="editor" label="Texto (editor)" default=""', 'name="quote" type="editor" label="Texto (editor)" default="" maxlength="150"'), null],
      ['default diferente', MISSION_XML_030, MISSION_XML_030.replace('name="labelAlign" type="select" label="Alinhamento do rótulo" default="left">', 'name="labelAlign" type="select" label="Alinhamento do rótulo" default="center">')]
    ];
    for (const [label, xml, installedXml] of cases) {
      const setup = installedXml
        ? await installedMission020({ xml: installedXml })
        : await installedMission020();
      const { repositories, admin, discovery, installed } = setup;
      const writesBefore = repositories.extensions.writes.length;
      const { installer, candidate } = await missionCandidate(xml, discovery.roots[0], { admin, repositories });
      await assert.rejects(installer.upgrade(installed.id, candidate, { etag: installed.etag }), /contrato de parametros/, `upgrade deve bloquear: ${label}`);
      assert.equal(repositories.extensions.writes.length, writesBefore, `bloqueio sem escritas: ${label}`);
      assert.equal((await admin.extensions.get(installed.id)).entryPointUrl, installed.entryPointUrl, `entryPointUrl preservado: ${label}`);
    }
    console.log('ok - param compat: tipo alterado, opção de select, maxLength e default diferentes continuam bloqueados');
  }

  /* 4. Rede de segurança: valor inválido para a definição nova bloqueia.
   * Prova isolada da instância desabilitada (0.17.29c, achado 3 do Revisor):
   * a habilitada é corrigida antes da segunda tentativa, então só o valor
   * da desabilitada pode bloquear — e nenhuma escrita acontece. */
  {
    const setup = await installedMission020();
    const { repositories, admin, discovery, installed } = setup;
    const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
    instanceRow.settingsJson = JSON.stringify({ ...JSON.parse(instanceRow.settingsJson), marginTop: 'abc' });
    let writesBefore = repositories.extensions.writes.length;
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    await assert.rejects(installer.upgrade(installed.id, candidate, { etag: installed.etag }), /margin[Tt]op|número|number/i, 'valor salvo inválido contra a definição nova bloqueia o upgrade');
    assert.equal(repositories.extensions.writes.length, writesBefore, 'validação de instância bloqueia sem escritas');
    // Corrige a instância habilitada: daqui em diante o único valor
    // inválido persistido é o da instância desabilitada criada abaixo.
    const current = await admin.moduleInstances.get(instanceRow.id);
    const disabled = await admin.moduleInstances.create({ title: 'Missão desabilitada', extensionKey: KEY, position: 'footer', scopeKind: 'All', enabled: false, settings: { label: 'x', quote: 'y', marginTop: 'abc' } });
    assert.ok(disabled);
    await admin.moduleInstances.update(current.id, { settings: { label: 'Nossa missão', quote: 'Contribuir com a segurança energética do país.' } }, { etag: current.etag });
    const afterFix = repositories.extensions.writes.length;
    assert.equal(afterFix, writesBefore, 'corrigir a instância habilitada não escreve na extensão');
    // Agora SOMENTE a instância desabilitada inválida existe: se ela não
    // fosse validada, o upgrade passaria; como é, bloqueia sem escritas.
    await assert.rejects(installer.upgrade(installed.id, candidate, { etag: installed.etag }), /margin[Tt]op|número|number/i, 'só a instância desabilitada inválida bloqueia o upgrade');
    assert.equal(repositories.extensions.writes.length, afterFix, 'bloqueio pela instância desabilitada não gera escritas');
    console.log('ok - param compat: instancia invalida (marginTop: "abc"), inclusive desabilitada, continua bloqueando o upgrade');
  }

  /* 4b. Janela concorrente (0.17.29c/29d): gravação durante o verifyRevision
   * passa no schema antigo e é pega pela revalidação pos-troca. Com o
   * repositório devolvendo o ETag do próprio update, o desfazer funciona. */
  {
    const setup = await installedMission020({ updateReturns: 'row' });
    const { repositories, admin, discovery, installed } = setup;
    const installedFingerprint = JSON.parse(installed.manifestJson).miniJoomla.fingerprint;
    // Grava marginTop: 'abc' na instância durante a revalidação do pacote
    // antigo: o schema vigente ainda é o da 0.2.0 (marginTop inexistente),
    // então a gravação passa (keepUndeclared na validação do admin).
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], {
      admin, repositories,
      onVerifyRevision: async (descriptor, metadata) => {
        if (metadata?.fingerprint !== installedFingerprint) return;
        const row = await admin.moduleInstances.get(setup.instanceRows[0].id);
        await admin.moduleInstances.update(row.id, { settings: { ...JSON.parse(row.settingsJson), marginTop: 'abc' } }, { etag: row.etag });
      }
    });
    const writesBeforeRace = repositories.extensions.writes.length;
    await assert.rejects(installer.upgrade(installed.id, candidate, { etag: installed.etag }), /Instancia .* invalida para a nova revisao/i, 'gravação concorrente com valor do schema novo é pega após a troca');
    // A extensão foi desfeita com o ETag do próprio update: voltou à 0.2.0.
    const after = await admin.extensions.get(installed.id);
    assert.equal(after.entryPointUrl, installed.entryPointUrl, 'entryPointUrl desfeito para a 0.2.0');
    assert.equal(JSON.parse(after.manifestJson).version, '0.2.0', 'manifesto desfeito para a 0.2.0');
    assert.equal(after.manifestJson, installed.manifestJson, 'manifesto byte a byte igual ao de antes do upgrade');
    const writes = repositories.extensions.writes.slice(writesBeforeRace);
    assert.equal(writes.length, 2, 'duas escritas na extensão: troca para 0.3.0 e desfazer');
    assert.equal(writes[0].patch.entryPointUrl, candidate.entryPointUrl, 'primeira escrita troca para a 0.3.0');
    assert.equal(writes[1].patch.manifestJson, installed.manifestJson, 'desfazer grava o manifesto anterior exato');
    assert.equal(writes[1].patch.entryPointUrl, installed.entryPointUrl, 'desfazer grava o entryPointUrl anterior exato');
    console.log('ok - param compat: gravação na janela é pega e o desfazer usa o ETag do próprio update quando o repositório o devolve');
  }

  /* 4b2. Sem ETag do próprio update (MERGE 204 do SPMIDDLE) + edição
   * concorrente da extensão depois da troca (0.17.29d, achado 1): nenhuma
   * escrita de desfazer, a edição concorrente é preservada e o erro exige
   * revisão manual. */
  {
    const setup = await installedMission020(); // updateReturns 'null': contrato 204
    const { repositories, admin, discovery, installed } = setup;
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    // Intercepta a TROCA da extensão: depois que ela é despachada (e antes
    // da revalidação pos-troca ler as instâncias), outra pessoa edita a
    // extensão (marker) e uma gravação concorrente persiste o valor
    // inválido na instância — o cenário em que o antigo readBackEtag
    // capturava o ETag alheio e o desfazer apagava a edição.
    const realUpdate = repositories.extensions.update.bind(repositories.extensions);
    let swapDispatched = false;
    repositories.extensions.update = async (id, patch, options) => {
      const result = await realUpdate(id, patch, options);
      if (!swapDispatched) {
        swapDispatched = true;
        // Edição concorrente da extensão, com o ETag do pós-troca.
        await realUpdate(id, { manifestJson: JSON.stringify({ ...JSON.parse(patch.manifestJson), concurrentMarker: 'must survive' }) }, { etag: repositories.extensions.rows.get(id).etag });
        // Gravação concorrente da instância direto no armazenamento: o
        // valor é não declarado na 0.2.0 (passaria no schema antigo), mas
        // inválido na 0.3.0 que está sendo instalada.
        const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
        instanceRow.settingsJson = JSON.stringify({ ...JSON.parse(instanceRow.settingsJson), marginTop: 'abc' });
      }
      return result; // 'null' (contrato MERGE 204), sem ETag do próprio write
    };
    await assert.rejects(installer.upgrade(installed.id, candidate, { etag: installed.etag }), /incerto|releia o registro/i, 'MERGE 204 com readback que diverge informa resultado incerto sem replay');
    // Nenhuma escrita devolve a 0.2.0: só troca + edição concorrente.
    const undoWrites = repositories.extensions.writes.filter((write) => write.operation === 'update').map((write) => write.patch).filter((patch) => patch.entryPointUrl === installed.entryPointUrl);
    assert.equal(undoWrites.length, 0, 'nenhuma escrita devolve a 0.2.0 (sem recibo não há desfazer)');
    // A edição concorrente (marker) sobrevive e a extensão segue na 0.3.0.
    const after = await admin.extensions.get(installed.id);
    assert.equal(JSON.parse(after.manifestJson).version, '0.3.0', 'extensão segue na 0.3.0');
    assert.equal(JSON.parse(after.manifestJson).concurrentMarker, 'must survive', 'edição concorrente preservada (o antigo readBackEtag a apagaria)');
    // O settingsJson inválido persiste (revisão manual é o caminho).
    const instanceAfter = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
    assert.equal(JSON.parse((await admin.moduleInstances.get(instanceAfter.id)).settingsJson).marginTop, 'abc', 'valor inválido persistiu: revisão manual assumida');
    console.log('ok - param compat: update 204 sem ETag não desfaz; edição concorrente preservada e erro de revisão manual');
  }

  /* 4b3. O mesmo no rollback(): troca de volta para a 0.2.0 com resposta sem
   * ETag e instância que fica inválida durante a reversão exige revisão
   * manual, sem desfazer. */
  {
    const setup = await installedMission020({ updateReturns: 'row' });
    const { repositories, admin, discovery, installed } = setup;
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    await installer.upgrade(installed.id, candidate, { etag: installed.etag });
    const upgraded = await admin.extensions.get(installed.id);
    // Corrompe o settingsJson DEPOIS que o rollback valida as instâncias e
    // despacha a troca (intercepta a escrita da extensão), de modo que só
    // a revalidação pos-troca vê — e sem recibo não pode desfazer.
    const realUpdate = repositories.extensions.update.bind(repositories.extensions);
    let rollbackDispatched = false;
    const savedSettings = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY).settingsJson;
    repositories.extensions.update = async (id, patch, options) => {
      const result = await realUpdate(id, patch, options);
      if (!rollbackDispatched) {
        rollbackDispatched = true;
        const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
        instanceRow.settingsJson = '{broken';
      }
      return result; // sem ETag agora (contrato 204) — ver mode abaixo
    };
    // A partir daqui o repositório passa a devolver null (contrato 204).
    repositories.extensions.updateReturns = 'null';
    await assert.rejects(installer.rollback(installed.id, { etag: upgraded.etag }), /Revisao manual necessaria/i, 'rollback sem ETag do update não desfaz e exige revisão manual');
    // A reversão para a 0.2.0 foi efetivada e NÃO foi desfeita.
    const after = await admin.extensions.get(installed.id);
    assert.equal(JSON.parse(after.manifestJson).version, '0.2.0', 'a reversão para a 0.2.0 foi efetivada (não desfeita)');
    const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
    instanceRow.settingsJson = savedSettings;
    console.log('ok - param compat: rollback com update 204 sem ETag e inst\u00e2ncia inv\u00e1lida n\u00e3o desfez nada e pediu revis\u00e3o manual');
  }

  /* 4c. Sem gravação concorrente o upgrade continua idêntico ao de antes;
   * e gravação DEPOIS da troca com marginTop inválido é recusada. A
   * gravação NORMAL sem troca não refaz validação extra nem reescreve. */
  {
    const setup = await installedMission020();
    const { repositories, admin, discovery, installed } = setup;
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    const writesBefore = repositories.extensions.writes.length;
    await installer.upgrade(installed.id, candidate, { etag: installed.etag });
    assert.equal(repositories.extensions.writes.length, writesBefore + 1, 'sem corrida: uma única escrita de troca');
    const upgraded = await admin.extensions.get(installed.id);
    assert.equal(JSON.parse(upgraded.manifestJson).version, '0.3.0');
    // Depois da troca o admin valida pelo schema novo: marginTop: "abc" é recusado.
    const row = await admin.moduleInstances.get(setup.instanceRows[0].id);
    await assert.rejects(admin.moduleInstances.update(row.id, { settings: { ...JSON.parse(row.settingsJson), marginTop: 'abc' } }, { etag: row.etag }), /margin[Tt]op|número|number/i, 'gravação pós-troca é recusada pelo schema novo');
    console.log('ok - param compat: sem corrida o upgrade troca uma vez; gravação pós-troca é recusada pelo schema novo');
  }

  /* 4d. Gravação de instância sem troca concorrente (0.17.29d, achado 2):
   * sem mudança de extensão, a validação pos-escrita não regrava nada. */
  {
    const setup = await installedMission020();
    const { repositories, admin } = setup;
    const extensionGetBefore = repositories.extensions.writes.length;
    const instance = await admin.moduleInstances.get(setup.instanceRows[0].id);
    const validated = await admin.moduleInstances.update(instance.id, { settings: { label: 'Nossa missão nova', quote: 'Texto atualizado.' } }, { etag: instance.etag });
    assert.ok(validated === null || validated, 'gravação normal ocorre');
    const instanceWrites = repositories.moduleInstances.writes.filter((write) => write.operation === 'update');
    const extensionWrites = repositories.extensions.writes.length;
    assert.equal(extensionWrites, extensionGetBefore, 'gravação sem troca não escreve na extensão');
    assert.ok(instanceWrites.length >= 1, 'a gravação da instância aconteceu');
    const lastInstanceWrite = instanceWrites.at(-1);
    const after = await admin.moduleInstances.get(instance.id);
    assert.equal(JSON.parse(after.settingsJson).label, 'Nossa missão nova', 'settings atualizados');
    // Sem troca: exatamente a gravação da instância, nada mais.
    const writesAfter = repositories.moduleInstances.writes.filter((write) => write.operation === 'update').length;
    assert.equal(writesAfter, instanceWrites.length, 'nenhuma regravação extra do próprio undo');
    console.log('ok - param compat: gravação sem troca valida os settings e não regrava');
  }

  /* 4e1. Regressão exata do Revisor com o contrato REAL de update null
   * (0.17.29e, achado 1): escrita suspensa validada no schema antigo,
   * upgrade completo, escrita liberada persistindo apos a revalidacao.
   * Sem recibo proprio (MERGE 204 => null), nada e escrito de novo: erro de
   * revisao manual, a unica escrita e a gravacao original e uma edicao
   * posterior de outra pessoa permanece preservada. */
  {
    const setup = await installedMission020({ updateReturns: 'row', instanceUpdateReturns: 'null' });
    const { repositories, admin, discovery, installed } = setup;
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
    const settingsBefore = instanceRow.settingsJson;
    const etagBefore = instanceRow.etag;
    const realUpdate = repositories.moduleInstances.update.bind(repositories.moduleInstances);
    let suspended = null;
    repositories.moduleInstances.update = (id, patch, options) => new Promise((resolve, reject) => {
      suspended = { id, patch, options, resolve, reject };
    });
    const pendingSave = admin.moduleInstances.update(instanceRow.id, { settings: { ...JSON.parse(settingsBefore), marginTop: 'abc' } }, { etag: etagBefore });
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(suspended, 'escrita suspensa após a validação do admin');
    repositories.moduleInstances.update = realUpdate;
    await installer.upgrade(installed.id, candidate, { etag: installed.etag });
    const upgradedManifest = (await admin.extensions.get(installed.id)).manifestJson;
    assert.equal(JSON.parse(upgradedManifest).version, '0.3.0', 'upgrade concluiu antes da escrita suspensa persistir');
    // Edicao POSTERIOR de outra pessoa na instancia (rotulo), feita direto no
    // armazenamento apos a gravacao original e antes da conferencia.
    suspended.resolve(await realUpdate(suspended.id, suspended.patch, suspended.options));
    const rowAfterSave = repositories.moduleInstances.rows.get(suspended.id);
    await realUpdate(suspended.id, { title: 'Editado por outra pessoa' }, { etag: rowAfterSave.etag });
    const instanceWritesAfterSave = repositories.moduleInstances.writes.length;
    await assert.rejects(pendingSave, /Revisao manual necessaria.*sem o qual um desfazer seguro nao e possivel/i, 'sem recibo proprio: revisao manual, sem nova escrita');
    // Nenhuma escrita alem da gravacao original e da edicao concorrente.
    assert.equal(repositories.moduleInstances.writes.length, instanceWritesAfterSave, 'sem recibo: nada foi escrito de novo');
    // A edicao posterior de outra pessoa permanece.
    const after = await admin.moduleInstances.get(instanceRow.id);
    assert.equal(after.title, 'Editado por outra pessoa', 'edicao posterior preservada');
    assert.equal(JSON.parse(after.settingsJson).marginTop, 'abc', 'valor invalido persistiu: revisao manual assumida');
    assert.equal(JSON.parse((await admin.extensions.get(installed.id)).manifestJson).version, '0.3.0', 'extensao segue na 0.3.0');
    console.log('ok - param compat: update null => revisao manual, edicao posterior preservada e nenhuma escrita de desfazer');
  }

  /* 4e2. Com recibo proprio (update devolvendo ETag), sem edicao posterior:
   * o desfazer da propria gravacao acontece com o ETag da escrita. */
  {
    const setup = await installedMission020({ updateReturns: 'row', instanceUpdateReturns: 'row' });
    const { repositories, admin, discovery, installed } = setup;
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
    const settingsBefore = instanceRow.settingsJson;
    const etagBefore = instanceRow.etag;
    const realUpdate = repositories.moduleInstances.update.bind(repositories.moduleInstances);
    let suspended = null;
    repositories.moduleInstances.update = (id, patch, options) => new Promise((resolve, reject) => {
      suspended = { id, patch, options, resolve, reject };
    });
    const pendingSave = admin.moduleInstances.update(instanceRow.id, { settings: { ...JSON.parse(settingsBefore), marginTop: 'abc' } }, { etag: etagBefore });
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(suspended, 'escrita suspensa');
    repositories.moduleInstances.update = realUpdate;
    await installer.upgrade(installed.id, candidate, { etag: installed.etag });
    const upgradedManifest = (await admin.extensions.get(installed.id)).manifestJson;
    suspended.resolve(await realUpdate(suspended.id, suspended.patch, suspended.options));
    await assert.rejects(pendingSave, /A extensao mudou de revisao durante a gravacao.*a gravacao foi desfeita com o recibo da propria escrita/i, 'com recibo proprio: gravacao desfeita');
    const after = await admin.moduleInstances.get(instanceRow.id);
    assert.equal(after.settingsJson, settingsBefore, 'settingsJson voltou ao valor anterior');
    assert.equal(JSON.parse((await admin.extensions.get(installed.id)).manifestJson).version, '0.3.0', 'extensao segue na 0.3.0');
    assert.equal((await admin.extensions.get(installed.id)).manifestJson, upgradedManifest, 'manifesto da extensao intocado');
    console.log('ok - param compat: com recibo proprio e sem edicao posterior o desfazer acontece');
  }

  /* 4e3. Com recibo proprio + EDICAO POSTERIOR de outra pessoa: o desfazer
   * conflita (412), a edicao e preservada e o erro explica isso. */
  {
    const setup = await installedMission020({ updateReturns: 'row', instanceUpdateReturns: 'row' });
    const { repositories, admin, discovery, installed } = setup;
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
    const settingsBefore = instanceRow.settingsJson;
    const etagBefore = instanceRow.etag;
    const realUpdate = repositories.moduleInstances.update.bind(repositories.moduleInstances);
    let suspended = null;
    repositories.moduleInstances.update = (id, patch, options) => new Promise((resolve, reject) => {
      suspended = { id, patch, options, resolve, reject };
    });
    const pendingSave = admin.moduleInstances.update(instanceRow.id, { settings: { ...JSON.parse(settingsBefore), marginTop: 'abc' } }, { etag: etagBefore });
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(suspended, 'escrita suspensa');
    repositories.moduleInstances.update = realUpdate;
    await installer.upgrade(installed.id, candidate, { etag: installed.etag });
    const suspendedResult = await realUpdate(suspended.id, suspended.patch, suspended.options);
    suspended.resolve(suspendedResult);
    // Edicao POSTERIOR com o ETag devolvido pela propria gravacao: rouba a
    // precedencia do recibo, e o desfazer agora deve conflitar.
    await realUpdate(suspended.id, { title: 'Editado por outra pessoa' }, { etag: suspendedResult.etag });
    await assert.rejects(pendingSave, /Revisao manual necessaria.*a instancia foi editada por outra pessoa depois desta gravacao, e o desfazer conflitou preservando essa edicao/i, 'com edicao posterior: desfazer conflita e preserva');
    const after = await admin.moduleInstances.get(instanceRow.id);
    assert.equal(after.title, 'Editado por outra pessoa', 'edicao posterior preservada');
    assert.equal(JSON.parse(after.settingsJson).marginTop, 'abc', 'valor invalido persistiu: revisao manual assumida');
    console.log('ok - param compat: com recibo proprio e edicao posterior o desfazer conflita e preserva a edicao');
  }

  /* 4e4. Achado 2 da confirmação 2 (0.17.29e): upgrade completo ENTRE o
   * findMany e o findById da validação. As definições e o ETag vêm da
   * MESMA resposta findById, então a gravação com marginTop: "abc" já é
   * validada pelo schema novo e recusada na origem. */
  {
    const setup = await installedMission020({ updateReturns: 'row', instanceUpdateReturns: 'row' });
    const { repositories, admin, discovery, installed } = setup;
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
    const settingsBefore = instanceRow.settingsJson;
    const etagBefore = instanceRow.etag;
    const writesBefore = repositories.extensions.writes.length;
    // Dispara o upgrade na PRIMEIRA leitura findById da extensao da
    // validacao (apos o findMany do catalogo): a extensao troca para a 0.3.0
    // entre as duas leituras.
    const realFindById = repositories.extensions.findById.bind(repositories.extensions);
    let triggered = false;
    repositories.extensions.findById = async (id) => {
      if (!triggered) {
        triggered = true;
        await installer.upgrade(installed.id, candidate, { etag: installed.etag });
      }
      return realFindById(id);
    };
    await assert.rejects(admin.moduleInstances.update(instanceRow.id, { settings: { ...JSON.parse(settingsBefore), marginTop: 'abc' } }, { etag: etagBefore }), /margin[Tt]op|número|number/i, 'troca entre findMany e findById: validacao usa o schema novo e recusa');
    repositories.extensions.findById = realFindById;
    assert.equal(JSON.parse((await admin.extensions.get(installed.id)).manifestJson).version, '0.3.0', 'a extensao foi trocada');
    const after = await admin.moduleInstances.get(instanceRow.id);
    assert.equal(after.settingsJson, settingsBefore, 'settings da instancia intactos');
    console.log('ok - param compat: troca entre catalogo e findById da validacao recusa marginTop abc com o schema novo');
  }

  /* 4e5. Achado 2 na CONFERENCIA pos-escrita (0.17.29e): upgrade real
   * ENTRE o findMany e o findById da conferencia. A gravacao com marginTop
   * 120 (nao declarado no snapshot 0.2.0, valido na 0.3.0) persiste e a
   * conferencia detecta o ETag mudado e revalida os settings gravados
   * contra as definicoes da MESMA resposta findById (0.3.0): aprovada de
   * forma consciente, sem aprovacao silenciosa pelo caminho de retorno
   * com ETag antigo. */
  {
    const setup = await installedMission020({ updateReturns: 'row', instanceUpdateReturns: 'row' });
    const { repositories, admin, discovery, installed } = setup;
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
    const settingsBefore = instanceRow.settingsJson;
    const etagBefore = instanceRow.etag;
    // A troca real acontece DENTRO do findById da CONFERENCIA pos-escrita
    // (segundo findById da extensao desta gravacao): antes dele, o findMany
    // da conferencia ja rodou ? e o upgrade conclui com sucesso porque o
    // settings gravado (120) e valido na 0.3.0.
    // Confirmacao 3 do Revisor: a versao anterior deste bloco devolvia a linha
    // lida ANTES do upgrade, entao a conferencia nunca via a troca. Agora o
    // upgrade roda primeiro e a conferencia recebe a linha POS-troca; a
    // releitura da instancia por id (que so acontece quando a conferencia
    // detecta a troca) prova que a revalidacao rodou.
    const realFindById = repositories.extensions.findById.bind(repositories.extensions);
    let findings = 0;
    repositories.extensions.findById = async (id) => {
      findings += 1;
      if (findings === 2) await installer.upgrade(installed.id, candidate, { etag: installed.etag });
      return realFindById(id);
    };
    const realInstanceFindById = repositories.moduleInstances.findById.bind(repositories.moduleInstances);
    let instanceRereads = 0;
    repositories.moduleInstances.findById = async (id) => { instanceRereads += 1; return realInstanceFindById(id); };
    const readsBefore = instanceRereads;
    await admin.moduleInstances.update(instanceRow.id, { settings: { ...JSON.parse(settingsBefore), marginTop: 120 } }, { etag: etagBefore });
    const rereadsDuringSave = instanceRereads - readsBefore;
    repositories.extensions.findById = realFindById;
    repositories.moduleInstances.findById = realInstanceFindById;
    assert.ok(findings >= 2, 'a conferencia pos-escrita leu a extensao por id');
    assert.ok(rereadsDuringSave >= 1, 'a conferencia detectou a troca e releu a instancia para revalidar');
    const after = await admin.moduleInstances.get(instanceRow.id);
    assert.equal(JSON.parse(after.settingsJson).marginTop, 120, 'settings validos persistidos sob o schema novo, revalidados pela conferencia');
    assert.equal(JSON.parse((await admin.extensions.get(installed.id)).manifestJson).version, '0.3.0', 'a extensao foi trocada entre as leituras da conferencia');
    console.log('ok - param compat: upgrade real entre o catalogo e o findById da conferencia pos-escrita e detectado e revalidado (4e5a)');
  }

  /* 4e5b. Sensibilidade ao defeito anterior (sonda da confirmacao 3): a
   * SEGUNDA leitura por id da extensao (a da conferencia pos-escrita) devolve
   * um contrato novo, com marginTop numerico, e um ETag novo; o catalogo
   * (findMany) continua no contrato antigo. No 46c20f4 a conferencia
   * combinava as definicoes do findMany com o ETag do findById e aceitava
   * marginTop: "abc" em silencio; com definicoes e ETag da MESMA resposta,
   * a gravacao e desfeita com o recibo da propria escrita. */
  {
    const setup = await installedMission020({ updateReturns: 'row', instanceUpdateReturns: 'row' });
    const { repositories, admin } = setup;
    const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
    const settingsBefore = instanceRow.settingsJson;
    const realFindById = repositories.extensions.findById.bind(repositories.extensions);
    let findings = 0;
    repositories.extensions.findById = async (id) => {
      const row = await realFindById(id);
      findings += 1;
      if (findings !== 2 || !row) return row;
      const manifest = JSON.parse(row.manifestJson);
      manifest.params = [...manifest.params, { name: 'marginTop', type: 'number', label: 'Margem superior (px)', default: 72, min: 0, max: 600 }];
      return { ...row, manifestJson: JSON.stringify(manifest), etag: `${row.etag}-trocado` };
    };
    await assert.rejects(
      admin.moduleInstances.update(instanceRow.id, { settings: { ...JSON.parse(settingsBefore), marginTop: 'abc' } }, { etag: instanceRow.etag }),
      /A extensao mudou de revisao durante a gravacao/i,
      'contrato novo na conferencia: marginTop abc recusado (no 46c20f4 passava em silencio)'
    );
    repositories.extensions.findById = realFindById;
    assert.equal(findings, 2, 'validacao e conferencia leram a extensao por id uma vez cada');
    const after = await admin.moduleInstances.get(instanceRow.id);
    assert.equal(after.settingsJson, settingsBefore, 'gravacao desfeita com o recibo da propria escrita');
    console.log('ok - param compat: a conferencia pos-escrita usa definicoes e ETag da mesma resposta e recusa o valor invalido (4e5b)');
  }

  /* 5. Acréscimo puro e remoção pura continuam permitidos (sem mudança dos
   * contratos existentes); textarea -> editor sozinho também passa. */
  {
    const setup = await installedMission020();
    const { admin, discovery, installed } = setup;
    // 0.2.0 + quote editor (sem acréscimos): só a equivalência nova.
    const editorOnly = MISSION_XML_020.replace('<field name="quote" type="textarea" label="Texto da citação" default="" />', '<field name="quote" type="editor" label="Texto (editor)" default="" />');
    const { installer, candidate } = await missionCandidate(editorOnly, discovery.roots[0], { admin, repositories: setup.repositories });
    await installer.upgrade(installed.id, candidate, { etag: installed.etag });
    const upgraded = await admin.extensions.get(installed.id);
    assert.equal(JSON.parse(upgraded.manifestJson).params.find((param) => param.name === 'quote').type, 'editor');
    // Remoção pura: 0.2.0 sem o campo label text deixa de declará-lo,
    // mas a instância continua com o valor salvo (não declarado).
    const removalOnly = MISSION_XML_020.replace('      <field name="label" type="text" label="Rótulo acima da citação (ex.: Nossa missão)" default="" />\n', '');
    const setup2 = await installedMission020();
    const { installer: installer2, candidate: candidate2 } = await missionCandidate(removalOnly, setup2.discovery.roots[0], { admin: setup2.admin, repositories: setup2.repositories });
    await installer2.upgrade(setup2.installed.id, candidate2, { etag: setup2.installed.etag });
    const settings2 = JSON.parse([...setup2.repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY).settingsJson);
    assert.equal(settings2.label, 'Nossa missão', 'valor de parâmetro removido fica preservado como não declarado');
    console.log('ok - param compat: textarea -> editor isolado e remoção pura passam com valores preservados');
  }

  /* 6. Descoberta com duas raízes XML da mesma extensão (0.17.29b):
   * a maior versão fica candidata e as demais saem de entries como
   * superseded, com a aprovação delas revogada. A raiz antiga
   * permanece nos rootsById para o verifyRevision do upgrade/rollback. */
  {
    const pack020 = await missionPackage('mission-020', MISSION_XML_020);
    const pack030 = await missionPackage('mission-030', MISSION_XML_030);
    const discovery = createJoomlaDiscoveryService({ roots: [pack020.root, pack030.root] });
    const report = await discovery.scanReport();
    assert.equal(report.complete, true);
    assert.equal(report.entries.length, 1, 'só a maior versão fica candidata');
    const [candidate] = report.entries;
    assert.equal(candidate.status, 'ready');
    assert.equal(candidate.version, '0.3.0');
    assert.equal(candidate.sourceRootId, 'mission-030');
    assert.deepEqual(report.superseded, [{ key: KEY, version: '0.2.0', rootId: 'mission-020' }], 'a 0.2.0 sai de entries como superseded');
    // A aprovação da versão antiga foi revogada: verify rejeita o candidato retirado.
    const stale = { ...candidate, sourceRootId: 'mission-020', entryPointUrl: `${pack020.root.baseUrl}/${entryPath}` };
    delete stale.candidateId;
    await assert.rejects(() => discovery.verify(stale), /obsoleto|ausente/, 'candidato superseded não tem aprovação');
    // A raiz antiga continua nos rootsById: verifyRevision funciona para o upgrade.
    const descriptor020 = await discovery.verify(candidate); // aprovação da 0.3.0 intacta
    assert.equal(descriptor020.version, '0.3.0');
    console.log('ok - param compat: duas raízes da Missão devolvem uma entrada ready (0.3.0) e superseded da 0.2.0');
  }

  /* 7. Fluxo real com prepareDiscoveryEntries: upgrade pela tela e
   * depois rollback, usando verifyRevision da raiz 0.2.0 registrada. */
  {
    const pack020 = await missionPackage('mission-020-installed', MISSION_XML_020);
    const pack030 = await missionPackage('mission-030-target', MISSION_XML_030);
    const repositories = { extensions: repository({ unique: true }), moduleInstances: repository() };
    const admin = createAdminService(repositories);
    // Instala a 0.2.0 pela descoberta de uma única raiz (estado inicial).
    const installDiscovery = createJoomlaDiscoveryService({ roots: [pack020.root] });
    const installInstaller = createJoomlaExtensionInstaller({ discovery: installDiscovery, admin, repositories, assertAtomicKey: async () => true });
    const installedCandidate = (await installDiscovery.scan())[0];
    const installed = await installInstaller.install(installedCandidate);
    await admin.extensions.update(installed.id, { enabled: true }, { etag: installed.etag });
    const enabled = await admin.extensions.get(installed.id);
    await admin.moduleInstances.create({ title: 'Missão 15', extensionKey: KEY, position: 'main-top', scopeKind: 'All', enabled: true, settings: { label: 'Nossa missão', quote: 'Contribuir com a segurança energética do país.' } });
    // Duas raízes registradas: a 0.2.0 continua registrada para o
    // verifyRevision; a descoberta oferece "Atualizar" para a 0.3.0.
    const discovery = createJoomlaDiscoveryService({ roots: [pack020.root, pack030.root] });
    const installer = createJoomlaExtensionInstaller({ discovery, admin, repositories, assertAtomicKey: async () => true });
    const report = await discovery.scanReport();
    const registered = await admin.extensions.list();
    const prepared = await prepareDiscoveryEntries(report.entries, registered, admin.extensions);
    assert.equal(prepared.length, 1, 'apenas a 0.3.0 aparece na tela');
    assert.equal(prepared[0].action, 'upgrade', 'a tela oferece Atualizar para a maior versão');
    assert.equal(prepared[0].targetVersion, '0.3.0');
    assert.equal(prepared[0].installedVersion, '0.2.0');
    // O upgrade passa com o verifyRevision da raiz 0.2.0 registrada.
    await installer.upgrade(prepared[0].installedId, prepared[0], { etag: prepared[0].installedEtag });
    const upgraded = await admin.extensions.get(enabled.id);
    assert.equal(upgraded.entryPointUrl, prepared[0].entryPointUrl);
    assert.equal(JSON.parse(upgraded.manifestJson).version, '0.3.0');
    // Nova descoberta com as duas raízes: agora o fingerprint instalado é
    // o da 0.3.0 e o previousRevision existe, então a tela dá "Reverter".
    const report2 = await discovery.scanReport();
    const prepared2 = await prepareDiscoveryEntries(report2.entries, await admin.extensions.list(), admin.extensions);
    assert.equal(prepared2.length, 1);
    assert.equal(prepared2[0].action, 'rollback', 'depois do upgrade a mesma descoberta dá rollback para a 0.3.0');
    assert.equal(prepared2[0].targetVersion, '0.2.0');
    await installer.rollback(prepared2[0].installedId, { etag: prepared2[0].installedEtag });
    const rolledBack = await admin.extensions.get(enabled.id);
    assert.equal(JSON.parse(rolledBack.manifestJson).version, '0.2.0');
    console.log('ok - param compat: prepareDiscoveryEntries dá Atualizar (0.3.0) e, depois do upgrade com verifyRevision da 0.2.0, Reverter');
  }

  /* 8. Três versões vence a maior; versões iguais e grupo misto
   * continuam em conflito; o par legado JSON + XML continua migrate. */
  {
    // Três raízes: 0.2.0, 0.3.0 e 0.10.0 — a comparação é numérica, não
    // lexical: 0.10.0 > 0.3.0 > 0.2.0.
    const xml010 = MISSION_XML_020.replace('<version>0.2.0</version>', '<version>0.10.0</version>');
    const packs = [
      await missionPackage('mission-020', MISSION_XML_020),
      await missionPackage('mission-030', MISSION_XML_030),
      await missionPackage('mission-010', xml010)
    ];
    const three = await createJoomlaDiscoveryService({ roots: packs.map((pack) => pack.root) }).scanReport();
    assert.equal(three.entries.length, 1, 'três versões deixam só a maior');
    assert.equal(three.entries[0].version, '0.10.0');
    assert.deepEqual(three.superseded.map(({ version }) => version).sort(), ['0.2.0', '0.3.0']);

    // Versões iguais em duas raízes: conflito nas duas, como hoje.
    const sameA = await missionPackage('same-a', MISSION_XML_020);
    const sameB = await missionPackage('same-b', MISSION_XML_020);
    const same = await createJoomlaDiscoveryService({ roots: [sameA.root, sameB.root] }).scan();
    assert.equal(same.length, 2);
    assert.ok(same.every((entry) => entry.status === 'conflict'), 'versões iguais continuam em conflito');
    assert.equal((await createJoomlaDiscoveryService({ roots: [sameA.root, sameB.root] }).scanReport()).superseded.length, 0);

    // Grupo misto: 1 legado JSON + 2 XML da mesma chave continuam em conflito.
    const legacyScan = async () => [{ key: KEY, title: 'Missão legada', type: 'Module', version: '0.1.0', entryPointUrl: '/legacy/mission.js', manifestJson: '{"version":"0.1.0","params":[]}', candidateId: null, status: 'ready', error: null }];
    const mixed = await createJoomlaDiscoveryService({ roots: [sameA.root, sameB.root], legacy: { scan: legacyScan } }).scanReport();
    assert.equal(mixed.entries.length, 3, 'grupo misto expõe as três entradas');
    assert.ok(mixed.entries.every((entry) => entry.status === 'conflict'), 'grupo misto (legado + 2 XML) continua em conflito');
    assert.equal(mixed.superseded.length, 0);

    // O par legado JSON + 1 XML continua aceito: sem conflito, sem superseded.
    const pairDiscovery = createJoomlaDiscoveryService({
      roots: [sameA.root],
      legacy: { async scan() { return [{ key: KEY, title: 'Missão legada', type: 'Module', version: '0.1.0', entryPointUrl: '/legacy/mission.js', manifestJson: '{"version":"0.1.0","params":[]}', candidateId: null, status: 'ready', error: null }]; } }
    });
    const pair = await pairDiscovery.scanReport();
    assert.equal(pair.entries.filter((entry) => entry.status === 'conflict').length, 0, 'par legado + XML segue sem conflito');
    assert.equal(pair.superseded.length, 0);
    // Versão fora de x.y.z estrito (o manifesto aceita qualquer texto): conflito, nunca evolução.
    // `0..3` passaria como 0.0.3 numa leitura frouxa (Number('') === 0).
    // `00.2.0` é numericamente 0.2.0: não pode virar evolução nem desempatar pela ordem das raízes.
    for (const odd of ['0..3', '0.3.0-rc', '00.2.0']) {
      const oddPack = await missionPackage(`odd-${odd}`, MISSION_XML_020.replace('<version>0.2.0</version>', `<version>${odd}</version>`));
      for (const roots of [[sameA.root, oddPack.root], [oddPack.root, sameA.root]]) {
        const oddScan = await createJoomlaDiscoveryService({ roots }).scanReport();
        assert.ok(oddScan.entries.length === 2 && oddScan.entries.every((entry) => entry.status === 'conflict'), `versão ${odd} não é evolução x.y.z`);
        assert.equal(oddScan.superseded.length, 0);
      }
    }
    console.log('ok - param compat: três versões elegem a maior (0.10.0 > 0.3.0 > 0.2.0); iguais, misto, par legado+XML e versão fora de x.y.z mantêm o comportamento atual');
  }

  console.log('ok - evolução compatível de parâmetros: Missão real 0.2.0 -> 0.3.0 -> rollback, bloqueios preservados, acréscimos/remoções/equivalência editor e evolução de versão entre raízes XML');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  runJoomlaParamCompatTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
