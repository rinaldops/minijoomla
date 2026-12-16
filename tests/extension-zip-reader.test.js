import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readExtensionZip } from '../src/libraries/minijoomla/application/extension-zip-reader.js';

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) { crc ^= byte; for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(...items) {
  const encoder = new TextEncoder(), locals = [], centrals = [];
  let localOffset = 0;
  for (const [name, content] of items) {
    const n = encoder.encode(name), data = encoder.encode(content), crc = crc32(data);
    const local = new Uint8Array(30 + n.length + data.length), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x800, true); lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, n.length, true);
    local.set(n, 30); local.set(data, 30 + n.length); locals.push(local);
    const central = new Uint8Array(46 + n.length), cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 0x0314, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x800, true); cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, n.length, true); cv.setUint32(42, localOffset, true); central.set(n, 46); centrals.push(central);
    localOffset += local.length;
  }
  const localBytes = new Uint8Array(localOffset); let offset = 0; for (const item of locals) { localBytes.set(item, offset); offset += item.length; }
  const centralBytes = new Uint8Array(centrals.reduce((n, item) => n + item.length, 0)); offset = 0; for (const item of centrals) { centralBytes.set(item, offset); offset += item.length; }
  const end = new Uint8Array(22), ev = new DataView(end.buffer); ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, items.length, true); ev.setUint16(10, items.length, true); ev.setUint32(12, centralBytes.length, true); ev.setUint32(16, localBytes.length, true);
  const result = new Uint8Array(localBytes.length + centralBytes.length + end.length); result.set(localBytes); result.set(centralBytes, localBytes.length); result.set(end, localBytes.length + centralBytes.length); return result;
}

test('reads a regular stored file and preserves its path and bytes', async () => {
  const files = await readExtensionZip(zip(['com_td/site.xml', '<site/>']));
  assert.equal(new TextDecoder().decode(files.get('com_td/site.xml')), '<site/>');
});

test('rejects traversal, case clashes, and damaged payload CRC', async () => {
  await assert.rejects(readExtensionZip(zip(['../evil.txt', 'x'])), /unsafe path/);
  await assert.rejects(readExtensionZip(zip(['A.txt', '1'], ['a.txt', '2'])), /case-colliding/);
  const broken = zip(['a.txt', 'x']); broken[35] ^= 1;
  await assert.rejects(readExtensionZip(broken), /CRC mismatch/);
});
