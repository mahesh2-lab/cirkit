import { describe, expect, it } from 'vitest';
import rawDevices from '../../../../devices.json';
import { renderDeviceArt } from '../../../art/artRegistry';
import { validateDevicesRegistry } from '../../../registry/deviceLoader';
import { getSchematicSymbol } from '../../../utils/schematicSymbols';
import type { PlacedPart } from '../../../types/circuit';
import { AVRRuntime } from '../arduino/avr/AVRRuntime';
import { validateCompilationRequest } from '../arduino/compiler/ArduinoCompiler';
import { ARDUINO_UNO_BOARD } from '../arduino/boards/ArduinoUno';
import { microcontrollerRegistry } from '../core/MicrocontrollerRegistry';

const devices = validateDevicesRegistry(rawDevices).devices;
const deviceById = new Map(devices.map((device) => [device.id, device]));

describe('ATmega328P board integrations', () => {
  it.each([
    [ARDUINO_UNO_BOARD, 'arduino:avr:uno'],
  ] as const)('%s keeps its registry, schematic, runtime, and compiler target aligned', (board, fqbn) => {
    const device = deviceById.get(board.deviceId);
    expect(device).toBeDefined();
    expect(device?.pins.map((pin) => pin.id).sort()).toEqual(
      board.pins.map((pin) => pin.pinId).sort()
    );

    const part: PlacedPart = {
      id: 'u1', deviceId: board.deviceId, x: 0, y: 0, rotation: 0,
      properties: { usbPowered: true },
    };
    const schematic = getSchematicSymbol(device!, part);
    expect(Object.keys(schematic.pins).sort()).toEqual(device!.pins.map((pin) => pin.id).sort());
    expect(renderDeviceArt(device!.art, { device: device!, part }).bounds).toBeDefined();

    const runtime = new AVRRuntime(board);
    expect(runtime.clockDomain.clockHz).toBe(board.clockHz);
    runtime.dispose();

    expect(validateCompilationRequest({
      boardId: board.id,
      files: [{ name: 'sketch.ino', content: 'void setup() {} void loop() {}' }],
    }).fqbn).toBe(fqbn);
  });

  it.each(['arduino-nano', 'arduino-pro-mini', 'arduino-pro-mini-3v3'])('does not register retired board %s', id => {
    expect(deviceById.has(id)).toBe(false);
    expect(microcontrollerRegistry.getBoard(id)).toBeUndefined();
  });
});
