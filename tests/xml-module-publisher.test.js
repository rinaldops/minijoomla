import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { publishXmlModulePackage } from '../scripts/publish-xml-module-package.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const enc = value => Buffer.from(value);

async function fixture() {
  const parent = join(process.cwd(), 'tmp', 'xml-module-publisher-fixture');
  await rm(parent, { recursive: true, force: true });
  await mkdir(parent, { recursive: true });
  const root = join(parent, 'xml-module-packages-fixture', 'mod_fixture');
  await mkdir(join(parent, 'xml-module-packages-fixture'), { recursive: true });
  await mkdir(join(root, 'modules', 'mod_fixture'), { recursive: true });
  await mkdir(join(root, 'media', 'mod_fixture', 'css'), { recursive: true });
  const files = new Map([
    ['modules/mod_fixture/mod_fixture.xml', enc('<extension type="module" client="site" xmlns:mj="urn:minijoomla:runtime:1" mj:key="fixture.module"><name>Fixture</name><version>1.2.3</version><files><filename module="mod_fixture">mod_fixture.js</filename></files><media destination="mod_fixture"><filename>css/fixture.css</filename></media><config><fields name="params"><field name="message" type="text" default="olá"/></fields></config></extension>')],
    ['modules/mod_fixture/mod_fixture.js', enc('export default { render(){ return "fixture"; } };')],
    ['media/mod_fixture/css/fixture.css', enc('.fixture { color: red; }')]
  ]);
  for (const [name, bytes] of files) await writeFile(join(root, ...name.split('/')), bytes);
  const inventory = { format: 'minijoomla-joomla-package-v1', version: '1.2.3', files: [...files].map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: sha(bytes) })), moduleStyles: { 'fixture.module': ['media/mod_fixture/css/fixture.css'] }, moduleKeys: { mod_fixture: 'fixture.module' } };
  const inventoryBytes = enc(`${JSON.stringify(inventory, null, 2)}\n`);
  const base = '/sites/example/SiteAssets/minijoomla/extensions/mod_fixture/1.2.3';
  const hostConfig = { joomlaDiscoveryRoots: [{ id: 'xml-mod_fixture-1.2.3', baseUrl: base, inventoryHash: sha(inventoryBytes), immutable: true, discover: true }], moduleStyles: { 'fixture.module': [`${base}/media/mod_fixture/css/fixture.css`] }, moduleStyleRevisions: { 'fixture.module': { [`${base}/modules/mod_fixture/mod_fixture.js`]: [`${base}/media/mod_fixture/css/fixture.css`] } } };
  await writeFile(join(root, 'MANIFEST-SHA256.json'), inventoryBytes);
  await writeFile(join(root, 'host-config.json'), enc(`${JSON.stringify(hostConfig, null, 2)}\n`));
  return { parent, root, files, inventory, base, hostConfig, args: { package: root, web: '/sites/example', session: 'session', rpc: '47173' } };
}

function memoryTransfer(packageFixture, { extra = [], mimeOverride, failAt } = {}) {
  const remote = new Map(), dirs = new Set(), writes = [];
  let uploads = 0;
  return {
    remote, dirs, writes,
    async tree(base) { return { exists: dirs.has(base), folders: [...dirs].filter(path => path.startsWith(base)), files: [...remote.keys()] }; },
    async createBaseExclusive(base) { if (dirs.has(base)) throw new Error('Base already exists'); dirs.add(base); },
    async ensureFolders(base, paths) { dirs.add(base); for (const name of paths) for (let count = 1; count < name.split('/').length; count++) dirs.add(`${base}/${name.split('/').slice(0, count).join('/')}`); },
    async upload(base, entries) { for (const file of entries) { if (failAt && ++uploads === failAt) throw new Error('simulated network interruption'); const path = `${base}/${file.name}`; if (remote.has(path)) throw new Error('exclusive file already exists'); remote.set(path, { bytes: Buffer.from(file.bytes), mime: mimeOverride?.[file.name] ?? file.contentType }); writes.push(path); } },
    async read(base, name) { const file = remote.get(`${base}/${name}`); return { base64: file.bytes.toString('base64'), contentType: file.mime }; },
    seed() { for (const [name, bytes] of packageFixture.files) remote.set(`${packageFixture.base}/${name}`, { bytes: Buffer.from(bytes), mime: name.endsWith('.css') ? 'text/css' : name.endsWith('.xml') ? 'application/xml' : 'application/javascript' }); remote.set(`${packageFixture.base}/MANIFEST-SHA256.json`, { bytes: Buffer.from(`${JSON.stringify(packageFixture.inventory, null, 2)}\n`), mime: 'application/json' }); remote.set(`${packageFixture.base}/host-config.json`, { bytes: Buffer.from(`${JSON.stringify(packageFixture.hostConfig, null, 2)}\n`), mime: 'application/json' }); for (const file of extra) remote.set(`${packageFixture.base}/${file}`, { bytes: Buffer.from('extra'), mime: 'text/plain' }); this.ensureFolders(packageFixture.base, [...packageFixture.files.keys()]); }
  };
}

