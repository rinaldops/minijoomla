import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createSharePointPackageTransfer } from '../scripts/sharepoint-package-transport.mjs';
import { acceptableRemoteMime } from '../scripts/publish-xml-module-package.mjs';

/*
 * Executa o codigo REAL que tree() envia ao navegador, numa VM, com fetch/call
 * em memoria. Em producao (27/11/2026) o SharePoint respondeu HTTP 200 com
 * Exists=false para a base ainda inexistente, e tree() recusava a publicacao
 * com 'Pasta do pacote inconsistente.'. So a base pode estar ausente; uma pasta
 * interna ausente continua sendo erro.
 */
const WEB = '/sites/example';
const BASE = `${WEB}/SiteAssets/minijoomla/extensions/example-module/0.2.0`;

// Resultados vem de outro realm (VM): normalizar antes de comparar.
const plain = async (promise) => JSON.parse(JSON.stringify(await promise));

function transferWith(existsFor, folders = {}) {
  return createSharePointPackageTransfer({ web: WEB, browser: async (code) => {
    const context = vm.createContext({
      q: (s) => "'" + String(s).replace(/'/g, "''") + "'",
      fetch: async (url) => {
        const path = decodeURIComponent(/decodedurl='([^']+)'/.exec(url)[1]).replace(/''/g, "'");
        const value = existsFor(path);
        if (value === 404) return { status: 404, ok: false, json: async () => ({}) };
        return { status: 200, ok: true, json: async () => ({ value }) };
      },
      call: async (path) => {
        const folder = decodeURIComponent(/decodedurl='([^']+)'/.exec(path)[1]).replace(/''/g, "'");
        const kind = path.includes(')/Folders?') ? 'folders' : 'files';
        return { body: { value: (folders[folder]?.[kind] ?? []) } };
      },
      Error, JSON, Array, Set, Promise, encodeURIComponent, decodeURIComponent
    });
    return vm.runInContext(`(async()=>{${code}\n})()`, context);
  } });
}

