import assert from 'node:assert/strict';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { createJoomlaDiscoveryService } from '../src/libraries/minijoomla/application/joomla-discovery.js';
import { createJoomlaExtensionInstaller } from '../src/libraries/minijoomla/application/joomla-extension-installer.js';
import { xmlPackage, pluginPackage } from './joomla-discovery.test.js';
import { MODULE_XML, XML_OPTIONS, PLUGIN_XML } from './joomla-manifest.test.js';
import { extensionFixture } from './admin-extensions-service.test.js';
import { normalizeParamValues, parseJsonObject } from '../src/libraries/minijoomla/application/declared-params.js';

/*
 * R-01 aditivo (PLANO-R-01 "Aditivo — armazenamento seguro do layout de
 * módulo", aprovado em 11/12/2026): a escolha de layout por instância vive
 * na COLUNA INDEPENDENTE ModuleLayout da lista de instâncias; um parâmetro
 * `moduleLayout` DECLARADO por um módulo é parâmetro próprio da extensão,
 * entregue íntegro ao desenho — o pacote NÃO é mais recusado por isso (as
 * verificações `requireFreeModuleLayoutParams`/`assertModuleLayoutSettingsKey`
 * nos instaladores foram REMOVIDAS como obsoletas). Instalação, upgrade e
 * rollback de pacotes com esse parâmetro seguem o fluxo normal, com
 * receipts e validações de revisão intactas (a validação de instâncias
 * trata `moduleLayout` dentro de settings como qualquer parâmetro
 * declarado/não declarado, preservando valores ao redor do swap).
 */

/** MODULE_XML com o parâmetro próprio `moduleLayout` declarado pela extensão. */
const moduleXmlWithOwnParam = () => MODULE_XML.replace(
  '<field name="items" type="textarea"',
  '<field name="moduleLayout" type="text" label="Layout próprio da extensão" default="carrossel" />\n    <field name="items" type="textarea"'
);

function repositoryWithWrites() {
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
      const row = { ...copy(value), id: ++seq, etag: `"${seq}"` };
      rows.set(row.id, row);
      return copy(row);
    },
    async update(id, patch, { etag }) {
      writes.push({ operation: 'update', id, patch: copy(patch), etag });
      const row = rows.get(id);
      if (row?.etag !== etag) throw Object.assign(new Error('ETag conflict'), { code: 'concurrency-conflict' });
      rows.set(id, { ...row, ...copy(patch), etag: `"${++seq}"` });
      return copy(rows.get(id));
    },
    async delete(id, { etag }) {
      writes.push({ operation: 'delete', id, etag });
      if (rows.get(id)?.etag !== etag) throw new Error('ETag conflict');
      rows.delete(id);
    }
  };
}

function moduleInstalledFixture() {
  const repositories = extensionFixture();
  return repositories;
}

