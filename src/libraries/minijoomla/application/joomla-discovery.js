import { ValidationError } from '../core/contracts.js';
import { NATIVE_MODULE_PACKAGES } from './module-catalog.js';
import { LEGACY_MODULE_KEYS } from './module-keys.js';
import { NATIVE_PLUGIN_KEYS, NATIVE_COMPONENT_KEYS } from './extension-input.js';
import { PLUGIN_GROUPS } from './extension-manifest.js';
import { BUILTIN_TEMPLATES as BUILTIN_TEMPLATE_KEYS } from './template-styles.js';
import { parseJoomlaManifest, manifestBytes, packageBase, packagePath, packageAsset, MAX_MANIFEST_BYTES, JOOMLA_PROFILE } from './joomla-manifest.js';

const NATIVE_FOLDERS = new Set(NATIVE_MODULE_PACKAGES.map((module) => module.folder));
/*
 * F1a (§4, item 4): as chaves ANTIGAS dos nativos continuam RESERVADAS na
 * descoberta — um pacote de terceiros não pode instalar um módulo que se
 * finja ser `articles-latest` (ou qualquer outro legado da tabela), pela
 * mesma razão de antes: o alias colidiria com um tipo nativo do núcleo.
 */
const NATIVE_KEYS = new Set([...NATIVE_MODULE_PACKAGES.map((module) => module.key), ...Object.keys(LEGACY_MODULE_KEYS)]);
const NATIVE_PLUGIN_ELEMENTS = new Set(NATIVE_PLUGIN_KEYS);
const BUILTIN_TEMPLATES = new Set(BUILTIN_TEMPLATE_KEYS);
// Componentes externos: chaves nativas de componente são reservadas — a
// convenção de pasta já exige com_*; um pacote não pode se chamar com_content.
const NATIVE_COMPONENT_ELEMENTS = new Set(NATIVE_COMPONENT_KEYS);
const HEX = /^[a-f0-9]{64}$/;
const failure = (message, code = 'discovery-conflict') => Object.assign(new ValidationError(message), { code });
const payload = (response) => response?.data ?? response;

/* Comparacao numerica de versao semver-like (0.9.0 < 0.10.0 < 1.0.0); null
 * quando o texto nao tem a forma x.y.z de tres inteiros. */
function semanticVersion(value) {
  // Estrito: `1..0`, ` 1.0.0` ou `1.0.0-rc` nao sao x.y.z (Number('') seria 0);
  // sem zeros a esquerda, para `00.2.0` nao virar uma versao "distinta" de `0.2.0`.
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(value)) return null;
  return value.split('.').map(Number);
}

function compareSemanticVersions(left, right) {
  const [majorA, minorA, patchA] = left;
  const [majorB, minorB, patchB] = right;
  return majorA !== majorB ? Math.sign(majorA - majorB) : minorA !== minorB ? Math.sign(minorA - minorB) : Math.sign(patchA - patchB);
}

