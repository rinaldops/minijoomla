import { createJoomlaDiscoveryService, sha256 } from './joomla-discovery.js';
import { packagePath } from './joomla-manifest.js';
import { createJoomlaExtensionInstaller } from './joomla-extension-installer.js';
import { readExtensionZip } from './extension-zip-reader.js';

const INVENTORY = 'MANIFEST-SHA256.json';
const HOST_CONFIG = 'host-config.json';
const CONTENT_TYPES = Object.freeze({
  js: 'text/javascript', css: 'text/css', json: 'application/json', xml: 'application/xml',
  md: 'text/plain', txt: 'text/plain', png: 'image/png', jpg: 'image/jpeg',
  jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', woff: 'font/woff', woff2: 'font/woff2'
});
const PLAIN_FILENAMES = new Set(['LICENSE', 'COPYING', 'NOTICE', 'README']);

function contentType(path) {
  const name = path.split('/').at(-1);
  if (PLAIN_FILENAMES.has(name.toUpperCase())) return 'text/plain';
  const extension = name.includes('.') ? name.split('.').at(-1).toLowerCase() : '';
  if (!Object.hasOwn(CONTENT_TYPES, extension)) fail(`Tipo de arquivo não aceito na importação: ${name}.`);
  return CONTENT_TYPES[extension];
}

function fail(message) { throw new Error(message); }

function packageFiles(archive) {
  const inventories = [...archive.keys()].filter(name => name.split('/').at(-1) === INVENTORY);
  if (inventories.length !== 1) fail('O ZIP deve conter um único pacote com MANIFEST-SHA256.json.');
  const prefix = inventories[0].slice(0, -INVENTORY.length);
  const files = new Map();
  for (const [name, bytes] of archive) {
    if (!name.startsWith(prefix)) fail('O ZIP contém arquivos fora da pasta da extensão.');
    const path = packagePath(name.slice(prefix.length));
    if (!path.split('/').every(part => /^[a-z0-9][a-z0-9._-]{0,127}$/i.test(part) && !part.endsWith('.'))) {
      fail('O ZIP contém um nome de arquivo incompatível com SiteAssets.');
    }
    files.set(path, bytes);
  }
  // Absolute URLs in a packaged host config describe manual publication.
  // The importer derives its own root and CSS bindings from verified bytes.
  files.delete(HOST_CONFIG);
  let inventory;
  try { inventory = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(files.get(INVENTORY))); }
  catch { fail('Inventário JSON inválido.'); }
  if (!Array.isArray(inventory?.files)) fail('Inventário de extensão inválido.');
  const paths = new Set(inventory.files.map(file => file?.path));
  if (paths.size !== inventory.files.length || paths.has(INVENTORY) || files.size !== paths.size + 1) {
    fail('O conteúdo do ZIP diverge do inventário.');
  }
  for (const path of files.keys()) {
    if (path !== INVENTORY && !paths.has(path)) fail('O ZIP contém um arquivo fora do inventário.');
    contentType(path);
  }
  return files;
}

function memoryClient(files) {
  return {
    async listFolders({ folderPath }) {
      const prefix = folderPath ? `${folderPath}/` : '';
      const names = new Set();
      for (const path of files.keys()) {
        if (!path.startsWith(prefix)) continue;
        const remainder = path.slice(prefix.length);
        const slash = remainder.indexOf('/');
        if (slash > 0) names.add(remainder.slice(0, slash));
      }
      return { data: { value: Array.from(names, Name => ({ Name })) } };
    },
    async downloadFile({ folderPath, fileName }) {
      const data = files.get([folderPath, fileName].filter(Boolean).join('/'));
      if (!data) throw Object.assign(new Error('Arquivo ausente no pacote.'), { status: 404, code: 'not-found' });
      return { data };
    }
  };
}

async function inspectPackage(root, files, isCurrent) {
  const discovery = createJoomlaDiscoveryService({ roots: [{ ...root, files }] });
  const report = await discovery.scanReport();
  const [candidate] = report.entries;
  if (!report.complete || report.entries.length !== 1 || candidate.status !== 'ready' || !['Module', 'Component'].includes(candidate.type)) {
    fail('O ZIP deve conter um único módulo ou componente XML verificável.');
  }
  const descriptor = await discovery.verify(candidate, { isCurrent });
  return { discovery, candidate, descriptor };
}

export function createExtensionImportService({ libraryPath, roots, storage, admin, repositories, assertAtomicKey, supportsComponents } = {}) {
  let busy = false;
  async function install(zip, { isCurrent = () => true } = {}) {
    if (busy) fail('Já há uma importação em andamento.');
    busy = true;
    const current = () => { if (isCurrent() !== true) fail('A tela de importação foi encerrada.'); };
    try {
      const files = packageFiles(await readExtensionZip(zip));
      const inventoryHash = await sha256(files.get(INVENTORY));
      const root = {
        id: `zip-${inventoryHash}`, baseUrl: `${libraryPath}/extension-packages/${inventoryHash}`,
        inventoryHash, immutable: true, discover: true
      };
      const verified = await inspectPackage(root, memoryClient(files), isCurrent);
      const { descriptor, candidate } = verified;
      if (descriptor.type === 'Component' && !supportsComponents) fail('A instalação não suporta o tipo Component.');
      const snapshot = await roots.inspect({ isCurrent });
      if (snapshot.status !== 'ready') fail(snapshot.message);
      const existingRoot = snapshot.configuration.joomlaDiscoveryRoots.find(item => item.id === root.id);
      const installed = (await admin.extensions.list()).find(row => row.key === descriptor.key);
      if (installed) {
        const metadata = JSON.parse(installed.manifestJson || '{}').miniJoomla;
        if (installed.type === descriptor.type && metadata?.inventoryHash === inventoryHash && metadata.fingerprint === candidate.fingerprint) {
          return { row: installed, existing: true };
        }
        fail('Já existe outra revisão dessa extensão. Use o fluxo de atualização.');
      }
      if (!existingRoot && snapshot.configuration.joomlaDiscoveryRoots.length >= 10) fail('O limite de dez raízes foi atingido.');
      if (existingRoot && (!existingRoot.discover || existingRoot.baseUrl.replace(/\/$/, '') !== root.baseUrl || existingRoot.inventoryHash !== inventoryHash)) {
        fail('A raiz existente está divergente ou desativada na descoberta.');
      }
      if (await assertAtomicKey() !== true) fail('A unicidade das chaves das extensões não foi confirmada.');
      current();
      await storage.publish(root, [...files].map(([path, bytes]) => ({
        path, bytes, contentType: contentType(path)
      })), { isCurrent });
      current();
      const remote = await inspectPackage(root, storage.fileClient(root), isCurrent);
      const styles = [...descriptor.styles];
      const input = { joomlaDiscoveryRoots: [root], moduleStyles: {}, moduleStyleRevisions: {} };
      if (descriptor.type === 'Module') {
        input.moduleStyles[descriptor.key] = styles;
        input.moduleStyleRevisions[descriptor.key] = { [descriptor.entryPointUrl]: styles };
      }
      const approved = await roots.add({ input, expectedETag: snapshot.etag, confirm: true, isCurrent });
      if (approved.status !== 'ready') fail(approved.message);
      current();
      const installer = createJoomlaExtensionInstaller({ discovery: remote.discovery, admin, repositories, assertAtomicKey });
      return { row: await installer.install(remote.candidate, { isCurrent }), existing: false };
    } finally { busy = false; }
  }
  return Object.freeze({ install });
}
