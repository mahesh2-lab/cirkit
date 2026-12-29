import registryData from "../../devices.json";
import type { DeviceDefinition, DevicesRegistryFile } from "../types/circuit";

export const RETIRED_DEVICE_IDS = ["arduino-nano", "arduino-pro-mini", "arduino-pro-mini-3v3"];

const registry = registryData as unknown as DevicesRegistryFile;

export function catalogDevices(devices: DeviceDefinition[]): DeviceDefinition[] {
  // Keep these bundled definitions authoritative so new installations and
  // older database snapshots use the same pin coordinates as their SVGs.
  const shippedIds = new Set([
    "joystick-module",
    "sound-sensor-module",
    "piezo-buzzer",
    "flex-sensor",
    "ultrasonic-distance-sensor",
    "tilt-sensor",
    "soil-moisture-sensor",
    "seven-segment-display",
    "gas-sensor-module",
    "light-bulb",
    "positional-micro-servo",
  ]);
  const merged = new Map(devices.filter(device => !RETIRED_DEVICE_IDS.includes(device.id)).map(device => [device.id, device]));
  for (const device of registry.devices) {
    const stored = merged.get(device.id);
    if (stored && !shippedIds.has(device.id)) continue;
    // Missing bundled definitions remain usable by saved projects, but only a
    // database row can enable them in the component picker.
    merged.set(device.id, {
      ...device,
      visible: stored ? stored.visible ?? true : false,
      ...(stored?.customSvg ? { customSvg: stored.customSvg } : {}),
    });
  }
  return [...merged.values()];
}