export async function sha256(input) {
  const hash = await globalThis.crypto.subtle.digest('SHA-256', manifestBytes(input));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function listed(response) {
  const value = payload(response)?.value;
  if (!Array.isArray(value)) throw failure('Resposta de diretorio invalida.', 'discovery-read-error');
  return value;
}

function boundedBytes(response, max = MAX_MANIFEST_BYTES) {
  const bytes = manifestBytes(payload(response));
  if (bytes.byteLength > max) throw failure('Arquivo excede o limite de leitura.', 'discovery-limit');
  return bytes;
}

function normalizeRoot(root) {
  if (!root || typeof root.id !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(root.id)) throw new TypeError('Identificador da raiz invalido.');
  if (!root.files || !['listFolders', 'downloadFile'].every((method) => typeof root.files[method] === 'function')) throw new TypeError('Raiz XML requer cliente de diretorios e download.');
  const baseUrl = packageBase(root.baseUrl);
  const inventoryHash = root.inventoryHash ?? '';
  if (inventoryHash && !HEX.test(inventoryHash)) throw new TypeError('Hash do inventario invalido.');
  const discover = root.discover !== false;
  const configuration = JSON.stringify({ id: root.id, baseUrl, inventoryHash, immutable: root.immutable === true, discover });
  return Object.freeze({ id: root.id, baseUrl, inventoryHash, discover, immutable: root.immutable === true, files: root.files, configuration });
}

/** Files are read through injected ports; scan never imports code or writes. */
export function createJoomlaDiscoveryService({ roots = [], legacy = null, maxFolders = 500, maxCandidates = 200, timeoutMs = 60000 } = {}) {
  if (!Array.isArray(roots) || roots.length > 10) throw new TypeError('No maximo dez raizes XML.');
  for (const limit of [maxFolders, maxCandidates, timeoutMs]) if (!Number.isSafeInteger(limit) || limit < 1) throw new TypeError('Limites de descoberta invalidos.');
  const sources = roots.map(normalizeRoot);
  if (new Set(sources.map((root) => root.id)).size !== sources.length) throw new TypeError('Raizes duplicadas.');
  const approvals = new Map();
  const rootsById = new Map(sources.map((root) => [root.id, root]));

  async function operation(signal, run) {
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(new Error('Tempo de descoberta excedido.')), timeoutMs);
    const check = () => { if (controller.signal.aborted) throw failure('Descoberta cancelada ou tempo excedido.', 'discovery-aborted'); };
    try { check(); return await run(controller.signal, check); }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }

  async function read(root, path, signal, maxBytes = MAX_MANIFEST_BYTES) {
    const safe = packagePath(path);
    const slash = safe.lastIndexOf('/');
    return boundedBytes(await root.files.downloadFile({ folderPath: slash < 0 ? '' : safe.slice(0, slash), fileName: safe.slice(slash + 1), signal, maxBytes }), maxBytes);
  }

  async function scanReport({ signal } = {}) {
    approvals.clear();
    const entries = [];
    const issues = [];
    let visited = 0;
    return operation(signal, async (activeSignal, check) => {
      if (legacy) {
        try { entries.push(...await legacy.scan()); check(); }
        catch { issues.push({ rootId: 'legacy', error: 'Falha na leitura dos manifestos JSON legados.' }); }
      }

      // Scan one base folder (`modules` or `plugins/<group>`). The module
      // and plugin profiles differ only in folder naming/reserved aliases;
      // both share the same manifest parser, approval and conflict logic.
      // Names outside the expected shape are silently ignored (not a
      // candidate at all); names that match the shape but are reserved for
      // a native extension are also silently skipped; everything else that
      // fails the stricter per-prefix regex is reported as 'invalid'.
      // Each root can carry a single extension profile. A confirmed missing
      // folder is empty; permission, transport and listing failures still
      // make the scan incomplete.
      async function scanBase(root, basePath, { prefix, nameChars = 'a-z0-9_', isReservedFolder, isReservedKey, manifestPathFor }) {
        check();
        let folders;
        try {
          folders = listed(await root.files.listFolders({ folderPath: basePath, signal: activeSignal, maxItems: maxFolders }));
        } catch (error) {
          check();
          if (error?.status === 404) return;
          throw error;
        }
        check();
        for (const folder of folders) {
          check();
          if (++visited > maxFolders) throw failure('Limite de pastas atingido.', 'discovery-limit');
          if (typeof folder?.Name !== 'string' || !folder.Name.startsWith(prefix)) continue;
          if (!new RegExp(`^${prefix}[${nameChars}]+$`).test(folder.Name)) {
            entries.push({ key: folder.Name, title: folder.Name, type: null, entryPointUrl: null, status: 'invalid', error: `Nome de pasta deve seguir ${prefix}nome com letras minusculas e underscores.` });
            continue;
          }
          if (isReservedFolder(folder.Name)) continue;
          if (entries.length >= maxCandidates) throw failure('Limite de candidatos atingido.', 'discovery-limit');
          const manifestPath = manifestPathFor(folder.Name);
          try {
            const bytes = await read(root, manifestPath, activeSignal);
            check();
            const descriptor = parseJoomlaManifest(bytes, { baseUrl: root.baseUrl, manifestPath });
            if (isReservedKey(descriptor.key)) throw failure('Alias reservado para extensao nativa.', 'unsupported-extension');
            const fingerprint = await sha256(bytes);
            const candidateId = await sha256(`${root.configuration}\n${manifestPath}\n${fingerprint}`);
            const entry = { ...descriptor, sourceRootId: root.id, baseUrl: root.baseUrl, manifestPath, fingerprint, candidateId,
              discoveredFrom: packageAsset(root.baseUrl, manifestPath), status: 'ready', error: null };
            if (!root.immutable || !root.inventoryHash) {
              entry.status = 'unapproved';
              entry.error = 'Pacote encontrado; configure raiz imutavel e hash do inventario para instalar.';
            } else approvals.set(candidateId, { rootId: root.id, manifestPath, fingerprint, key: descriptor.key });
            entries.push(entry);
          } catch (error) {
            check();
            entries.push({ key: folder.Name, title: folder.Name, type: null, entryPointUrl: null, sourceRootId: root.id,
              discoveredFrom: packageAsset(root.baseUrl, manifestPath), status: error.code === 'unsupported-extension' ? 'unsupported' : 'invalid', error: error.message });
          }
        }
      }

      for (const root of sources) {
        if (!root.discover) continue;
        try {
          await scanBase(root, 'modules', {
            prefix: 'mod_',
            isReservedFolder: (name) => NATIVE_FOLDERS.has(name),
            isReservedKey: (key) => NATIVE_KEYS.has(key),
            manifestPathFor: (name) => `modules/${name}/${name}.xml`
          });
          for (const group of PLUGIN_GROUPS) {
            await scanBase(root, `plugins/${group}`, {
              prefix: '',
              isReservedFolder: (name) => NATIVE_PLUGIN_ELEMENTS.has(name),
              isReservedKey: (key) => NATIVE_PLUGIN_ELEMENTS.has(key),
              manifestPathFor: (name) => `plugins/${group}/${name}/${name}.xml`
            });
          }
          // Component externo (CONTRATO-COMPONENTES-EXTERNOS §2.1): base
          // OPCIONAL components/com_<elemento>, mesma disciplina das demais —
          // lê apenas XML, nunca importa JS.
          await scanBase(root, 'components', {
            prefix: 'com_',
            isReservedFolder: (name) => NATIVE_COMPONENT_ELEMENTS.has(name),
            isReservedKey: (key) => NATIVE_COMPONENT_ELEMENTS.has(key),
            manifestPathFor: (name) => `components/${name}/${name}.xml`
          });
          await scanBase(root, 'templates', {
            prefix: '', nameChars: 'a-z0-9_-',
            isReservedFolder: (name) => BUILTIN_TEMPLATES.has(name),
            isReservedKey: (key) => BUILTIN_TEMPLATES.has(key),
            manifestPathFor: (name) => `templates/${name}/templateDetails.xml`
          });
        } catch (error) {
          check();
          issues.push({ rootId: root.id, error: error.message });
        }
      }
      const byIdentity = new Map();
      for (const entry of entries) {
        const token = entry.key;
        if (!byIdentity.has(token)) byIdentity.set(token, []);
        byIdentity.get(token).push(entry);
      }
      const superseded = [];
      const removals = new Set();
      for (const group of byIdentity.values()) if (group.length > 1) {
        // Exactly one legacy JSON and one XML module candidate are a supported
        // migration pair. Multiple XML roots or duplicate legacy records stay
        // conflicts and remove every candidate approval.
        const migrationPair = group.length === 2 && group.every(entry => entry.type === 'Module')
          && group.filter(entry => entry.candidateId).length === 1
          && group.filter(entry => !entry.candidateId).length === 1;
        if (migrationPair) continue;
        // XML version evolution across roots: every entry is an approved XML
        // module candidate of one identity with distinct x.y.z versions. The
        // newest stays the candidate; the others are reported superseded
        // (approval revoked, entry hidden) so "Atualizar" has exactly one
        // target, while rootsById keeps verifyRevision alive for the older
        // registered root.
        const versions = group.map((entry) => ({ entry, semantic: semanticVersion(entry.version) }));
        const versionEvolution = group.every((entry) => entry.candidateId && entry.type === 'Module' && entry.status === 'ready')
          && versions.every(({ entry, semantic }) => semantic !== null && entry.identity === group[0].identity)
          && new Set(group.map((entry) => entry.version)).size === group.length;
        if (versionEvolution) {
          const winner = versions.reduce((best, item) => compareSemanticVersions(item.semantic, best.semantic) > 0 ? item : best).entry;
          for (const { entry } of versions) if (entry !== winner) {
            approvals.delete(entry.candidateId);
            removals.add(entry);
            superseded.push({ key: entry.key, version: entry.version, rootId: entry.sourceRootId });
          }
          continue;
        }
        for (const item of group) {
          if (item.candidateId) approvals.delete(item.candidateId);
          item.status = 'conflict'; item.error = 'Identidade/chave encontrada em mais de um manifesto; selecione uma unica origem aprovada.';
        }
      }
      const entriesResolved = removals.size ? entries.filter((entry) => !removals.has(entry)) : entries;
      if (issues.length) for (const entry of entriesResolved) {
        if (entry.candidateId) approvals.delete(entry.candidateId);
        if (!entry.error) { entry.status = 'incomplete'; entry.error = 'Busca incompleta; resolva as falhas das raizes antes de instalar.'; }
      }
      return { entries: entriesResolved, issues, complete: issues.length === 0, roots: sources.map(({ id, baseUrl }) => ({ id, baseUrl })), superseded };
    });
  }

  async function verifyApproval(approval, signal) {
    const root = rootsById.get(approval.rootId);
    if (!root?.immutable || !root.inventoryHash) throw failure('Raiz do pacote nao aprovada.');
    return operation(signal, async (activeSignal, check) => {
      const xml = await read(root, approval.manifestPath, activeSignal);
      if (await sha256(xml) !== approval.fingerprint) throw failure('Manifesto alterado desde a descoberta; execute nova busca.');
      const descriptor = parseJoomlaManifest(xml, { baseUrl: root.baseUrl, manifestPath: approval.manifestPath });
      if (descriptor.key !== approval.key) throw failure('Identidade alterada desde a descoberta.');
      const inventoryBytes = await read(root, 'MANIFEST-SHA256.json', activeSignal);
      if (await sha256(inventoryBytes) !== root.inventoryHash) throw failure('Inventario do pacote difere do aprovado pelo host.');
      let inventory;
      try { inventory = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(inventoryBytes)); }
      catch { throw failure('Inventario JSON invalido.'); }
      if (inventory.format !== 'minijoomla-joomla-package-v1' || !Array.isArray(inventory.files) || inventory.files.length > 500 || !inventory.files.length) throw failure('Inventario de pacote nao suportado.');
      // Mapas de identidade/estilos por tipo declarado — switch EXPLÍCITO: um
      // descriptor de tipo desconhecido nunca herda mapas de outro (fim do
      // fallthrough que trataria um Component como Template, achado C2).
      let identityMap, stylesMap, identityElement;
      switch (descriptor.type) {
        case 'Module':
          identityMap = inventory.moduleKeys;
          stylesMap = inventory.moduleStyles;
          identityElement = descriptor.element;
          break;
        case 'Plugin':
          identityMap = inventory.pluginKeys;
          stylesMap = inventory.pluginStyles;
          identityElement = `${descriptor.group}/${descriptor.element}`;
          break;
        case 'Template':
          identityMap = inventory.templateKeys;
          stylesMap = inventory.templateStyles;
          identityElement = `${descriptor.client}/${descriptor.element}`;
          break;
        case 'Component':
          identityMap = inventory.componentKeys;
          stylesMap = inventory.componentStyles;
          identityElement = descriptor.element;
          break;
        default:
          throw failure('Inventario de pacote nao suportado para este tipo de extensao.');
      }
      if (!identityMap || !Object.hasOwn(identityMap, identityElement) || identityMap[identityElement] !== descriptor.key) throw failure('Identidade XML nao corresponde ao inventario aprovado.');
      const declaredStyles = stylesMap && Object.hasOwn(stylesMap, descriptor.key) ? stylesMap[descriptor.key] : [];
      if (!Array.isArray(declaredStyles) || JSON.stringify(declaredStyles.map((path) => packageAsset(root.baseUrl, path)).sort()) !== JSON.stringify([...descriptor.styles].sort())) throw failure('Estilos XML nao correspondem ao inventario aprovado.');
      const paths = new Map();
      const names = new Set();
      let total = 0;
      for (const file of inventory.files) {
        check();
        const path = packagePath(file?.path);
        if (names.has(path.toLowerCase()) || !HEX.test(file.sha256) || !Number.isSafeInteger(file.bytes) || file.bytes < 0 || (total += file.bytes) > 10 * 1024 * 1024) throw failure('Arquivo duplicado ou limites/hash invalidos no inventario.');
        names.add(path.toLowerCase());
        paths.set(path, file);
      }
      if (paths.get(approval.manifestPath)?.sha256 !== approval.fingerprint) throw failure('Manifesto nao consta do inventario aprovado.');
      for (const path of descriptor.requiredFiles) if (!paths.has(path)) throw failure(`Arquivo declarado nao empacotado: ${path}`);
      for (const folder of descriptor.requiredFolders) if (![...paths.keys()].some((path) => path.startsWith(folder))) throw failure(`Pasta declarada nao empacotada: ${folder}`);
      for (const [path, file] of paths) {
        const bytes = path === approval.manifestPath ? xml : await read(root, path, activeSignal, Math.min(file.bytes + 1, 10 * 1024 * 1024));
        check();
        if (bytes.byteLength !== file.bytes || await sha256(bytes) !== file.sha256) throw failure(`Integridade do arquivo divergente: ${path}`);
      }
      if (descriptor.type === 'Template') {
        return { ...descriptor, discoveredFrom: packageAsset(root.baseUrl, approval.manifestPath),
          miniJoomla: { profile: JOOMLA_PROFILE, rootId: root.id, fingerprint: approval.fingerprint, inventoryHash: root.inventoryHash, manifestPath: approval.manifestPath } };
      }
      const meta = JSON.parse(descriptor.manifestJson);
      if (descriptor.type === 'Component') meta.styles = [...descriptor.styles];
      meta.miniJoomla = { ...meta.miniJoomla, rootId: root.id, fingerprint: approval.fingerprint, inventoryHash: root.inventoryHash,
        ...(descriptor.type === 'Component' ? { styles: [...descriptor.styles] } : {}) };
      return { ...descriptor, manifestJson: JSON.stringify(meta) };
    });
  }

  async function verify(candidate, { signal, isCurrent } = {}) {
    const approval = approvals.get(candidate?.candidateId);
    if (!approval) throw failure('Candidato ausente ou obsoleto; execute nova descoberta.');
    const descriptor = await verifyApproval(approval, signal);
    if (isCurrent && isCurrent() !== true) throw failure('Tela encerrada durante a verificação do pacote XML.', 'discovery-aborted');
    return descriptor;
  }

  async function readManifest(candidate, { signal, isCurrent } = {}) {
    const approval = approvals.get(candidate?.candidateId);
    if (!approval) throw failure('Candidato ausente ou obsoleto; execute nova descoberta.');
    const root = rootsById.get(approval.rootId);
    return operation(signal, async (activeSignal, check) => {
      const bytes = await read(root, approval.manifestPath, activeSignal);
      check();
      if (isCurrent && isCurrent() !== true) throw failure('Tela encerrada durante a leitura da prévia.', 'discovery-aborted');
      if (await sha256(bytes) !== approval.fingerprint) throw failure('Manifesto alterado desde a descoberta; execute nova busca.');
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    });
  }

  async function verifyRevision(metadata, { signal } = {}) {
    const root = rootsById.get(metadata?.rootId);
    if (!root || root.inventoryHash !== metadata.inventoryHash || !HEX.test(metadata.fingerprint)) throw failure('Raiz anterior nao esta aprovada para reversao.');
    const descriptor = await verifyApproval({ rootId: root.id, manifestPath: metadata.manifestPath, fingerprint: metadata.fingerprint, key: metadata.key }, signal);
    return descriptor;
  }

  async function scan(options) { return (await scanReport(options)).entries; }
  async function scanUnregistered(registered, options) {
    const keys = new Set((registered ?? []).map((row) => row.key));
    return (await scan(options)).filter((entry) => !keys.has(entry.key));
  }
  return Object.freeze({ roots: sources, scanReport, scan, scanUnregistered, verify, verifyRevision, readManifest });
}