export async function runR01LayoutAdminInstallColisionTests() {
  /* ---- 1. Instalador XML install: pacote com `moduleLayout` DECLARADO instala normalmente ---- */
  {
    const repositories = moduleInstalledFixture();
    repositories.extensions = repositoryWithWrites();
    const admin = createAdminService(repositories);
    const pack = await xmlPackage({ id: 'param-proprio', xml: moduleXmlWithOwnParam() });
    const discovery = createJoomlaDiscoveryService({ roots: [pack.root] });
    const candidate = (await discovery.scanReport()).entries[0];
    assert.equal(candidate.status, 'ready', 'pacote com parâmetro próprio continua candidato válido');
    const installer = createJoomlaExtensionInstaller({ discovery, admin, repositories, assertAtomicKey: async () => true });
    const installed = await installer.install(candidate);
    assert.equal(installed.key, 'camap.mod_camap_corpmessage', 'módulo com parâmetro próprio moduleLayout instala');
    const manifest = parseJsonObject(installed.manifestJson, { strict: true, field: 'manifestJson' });
    const declared = manifest.params.map((definition) => definition.name);
    assert.ok(declared.includes('moduleLayout'), 'o parâmetro próprio segue no manifesto registrado');
    // Uma instância com o parâmetro próprio em settings valida normalmente
    // contra as definições do pacote (não declarado em settings legados também vale).
    const instance = await admin.moduleInstances.create({ title: 'Corp message', extensionKey: installed.key, position: 'footer', settings: { moduleLayout: 'carrossel', message: 'oi' }, assignment: 'all' });
    assert.equal(JSON.parse(instance.settingsJson).moduleLayout, 'carrossel', 'parâmetro próprio persistido em settings integral');
  }

  /* ---- 2. Upgrade/rollback: revisões com o parâmetro próprio seguem o fluxo normal ---- */
  {
    const repositories = moduleInstalledFixture();
    repositories.extensions = repositoryWithWrites();
    const v1 = await xmlPackage({ id: 'up1', xml: MODULE_XML });
    const admin = createAdminService(repositories);
    const discovery1 = createJoomlaDiscoveryService({ roots: [v1.root] });
    const candidate1 = (await discovery1.scanReport()).entries[0];
    const installer1 = createJoomlaExtensionInstaller({ discovery: discovery1, admin, repositories, assertAtomicKey: async () => true });
    const installed = await installer1.install(candidate1);
    // Instância legada com `moduleLayout` próprio em settings (pré-R-01).
    await admin.moduleInstances.create({ title: 'Legado', extensionKey: installed.key, position: 'footer', settings: { moduleLayout: 'proprio-antigo', message: 'm1' }, assignment: 'all' });
    // Upgrade para revisão que DECLARA o parâmetro próprio: fluxo normal.
    const v2 = await xmlPackage({ id: 'up2', xml: moduleXmlWithOwnParam() });
    const discovery2 = createJoomlaDiscoveryService({ roots: [{ ...v1.root, discover: false }, v2.root] });
    const candidate2 = (await discovery2.scanReport()).entries[0];
    const installer2 = createJoomlaExtensionInstaller({ discovery: discovery2, admin, repositories, assertAtomicKey: async () => true });
    const etag = (await admin.extensions.get(installed.id)).etag;
    const upgraded = await installer2.upgrade(installed.id, candidate2, { etag });
    assert.ok(upgraded, 'upgrade com parâmetro próprio moduleLayout segue normal');
    // Recibo/previousRevision intactos (contrato de revisão preservado).
    const afterUpgrade = await admin.extensions.list();
    const manifestAfter = parseJsonObject(afterUpgrade.find((row) => row.key === installed.key).manifestJson, { strict: true, field: 'manifestJson' });
    assert.ok(manifestAfter.miniJoomla.previousRevision, 'previousRevision registrado com recibo do próprio swap');
    // Valores legados da instância sobrevivem ao upgrade (validação com
    // keepUndeclared preserva o settings do parâmetro próprio).
    const instancesAfterUpgrade = await admin.moduleInstances.list();
    assert.equal(JSON.parse(instancesAfterUpgrade.find((row) => JSON.parse(row.settingsJson ?? '{}').moduleLayout === 'proprio-antigo').settingsJson).moduleLayout, 'proprio-antigo', 'settings legado intacto após o upgrade');
    // Rollback entre as revisões continua funcionando (mesmo contrato legado).
    const fresh = await admin.extensions.get(installed.id);
    const rolledBack = await installer2.rollback(installed.id, { etag: fresh.etag });
    assert.ok(rolledBack !== undefined, 'rollback segue funcionando no novo contrato');
  }

  /* ---- 3. Instalador JSON manual: módulo com o parâmetro próprio instala; plugin/template inalterados ---- */
  {
    const repositories = extensionFixture();
    const service = createAdminService(repositories);
    const manifest = JSON.stringify({
      type: 'Module', key: 'mod-json-proprio', title: 'Módulo JSON com layout próprio', version: '1.0.0',
      entryPointUrl: '/extensions/json-proprio.js', params: [{ name: 'limit', type: 'number', default: 5 }, { name: 'moduleLayout', type: 'text', default: 'grade' }]
    });
    const installed = await service.installer.install(manifest);
    assert.equal(installed.key, 'mod-json-proprio', 'módulo com parâmetro próprio moduleLayout instala pelo JSON');
    assert.ok([...repositories.extensions.rows.values()].some((row) => row.key === 'mod-json-proprio'), 'registro gravado');
    // Plugin com o mesmo nome: livre (params do plugin não são de instância).
    const plugin = await service.installer.install(JSON.stringify({ type: 'Plugin', key: 'plug-json', title: 'Plugin JSON', version: '1.0.0', entryPointUrl: '/extensions/plug.js', group: 'content', params: [{ name: 'moduleLayout', type: 'text', default: '' }] }));
    assert.equal(plugin.key, 'plug-json');
    // Template com layoutCatalog segue o caminho próprio (catálogo no envelope).
    const template = await service.installer.install(JSON.stringify({ type: 'Template', key: 'tpl-json', title: 'Template JSON', version: '1.0.0', entryPointUrl: '/templates/tpl/index.js', positions: ['footer'], styles: [], paramDefinitions: [], layouts: [{ target: 'module:mod-json-proprio', name: 'default', label: 'Padrão' }] }));
    assert.equal(template.key, 'tpl-json');
  }

  console.log('ok - r01 layout admin instalação: pacotes de módulo com parâmetro próprio moduleLayout instalam/upgrade/rollback normalmente (verificações obsoletas removidas), settings legados preservados ao redor do swap e receipts de revisão intactos');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  runR01LayoutAdminInstallColisionTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
