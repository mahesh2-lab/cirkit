import { describe, expect, it } from 'vitest';
import { mergedFixture } from './mergedFixture';
import { validateEsp32MergedFirmware } from '../validateEsp32Firmware';

describe('ESP32 flash validation', () => {
  it('accepts valid structural headers', () => expect(() => validateEsp32MergedFirmware(mergedFixture())).not.toThrow());
  it('rejects truncated and standalone firmware', () => expect(() => validateEsp32MergedFirmware(new Uint8Array([0xe9, 1, 0, 0]))).toThrow());
  it('rejects wrong chip', () => {
    const bytes = mergedFixture();
    bytes[0x100c] = 5;
    expect(() => validateEsp32MergedFirmware(bytes)).toThrow(/bootloader/);
  });
  it('rejects missing application', () => {
    const bytes = mergedFixture();
    bytes[0x10000] = 0;
    expect(() => validateEsp32MergedFirmware(bytes)).toThrow(/application/);
  });
  it('rejects a corrupted image checksum', () => {
    const bytes = mergedFixture();
    bytes[0x10000 + 32] = 1;
    expect(() => validateEsp32MergedFirmware(bytes)).toThrow(/checksum/);
  });
  it('rejects segment overflow', () => {
    const bytes = mergedFixture();
    new DataView(bytes.buffer).setUint32(0x10000 + 28, 0xffffffff, true);
    expect(() => validateEsp32MergedFirmware(bytes)).toThrow(/segment/);
  });
  it('rejects oversized partitions', () => {
    const bytes = mergedFixture();
    new DataView(bytes.buffer).setUint32(0x8008, 0xffffffff, true);
    expect(() => validateEsp32MergedFirmware(bytes)).toThrow(/bounds/);
  });
});
