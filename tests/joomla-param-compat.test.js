import assert from 'node:assert/strict';
import { createJoomlaDiscoveryService, sha256 } from '../src/libraries/minijoomla/application/joomla-discovery.js';
import { createJoomlaExtensionInstaller } from '../src/libraries/minijoomla/application/joomla-extension-installer.js';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';

/*
 * Evolução compatível de parâmetros no upgrade/rollback XML — 0.17.29.
 *
 * O caso real da Missão (camap-v3-mission 0.2.0 → 0.3.0) cresceu o
 * manifesto: label/text igual, quote textarea→editor, e os acréscimos
 * labelAlign + margens (number 0–600). O contrato deixa de exigir
 * identidade e passa a exigir compatibilidade: parâmetros presentes nas
 * duas versões mantêm o mesmo contrato (única equivalência nova:
 * textarea↔editor), acréscimos usam o default e remoções ficam preservadas
 * como não declaradas (keepUndeclared), garantindo o rollback.
 */

export const MISSION_XML_020 = `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" method="upgrade" xmlns:mini="urn:minijoomla:runtime:1" mini:key="camap-v3-mission">
  <name>CAMAP V3 — Missão</name>
  <description>Faixa de citação institucional (rótulo + texto), sem exigir HTML do editor. Substitui o antigo mecanismo de parâmetro fixo do template — agora é um módulo instalável de verdade, com posição configurável, habilitar/desabilitar e múltiplas instâncias pelo painel.</description>
  <version>0.2.0</version>
  <files>
    <filename module="mod_camap_v3_mission">module.js</filename>
  </files>
  <media destination="mod_camap_v3_mission">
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
<extension type="module" method="upgrade" xmlns:mini="urn:minijoomla:runtime:1" mini:key="camap-v3-mission">
  <name>CAMAP V3 — Missão</name>
  <description>Faixa de citação institucional (rótulo + texto formatado no editor TinyMCE do painel), com as quatro margens (superior, direita, inferior e esquerda) configuráveis uma a uma e o alinhamento do rótulo. Módulo instalável de verdade, com posição configurável, habilitar/desabilitar e múltiplas instâncias pelo painel.</description>
  <version>0.3.0</version>
  <files>
    <filename module="mod_camap_v3_mission">module.js</filename>
  </files>
  <media destination="mod_camap_v3_mission">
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

const KEY = 'camap-v3-mission';
const xmlPath = 'modules/mod_camap_v3_mission/mod_camap_v3_mission.xml';
const entryPath = 'modules/mod_camap_v3_mission/module.js';
const cssPath = 'media/mod_camap_v3_mission/css/mission.css';

/** Pacote imutável no formato real, com inventário e inventário-hash. */
async function missionPackage(id, xml) {
  const files = new Map([
    [xmlPath, new TextEncoder().encode(xml)],
    [entryPath, new TextEncoder().encode('export default { render: () => "" };\n')],
    [cssPath, new TextEncoder().encode('.mission{color:#006298}\n')]
  ]);
  const inventory = { format: 'minijoomla-joomla-package-v1', moduleKeys: { mod_camap_v3_mission: KEY }, moduleStyles: { [KEY]: [cssPath] },
    files: await Promise.all([...files].map(async ([path, bytes]) => ({ path, bytes: bytes.byteLength, sha256: await sha256(bytes) }))) };
  const inventoryBytes = new TextEncoder().encode(JSON.stringify(inventory));
  files.set('MANIFEST-SHA256.json', inventoryBytes);
  const root = { id, baseUrl: `/sites/camap/SiteAssets/packages/${id}`, inventoryHash: await sha256(inventoryBytes), immutable: true, discover: true,
    files: {
      async listFolders({ folderPath }) { return { data: { value: folderPath === 'modules' ? [{ Name: 'mod_camap_v3_mission' }, { Name: 'mod_custom' }] : [] } }; },
      async downloadFile({ folderPath, fileName }) {
        const path = [folderPath, fileName].filter(Boolean).join('/');
        if (!files.has(path)) throw new Error(`missing file: ${path}`);
        return { data: files.get(path) };
      }
    } };
  return { root, files };
}

function repository({ unique = false } = {}) {
  const rows = new Map();
  const writes = [];
  let seq = 0;
  const copy = (value) => structuredClone(value);
  return {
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
      rows.set(id, { ...row, ...copy(patch), etag: `"${++seq}"` }); return null;
    },
    async delete(id, { etag }) {
      writes.push({ operation: 'delete', id, etag });
      if (rows.get(id)?.etag !== etag) throw new Error('ETag conflict'); rows.delete(id);
    }
  };
}

/** Instala a 0.2.0 real e cria a instância com label+quote em texto puro. */
async function installedMission020({ xml = MISSION_XML_020, instances = [{ settings: { label: 'Nossa missão', quote: 'Contribuir com a segurança energética do país.' } }] } = {}) {
  const pv020 = await missionPackage('mission-020', xml);
  const repositories = { extensions: repository({ unique: true }), moduleInstances: repository() };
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

/** Candidato 0.3.0 (ou variante) na mesma raiz de descoberta, com a 0.2.0 desligada. */
async function missionCandidate(xml, baseRoot, { admin, repositories }) {
  const pack = await missionPackage('mission-upgrade-target', xml);
  const discovery = createJoomlaDiscoveryService({ roots: [{ ...baseRoot, discover: false }, pack.root] });
  const candidate = (await discovery.scan())[0];
  assert.equal(candidate.status, 'ready');
  const installer = createJoomlaExtensionInstaller({ discovery, admin, repositories, assertAtomicKey: async () => true });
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

  /* 4. Rede de segurança: valor inválido para a definição nova bloqueia. */
  {
    const setup = await installedMission020();
    const { repositories, admin, discovery, installed } = setup;
    const instanceRow = [...repositories.moduleInstances.rows.values()].find((row) => row.extensionKey === KEY);
    instanceRow.settingsJson = JSON.stringify({ ...JSON.parse(instanceRow.settingsJson), marginTop: 'abc' });
    const writesBefore = repositories.extensions.writes.length;
    const { installer, candidate } = await missionCandidate(MISSION_XML_030, discovery.roots[0], { admin, repositories });
    await assert.rejects(installer.upgrade(installed.id, candidate, { etag: installed.etag }), /margin[Tt]op|número|number/i, 'valor salvo inválido contra a definição nova bloqueia o upgrade');
    assert.equal(repositories.extensions.writes.length, writesBefore, 'validação de instância bloqueia sem escritas');
    // Instância desabilitada também é validada (rede de segurança completa).
    const disabled = await admin.moduleInstances.create({ title: 'Missão desabilitada', extensionKey: KEY, position: 'footer', scopeKind: 'All', enabled: false, settings: { label: 'x', quote: 'y', marginTop: 'abc' } });
    assert.ok(disabled);
    await assert.rejects(installer.upgrade(installed.id, candidate, { etag: installed.etag }), /número|number/i, 'instância desabilitada com valor inválido também bloqueia');
    console.log('ok - param compat: instancia invalida (marginTop: "abc"), inclusive desabilitada, continua bloqueando o upgrade');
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

  console.log('ok - evolução compatível de parâmetros: Missão real 0.2.0 -> 0.3.0 -> rollback, bloqueios preservados e acréscimos/remoções/equivalência editor válidos');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  runJoomlaParamCompatTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