export async function runXmlModulePublisherTests() {
  const f = await fixture();
  const outputs = [];
  try {
    const transfer = memoryTransfer(f);
    const packagePath = f.root.slice(process.cwd().length + 1).replaceAll('\\', '/');
    const args = { ...f.args, package: packagePath };
    const dry = await publishXmlModulePackage({ args: { ...args, 'dry-run': true }, transferFactory: async () => { throw new Error('dry-run must not create transport'); }, writeReceipt: async (...args) => outputs.push(args) });
    assert.equal(dry.dryRun, true); assert.equal(outputs.length, 0);
    const first = await publishXmlModulePackage({ args, transferFactory: async () => transfer, writeReceipt: async (...args) => outputs.push(args) });
    assert.equal(first.verified, true); assert.equal(transfer.remote.size, f.files.size + 2); assert.equal(outputs.length, 1);
    const same = await publishXmlModulePackage({ args: { ...args, 'verify-existing': true }, transferFactory: async () => transfer, writeReceipt: async (...args) => outputs.push(args) });
    assert.equal(same.verified, true);
    const different = memoryTransfer(f); different.seed(); different.remote.set(`${f.base}/modules/mod_fixture/mod_fixture.js`, { bytes: enc('changed'), mime: 'application/javascript' });
    await assert.rejects(publishXmlModulePackage({ args: { ...args, 'verify-existing': true }, transferFactory: async () => different, writeReceipt: async () => {} }), /Readback diverge/);
    const extra = memoryTransfer(f); extra.seed(); extra.remote.set(`${f.base}/extra.bin`, { bytes: enc('extra'), mime: 'application/octet-stream' });
    await assert.rejects(publishXmlModulePackage({ args: { ...args, 'verify-existing': true }, transferFactory: async () => extra, writeReceipt: async () => {} }), /extra/);
    const badMime = memoryTransfer(f, { mimeOverride: { 'media/mod_fixture/css/fixture.css': 'text/plain' } });
    await assert.rejects(publishXmlModulePackage({ args, transferFactory: async () => badMime, writeReceipt: async () => {} }), /MIME remoto divergente/);
    const interrupted = memoryTransfer(f, { failAt: 2 });
    await assert.rejects(publishXmlModulePackage({ args, transferFactory: async () => interrupted, writeReceipt: async () => {} }), /não verificada/);
    assert.equal(interrupted.remote.size, 1, 'failed partial release is not verified and no receipt is produced');
    const emptyBase = memoryTransfer(f); emptyBase.dirs.add(f.base);
    await assert.rejects(publishXmlModulePackage({ args, transferFactory: async () => emptyBase, writeReceipt: async () => {} }), /Base do pacote já existe/);
    const racing = memoryTransfer(f); racing.createBaseExclusive = async base => { racing.dirs.add(base); throw new Error('exclusive collision'); };
    await assert.rejects(publishXmlModulePackage({ args, transferFactory: async () => racing, writeReceipt: async () => {} }), /exclusive collision/);
    console.log('XML module publisher: dry-run, exclusive upload, verify equal/different, extra file, MIME and interruption cases passed');
  } finally { await rm(f.parent, { recursive: true, force: true }); }
}
