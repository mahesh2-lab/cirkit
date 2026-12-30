import { Box3, CatmullRomCurve3, Vector3 } from "three";
import type { DeviceDefinition, PlacedPart, Wire, WireEndpoint } from "../../types/circuit";
import { getPositionedPins } from "../../utils/geometry";
import { BREADBOARD_SIZES, parseBreadboardSize } from "../../utils/breadboard";

export type CircuitInput = { parts: PlacedPart[]; wires: Wire[]; deviceMap: Record<string, DeviceDefinition> };

export function layoutCircuit({ parts, wires, deviceMap }: CircuitInput) {
  const bounds = new Box3();
  const boards = parts.filter((p) => ["breadboard", "breadboardSupply"].includes(deviceMap[p.deviceId]?.model));
  const anchors = new Map<string, Map<string, Vector3>>();
  const missing: string[] = [];
  const models = parts.flatMap((part) => {
    const device = deviceMap[part.deviceId];
    if (!device) {
      missing.push(part.deviceId);
      return [];
    }
    const { model } = device;
    const board = boards.includes(part);
    const size = parseBreadboardSize(
      part.properties.size ?? device.properties.find((p) => p.id === "size")?.default,
    );
    const spec = BREADBOARD_SIZES[size];
    const pins = getPositionedPins(part, device);
    const seated =
      !board &&
      model !== "arduinoUno" &&
      boards.some((b) => {
        const spec = BREADBOARD_SIZES[parseBreadboardSize(b.properties.size)];
        const w = b.rotation % 180 ? spec.bodyHeight : spec.bodyWidth;
        const d = b.rotation % 180 ? spec.bodyWidth : spec.bodyHeight;
        return pins.some(({ pos }) => Math.abs(pos.x - b.x) <= w / 2 && Math.abs(pos.y - b.y) <= d / 2);
      });
    const base = seated ? 30 : 0;
    const height = board
      ? 30
      : model === "benchSupply"
        ? 40
        : model === "arduinoUno"
          ? 40
          : model === "wireJunction"
            ? 4
            : ["esp32DevKitV1", "rpiPico"].includes(model)
              ? 6
              : 10;
    const points = new Map<string, Vector3>();
    for (const pin of pins) {
      const point = new Vector3(pin.pos.x, base + height, pin.pos.y);
      points.set(pin.id, point);
      bounds.expandByPoint(point);
    }
    anchors.set(part.id, points);
    const halfX = board
      ? spec.bodyWidth / 2 + (model === "breadboardSupply" ? 64 : 0)
      : model === "benchSupply"
        ? 68
        : model === "arduinoUno"
          ? 145
          : 50;
    const halfZ = board ? spec.bodyHeight / 2 : model === "benchSupply" ? 66 : model === "arduinoUno" ? 96 : 50;
    const [x, z] = part.rotation % 180 ? [halfZ, halfX] : [halfX, halfZ];
    bounds.expandByPoint(new Vector3(part.x - x, base, part.y - z));
    bounds.expandByPoint(new Vector3(part.x + x, base + 52, part.y + z));
    return [{ part, device, pins, size, base, height }];
  });
  const resolve = (end: WireEndpoint) => anchors.get(end.partId)?.get(end.pinId);
  const cables = wires.flatMap((wire, index) => {
    const start = resolve(wire.from),
      end = resolve(wire.to);
    if (!start || !end) {
      missing.push(wire.id);
      return [];
    }
    const curve = wireCurve(start, end, wire.points, index);
    for (const point of curve.points) bounds.expandByPoint(point);
    return [{ wire, start, end, curve }];
  });
  return { models, cables, missing, bounds };
}

export type SceneModel = ReturnType<typeof layoutCircuit>["models"][number];

export function wireCurve(a: Vector3, b: Vector3, bends: Wire["points"], index: number) {
  const lift = new Vector3(0, 23, 0);
  const crest = Math.max(a.y, b.y, 40) + 38 + Math.min(60, a.distanceTo(b) * 0.17) + (index % 7) * 8;
  const route = bends.length ? bends : [{ x: (a.x + b.x) / 2, y: (a.z + b.z) / 2 }];
  const high = route.map((p) => new Vector3(p.x, crest, p.y));
  if (a.distanceTo(b) < 1 && !bends.length) high[0].x += 20;
  return new CatmullRomCurve3(
    [a.clone(), a.clone().add(lift), ...high, b.clone().add(lift), b.clone()].filter(
      (p, i, all) => !i || !p.equals(all[i - 1]),
    ),
  );
}
