import assert from 'node:assert/strict';
import { createSharePointExtensionMigrationJournal } from '../src/libraries/minijoomla/infrastructure/sharepoint-extension-migration-journal.js';

export async function runExtensionMigrationJournalTests() {
  const web = '/sites/example', libraryPath = `${web}/SiteAssets/minijoomla`, filePath = `${libraryPath}/extension-migrations/example.module.json`;
  let value = null, revision = 0, folder = false;
  const calls = [];
  const response = (data, status = 200) => ({ data, status, etag: value === null ? null : `"journal-${revision}"` });
  const request = async (url, options = {}) => {
    calls.push({ url, ...options });
    // Como o SharePoint real: AddUsingPath nao aceita corpo (400 "The parameter __metadata does not exist").
    if (url.includes('/folders/addusingpath')) { if (options.body !== undefined) throw Object.assign(new Error('The parameter __metadata does not exist in method AddUsingPath.'), { status: 400 }); if (folder) throw Object.assign(new Error('A file or folder with the name extension-migrations already exists.'), { status: 400 }); folder = true; return response(null, 200); }
    if (url.includes('/GetFolderByServerRelativePath')) {
      if (options.method === 'GET' && url.endsWith('/Exists')) return response({ value: folder });
      if (options.method === 'GET' && url.includes('/Files?')) return response({ value: [] });
      if (options.method === 'GET') { if (value === null) throw Object.assign(new Error('missing'), { status: 404 }); return response({ Exists: true, ServerRelativeUrl: filePath, ETag: `"journal-${revision}"` }); }
      if (options.method === 'POST') { assert.match(decodeURIComponent(url), /overwrite=false/); value = new TextDecoder().decode(options.body); revision += 1; return response(null, 201); }
    }
      if (url.includes('GetFileByServerRelativePath')) {
      if (value === null) throw Object.assign(new Error('missing'), { status: 404 });
      if (url.endsWith('/$value') && options.method === 'GET') return response(new TextEncoder().encode(value).buffer);
      if (url.endsWith('/$value') && options.method === 'POST') { if (options.headers['If-Match'] !== `"journal-${revision}"`) throw Object.assign(new Error('conflict'), { status: 412 }); value = new TextDecoder().decode(options.body); revision += 1; return response(null, 204); }
      if (options.method === 'DELETE') { if (options.etag !== `"journal-${revision}"`) throw Object.assign(new Error('conflict'), { status: 412 }); value = null; revision += 1; return response(null, 204); }
      return response({ Exists: true, ServerRelativeUrl: filePath, ETag: `"journal-${revision}"` });
    }
    throw new Error(`unexpected ${url}`);
  };
  const transport = { webUrl: web, request };
  const factory = guard => ({ request: async (url, options) => { guard(); return request(url, options); } });
  const journal = createSharePointExtensionMigrationJournal({ transport, webUrl: web, libraryPath, key: 'example.module', mutationTransportFactory: factory });
  assert.equal(await journal.read(), null);
  await journal.write({ schemaVersion: 1, status: 'partial' });
  assert.deepEqual(await journal.read(), { schemaVersion: 1, status: 'partial' });
  await journal.write({ schemaVersion: 1, status: 'done' });
  assert.deepEqual(await journal.read(), { schemaVersion: 1, status: 'done' });
  const conflictStore = createSharePointExtensionMigrationJournal({ transport, webUrl: web, libraryPath, key: 'example.module', mutationTransportFactory: factory });
  await conflictStore.read();
  revision += 1;
  await assert.rejects(conflictStore.write({ schemaVersion: 1, status: 'stale' }), error => error.code === 'concurrency-conflict');
  const update = calls.find(call => call.headers?.['If-Match']);
  assert.equal(update.headers['If-Match'], '"journal-1"');
  let active = false;
  const cancelled = createSharePointExtensionMigrationJournal({ transport, webUrl: web, libraryPath, key: 'example.module', mutationTransportFactory: factory });
  cancelled.setCurrent(() => active);
  const callCount = calls.length;
  await assert.rejects(cancelled.write({ schemaVersion: 1 }), /encerrada/);
  assert.equal(calls.length, callCount, 'isCurrent=false is checked before any transport request');
  assert.ok(calls.every(call => call.cache === 'no-store' || call.url.startsWith('/_api/web/')));
  // 2o modulo migrado (producao, 28/11/2026): a pasta ja existe e o AddUsingPath responderia 400; so cria quando falta.
  value = null; revision += 1;
  const second = createSharePointExtensionMigrationJournal({ transport, webUrl: web, libraryPath, key: 'example.module', mutationTransportFactory: factory });
  const before = calls.length;
  await second.write({ schemaVersion: 1, status: 'partial' });
  assert.deepEqual(await second.read(), { schemaVersion: 1, status: 'partial' });
  assert.ok(!calls.slice(before).some(call => call.url.includes('/folders/addusingpath')), 'pasta existente nao e recriada');
  console.log('extension migration journal: ETag, readback, criação exclusiva e abandono aprovados');
}
