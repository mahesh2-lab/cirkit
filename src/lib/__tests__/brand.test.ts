import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BRAND_ACTIONS, BRAND_COLORS, BRAND_DESCRIPTION, BRAND_NAME, BRAND_TAGLINE } from "../brand";
import { homeSeo } from "../seo";
import manifest from "../../app/manifest";

const css = readFileSync(new URL("../../styles/brand.css", import.meta.url), "utf8");
function token(name: string) {
  const value = css.match(new RegExp(`--brand-${name}:\\s*(#[0-9a-f]{6});`, "i"))?.[1];
  if (!value) throw new Error(`Missing brand token: ${name}`);
  return value;
}
function luminance(hex: string) {
  const channels = hex.slice(1).match(/../g)!.map((pair) => {
    const s = parseInt(pair, 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrast(a: string, b: string) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe("Cirkit brand identity", () => {
  it("keeps server metadata and CSS colours aligned", () => {
    for (const [name, color] of Object.entries(BRAND_COLORS)) expect(token(name)).toBe(color);
    expect(BRAND_NAME).toBe("Cirkit");
    expect(BRAND_TAGLINE).toBe("Prototype before you build.");
  });
  it("maintains accessible contrast for core text and interaction pairs", () => {
    for (const [a, b] of [["accent", "white"], ["accent", "paper"], ["accent-hover", "white"], ["accent", "accent-selected"], ["ink", "white"], ["muted", "paper"], ["forest", "mint"]]) {
      expect(contrast(token(a), token(b)), `${a} on ${b}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("keeps public metadata and primary actions aligned with the approved messaging", () => {
    expect(homeSeo.description).toBe(BRAND_DESCRIPTION);
    expect(BRAND_DESCRIPTION.length).toBeLessThanOrEqual(155);
    expect(BRAND_ACTIONS.createAccount).toBe("Create free account");
    expect(BRAND_ACTIONS.openWorkspace).toBe("Open workspace");
  });
  it("publishes correctly sized icon assets, including a separate maskable icon", () => {
    const icons = manifest().icons ?? [];
    expect(icons.find((icon) => icon.purpose === "maskable")).toMatchObject({
      src: "/assets/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png",
    });
    for (const [name, size] of [["icon-180.png", 180], ["icon-192.png", 192], ["icon-512.png", 512], ["icon-maskable-512.png", 512]] as const) {
      const bytes = readFileSync(new URL(`../../../public/assets/brand/${name}`, import.meta.url));
      expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(bytes.readUInt32BE(16)).toBe(size);
      expect(bytes.readUInt32BE(20)).toBe(size);
    }
  });
});
