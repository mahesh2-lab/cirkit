import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import registry from "../../devices.json";
import { validateDevicesRegistry } from "../registry/deviceLoader";
import { useCircuitStore } from "../store/useCircuitStore";
import type { PlacedPart } from "../types/circuit";
import { normalizeEsp32WifiConfig } from "../simulation/microcontrollers/esp32/wifiConfig";
import { Esp32SettingsDialog } from "./Esp32Settings";
import { VirtualPhone } from "./VirtualPhone";
import { PropertyInspector } from "./PropertyInspector";

vi.mock("zustand", async importOriginal => {
  const actual = await importOriginal<typeof import("zustand")>();
  return {
    ...actual,
    create<T>(init: import("zustand").StateCreator<T>) {
      const store = actual.createStore(init);
      const snapshot = { ...store, getInitialState: store.getState };
      return Object.assign(
        <U>(selector: (state: T) => U) => actual.useStore(snapshot, selector),
        store,
      );
    },
  };
});

const board: PlacedPart = {
  id: "esp32-test", deviceId: "esp32-devkit-v1", x: 0, y: 0, rotation: 0,
  properties: { usbPowered: true, wifiSsid: "Test AP", wifiPassword: "", wifiInternetAccess: false, wifiRelayUrl: "" },
};

afterEach(() => useCircuitStore.setState(useCircuitStore.getInitialState()));

it("keeps ESP32 inspector compact without exposing network fields", () => {
  const store = useCircuitStore.getState();
  store.setDevices(validateDevicesRegistry(registry).devices);
  useCircuitStore.setState({ parts: [board], selectedPartIds: [board.id] });
  const html = renderToStaticMarkup(createElement(PropertyInspector));
  expect(html).toContain("ESP32 Settings");
  expect(html).toContain("USB 5V Power");
  expect(html).toContain("Open Code &amp; Serial");
  expect(html).not.toContain("Wi-Fi SSID");
  expect(html).not.toContain("Relay WebSocket URL");
});

it("shows the settings and only reveals the relay configuration when internet is enabled", () => {
  const offline = renderToStaticMarkup(createElement(Esp32SettingsDialog, { part: board, onClose: vi.fn() }));
  expect(offline).toContain("Wi-Fi SSID");
  expect(offline).toContain("Test AP");
  expect(offline).toContain("Save settings");
  expect(offline).toContain("Bluetooth Low Energy");
  expect(offline).not.toContain("Relay WebSocket URL");
  const online = renderToStaticMarkup(createElement(Esp32SettingsDialog, {
    part: { ...board, properties: { ...board.properties, wifiInternetAccess: true } }, onClose: vi.fn(),
  }));
  expect(online).toContain("Relay WebSocket URL");
  expect(online).toMatch(/id="esp32-relay" type="password"/);
});

it("validates settings using the same rules as the ESP32 runtime", () => {
  const offline = { ssid: " Test AP ", password: "", internetAccess: false };
  expect(normalizeEsp32WifiConfig(offline)).toEqual({ ...offline, ssid: "Test AP", relayUrl: "" });
  expect(() => normalizeEsp32WifiConfig({ ...offline, ssid: "" })).toThrow(/SSID/);
  expect(() => normalizeEsp32WifiConfig({ ...offline, password: "short" })).toThrow(/password/);
  expect(() => normalizeEsp32WifiConfig({ ...offline, internetAccess: true })).toThrow(/WebSocket/);
  expect(() => normalizeEsp32WifiConfig({ ...offline, internetAccess: true, relayUrl: "https://example.com" })).toThrow(/ws:\/\//);
  expect(normalizeEsp32WifiConfig({ ...offline, internetAccess: true, relayUrl: "wss://example.com" }).relayUrl).toBe("wss://example.com");
});

it("offers an optional phone and all four wireless apps", () => {
  const store = useCircuitStore.getState();
  store.setDevices(validateDevicesRegistry(registry).devices);
  useCircuitStore.setState({ parts: [board], selectedPartIds: [board.id] });
  const inspector = renderToStaticMarkup(createElement(PropertyInspector, { onOpenPhone: vi.fn() }));
  expect(inspector).toContain("Virtual phone");
  expect(inspector).not.toContain("BLE scanner");
  const phone = renderToStaticMarkup(createElement(VirtualPhone, { part: board, onClose: vi.fn() }));
  for (const app of ["BLE scanner", "TCP terminal", "HTTP client", "Control pad"]) expect(phone).toContain(app);
});
