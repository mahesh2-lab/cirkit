import { expect, it, vi } from "vitest";
import { catalogDevices } from "../catalog";
import { isComponentVisible } from "../../components/betaOptions";
import { validateDevicesRegistry } from "../../registry/deviceLoader";
import registry from "../../../devices.json";

vi.mock("../../../devices.json", async (importOriginal) => {
  const { default: raw } = await importOriginal<{ default: typeof registry }>();
  return { default: { ...raw, devices: raw.devices.map(device => device.id === "resistor" ? { ...device, visible: false } : device) } };
});

it("uses database visibility over seed defaults without dropping existing parts", () => {
  const definitions = validateDevicesRegistry(registry).devices;
  const resistor = definitions.find(device => device.id === "resistor")!;
  const esp32 = definitions.find(device => device.id === "esp32-devkit-v1")!;
  const legacy = { ...resistor, id: "i2c-tmp102", visible: false };
  const joystick = { ...definitions.find(device => device.id === "joystick-module")!, visible: false, customSvg: "<rect/>" };
  const merged = catalogDevices([{ ...resistor, visible: true }, { ...esp32, visible: false }, legacy, joystick]);
  expect(merged.find(device => device.id === resistor.id)?.visible).toBe(true);
  expect(merged.find(device => device.id === esp32.id)?.visible).toBe(false);
  expect(merged.find(device => device.id === legacy.id)?.visible).toBe(false);
  expect(merged.find(device => device.id === joystick.id)).toMatchObject({ visible: false, customSvg: "<rect/>" });
  expect(merged.filter(device => isComponentVisible(device, [])).map(device => device.id)).toContain(resistor.id);
  expect(merged.filter(device => isComponentVisible(device, [])).map(device => device.id)).not.toContain(esp32.id);
  expect(catalogDevices([{ ...legacy, visible: true }]).find(device => device.id === legacy.id)?.visible).toBe(true);
});

it("excludes retired Arduino board rows even if an older database marks them visible", () => {
  const resistor = validateDevicesRegistry(registry).devices.find(device => device.id === "resistor")!;
  const ids = ["arduino-nano", "arduino-pro-mini", "arduino-pro-mini-3v3"];
  const merged = catalogDevices([resistor, ...ids.map(id => ({ ...resistor, id, visible: true }))]);
  for (const id of ids) {
    expect(registry.devices.some(device => device.id === id)).toBe(false);
    expect(merged.some(device => device.id === id)).toBe(false);
  }
});
