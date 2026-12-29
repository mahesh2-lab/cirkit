import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { BetaSettings } from "./BetaSettings";
import { defaultBeta, isBetaOption, isComponentVisible } from "./betaOptions";

vi.mock("../app/(app)/(workspace)/profile/actions", () => ({ saveBetaSettings: vi.fn() }));

it("removes board options but keeps unrelated beta preferences", () => {
  const html = renderToStaticMarkup(createElement(BetaSettings, {
    userId: "test",
    settings: { enabled: true, options: ["pins"] },
  }));
  expect(html).toContain("Test as a beta user");
  expect(html).not.toContain("ESP32 DevKit V1");
  expect(html).not.toContain("Raspberry Pi Pico");
  expect(html).toContain("LDR light sensor");
  expect(html).toContain("1 of 4 active");
  expect(defaultBeta.options).toEqual([]);
  expect(isBetaOption("esp32-devkit-v1")).toBe(false);
  expect(isBetaOption("rpi-pico")).toBe(false);
});

it.each(["esp32-devkit-v1", "rpi-pico", "resistor"])("uses the registry visibility flag for %s without beta opt-in", id => {
  expect(isComponentVisible({ id, visible: true }, [])).toBe(true);
  expect(isComponentVisible({ id, visible: false }, [id])).toBe(false);
  expect(isComponentVisible({ id }, [])).toBe(true);
});

it("still honors the unrelated LDR beta preference and global visibility", () => {
  const device = { id: "ldr-module", visible: true };
  expect(isComponentVisible(device, [])).toBe(false);
  expect(isComponentVisible(device, [device.id])).toBe(true);
  expect(isComponentVisible({ ...device, visible: false }, [device.id])).toBe(false);
});
