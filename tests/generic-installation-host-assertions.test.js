import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const script = await readFile(new URL('../scripts/test-generic-installation-host.js', import.meta.url), 'utf8');

export async function runGenericInstallationHostAssertionsTests() {
  assert.match(script, /overlay-concurrent.*data:\s*\{\s*\.\.\.server\.extensionsOverlay,\s*etag:\s*'"overlay-concurrent"'/s, 'Consistent current metadata and body ETags are separately represented');
  assert.match(script, /Inconsistent metadata\/body ETags remain separately rejected/);
  assert.match(script, /\[data-roots-status\]/, 'Roots status is materialized');
  assert.match(script, /Configuração de raízes verificada/);
  assert.match(script, /\.discover, false/);
  assert.match(script, /Service receipt exposes the fresh ETag/);
  assert.match(script, /Synchronous write guard was exercised/);
  assert.match(script, /Public startup passes no mutationTransportFactory to the created port/);
  assert.match(script, /Embedded CSS is applied while an active extension instance renders after configuration timeout/);
  assert.match(script, /lateHostContinuation: \(\) => resolveDelayedImport\(\)/, 'Fixture promise resolves only when the host continuation after Promise.all executes');
  assert.match(script, /globalThis\.__lateHostContinuation\?\.\(\)/, 'The continuation marker runs after the awaited Promise.all in the host');
  assert.match(script, /await Promise\.race\(\[hostContinuation/, 'Late-import wait is bounded by an external deadline');
  assert.doesNotMatch(script, /delayedImportResolved/, 'Import resolution alone no longer settles the fixture promise');
  assert.doesNotMatch(script, /server\.extensionsOverlayETag = '"overlay-1"';\s*server\.extensionsOverlayETag = '"overlay-1"'/);
  console.log('ok - generic installation host assertions cover D.3.1-D.3.4 receipt, fallback CSS, public factory and late import');
}