export async function runSharePointPackageTransportTests() {
  // Base inexistente respondida como 200/Exists=false: ausente, sem erro.
  assert.deepEqual(await plain(transferWith(() => false).tree(BASE)), { exists: false, folders: [], files: [] });
  // Base inexistente respondida como 404: tambem ausente.
  assert.deepEqual(await plain(transferWith(() => 404).tree(BASE)), { exists: false, folders: [], files: [] });
  // Base existente e vazia: exists true (o publicador recusa base vazia existente).
  assert.deepEqual(await plain(transferWith(() => true).tree(BASE)), { exists: true, folders: [], files: [] });
  // Pasta interna listada mas com Exists=false: inconsistencia, recusa.
  const inner = `${BASE}/media`;
  await assert.rejects(transferWith((path) => path === BASE ? true : false, { [BASE]: { folders: [{ Name: 'media', ServerRelativeUrl: inner }] } }).tree(BASE),
    /Pasta do pacote inconsistente/);
  // ensureFolders() nunca consulta caminhos acima do web (o SharePoint responde 400).
  const calls = [];
  const created = new Set([WEB, `${WEB}/SiteAssets`, `${WEB}/SiteAssets/minijoomla`, `${WEB}/SiteAssets/minijoomla/extensions`, `${WEB}/SiteAssets/minijoomla/extensions/example-module`, BASE]);
  const ensurer = createSharePointPackageTransfer({ web: WEB, browser: async (code) => {
    const context = vm.createContext({
      q: (s) => "'" + String(s).replace(/'/g, "''") + "'",
      call: async (path, init = {}) => {
        const target = decodeURIComponent(/decodedurl='([^']+)'/.exec(path)[1]).replace(/''/g, "'");
        calls.push(target);
        if (!target.startsWith(`${WEB}/`) && target !== WEB) throw new Error(path + ' -> 400 Server relative urls must start with SPWeb.ServerRelativeUrl');
        if (path.includes('/Exists')) return { body: { value: created.has(target) } };
        if (init.method === 'POST') { created.add(target); return { body: {} }; }
        return { body: {} };
      },
      Error, JSON, Array, Set, Promise, String, encodeURIComponent, decodeURIComponent
    });
    return vm.runInContext(`(async()=>{${code}\n})()`, context);
  } });
  await ensurer.ensureFolders(BASE, ['media/mod_x/css/x.css', 'modules/mod_x/module.js']);
  assert.ok(calls.every((target) => target === WEB || target.startsWith(`${WEB}/`)), 'nenhuma chamada acima do web');
  assert.ok(created.has(`${BASE}/media/mod_x/css`) && created.has(`${BASE}/modules/mod_x`), 'pastas internas criadas');
  console.log('ok - package transport ensureFolders(): percorre a base a partir do web e cria as pastas internas');
  // MIME remoto: equivalentes do SharePoint aceitos; CSS e JS continuam estritos.
  assert.equal(acceptableRemoteMime('application/xml', 'text/xml'), true);
  assert.equal(acceptableRemoteMime('application/xml', 'application/xml'), true);
  assert.equal(acceptableRemoteMime('application/javascript', 'text/javascript'), true);
  assert.equal(acceptableRemoteMime('text/css', 'text/css'), true);
  assert.equal(acceptableRemoteMime('text/css', 'text/plain'), false);
  assert.equal(acceptableRemoteMime('application/javascript', 'text/html'), false);
  assert.equal(acceptableRemoteMime('application/javascript', 'text/plain'), false);
  assert.equal(acceptableRemoteMime('application/xml', 'text/html'), false);
  console.log('ok - publisher MIME remoto: text/xml aceito para XML; CSS e JS estritos');
  // Base com resposta malformada ({}, null, string) nao e ausencia: recusa.
  for (const bogus of [undefined, null, 'false', 0]) {
    await assert.rejects(transferWith(() => bogus).tree(BASE), /Pasta do pacote inconsistente/, `Exists=${String(bogus)} recusado`);
  }
  // Web raiz ('/'): ensureFolders percorre a partir da raiz sem prefixo duplo.
  const rootCalls = [];
  const rootCreated = new Set(['/SiteAssets', '/SiteAssets/minijoomla', '/SiteAssets/minijoomla/extensions', '/SiteAssets/minijoomla/extensions/m', '/SiteAssets/minijoomla/extensions/m/1.0.0']);
  const rootEnsurer = createSharePointPackageTransfer({ web: '/', browser: async (code) => {
    const context = vm.createContext({
      q: (s) => "'" + String(s).replace(/'/g, "''") + "'",
      call: async (path, init = {}) => {
        const target = decodeURIComponent(/decodedurl='([^']+)'/.exec(path)[1]).replace(/''/g, "'");
        rootCalls.push(target);
        if (target.startsWith('//')) throw new Error(path + ' -> 400');
        if (path.includes('/Exists')) return { body: { value: rootCreated.has(target) } };
        if (init.method === 'POST') { rootCreated.add(target); return { body: {} }; }
        return { body: {} };
      },
      Error, JSON, Array, Set, Promise, String, encodeURIComponent, decodeURIComponent
    });
    return vm.runInContext(`(async()=>{${code}\n})()`, context);
  } });
  await rootEnsurer.ensureFolders('/SiteAssets/minijoomla/extensions/m/1.0.0', ['css/x.css']);
  assert.ok(rootCreated.has('/SiteAssets/minijoomla/extensions/m/1.0.0/css') && rootCalls.every((c) => !c.startsWith('//')), 'web raiz sem prefixo duplo');
  console.log('ok - package transport: web raiz aceito em ensureFolders; Exists malformado na base recusado');
  console.log('ok - package transport tree(): base ausente com 200/Exists=false ou 404 e tratada como ausente; pasta interna ausente continua recusada');
}
