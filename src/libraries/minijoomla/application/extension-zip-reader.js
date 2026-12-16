const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 40 * 1024 * 1024;
const MAX_ENTRIES = 512;
const decoder = new TextDecoder('utf-8', { fatal: true });

function fail(message) { throw new TypeError(`Invalid extension ZIP: ${message}`); }
function u16(view, offset) { return view.getUint16(offset, true); }
function u32(view, offset) { return view.getUint32(offset, true); }
function bounds(bytes, offset, length, label) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset + length > bytes.length) fail(`truncated ${label}`);
}
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function decodeName(bytes, utf8) {
  if (!utf8 && bytes.some((byte) => byte > 0x7f)) fail('non-UTF-8 filename encoding');
  try { return decoder.decode(bytes); } catch { fail('invalid UTF-8 filename'); }
}
function validatePath(path, directory) {
  if (!path || path.includes('\\') || path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.includes('\0')) fail('unsafe path');
  const normalized = directory ? path.slice(0, -1) : path;
  const parts = normalized.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) fail('unsafe path segment');
}
async function inflateRaw(compressed) {
  if (typeof DecompressionStream !== 'function') fail('deflate is unavailable in this browser');
  let stream;
  try { stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw')); }
  catch { fail('deflate is unsupported in this browser'); }
  try { return new Uint8Array(await new Response(stream).arrayBuffer()); }
  catch { fail('invalid deflate stream'); }
}

/** Read a bounded ZIP package containing regular files and return their raw bytes by path. */
export async function readExtensionZip(input) {
  const bytes = input instanceof Uint8Array ? input : input instanceof ArrayBuffer ? new Uint8Array(input) : null;
  if (!bytes) throw new TypeError('ZIP input must be a Uint8Array or ArrayBuffer');
  if (!bytes.length || bytes.length > MAX_ARCHIVE_BYTES) fail('archive size limit exceeded');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const minEocd = Math.max(0, bytes.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= minEocd; i -= 1) {
    if (u32(view, i) === 0x06054b50 && i + 22 + u16(view, i + 20) === bytes.length) { eocd = i; break; }
  }
  if (eocd < 0) fail('end-of-central-directory record missing');
  if (u16(view, eocd + 4) || u16(view, eocd + 6) || u16(view, eocd + 8) !== u16(view, eocd + 10)) fail('multi-disk ZIP is unsupported');
  const count = u16(view, eocd + 10), centralSize = u32(view, eocd + 12), centralOffset = u32(view, eocd + 16);
  if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) fail('ZIP64 is unsupported');
  if (!count || count > MAX_ENTRIES) fail('entry count limit exceeded');
  bounds(bytes, centralOffset, centralSize, 'central directory');
  if (centralOffset + centralSize !== eocd) fail('unexpected data before central directory');

  const entries = [];
  const paths = new Set(), folded = new Set();
  let cursor = centralOffset, totalSize = 0;
  for (let index = 0; index < count; index += 1) {
    bounds(bytes, cursor, 46, 'central directory entry');
    if (u32(view, cursor) !== 0x02014b50) fail('invalid central directory entry');
    const madeBy = u16(view, cursor + 4), flags = u16(view, cursor + 8), method = u16(view, cursor + 10);
    const crc = u32(view, cursor + 16), compressedSize = u32(view, cursor + 20), size = u32(view, cursor + 24);
    const nameLen = u16(view, cursor + 28), extraLen = u16(view, cursor + 30), commentLen = u16(view, cursor + 32);
    const disk = u16(view, cursor + 34), external = u32(view, cursor + 38), localOffset = u32(view, cursor + 42);
    const recordLength = 46 + nameLen + extraLen + commentLen;
    bounds(bytes, cursor, recordLength, 'central directory entry fields');
    for (let extra = cursor + 46 + nameLen, end = extra + extraLen; extra < end;) {
      if (extra + 4 > end) fail('malformed central extra field');
      const tag = u16(view, extra), length = u16(view, extra + 2);
      if (extra + 4 + length > end) fail('malformed central extra field');
      if (tag === 0x0001 || tag === 0x7075) fail('ZIP64 or alternate filename encoding is unsupported');
      extra += 4 + length;
    }
    if (disk) fail('multi-disk entry is unsupported');
    if ((flags & 1) || (flags & ~0x0808)) fail('encrypted or unsupported ZIP flags');
    if (method !== 0 && method !== 8) fail('unsupported compression method');
    if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) fail('ZIP64 is unsupported');
    const name = decodeName(bytes.subarray(cursor + 46, cursor + 46 + nameLen), Boolean(flags & 0x800));
    const isDirectory = name.endsWith('/');
    validatePath(name, isDirectory);
    const unixMode = madeBy >>> 8 === 3 ? (external >>> 16) & 0xffff : 0;
    const fileType = unixMode & 0xf000;
    if (isDirectory || (fileType && fileType !== 0x8000)) {
      if (!isDirectory || (fileType && fileType !== 0x4000)) fail('non-regular entry');
      cursor += recordLength;
      continue;
    }
    if (paths.has(name) || folded.has(name.toLocaleLowerCase('en-US'))) fail('duplicate or case-colliding path');
    paths.add(name); folded.add(name.toLocaleLowerCase('en-US'));
    totalSize += size;
    if (totalSize > MAX_UNCOMPRESSED_BYTES) fail('uncompressed size limit exceeded');
    entries.push({ name, flags, method, crc, compressedSize, size, localOffset });
    cursor += recordLength;
  }
  if (cursor !== centralOffset + centralSize) fail('central directory entry count mismatch');
  if (!entries.length) fail('archive contains no files');

  const files = new Map();
  for (const entry of entries) {
    const { localOffset, name, flags, method, crc, compressedSize, size } = entry;
    bounds(bytes, localOffset, 30, 'local file header');
    if (u32(view, localOffset) !== 0x04034b50) fail('invalid local file header');
    const localFlags = u16(view, localOffset + 6), localMethod = u16(view, localOffset + 8);
    const localCrc = u32(view, localOffset + 14), localCompressed = u32(view, localOffset + 18), localSize = u32(view, localOffset + 22);
    const nameLen = u16(view, localOffset + 26), extraLen = u16(view, localOffset + 28);
    bounds(bytes, localOffset + 30, nameLen + extraLen, 'local file header fields');
    const localName = decodeName(bytes.subarray(localOffset + 30, localOffset + 30 + nameLen), Boolean(flags & 0x800));
    if (localName !== name || localFlags !== flags || localMethod !== method) fail('local and central headers disagree');
    const descriptor = Boolean(flags & 8);
    if ((!descriptor && (localCrc !== crc || localCompressed !== compressedSize || localSize !== size)) ||
        (descriptor && ((localCrc && localCrc !== crc) || (localCompressed && localCompressed !== compressedSize) || (localSize && localSize !== size)))) fail('local sizes or CRC disagree');
    const dataOffset = localOffset + 30 + nameLen + extraLen;
    bounds(bytes, dataOffset, compressedSize, 'compressed file data');
    if (localOffset >= centralOffset || dataOffset + compressedSize > centralOffset) fail('file data overlaps central directory');
    let data = bytes.slice(dataOffset, dataOffset + compressedSize);
    if (method === 8) data = await inflateRaw(data);
    if (data.length !== size || crc32(data) !== crc) fail('file size or CRC mismatch');
    files.set(name, data);
  }
  return files;
}
