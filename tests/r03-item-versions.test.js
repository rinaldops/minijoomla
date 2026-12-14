import assert from 'node:assert/strict';
import { createSharePointItemVersionsPort } from '../src/libraries/minijoomla/infrastructure/sharepoint-item-versions.js';
import sanitizedFixture from './fixtures/r03/r03-versions-fixture.sanitized.json' with { type: 'json' };
import typedFixture from './fixtures/r03/r03-typed-fixture.sanitized.json' with { type: 'json' };

const LIST = '12345678-1234-4234-8234-123456789abc';

export async function runR03ItemVersionsTests() {
  {
    const requests = [];
    const fixturePort = createSharePointItemVersionsPort({ transport: { webUrl: '/sites/demo', async request(path, options) { requests.push({ path, options }); return { status: 200, data: { value: sanitizedFixture.versions } }; } }, webUrl: '/sites/demo', listId: LIST });
    const fixturePage = await fixturePort.list(1);
    assert.equal(fixturePage.metadataConfirmed, true);
    assert.equal(fixturePage.fieldValuesConfirmed, false);
    assert.equal(fixturePage.valueTypesConfirmed, false);
    assert.equal(fixturePage.paginationObserved, false);
    assert.equal(fixturePage.items[0].isCurrentVersion, true);
    assert.equal(fixturePage.items[0].author, null); // metadata-only fixture contains a redacted author token, not a lookup object
    assert.equal(fixturePage.items[0].created, '<redacted-date>');
    assert.equal(fixturePage.items.length, 4); // fixture is an initial observation, not retention limit
    assert.equal(fixturePort.provisional, true); // field-value/type and full-metadata coverage remain open
    assert.equal(fixturePage.paginationObserved, false); // tenant did not return a continuation link
    assert.equal(fixturePage.items.length, sanitizedFixture.versions.length); // no MajorVersionLimit-based client truncation
    const details = createSharePointItemVersionsPort({ transport: { webUrl: '/sites/demo', async request(path, options) { requests.push({ path, options }); return { status: 200, data: { VersionId: 512, VersionLabel: '1.0', IsCurrentVersion: false, Title: 'synthetic', Fase0Marker: 'baseline', Author: { LookupId: 17, LookupValue: 'Sanitized Person', Email: 'private@example.invalid' }, ID: 1, Created: '<redacted-date>', Modified: '<redacted-date>' } }; } }, webUrl: '/sites/demo', listId: LIST });
    const version = await details.fields(1, 512);
    assert.deepEqual(Object.keys(version).sort(), ['Fase0Marker', 'Title']);
    assert.equal(requests.every(({ options }) => options.method === 'GET'), true);
  }
  {
    const typedWire = Object.fromEntries(typedFixture.fields.map(({ internalName, value }) => [internalName, value]));
    const port = createSharePointItemVersionsPort({ transport: { webUrl: '/sites/demo', async request() { return { status: typedFixture.status, data: { VersionId: 1024, VersionLabel: '2.0', IsCurrentVersion: false, ...typedWire, Author: { LookupId: 456, LookupValue: 'Safe Display Name', Email: 'pii@example.invalid' }, ID: typedFixture.itemId, Created: '2026-12-13T19:00:00Z', Modified: '2026-12-13T19:00:00Z' } }; } }, webUrl: '/sites/demo', listId: LIST });
    const values = await port.fields(typedFixture.itemId, 1024);
    assert.deepEqual({ ...values }, typedWire);
    assert.ok(!Object.keys(values).some(key => /^(?:ID|Author|Created|Modified|ETag)$/i.test(key)));
    assert.equal(port.metadataConfirmed, true);
    assert.equal(port.valueTypesConfirmed, false); // probe field types don't certify every production article mapping
  }
  {
    for (const [optionWeb, transportWeb, expectedWeb] of [['/', '', ''], ['', '/', ''], ['/', '/', ''], ['', '', '']]) {
      const rootCalls = [];
      const rootPort = createSharePointItemVersionsPort({
        transport: { webUrl: transportWeb, origin: 'https://tenant.test', async request(path, options) { rootCalls.push({ path, options }); return { status: 200, data: { value: [] } }; } },
        webUrl: optionWeb, listId: LIST
      });
      await rootPort.list(9);
      assert.match(rootCalls[0].path, new RegExp(`^${expectedWeb.replace(/[.*+?^${}()|[\\]\\]/g, '\\\\$&')}/_api/web/lists`));
      assert.equal(rootCalls[0].options.method, 'GET');
    }
    for (const [optionWeb, transportWeb] of [['/sites/one', '/sites/two'], ['/', '/sites/demo'], ['/sites/demo', '/']]) {
      assert.throws(() => createSharePointItemVersionsPort({ transport: { webUrl: transportWeb, async request() {} }, webUrl: optionWeb, listId: LIST }), /diverge/);
    }
    const rootCalls = [];
    const rootPort = createSharePointItemVersionsPort({ transport: { webUrl: '', origin: 'https://tenant.test', async request(path) { rootCalls.push(path); return { status: 200, data: { value: [] } }; } }, webUrl: '/', listId: LIST });
    const rootFirst = await rootPort.list(9);
    assert.equal(rootFirst.nextLink, null);
    await assert.rejects(rootPort.list(9, { nextLink: 'https://evil.test/_api/web/items(9)/versions?$skip=1' }), /Origem/);
    await assert.rejects(rootPort.list(9, { nextLink: '/elsewhere/_api/web/lists(guid\'12345678-1234-4234-8234-123456789abc\')/items(9)/versions?$skip=1' }), /Caminho/);
    assert.equal(rootCalls.length, 1); // rejected continuations never reach transport
  }
  const calls = [];
  const pages = [
    { status: 200, data: { value: [{ VersionId: 3, VersionLabel: '3.0', IsCurrentVersion: true, Created: '2026-01-03', Author: { LookupId: 19, LookupValue: '<img onerror=x>', Email: 'private@example.invalid' } }], '@odata.nextLink': '/sites/demo/_api/web/lists(guid\'12345678-1234-4234-8234-123456789abc\')/items(9)/versions?$skiptoken=1' } },
    { status: 200, data: { value: [{ VersionId: 2, VersionLabel: '2.0', IsCurrentVersion: false }] } }
  ];
  const transport = {
    webUrl: '/sites/demo', origin: 'https://tenant.test',
    async request(path, options) { calls.push({ path, options }); return pages.shift(); }
  };
  const port = createSharePointItemVersionsPort({ transport, webUrl: '/sites/demo', listId: LIST });
  const first = await port.list(9);
  assert.equal(first.items[0].id, '3');
  assert.equal(first.items[0].author, '<img onerror=x>'); // label only; lookup ID/email remain private
  assert.equal(first.items[0].isCurrentVersion, true); // explicit wire flag survives adapter unchanged
  assert.equal(first.metadataConfirmed, true);
  assert.equal(first.fieldValuesConfirmed, false);
  assert.ok(first.nextLink);
  const second = await port.list(9, { nextLink: first.nextLink });
  assert.equal(second.items[0].id, '2');
  assert.equal(second.items[0].isCurrentVersion, false); // false is data, not absence
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.options.method === 'GET'));
  assert.match(calls[0].path, /items\(9\)\/versions/);

  await assert.rejects(port.list(9, { nextLink: 'https://evil.test/sites/demo/_api/web/x?$skip=1' }), /Origem|Caminho/);
  await assert.rejects(port.list(9, { nextLink: '/sites/demo/_api/web/other?$skip=1' }), /Caminho/);
  await assert.rejects(port.list(0), /itemId/);

  const missing = createSharePointItemVersionsPort({ transport: { webUrl: '/sites/demo', async request() { return { status: 404, data: {} }; } }, webUrl: '/sites/demo', listId: LIST });
  await assert.rejects(missing.list(9), error => error.name === 'DataError' && error.cause?.status === 404);
  const incomplete = createSharePointItemVersionsPort({ transport: { webUrl: '/sites/demo', async request() { return { status: 200, complete: false, data: { value: [] } }; } }, webUrl: '/sites/demo', listId: LIST });
  await assert.rejects(incomplete.list(9), error => error.name === 'DataError');

  const fieldCalls = [];
  const fields = createSharePointItemVersionsPort({ transport: { webUrl: '/sites/demo', async request(path, options) { fieldCalls.push({ path, options }); return { status: 200, data: { VersionId: 512, VersionLabel: '1.0', IsCurrentVersion: false, Title: 'Título', Fase0Marker: 'baseline', ID: 9, Created: 'x' } }; } }, webUrl: '/sites/demo', listId: LIST });
  assert.equal(fields.metadataConfirmed, true);
  const values = await fields.fields(9, '2.0');
  assert.equal(values.Title, 'Título');
  assert.equal(values.Fase0Marker, 'baseline');
  assert.ok(!Object.hasOwn(values, 'IsCurrentVersion'));
  assert.ok(!Object.hasOwn(values, 'ID'));
  assert.ok(!Object.hasOwn(values, 'Created'));
  assert.match(fieldCalls[0].path, /items\(9\)\/versions\(2\.0\)$/); // phase-0 confirmed item endpoint, not /fields definitions
  assert.equal(fieldCalls[0].options.method, 'GET');
  const listPathCalls = [];
  const listPathPort = createSharePointItemVersionsPort({ transport: { webUrl: '/sites/demo', async request(path, options) { listPathCalls.push({ path, options }); return { status: 200, data: { value: [] } }; } }, webUrl: '/sites/demo', listPath: "lists/getbytitle('MiniJoomlaArticles')" });
  await listPathPort.list(9);
  assert.equal(listPathCalls.length, 1); // no remote metadata lookup
  assert.match(listPathCalls[0].path, /_api\/web\/lists\/getbytitle\('MiniJoomlaArticles'\)\/items\(9\)\/versions/);
  assert.equal(listPathCalls[0].options.method, 'GET');
  assert.throws(() => createSharePointItemVersionsPort({ transport: { webUrl: '/sites/demo', async request() {} }, webUrl: '/sites/demo', listPath: 'lists/../items' }), /listPath/);
  console.log('R03 item versions checks: 1 passed (GET-only fixtures; provisional SharePoint payload adapters).');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) await runR03ItemVersionsTests();
