import { describe, expect, it } from 'vitest';
import { Ssd1306Decoder } from '../Ssd1306Decoder';

describe('Ssd1306Decoder', () => {
  it('handles init commands, display on/off, invert, and entire-on', () => {
    const decoder = new Ssd1306Decoder();
    expect(decoder.getState().displayOn).toBe(false);

    decoder.consume({
      address: 0x3c,
      bytes: [
        0x00, // command stream
        0xae, // display OFF
        0xd5, 0x80,
        0xa8, 0x3f,
        0x20, 0x02, // page addressing
        0xaf, // display ON
      ],
    });

    const onState = decoder.getState();
    expect(onState.displayOn).toBe(true);
    expect(onState.inverted).toBe(false);
    expect(onState.entireOn).toBe(false);
    expect(onState.version).toBeGreaterThan(0);

    decoder.consume({ address: 0x3c, bytes: [0x00, 0xa7, 0xa5] });
    expect(decoder.getState().inverted).toBe(true);
    expect(decoder.getState().entireOn).toBe(true);
  });

  it('writes GDDRAM bytes in page addressing mode', () => {
    const decoder = new Ssd1306Decoder();
    decoder.consume({ address: 0x3c, bytes: [0x00, 0x20, 0x02, 0xb2, 0x04, 0x10, 0xaf] });
    decoder.consume({ address: 0x3c, bytes: [0x40, 0xaa, 0x55] });

    const state = decoder.getState();
    const page2Offset = 2 * 128;
    expect(state.buffer[page2Offset + 4]).toBe(0xaa);
    expect(state.buffer[page2Offset + 5]).toBe(0x55);
  });

  it('wraps columns and pages in horizontal addressing mode', () => {
    const decoder = new Ssd1306Decoder();
    decoder.consume({
      address: 0x3c,
      bytes: [
        0x00,
        0x20, 0x00, // horizontal addressing
        0x21, 0x01, 0x02, // col 1..2
        0x22, 0x00, 0x01, // page 0..1
      ],
    });
    decoder.consume({ address: 0x3c, bytes: [0x40, 0x01, 0x02, 0x03] });

    const buf = decoder.getState().buffer;
    expect(buf[0 * 128 + 1]).toBe(0x01);
    expect(buf[0 * 128 + 2]).toBe(0x02);
    expect(buf[1 * 128 + 1]).toBe(0x03);
  });
});
