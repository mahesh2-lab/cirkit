/** Validate classic ESP32 Arduino merged flash layout before passing it to WASM. */
export function validateEsp32MergedFirmware(bytes: Uint8Array, flashBytes = 4 * 1024 * 1024): void {
  const fail = (detail: string): never => { throw new Error('Invalid ESP32 merged flash image: ' + detail); };
  if (bytes.length <= 0x8020 || bytes.length > flashBytes) fail('truncated image or flash capacity exceeded');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = (offset: number): boolean =>
    offset + 24 <= bytes.length && bytes[offset] === 0xe9 &&
    bytes[offset + 1] > 0 && bytes[offset + 1] <= 16 &&
    view.getUint16(offset + 12, true) === 0;

  function validateImage(offset: number, limit: number): void {
    limit = Math.min(limit, bytes.length);
    if (!header(offset) || offset + 24 > limit) fail('invalid image header');
    const entry = view.getUint32(offset + 4, true);
    let entryFound = false;
    let pos = offset + 24;
    let checksum = 0xef;
    for (let i = 0; i < bytes[offset + 1]; i++) {
      if (pos + 8 > limit) fail('truncated segment header');
      const address = view.getUint32(pos, true);
      const length = view.getUint32(pos + 4, true);
      pos += 8;
      if (length > limit - pos || address + length > 0x100000000) fail('segment exceeds image bounds');
      if (address && entry >= address && entry < address + length) entryFound = true;
      for (let end = pos + length; pos < end; pos++) checksum ^= bytes[pos];
    }
    if (!entryFound) fail('entry point is outside the loaded segments');
    const checksumPos = offset + (Math.floor((pos - offset) / 16) + 1) * 16 - 1;
    if (checksumPos >= limit || bytes[checksumPos] !== checksum) fail('missing or incorrect image checksum');
    if (bytes[offset + 23] === 1 && checksumPos + 33 > limit) fail('truncated image digest');
  }

  if (!header(0x1000)) fail('missing classic ESP32 bootloader at 0x1000');
  validateImage(0x1000, 0x8000);
  let appFound = false;
  const partitions: Array<{ offset: number; end: number }> = [];
  for (let pos = 0x8000; pos < 0x8c00 && pos + 32 <= bytes.length; pos += 32) {
    const magic = view.getUint16(pos, true);
    if (magic === 0xffff || magic === 0xebeb) break;
    if (magic !== 0x50aa) fail('invalid partition table');
    const offset = view.getUint32(pos + 4, true);
    const size = view.getUint32(pos + 8, true);
    if (!size || offset < 0x9000 || offset > flashBytes || size > flashBytes - offset) fail('partition exceeds flash bounds');
    const end = offset + size;
    if (partitions.some((part) => offset < part.end && end > part.offset)) fail('overlapping partitions');
    partitions.push({ offset, end });
    if (bytes[pos + 2] === 0 && header(offset)) {
      validateImage(offset, end);
      appFound = true;
    }
  }
  if (!appFound) fail('no classic ESP32 application image in an app partition');
}
