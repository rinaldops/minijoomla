#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJoomlaManifest } from '../src/libraries/minijoomla/application/joomla-manifest.js';
import { createSharePointBrowserBridge, createSharePointPackageTransfer, mimeFor } from './sharepoint-package-transport.mjs';

// Equivalentes que o SharePoint serve para o mesmo tipo (27/11/2026: .xml veio como text/xml).
// CSS continua exigindo text/css; JS, somente tipos executaveis.
const REMOTE_MIME_EQUIVALENTS = Object.freeze({
  'application/xml': ['application/xml', 'text/xml'],
  'application/javascript': ['application/javascript', 'text/javascript', 'application/x-javascript'],
  'application/json': ['application/json', 'text/json'],
  'application/octet-stream': ['application/octet-stream', 'text/markdown', 'text/x-markdown', 'text/plain']
});
export function acceptableRemoteMime(expected, actual) {
  const wanted = String(expected).toLowerCase();
  return (REMOTE_MIME_EQUIVALENTS[wanted] ?? [wanted]).includes(String(actual).toLowerCase());
}

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HEX = /^[a-f0-9]{64}$/;
const MAX_FILES = 500, MAX_BYTES = 10 * 1024 * 1024, MAX_CONTROL = 64 * 1024;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const isAbsolute = value => /^[A-Za-z]:[\\/]|^\\\\/.test(value);
const within = (root, path) => { const rel = relative(root, path); return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`)); };

function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index];
    if (['--dry-run', '--verify-existing'].includes(name)) { if (result[name.slice(2)] !== undefined) throw new Error(`Opção duplicada: ${name}`); result[name.slice(2)] = true; continue; }
    if (!['--package', '--web', '--session', '--rpc', '--expected-origin'].includes(name) || !argv[index + 1] || argv[index + 1].startsWith('--') || result[name.slice(2)] !== undefined) throw new Error('Opção desconhecida, duplicada ou sem valor.');
    result[name.slice(2)] = argv[++index];
  }
  if (!result.package || !result.web || !result.web.startsWith('/')) throw new Error('Informe --package tmp/xml-module-packages-*/<module> e --web /sites/site.');
  if (!result['dry-run'] && (!result.session || !/^\d+$/.test(result.rpc ?? '47173'))) throw new Error('Publicação requer --session <id> [--rpc <porta>].');
  result.rpc ??= '47173';
  if (result['verify-existing'] && result['dry-run']) throw new Error('--verify-existing não pode ser combinado com --dry-run.');
  return result;
}

function validateName(name) {
  if (typeof name !== 'string' || !name || name.startsWith('/') || name.includes('\\') || /[?#\x00-\x1f\x7f]/.test(name) || name.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Caminho de inventário inválido.');
  if (name.length > 240 || name.split('/').some(part => /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part) || part.endsWith('.'))) throw new Error('Caminho incompatível com o sistema de arquivos.');
  return name;
}
async function assertNoLinks(path) {
  const info = await lstat(path);
  if (info.isSymbolicLink() || info.isDirectory() && (info.isJunction?.() ?? false)) throw new Error('Links não são aceitos no pacote.');
  return info;
}
async function readPackage(root) {
  const info = await assertNoLinks(root);
  if (!info.isDirectory()) throw new Error('A pasta do pacote não existe ou não é diretório.');
  const inventoryBytes = await readFile(join(root, 'MANIFEST-SHA256.json'));
  const hostBytes = await readFile(join(root, 'host-config.json'));
  if (inventoryBytes.length > MAX_CONTROL || hostBytes.length > MAX_CONTROL) throw new Error('Arquivos de controle excedem 64 KiB.');
  const inventory = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(inventoryBytes));
  const hostConfig = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(hostBytes));
  if (inventory.format !== 'minijoomla-joomla-package-v1' || !Array.isArray(inventory.files) || !inventory.files.length || inventory.files.length > MAX_FILES) throw new Error('Inventário não suportado.');
  const roots = hostConfig.joomlaDiscoveryRoots;
  if (!Array.isArray(roots) || roots.length !== 1 || roots[0].immutable !== true || !roots[0].inventoryHash || digest(inventoryBytes) !== roots[0].inventoryHash) throw new Error('host-config.json não referencia o hash exato do inventário.');
  const base = roots[0].baseUrl;
  if (typeof base !== 'string' || !base.startsWith('/') || base.includes('//') || base.split('/').some(part => part === '..' || part === '.')) throw new Error('Base de destino inválida no inventário.');
  if (!base.includes('/SiteAssets/')) throw new Error('Base precisa apontar para SiteAssets.');
  const records = new Map(); let total = 0;
  await assertNoLinks(join(root, 'MANIFEST-SHA256.json'));
  await assertNoLinks(join(root, 'host-config.json'));
  for (const file of inventory.files) {
    const name = validateName(file.path);
    if (records.has(name.toLowerCase()) || !HEX.test(file.sha256) || !Number.isSafeInteger(file.bytes) || file.bytes < 0 || (total += file.bytes) > MAX_BYTES) throw new Error('Arquivo duplicado ou inválido no inventário.');
    records.set(name.toLowerCase(), { ...file, path: name });
  }
  const files = [];
  for (const item of records.values()) {
    const path = resolve(root, ...item.path.split('/'));
    if (!within(resolve(root), path)) throw new Error('Caminho fora da raiz do pacote.');
    await assertNoLinks(path);
    const bytes = await readFile(path);
    if (bytes.length !== item.bytes || digest(bytes) !== item.sha256) throw new Error(`Pacote local diverge do inventário: ${item.path}`);
    files.push({ name: item.path, bytes, sha256: item.sha256, contentType: mimeFor(item.path) });
  }
  // Discovery pins and reads this sidecar from the base root; like the
  // inventory, it is a control file rather than a self-referential entry.
  files.push({ name: 'MANIFEST-SHA256.json', bytes: inventoryBytes, sha256: digest(inventoryBytes), contentType: 'application/json' });
  const listed = new Set([...files.map(file => file.name.toLowerCase()), 'host-config.json']);
  const extras = [];
  const inventoryMap = new Map([...records.keys()].map(name => [name, true]));
  async function walk(dir, prefix = '') {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const rel = `${prefix}${entry.name}`;
      await assertNoLinks(join(dir, entry.name));
      if (entry.isDirectory()) await walk(join(dir, entry.name), `${rel}/`);
      else if (!listed.has(rel.toLowerCase()) && !['manifest-sha256.json', 'host-config.json'].includes(rel.toLowerCase())) extras.push(rel);
    }
  }
  await walk(root);
  if (extras.length) throw new Error(`Arquivo não inventariado no pacote: ${extras[0]}`);
  if (!files.some(file => file.name.endsWith('.xml'))) throw new Error('Pacote sem manifesto XML/inventário coerente.');
  const xmlFile = files.find(file => file.name.endsWith('.xml'));
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(xmlFile.bytes);
  const descriptor = parseJoomlaManifest(xml, { baseUrl: base, manifestPath: xmlFile.name, strictMetadata: true });
  const stripBase = (url) => url.slice(`${base}/`.length);
  // Perfis aceitos: módulo (mapas moduleKeys/moduleStyles) e componente
  // externo (mapas PRÓPRIOS componentKeys/componentStyles — CONTRATO §2.1);
  // um pacote nunca usa mapa de outro tipo.
  if (descriptor.type === 'Module') {
    if (descriptor.key !== inventory.moduleKeys?.[descriptor.element]) throw new Error('A chave XML diverge do mapa moduleKeys do inventário.');
    const moduleDeclaredStyles = inventory.moduleStyles?.[descriptor.key] ?? [];
    if (!Array.isArray(moduleDeclaredStyles) || JSON.stringify([...moduleDeclaredStyles].sort()) !== JSON.stringify(descriptor.styles.map(stripBase).sort())) throw new Error('Estilos do XML divergem do inventário.');
  } else if (descriptor.type === 'Component') {
    if (descriptor.key !== inventory.componentKeys?.[descriptor.element]) throw new Error('A chave XML diverge do mapa componentKeys do inventário.');
    const componentDeclaredStyles = inventory.componentStyles?.[descriptor.key] ?? [];
    if (!Array.isArray(componentDeclaredStyles) || JSON.stringify([...componentDeclaredStyles].sort()) !== JSON.stringify(descriptor.styles.map(stripBase).sort())) throw new Error('Estilos do XML divergem do inventário (componentStyles).');
  } else throw new Error('Publicador XML aceita apenas pacotes de módulo ou componente.');
  const runtime = files.filter(file => /\.m?js$/i.test(file.name));
  if (!runtime.length || runtime.some(file => !file.contentType.includes('javascript'))) throw new Error('MIME JavaScript incoerente.');
  if (files.some(file => file.name.endsWith('.css') && file.contentType !== 'text/css')) throw new Error('MIME CSS incoerente.');
  if (files.some(file => file.name.endsWith('.xml') && file.contentType !== 'application/xml')) throw new Error('MIME XML incoerente.');
  const indexed = new Set(inventory.files.map(file => file.path));
  for (const file of descriptor.requiredFiles) if (!indexed.has(file)) throw new Error(`Arquivo XML declarado ausente do inventário: ${file}`);
  const packageName = relative(dirname(root), root).split(sep).join('/');
  const receiptPath = join(PROJECT, 'tmp', `publish-xml-${descriptor.key}-${descriptor.version}-${Date.now()}.json`);
  const hostFile = { name: 'host-config.json', bytes: hostBytes, sha256: digest(hostBytes), contentType: 'application/json' };
  files.push(hostFile);
  return { base, inventory, inventoryHash: digest(inventoryBytes), files, descriptor, hostConfig, packageName, receiptPath };
}

const equalBytes = (left, right) => Buffer.from(left).equals(Buffer.from(right));
async function verifyRemote({ transfer, packageInfo, expectedAbsent, initialTree }) {
  const tree = initialTree ?? await transfer.tree(packageInfo.base);
  const wanted = new Set(packageInfo.files.map(file => `${packageInfo.base}/${file.name}`.toLowerCase()));
  const extras = tree.files.filter(path => !wanted.has(path.toLowerCase()));
  const missing = packageInfo.files.filter(file => !tree.files.some(path => path.toLowerCase() === `${packageInfo.base}/${file.name}`.toLowerCase()));
  if (expectedAbsent) {
    if (tree.exists || tree.files.length || tree.folders.length) throw new Error('Base parcial ou existente; publicação exclusiva recusada.');
    return;
  }
  if (extras.length) throw new Error(`Release existente contém arquivo extra: ${extras[0]}`);
  if (missing.length) throw new Error(`Release existente está incompleta: ${missing[0].name}`);
  for (const file of packageInfo.files) {
    const result = await transfer.read(packageInfo.base, file.name);
    const actual = Buffer.from(result.base64, 'base64');
    const actualMime = String(result.contentType).split(';')[0].trim().toLowerCase();
    if (!equalBytes(actual, file.bytes) || digest(actual) !== file.sha256) throw new Error(`Readback diverge: ${file.name}`);
    if (!acceptableRemoteMime(file.contentType, actualMime)) throw new Error(`MIME remoto divergente: ${file.name} (${actualMime || 'ausente'}; esperado ${file.contentType})`);
    if (file.name.endsWith('.xml')) parseJoomlaManifest(new TextDecoder('utf-8', { fatal: true }).decode(actual), { baseUrl: packageInfo.base, manifestPath: file.name, strictMetadata: true });
  }
  return tree;
}

export async function publishXmlModulePackage({ args, transferFactory, now = Date.now, writeReceipt = writeFile, mkdirTmp = mkdir } = {}) {
  const packageRoot = resolve(PROJECT, args.package);
  if (!within(resolve(PROJECT, 'tmp'), packageRoot) || packageRoot === resolve(PROJECT, 'tmp')) throw new Error('--package deve ficar dentro de tmp/.');
  const packageInfo = await readPackage(packageRoot);
  if (args.web !== packageInfo.base.split('/SiteAssets/')[0] && !packageInfo.base.startsWith(`${args.web}/SiteAssets/`)) throw new Error('--web diverge do destino derivado do inventário.');
  if (args['dry-run']) {
    console.log(`Destino imutável: ${packageInfo.base}`);
    for (const file of packageInfo.files) console.log(`ENVIARIA ${file.name} (${file.bytes.length} bytes, ${file.sha256}, ${file.contentType})`);
    console.log(`Inventário SHA-256: ${packageInfo.inventoryHash}`);
    return { dryRun: true, base: packageInfo.base, files: packageInfo.files };
  }
  const transfer = await transferFactory({ web: args.web, session: args.session, rpc: args.rpc, expectedOrigin: args['expected-origin'] });
  let first;
  try { first = await transfer.tree(packageInfo.base); }
  catch (error) { if (!String(error?.message).includes('-> 404')) throw error; first = { folders: [], files: [] }; }
  if (args['verify-existing']) {
    await verifyRemote({ transfer, packageInfo, expectedAbsent: false, initialTree: first });
  } else {
    if (first.exists || first.files.length || first.folders.length) throw new Error('Base do pacote já existe; use --verify-existing para somente conferir uma release completa.');
    if (typeof transfer.createBaseExclusive !== 'function') throw new Error('Transporte não oferece reserva exclusiva da pasta-base.');
    await transfer.createBaseExclusive(packageInfo.base);
    await transfer.ensureFolders(packageInfo.base, packageInfo.files.map(file => file.name));
    let uploaded = 0;
    try {
      for (const file of packageInfo.files) {
        await transfer.upload(packageInfo.base, [file]);
        uploaded += 1;
      }
      await verifyRemote({ transfer, packageInfo, expectedAbsent: false });
    } catch (error) { throw new Error(`Publicação não verificada após ${uploaded}/${packageInfo.files.length} arquivos; preservar a base parcial e não ativar. ${error.message}`); }
  }
  await mkdirTmp(join(PROJECT, 'tmp'), { recursive: true });
  const receipt = { format: 'minijoomla-xml-module-publication-receipt-v1', base: packageInfo.base, key: packageInfo.descriptor.key,
    version: packageInfo.descriptor.version, inventoryHash: packageInfo.inventoryHash, verifiedAt: new Date(now()).toISOString(),
    files: packageInfo.files.map(({ name, bytes, sha256, contentType }) => ({ path: name, bytes: bytes.length, sha256, contentType })) };
  await writeReceipt(packageInfo.receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'wx' });
  console.log('Readback completo: bytes, SHA-256 e MIME conferidos.');
  console.log(`Próximo comando: colar ${join(packageRoot, 'host-config.json')} em Administrator.aspx#/installer/roots e aprovar Verificar e adicionar raiz.`);
  console.log(`Recibo: ${packageInfo.receiptPath}`);
  return { dryRun: false, verified: true, receiptPath: packageInfo.receiptPath, base: packageInfo.base };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const packageRoot = resolve(args.package);
  args.package = relative(PROJECT, packageRoot).split(sep).join('/');
  const transferFactory = async options => {
    const bridge = createSharePointBrowserBridge({ web: options.web, session: options.session, rpcPort: options.rpc, expectedOrigin: options.expectedOrigin });
    return createSharePointPackageTransfer({ web: options.web, browser: bridge.browser });
  };
  await publishXmlModulePackage({ args, transferFactory });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(`publish-xml-module-package: ${error.message}`); process.exitCode = 1; });
