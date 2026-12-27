/** Structural test fixture, not executable firmware. */
export function mergedFixture(): Uint8Array {
  const bytes = new Uint8Array(0x10000 + 48);
  const view = new DataView(bytes.buffer);
  for (const offset of [0x1000, 0x10000]) {
    bytes[offset] = 0xe9;
    bytes[offset + 1] = 1;
    view.setUint32(offset + 4, 0x40080000, true);
    view.setUint32(offset + 24, 0x40080000, true);
    view.setUint32(offset + 28, 4, true);
    bytes[offset + 47] = 0xef;
  }
  view.setUint16(0x8000, 0x50aa, true);
  view.setUint32(0x8004, 0x10000, true);
  view.setUint32(0x8008, 0x100000, true);
  bytes.fill(0xff, 0x8020, 0x8040);
  return bytes;
}
