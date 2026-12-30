import { describe, expect, it } from "vitest";
import { Matrix4, Vector3 } from "three";
import registry from "../../../devices.json";
import { BREADBOARD_SIZES, generateBreadboardPins } from "../../utils/breadboard";
import { getPinWorldPos } from "../../utils/geometry";
import { pinMatrix } from "./BoardDetails";

const boards = [
  { name: "Uno", pins: registry.devices.find(device => device.id === "arduino-uno")!.pins, count: 29, height: 40 },
  ...Object.values(BREADBOARD_SIZES).map(spec => ({
    name: spec.id, pins: generateBreadboardPins(spec.id, false), count: spec.points, height: 30,
  })),
];

describe.each(boards)("$name socket placement", ({ pins, count, height }) => {
  it("preserves unique electrical anchors and hole counts", () => {
    expect(pins).toHaveLength(count);
    expect(new Set(pins.map(pin => pin.id)).size).toBe(count);
    expect(new Set(pins.map(pin => [pin.x, pin.y].join(","))).size).toBe(count);
  });

  it.each([0, 90, 180, 270])("matches 2D coordinates at %i degrees", rotation => {
    const part = { x: 120, y: -50, rotation };
    const transform = new Matrix4().makeRotationY(-rotation * Math.PI / 180).setPosition(part.x, 0, part.y);
    const matrix = new Matrix4();
    for (const pin of pins) {
      const point = new Vector3().setFromMatrixPosition(pinMatrix(matrix, pin, height)).applyMatrix4(transform);
      const expected = getPinWorldPos(part, pin);
      expect(point.distanceTo(new Vector3(expected.x, height, expected.y))).toBeLessThan(1e-6);
    }
  });
});
