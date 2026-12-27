import type { BoardDefinition } from '../core/types';
import { pinKey } from '../../netlist';

const DEFAULT_SPI_DATA_PINS = [
  { bus: 3, mosi: 23, miso: 19 }, // VSPI
  { bus: 2, mosi: 13, miso: 12 }, // HSPI
] as const;

export function getEsp32GpioNets(board: BoardDefinition, partId: string, pinNetMap: Record<string, string>): Record<number, string> {
  return Object.fromEntries(board.pins.flatMap((pin) => {
    const net = pinNetMap[pinKey(partId, pin.pinId)];
    return pin.gpioNumber !== undefined && net ? [[pin.gpioNumber, net]] : [];
  }));
}

/** Default ESP32 SPI controllers with a physical MOSI-to-MISO jumper. */
export function getEsp32SpiLoopbackBuses(
  board: BoardDefinition,
  partId: string,
  pinNetMap: Record<string, string>,
): number[] {
  if (board.runtimeBackendId !== "esp32-wasm") return [];
  return DEFAULT_SPI_DATA_PINS.filter(({ mosi, miso }) => {
    const mosiPin = board.pins.find((pin) => pin.gpioNumber === mosi);
    const misoPin = board.pins.find((pin) => pin.gpioNumber === miso);
    if (!mosiPin || !misoPin) return false;
    const mosiNet = pinNetMap[pinKey(partId, mosiPin.pinId)];
    const misoNet = pinNetMap[pinKey(partId, misoPin.pinId)];
    return Boolean(mosiNet && misoNet && mosiNet === misoNet);
  }).map(({ bus }) => bus);
}
