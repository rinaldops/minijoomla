import { sha256 } from '../application/joomla-discovery.js';

const quote = value => encodeURIComponent(value.replaceAll("'", "''"));

export function createSharePointExtensionImportStorage({ webUrl, libraryPath, transport, mutationTransportFactory, fileClient } = {}) {
  const api = `${webUrl === '/' ? '' : webUrl}/_api/web`;
  const parent = `${libraryPath}/extension-packages`;
  const folder = path => `${api}/GetFolderByServerRelativePath(decodedurl='${quote(path)}')`;
  const file = path => `${api}/GetFileByServerRelativePath(decodedurl='${quote(path)}')/$value`;

  async function publish(root, files, { isCurrent } = {}) {
    if (!/^[a-f0-9]{64}$/.test(root.inventoryHash) || root.baseUrl !== `${parent}/${root.inventoryHash}`) {
      throw new TypeError('Destino da extensão inválido.');
    }
    const guard = () => { if (isCurrent?.() !== true) throw new Error('A tela de importação foi encerrada.'); };
    const writer = mutationTransportFactory(guard);
    async function exists(path) {
      try {
        const response = await transport.request(`${folder(path)}/Exists`, { method: 'GET' });
        const data = response.data?.d ?? response.data;
        const result = data?.value ?? data?.Exists;
        if (typeof result !== 'boolean') throw new Error('O SharePoint não confirmou a pasta da extensão.');
        return result;
      } catch (error) { if (error.status === 404) return false; throw error; }
    }
    async function ensure(path) {
      guard();
      if (await exists(path)) return;
      guard();
      await writer.request(`${api}/Folders/AddUsingPath(decodedurl='${quote(path)}')`, { method: 'POST' });
      if (!await exists(path)) throw new Error('A pasta da extensão ainda não pôde ser confirmada.');
    }
    async function read(path, maxResponseBytes) {
      try {
        const response = await transport.request(file(path), { method: 'GET', responseType: 'binary', maxResponseBytes });
        return response.data;
      } catch (error) { if (error.status === 404) return null; throw error; }
    }
    await ensure(parent);
    await ensure(root.baseUrl);
    const folders = new Set();
    for (const entry of files) {
      let path = root.baseUrl;
      for (const part of entry.path.split('/').slice(0, -1)) {
        path += `/${part}`;
        folders.add(path);
      }
    }
    for (const path of folders) await ensure(path);
    const pending = [];
    for (const entry of files) {
      guard();
      const path = `${root.baseUrl}/${entry.path}`;
      const bytes = await read(path, entry.bytes.byteLength + 1);
      const hash = await sha256(entry.bytes);
      if (bytes === null) pending.push({ entry, path, hash });
      else if (await sha256(bytes) !== hash) throw new Error('A pasta contém um arquivo diferente do ZIP.');
    }
    for (const { entry, path, hash } of pending) {
      guard();
      const slash = path.lastIndexOf('/');
      await writer.request(`${folder(path.slice(0, slash))}/Files/AddUsingPath(decodedurl='${quote(path.slice(slash + 1))}',overwrite=false)`, {
        method: 'POST', body: entry.bytes, headers: { 'Content-Type': entry.contentType }
      });
      const bytes = await read(path, entry.bytes.byteLength + 1);
      if (bytes === null || await sha256(bytes) !== hash) throw new Error('O arquivo enviado ainda não pôde ser confirmado.');
    }
    guard();
  }
  return Object.freeze({ publish, fileClient });
}
