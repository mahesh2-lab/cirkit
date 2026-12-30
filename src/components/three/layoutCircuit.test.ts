import { describe, expect, it } from "vitest";
import registry from "../../../devices.json";
import { circuitTemplates } from "../../content/templates";
import { validateDevicesRegistry } from "../../registry/deviceLoader";
import { WIRE_JUNCTION_DEVICE } from "../../utils/wireJunction";
import { getWirePinPosition } from "../../utils/geometry";
import { layoutCircuit } from "./layoutCircuit";
import type { PlacedPart, Wire } from "../../types/circuit";

const devices = validateDevicesRegistry(registry).devices;
const deviceMap = Object.fromEntries([...devices, WIRE_JUNCTION_DEVICE].map((d) => [d.id, d]));
const parts: PlacedPart[] = [
  { id: "b", deviceId: "breadboard", x: 200, y: 50, rotation: 90, properties: { size: "large" } },
  { id: "r", deviceId: "resistor", x: 215, y: 55, rotation: 90, properties: { resistance: 470 } },
  { id: "j", deviceId: "wire-junction", x: -200, y: 0, rotation: 0, properties: {} },
];
const wire: Wire = {
  id: "w",
  from: { partId: "b", pinId: "2_a63" },
  to: { partId: "r", pinId: "1" },
  style: "curved",
  points: [
    { x: 60, y: 50 },
    { x: 60, y: 50 },
  ],
  color: "#123456",
};

describe("3D project projection", () => {
  it("seats both wires on the raised supply posts after rotation", () => {
    const project = structuredClone(circuitTemplates[0].project);
    const supply = project.parts.find((p) => p.deviceId === "power-supply")!;
    supply.rotation = 90;
    const { cables } = layoutCircuit({ ...project, deviceMap });
    for (const [id, offset] of [["pos", -10], ["neg", 10]] as const) {
      const cable = cables.find(({ wire }) => wire.from.pinId === id || wire.to.pinId === id)!;
      const point = cable.wire.from.partId === supply.id ? cable.start : cable.end;
      expect(point.x).toBeCloseTo(supply.x - 40);
      expect(point.y).toBe(40);
      expect(point.z).toBeCloseTo(supply.y + offset);
    }
  });
  it.each(circuitTemplates)("preserves $title without editing project data", ({ project }) => {
    const original = JSON.stringify(project);
    const scene = layoutCircuit({ ...project, deviceMap });
    expect(scene.missing).toEqual([]);
    expect(scene.models).toHaveLength(project.parts.length);
    expect(scene.cables).toHaveLength(project.wires.length);
    expect(JSON.stringify(project)).toBe(original);
  });
  it("resolves rotated pins, board height, colors and junctions", () => {
    const wires = [wire, { ...wire, id: "w2", to: { partId: "j", pinId: "j" } }];
    const scene = layoutCircuit({ parts, wires, deviceMap });
    expect(scene.missing).toEqual([]);
    expect(scene.cables.map((c) => c.end.y)).toEqual([40, 4]);
    for (const cable of scene.cables) {
      expect(cable.wire.color).toBe("#123456");
      expect(cable.curve.getPoint(0).distanceTo(cable.start)).toBeLessThan(1e-6);
      expect(cable.curve.getPoint(1).distanceTo(cable.end)).toBeLessThan(1e-6);
      expect(cable.curve.getPoints(64).every((p) => p.toArray().every(Number.isFinite))).toBe(true);
      expect({ x: cable.start.x, y: cable.start.z }).toEqual(getWirePinPosition(parts, deviceMap, wire.from));
    }
  });
  it("reports unresolved connections without inventing terminals", () => {
    const scene = layoutCircuit({ parts: parts.slice(1), wires: [wire], deviceMap });
    expect(scene.missing).toEqual(["w"]);
    expect(scene.cables).toHaveLength(0);
  });
  it("includes every catalog device, even when hidden in the picker", () => {
    const catalog = devices.map((device, i) => ({ ...parts[2], id: device.id, deviceId: device.id, x: i * 500 }));
    const scene = layoutCircuit({ parts: catalog, wires: [], deviceMap });
    expect(scene.models).toHaveLength(devices.length);
    expect(scene.models.every((m) => m.pins.length > 0)).toBe(true);
  });
});
