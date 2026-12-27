import { describe, expect, it } from 'vitest';
import { extractPinConnectivity } from '../../core/McuHardwareBridge';
import { pinKey } from '../../../netlist';
import { ESP32_DEVKIT_V1_BOARD } from '../ESP32DevKitV1';
import { ESP32_RUNTIME_CAPABILITIES } from '../ESP32Runtime';
import { getEsp32SpiLoopbackBuses } from '../esp32Wiring';

describe('ESP32 SPI loopback wiring detection', () => {
  it('advertises emulated I2C and SPI controllers', () => {
    expect(ESP32_DEVKIT_V1_BOARD.availablePeripherals.i2c).toBe('partial');
    expect(ESP32_DEVKIT_V1_BOARD.availablePeripherals.spi).toBe('partial');
    expect(ESP32_RUNTIME_CAPABILITIES.supportedPeripherals.i2c).toBe('partial');
    expect(ESP32_RUNTIME_CAPABILITIES.supportedPeripherals.spi).toBe('partial');
  });

  it('recognizes a physical VSPI MOSI-to-MISO jumper', () => {
    const pinNetMap = {
      [pinKey('esp1', 'd23')]: 'net-loopback',
      [pinKey('esp1', 'd19')]: 'net-loopback',
    };
    expect(getEsp32SpiLoopbackBuses(ESP32_DEVKIT_V1_BOARD, 'esp1', pinNetMap)).toEqual([3]);
  });

  it('detects both sides of a same-board GPIO jumper', () => {
    const map = { [pinKey('esp1', 'd23')]: 'joined', [pinKey('esp1', 'd19')]: 'joined', [pinKey('esp1', 'd21')]: 'solo' };
    const pins = extractPinConnectivity('esp1', ESP32_DEVKIT_V1_BOARD, map);
    expect(pins.d23).toBe(true);
    expect(pins.d19).toBe(true);
    expect(pins.d21).toBe(false);
  });

  it('does not enable loopback when MOSI and MISO are on separate nets', () => {
    const pinNetMap = {
      [pinKey('esp1', 'd23')]: 'net-mosi',
      [pinKey('esp1', 'd19')]: 'net-miso',
    };
    expect(getEsp32SpiLoopbackBuses(ESP32_DEVKIT_V1_BOARD, 'esp1', pinNetMap)).toEqual([]);
  });
});
