import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseXml } from '../src/libraries/vendor/parse-xml/parse-xml.js';
import { parseJoomlaManifest } from '../src/libraries/minijoomla/application/joomla-manifest.js';

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const elements = (node, name) => (node?.children ?? []).filter((entry) => entry.type === 'element' && entry.name === name);

// Metadata only: manifests are parsed as data and module code is never imported.
export function metadataFromManifests(manifests) {
  const types = [];
  let advanced;
  const keys = new Set();
  const orders = new Set();
  for (const { folder, bytes } of [...manifests].sort((a, b) => a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0)) {
    if (!/^mod_[a-z0-9_]+$/.test(folder)) throw new Error('Nome de pasta de módulo inválido.');
    const descriptor = parseJoomlaManifest(bytes, { baseUrl: '/native', manifestPath: `modules/${folder}/${folder}.xml`, strictMetadata: true });
    const rootNode = parseXml(typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes)).root;
    const orderText = rootNode.attributes['mj:order'];
    if (!/^(0|[1-9][0-9]*)$/.test(orderText ?? '') || !Number.isSafeInteger(Number(orderText)) || orders.has(Number(orderText))) throw new Error(`Ordem de módulo inválida ou duplicada: ${folder}`);
    const order = Number(orderText);
    orders.add(order);
    const config = elements(rootNode, 'config');
    const fields = config.length === 1 ? elements(config[0], 'fields') : [];
    const sets = fields.length === 1 ? elements(fields[0], 'fieldset') : [];
    if (descriptor.key !== folder || keys.has(descriptor.key) || fields[0]?.attributes.name !== 'params' || sets.length !== 2 || sets[0].attributes.name !== 'basic' || sets[1].attributes.name !== 'advanced' || elements(fields[0], 'field').length || !sets[0].attributes.label) {
      throw new Error(`Estrutura ou identidade de módulo inválida: ${folder}`);
    }
    keys.add(descriptor.key);
    const basicCount = elements(sets[0], 'field').length;
    const shared = descriptor.params.slice(basicCount);
    if (advanced && JSON.stringify(advanced) !== JSON.stringify(shared)) throw new Error(`Parâmetros avançados divergentes: ${folder}`);
    advanced = shared;
    types.push({ order, type: { key: descriptor.key, title: sets[0].attributes.label, description: JSON.parse(descriptor.manifestJson).description, params: descriptor.params.slice(0, basicCount), builtin: true } });
  }
  if (!types.length) throw new Error('Nenhum manifesto nativo encontrado.');
  types.sort((a, b) => a.order - b.order);
  return { types: types.map((entry) => entry.type), advanced };
}

export function nativeModuleMetadata(root = join(PROJECT, 'src', 'modules')) {
  const folders = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^mod_[a-z0-9_]+$/.test(entry.name))
    .map((entry) => entry.name);
  return metadataFromManifests(folders.map((folder) => ({ folder, bytes: readFileSync(join(root, folder, `${folder}.xml`)) })));
}

export function serializeNativeModuleMetadata(root) {
  return `${JSON.stringify(nativeModuleMetadata(root), null, 2)}\n`;
}

export function nativeModuleArtifact(root) {
  const { types, advanced } = nativeModuleMetadata(root);
  return `// Generated from src/modules/mod_*/mod_*.xml. Run node scripts/native-module-metadata.js --write.\nexport const GENERATED_NATIVE_TYPES = ${JSON.stringify(types, null, 2)};\nexport const GENERATED_ADVANCED_PARAMS = ${JSON.stringify(advanced, null, 2)};\n`;
}

export function assertNativeModuleArtifact(sourceRoot = join(PROJECT, 'src')) {
  const actual = readFileSync(join(sourceRoot, 'libraries/minijoomla/application/native-module-catalog.generated.js'), 'utf8');
  if (actual !== nativeModuleArtifact(join(sourceRoot, 'modules'))) throw new Error('Catálogo nativo desatualizado; execute node scripts/native-module-metadata.js --write.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const action = process.argv[2];
  if (action === '--write') writeFileSync(join(PROJECT, 'src/libraries/minijoomla/application/native-module-catalog.generated.js'), nativeModuleArtifact(), 'utf8');
  else if (action === '--check') assertNativeModuleArtifact();
  else if (action === undefined) process.stdout.write(serializeNativeModuleMetadata());
  else throw new Error('Uso: node scripts/native-module-metadata.js [--write|--check]');
}
