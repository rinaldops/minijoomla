const MAX_BYTES = 256 * 1024;
const strongETag = value => typeof value === 'string' && /^"[^"\u0000-\u001f\u007f]{1,200}"$/.test(value);
const canonical = value => Array.isArray(value) ? `[${value.map(canonical).join(',')}]` : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}` : JSON.stringify(value);

/** One file per module key, using the extensions-host.json ETag/write protocol. */
export function createSharePointExtensionMigrationJournal({ transport, webUrl, libraryPath, key, mutationTransportFactory } = {}) {
  if (!transport || typeof transport.request !== 'function') throw new TypeError('transport.request indisponível.');
  if (typeof key !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(key)) throw new TypeError('Chave de módulo inválida.');
  const webPath = webUrl === '/' ? '' : webUrl;
  if (typeof webUrl !== 'string' || !webUrl.startsWith('/') || webUrl !== '/' && webUrl.endsWith('/') || typeof libraryPath !== 'string' || !libraryPath.startsWith(`${webPath}/SiteAssets/`)) throw new TypeError('Contexto do journal inválido.');
  if (typeof mutationTransportFactory !== 'function') throw new TypeError('Transporte de escrita com guarda obrigatório.');
  const filePath = `${libraryPath}/extension-migrations/${key}.json`;
  const api = `${webPath}/_api/web`, q = value => encodeURIComponent(value.replaceAll("'", "''"));
  const file = `${api}/GetFileByServerRelativePath(decodedurl='${q(filePath)}')`;
  let activeCurrent = undefined;
  let knownETag = null;
  function operation({ isCurrent } = {}) {
    const current = isCurrent ?? activeCurrent;
    const guard = () => { if (current && current() !== true) throw Object.assign(new Error('A tela foi encerrada.'), { code: 'stale-operation' }); };
    guard(); return { guard };
  }
  async function request(path, init, op) {
    op.guard();
    let client = transport;
    if (init.method !== 'GET') { client = mutationTransportFactory(op.guard); if (!client?.request) throw new TypeError('Transporte de escrita indisponível.'); }
    op.guard();
    const result = await client.request(path, { ...init, cache: 'no-store', ...(init.headers?.['IF-MATCH'] ? { etag: init.headers['IF-MATCH'] } : {}) });
    op.guard();
    if (!Number.isInteger(result?.status) || result.status < 200 || result.status >= 300) throw Object.assign(new Error('Operação do journal recusada.'), { status: result?.status, code: result?.status === 412 ? 'concurrency-conflict' : 'journal-request-failed' });
    return result;
  }
  async function readRaw(op) {
    let metadata;
    try { metadata = await request(`${file}?$select=Exists,ServerRelativeUrl,ETag`, { method: 'GET' }, op); }
    catch (error) { if (error.status === 404) return { value: null, etag: null }; throw error; }
    const record = metadata.data?.d ?? metadata.data;
    if (record?.Exists !== true || record.ServerRelativeUrl !== filePath) throw new Error('Journal ausente ou de caminho divergente.');
    const tag = metadata.etag ?? record.ETag;
    if (!strongETag(tag)) throw new Error('Journal sem ETag forte.');
    const content = await request(`${file}/$value`, { method: 'GET', responseType: 'binary', maxResponseBytes: MAX_BYTES }, op);
    if (content.etag && content.etag !== tag) throw new Error('Journal alterado durante a leitura.');
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(content.data);
    if (new TextEncoder().encode(raw).length > MAX_BYTES) throw new Error('Journal excede o limite permitido.');
    const verify = await request(`${file}?$select=Exists,ServerRelativeUrl,ETag`, { method: 'GET' }, op);
    const fresh = verify.data?.d ?? verify.data;
    if ((verify.etag ?? fresh?.ETag) !== tag) throw new Error('Journal alterado durante a leitura.');
    const parsed = JSON.parse(raw);
    return { value: parsed, etag: tag };
  }
  return Object.freeze({
    setCurrent(isCurrent) { if (typeof isCurrent !== 'function') throw new TypeError('isCurrent deve ser uma função.'); activeCurrent = isCurrent; },
    async read({ isCurrent } = {}) { const result = await readRaw(operation({ isCurrent })); knownETag = result.etag; return result.value; },
    async write(value, { isCurrent } = {}) {
      const op = operation({ isCurrent }), current = await readRaw(op);
      const encoded = value === null ? null : JSON.stringify(value);
      if (encoded !== null && (typeof encoded !== 'string' || new TextEncoder().encode(encoded).length > MAX_BYTES)) throw new TypeError('Journal excede o limite permitido.');
      if (current.value === null && encoded === null) { knownETag = null; return; }
      if (current.value === null) {
        const folder = `${api}/GetFolderByServerRelativePath(decodedurl='${q(`${libraryPath}/extension-migrations`)}')`;
        // Pasta existente (a partir do 2o modulo migrado): o SharePoint responde 400 "already exists" ao AddUsingPath
        // (producao, 28/11/2026), entao a pasta so e criada quando falta.
        let folderExists = false;
        try { const probe = await request(`${folder}/Exists`, { method: 'GET' }, op); const found = probe.data?.d ?? probe.data; folderExists = found?.Exists === true || found?.value === true; }
        catch (error) { if (error.status !== 404) throw error; }
        // AddUsingPath recebe o caminho na URL e nenhum corpo: o SharePoint recusa __metadata com 400 (producao, 27/11/2026).
        if (!folderExists) {
          try { await request(`${api}/folders/addusingpath(decodedurl='${q(`${libraryPath}/extension-migrations`)}')`, { method: 'POST' }, op); }
          catch (error) { if (error.status !== 409) throw error; }
        }
        op.guard();
        await request(`${folder}/Files/AddUsingPath(decodedurl='${q(`${key}.json`)}',overwrite=false)`, { method: 'POST', body: new TextEncoder().encode(encoded), headers: { 'Content-Type': 'application/json' } }, op);
      } else {
        if (!current.etag || !knownETag || current.etag !== knownETag) throw Object.assign(new Error('ETag do journal mudou; reabra a tela e confira antes de continuar.'), { code: 'concurrency-conflict' });
        if (encoded === null) {
          await request(file, { method: 'DELETE', headers: { 'IF-MATCH': current.etag } }, op);
          knownETag = null;
          if ((await readRaw(op)).value !== null) throw new Error('Limpeza do journal não foi confirmada.');
          return;
        }
        await request(`${file}/$value`, { method: 'POST', body: new TextEncoder().encode(encoded), etag: current.etag, headers: { 'X-HTTP-Method': 'PUT', 'If-Match': current.etag, 'Content-Type': 'application/json' } }, op);
      }
      const saved = await readRaw(op);
      if (!strongETag(saved.etag) || canonical(saved.value) !== canonical(value)) throw new Error('Readback do journal divergente.');
      knownETag = saved.etag;
    }
  });
}
