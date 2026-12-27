import type { I2cWriteEvent } from './AVRTWIAdapter';

export interface Ssd1306State {
  /** 128x64 monochrome GDDRAM (8 pages x 128 columns, LSB = top pixel of page). */
  buffer: Uint8Array;
  displayOn: boolean;
  inverted: boolean;
  entireOn: boolean;
  version: number;
}

const WIDTH = 128;
const PAGES = 8;
const BUFFER_SIZE = WIDTH * PAGES; // 1024 bytes

/**
 * Decodes I2C write streams targeting an SSD1306 128x64 monochrome OLED (typically 0x3C/0x3D).
 * Supports Page, Horizontal, and Vertical memory addressing modes plus common init commands.
 */
export class Ssd1306Decoder {
  private readonly gddram = new Uint8Array(BUFFER_SIZE);
  private displayOn = false;
  private inverted = false;
  private entireOn = false;
  private version = 0;

  // 0 = horizontal, 1 = vertical, 2 = page (hardware default)
  private addressingMode = 2;
  private col = 0;
  private page = 0;
  private colStart = 0;
  private colEnd = WIDTH - 1;
  private pageStart = 0;
  private pageEnd = PAGES - 1;

  // Multi-byte command state
  private pendingCmd: number | null = null;
  private cmdArgs: number[] = [];
  private cmdArgsNeeded = 0;

  consume(event: I2cWriteEvent): Ssd1306State {
    const bytes = event.bytes;
    if (!bytes.length) return this.getState();

    // First byte of an I2C write transaction is the SSD1306 control byte:
    // Bit 7 (Co): 0 = stream of same type follows, 1 = single byte then next control byte.
    // Bit 6 (D/C#): 0 = command, 1 = GDDRAM data.
    let i = 0;
    let dirty = false;

    while (i < bytes.length) {
      const control = bytes[i++];
      const continuation = (control & 0x80) !== 0;
      const isData = (control & 0x40) !== 0;

      if (continuation) {
        if (i >= bytes.length) break;
        const value = bytes[i++];
        if (isData) {
          this.writeData(value);
          dirty = true;
        } else {
          if (this.writeCommand(value)) dirty = true;
        }
      } else {
        while (i < bytes.length) {
          const value = bytes[i++];
          if (isData) {
            this.writeData(value);
            dirty = true;
          } else {
            if (this.writeCommand(value)) dirty = true;
          }
        }
      }
    }

    if (dirty) this.version++;
    return this.getState();
  }

  getState(): Ssd1306State {
    return {
      buffer: this.gddram,
      displayOn: this.displayOn,
      inverted: this.inverted,
      entireOn: this.entireOn,
      version: this.version,
    };
  }

  private writeData(value: number): void {
    const idx = this.page * WIDTH + this.col;
    if (idx >= 0 && idx < BUFFER_SIZE) {
      this.gddram[idx] = value & 0xff;
    }

    if (this.addressingMode === 0) {
      // Horizontal addressing
      this.col++;
      if (this.col > this.colEnd) {
        this.col = this.colStart;
        this.page++;
        if (this.page > this.pageEnd) this.page = this.pageStart;
      }
    } else if (this.addressingMode === 1) {
      // Vertical addressing
      this.page++;
      if (this.page > this.pageEnd) {
        this.page = this.pageStart;
        this.col++;
        if (this.col > this.colEnd) this.col = this.colStart;
      }
    } else {
      // Page addressing (mode 2)
      this.col = (this.col + 1) & 0x7f;
    }
  }

  private writeCommand(raw: number): boolean {
    const cmd = raw & 0xff;

    if (this.pendingCmd !== null) {
      this.cmdArgs.push(cmd);
      if (this.cmdArgs.length < this.cmdArgsNeeded) return false;
      const opcode = this.pendingCmd;
      const args = this.cmdArgs;
      this.pendingCmd = null;
      this.cmdArgs = [];
      this.cmdArgsNeeded = 0;

      if (opcode === 0x20) {
        this.addressingMode = args[0] & 0x03;
      } else if (opcode === 0x21) {
        this.colStart = Math.min(WIDTH - 1, args[0] & 0x7f);
        this.colEnd = Math.min(WIDTH - 1, args[1] & 0x7f);
        this.col = this.colStart;
      } else if (opcode === 0x22) {
        this.pageStart = Math.min(PAGES - 1, args[0] & 0x07);
        this.pageEnd = Math.min(PAGES - 1, args[1] & 0x07);
        this.page = this.pageStart;
      }
      return false;
    }

    // Multi-byte command opcodes (consume parameter bytes without misinterpreting them)
    if (cmd === 0x21 || cmd === 0x22) {
      this.pendingCmd = cmd;
      this.cmdArgs = [];
      this.cmdArgsNeeded = 2;
      return false;
    }
    if (cmd === 0x2e || cmd === 0x2f) {
      // Deactivate / activate scroll
      return false;
    }
    if (
      cmd === 0x20 || // Memory addressing mode
      cmd === 0x81 || // Contrast control
      cmd === 0x8d || // Charge pump setting
      cmd === 0xa8 || // Multiplex ratio
      cmd === 0xd3 || // Display offset
      cmd === 0xd5 || // Display clock divide
      cmd === 0xd9 || // Pre-charge period
      cmd === 0xda || // COM pins hardware config
      cmd === 0xdb    // VCOMH deselect level
    ) {
      this.pendingCmd = cmd;
      this.cmdArgs = [];
      this.cmdArgsNeeded = 1;
      return false;
    }
    if (cmd === 0x26 || cmd === 0x27) {
      // Horizontal scroll setup (6 arg bytes)
      this.pendingCmd = cmd;
      this.cmdArgs = [];
      this.cmdArgsNeeded = 6;
      return false;
    }
    if (cmd === 0x29 || cmd === 0x2a) {
      // Vertical + horizontal scroll setup (5 arg bytes)
      this.pendingCmd = cmd;
      this.cmdArgs = [];
      this.cmdArgsNeeded = 5;
      return false;
    }
    if (cmd === 0xa3) {
      // Vertical scroll area (2 arg bytes)
      this.pendingCmd = cmd;
      this.cmdArgs = [];
      this.cmdArgsNeeded = 2;
      return false;
    }

    // Single-byte commands
    if (cmd >= 0x00 && cmd <= 0x0f) {
      this.col = (this.col & 0xf0) | (cmd & 0x0f);
      return false;
    }
    if (cmd >= 0x10 && cmd <= 0x1f) {
      this.col = ((cmd & 0x0f) << 4) | (this.col & 0x0f);
      return false;
    }
    if (cmd >= 0xb0 && cmd <= 0xb7) {
      this.page = cmd & 0x07;
      return false;
    }
    if (cmd === 0xae) {
      const changed = this.displayOn !== false;
      this.displayOn = false;
      return changed;
    }
    if (cmd === 0xaf) {
      const changed = this.displayOn !== true;
      this.displayOn = true;
      return changed;
    }
    if (cmd === 0xa4) {
      const changed = this.entireOn !== false;
      this.entireOn = false;
      return changed;
    }
    if (cmd === 0xa5) {
      const changed = this.entireOn !== true;
      this.entireOn = true;
      return changed;
    }
    if (cmd === 0xa6) {
      const changed = this.inverted !== false;
      this.inverted = false;
      return changed;
    }
    if (cmd === 0xa7) {
      const changed = this.inverted !== true;
      this.inverted = true;
      return changed;
    }

    return false;
  }
}
