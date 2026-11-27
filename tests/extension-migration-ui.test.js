import assert from 'node:assert/strict';
import { loadExtensionMigrationPage } from '../src/administrator/components/com_installer/src/Controller/migration.js';
import { renderDiscoveryPage } from '../src/administrator/components/com_installer/tmpl/discover/default.js';
import { prepareDiscoveryEntries } from '../src/administrator/components/com_installer/src/Model/discovery.js';

const xml = '<extension type="module" client="site" xmlns:mj="urn:minijoomla:runtime:1" mj:key="fixture.module"><name>Fixture</name><version>0.2.0</version><files><filename module="mod_fixture">mod_fixture.js</filename></files><config><fields name="params"><field name="existing" type="text" default="legacy"/><field name="fresh" type="text" default="new value"/></fields></config></extension>';

export async function runExtensionMigrationUiTests() {
  const candidate = { key: 'fixture.module', title: 'Fixture', type: 'Module', version: '0.2.0', element: 'mod_fixture', entryPointUrl: '/sites/example/SiteAssets/pkg/modules/mod_fixture/mod_fixture.js', candidateId: 'candidate', sourceRootId: 'root', baseUrl: '/sites/example/SiteAssets/pkg', manifestPath: 'modules/mod_fixture/mod_fixture.xml', status: 'ready', discoveredFrom: 'candidate XML' };
  const legacy = { id: 1, etag: '"extensions-1"', key: 'fixture.module', type: 'Module', title: 'Fixture', enabled: true, entryPointUrl: '/sites/example/SiteAssets/legacy.js', manifestJson: JSON.stringify({ version: '0.1.0', params: [{ name: 'existing', type: 'text', default: 'legacy' }] }) };
  const offer = await prepareDiscoveryEntries([candidate], [legacy], { get: async () => legacy });
  assert.equal(offer[0].action, 'migrate');
  assert.match(renderDiscoveryPage(offer, path => `#${path}`, ({ bodyHtml }) => bodyHtml), /Migrar para XML/);

  const rows = [
    { id: 1, etag: '"extensions-1"', key: legacy.key, type: 'Module', title: 'Fixture', enabled: true, entryPointUrl: legacy.entryPointUrl, manifestJson: legacy.manifestJson },
    { id: 2, etag: '"instance-2"', extensionKey: legacy.key, title: 'Disabled/trash', enabled: false, trashed: true, position: 'footer', ordering: 12, assignmentJson: '{"kind":"only","routes":["#/news"]}', settingsJson: '{"existing":"saved"}' }
  ];
  const updates = [];
  const repository = { extensions: { async update(id, patch, options) { updates.push({ domain: 'extension', id, patch, options }); rows[0] = { ...rows[0], ...patch, etag: '"extensions-2"' }; return rows[0]; } },
    moduleInstances: { async update(id, patch, options) { updates.push({ domain: 'instance', id, patch, options }); rows[1] = { ...rows[1], settingsJson: JSON.stringify(patch.settings), etag: '"instance-3"' }; return rows[1]; } } };
  const admin = {
    repositories: repository,
    extensions: { list: async () => [rows[0]], get: async () => ({ ...rows[0] }) },
    moduleInstances: { list: async () => [rows[1]], get: async () => ({ ...rows[1] }), update: repository.moduleInstances.update }
  };
  let journal = null;
  const journalStore = { async read() { return journal; }, async write(value) { journal = value; } };
  let applied;
  const router = { link: path => `#${path}`, navigate: async () => {} };
  const pins = { miniJoomla: { rootId: candidate.sourceRootId, inventoryHash: 'a'.repeat(64), fingerprint: 'b'.repeat(64) } };
  const page = await loadExtensionMigrationPage({ adminService: admin, repositories: repository,
    discoveryService: { roots: [{ id: 'root', baseUrl: candidate.baseUrl }], async scanReport() { return { complete: true, entries: [candidate] }; },
      async verify() { return { manifestJson: JSON.stringify({ ...JSON.parse(candidate.manifestJson ?? '{}'), ...pins }) }; },
      async readManifest() { return xml; } },
    journalFactory: () => journalStore, documentRef: {}, router, shell: ({ bodyHtml }) => bodyHtml });
  assert.match(page.html, /0\.1\.0 → 0\.2\.0/);
  assert.match(page.html, /Disabled\/trash/);
  assert.match(page.html, /footer/);
  assert.match(page.html, /fresh/);
  assert.match(page.html, /new value/);
  assert.match(page.html, /&quot;fresh&quot;:&quot;new value&quot;/);
  assert.equal(applied, undefined);
  const appSource = await (await import('node:fs/promises')).readFile(new URL('../src/administrator/components/com_minijoomla/app.js', import.meta.url), 'utf8');
  assert.match(appSource, /await import\('\.\.\/com_installer\/src\/Controller\/migration\.js'\)/, 'migration route loads the panel-only XML controller lazily');
  assert.doesNotMatch(appSource, /import\s*\{\s*loadExtensionMigrationPage\s*\}\s*from/);
  console.log('extension migration UI: legacy discovery offer, complete preview and added default visible');
}
