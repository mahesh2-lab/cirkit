import { useEffect, useState, type RefObject } from "react";
import { useThree } from "@react-three/fiber";
import { Group, Plane, Raycaster, Vector2, Vector3 } from "three";
import { snapToGrid } from "../../utils/geometry";
import { BREADBOARD_SIZES } from "../../utils/breadboard";
import { createPartSnapper } from "../canvas/pinSnapping";
import { useCircuitStore } from "../../store/useCircuitStore";
import { isComponentVisible } from "../betaOptions";
import type { Point, WireEndpoint } from "../../types/circuit";
import { useSimulationInput } from "./useSimulationInput";
import { layoutCircuit } from "./layoutCircuit";

export type Scene = ReturnType<typeof layoutCircuit>;
export type EditProps = {
  scene: Scene;
  betaOptions: string[];
  place: RefObject<((id: string) => void) | null>;
  cancel: RefObject<(() => void) | null>;
  setWiring: (active: boolean) => void;
};

type Target = { end: WireEndpoint; name: string; point: Vector3 };
type Move = Point & { id: string };
type Drag = {
  pointer: number;
  x: number;
  y: number;
  origin: Vector3;
  partId: string;
  offset: number;
  snap: ReturnType<typeof createPartSnapper>;
  pin?: Target;
  moves?: Move[];
};

// A fixed snap radius slightly smaller than a 10-unit breadboard pitch.
const snapViewport = { zoom: 1.7 };
const mime = "application/x-circuitbench-component";
const read = useCircuitStore.getState;

export function useSceneEditing(
  root: RefObject<Group | null>,
  { scene, betaOptions, place: placeRef, cancel: cancelRef, setWiring }: EditProps,
) {
  const camera = useThree((s) => s.camera);
  const canvas = useThree((s) => s.gl.domElement);
  const running = useCircuitStore((s) => s.isSimulating);
  const simulateInput = useSimulationInput(canvas, running);
  const [preview, setPreview] = useState<Scene | null>(null);
  const [hover, setHover] = useState<Target | null>(null);
  const [start, setStart] = useState<Target | null>(null);
  const [cursor, setCursor] = useState<Vector3 | null>(null);

  useEffect(() => {
    const group = root.current!;
    const ray = new Raycaster();
    const plane = new Plane(new Vector3(0, 1, 0), 0);
    const ndc = new Vector2();
    let drag: Drag | undefined;
    let source: Target | null = null;

    function aim(x: number, y: number) {
      const rect = canvas.getBoundingClientRect();
      ndc.set(((x - rect.left) * 2) / rect.width - 1, 1 - ((y - rect.top) * 2) / rect.height);
      ray.setFromCamera(ndc, camera);
    }
    function onPlane(height: number) {
      plane.constant = -height;
      const hit = ray.ray.intersectPlane(plane, new Vector3());
      return hit ? group.worldToLocal(hit) : null;
    }
    // Intersect the raised breadboard before the floor so a drop lands under the pointer.
    function surface(offset: number, exclude: string[]) {
      const elevated = onPlane(group.localToWorld(new Vector3(0, offset + 30, 0)).y);
      if (
        elevated &&
        scene.models.some(({ part, device, size }) => {
          if (!["breadboard", "breadboardSupply"].includes(device.model) || exclude.includes(part.id))
            return false;
          const board = BREADBOARD_SIZES[size];
          const w = part.rotation % 180 ? board.bodyHeight : board.bodyWidth;
          const d = part.rotation % 180 ? board.bodyWidth : board.bodyHeight;
          return Math.abs(elevated.x - part.x) <= w / 2 && Math.abs(elevated.z - part.y) <= d / 2;
        })
      )
        return elevated;
      return onPlane(group.localToWorld(new Vector3(0, offset, 0)).y);
    }
    function pick(e: PointerEvent) {
      aim(e.clientX, e.clientY);
      const hit = ray.intersectObjects(group.children, true)[0];
      let object = hit?.object;
      let control: string | undefined;
      while (object && object.parent !== group && object.parent) {
        control ??= object.userData.control;
        object = object.parent;
      }
      const wireId: string | undefined = object?.userData.wireId;
      const partId: string | undefined = object?.userData.partId;
      const model = scene.models.find((m) => m.part.id === partId);
      let pin: Target | undefined;
      const projected = new Vector3();
      let best = e.pointerType === "touch" ? 14 : 7;
      // Measure in screen pixels so small leads remain usable at different zoom levels.
      for (const item of model ? [model] : wireId ? [] : scene.models) {
        for (const { pos, id, name } of item.pins) {
          const height = item.base + item.height;
          projected.set(pos.x, height, pos.y).applyMatrix4(group.matrixWorld).project(camera);
          if (Math.abs(projected.z) > 1) continue;
          const dist = Math.hypot(
            ((projected.x - ndc.x) * canvas.clientWidth) / 2,
            ((projected.y - ndc.y) * canvas.clientHeight) / 2,
          );
          if (dist >= best) continue;
          best = dist;
          pin = { end: { partId: item.part.id, pinId: id }, name, point: new Vector3(pos.x, height, pos.y) };
        }
      }
      return { control, wireId, partId: pin?.end.partId ?? partId, pin, height: hit?.point.y ?? 0 };
    }

    function stop() {
      if (drag && canvas.hasPointerCapture(drag.pointer)) canvas.releasePointerCapture(drag.pointer);
      drag = undefined;
      source = null;
      setPreview(null);
      setHover(null);
      setStart(null);
      setCursor(null);
      setWiring(false);
      canvas.style.cursor = "";
    }
    function down(e: PointerEvent) {
      if (e.button !== 0 || !e.isPrimary || e.altKey) return;
      canvas.focus({ preventScroll: true });
      const { wireId, partId, pin, height, control } = pick(e);
      const state = read();
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      if (!wireId && !partId) {
        stop();
        state.clearSelection();
        return;
      }
      e.stopImmediatePropagation();
      if (wireId) {
        stop();
        state.selectWire(wireId, additive);
        return;
      }
      if (!partId) return;
      if (!pin || additive || running) {
        stop();
        if (additive || !state.selectedPartIds.includes(partId)) state.selectPart(partId, additive);
      }
      if (control === "on" && !pin && !additive) {
        const supply = state.parts.find((p) => p.id === partId);
        if (supply) state.updatePartProperty(partId, "on", supply.properties.on === false, !running);
        return;
      }
      if (running && !additive) {
        const item = scene.models.find((m) => m.part.id === partId);
        if (item) simulateInput(item, e, control);
        return;
      }
      if (additive) return;
      const origin = onPlane(height);
      if (!origin) return;
      const ids = read().selectedPartIds;
      const origins = state.parts.filter((p) => (ids.includes(partId) ? ids.includes(p.id) : p.id === partId));
      const offset = origin.y - (scene.models.find((m) => m.part.id === partId)?.base ?? 0);
      drag = {
        offset,
        pointer: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        origin,
        partId,
        pin,
        snap: createPartSnapper(origins),
      };
      canvas.setPointerCapture(e.pointerId);
    }
    function move(e: PointerEvent) {
      if (!e.isPrimary) return;
      if (drag) {
        if (
          drag.pointer !== e.pointerId ||
          (!drag.moves && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5)
        )
          return;
        aim(e.clientX, e.clientY);
        const state = read();
        if (!state.selectedPartIds.includes(drag.partId)) state.selectPart(drag.partId);
        const pos = surface(drag.offset, read().selectedPartIds);
        if (!pos) return;
        const delta = { x: snapToGrid(pos.x - drag.origin.x), y: snapToGrid(pos.z - drag.origin.z) };
        const moves = drag.snap({ parts: state.parts, deviceMap: state.deviceMap, viewport: snapViewport }, delta);
        drag.moves = moves;
        const changed = new Map(moves.map((m) => [m.id, m]));
        const parts = state.parts.map((p) => (changed.has(p.id) ? { ...p, ...changed.get(p.id) } : p));
        setPreview(layoutCircuit({ parts, wires: state.wires, deviceMap: state.deviceMap }));
        setHover(null);
        canvas.style.cursor = "grabbing";
        return;
      }
      if (e.buttons) return;
      const { pin, partId, wireId, control } = pick(e);
      canvas.style.cursor = running || (control === "on" && !pin)
        ? partId
          ? "pointer"
          : ""
        : pin
          ? "crosshair"
          : wireId
            ? "pointer"
            : partId
              ? "move"
              : "";
      setHover((old) =>
        old?.end.partId === pin?.end.partId && old?.end.pinId === pin?.end.pinId ? old : (pin ?? null),
      );
      if (source) setCursor(pin?.point ?? onPlane(0));
    }
    function up(e: PointerEvent) {
      if (!drag || drag.pointer !== e.pointerId) return;
      const { moves, pin } = drag;
      drag = undefined;
      if (moves) {
        stop();
        read().moveParts(moves, true);
      } else if (pin) {
        if (source) {
          const from = source.end;
          stop();
          read().addWire(from, pin.end, []);
        } else {
          read().clearSelection();
          source = pin;
          setStart(pin);
          setHover(pin);
          setWiring(true);
        }
      }
    }
    function leave() {
      if (!drag) {
        setHover(null);
        setCursor(null);
      }
    }
    function key(e: KeyboardEvent) {
      if (
        e.key === "Escape" ||
        (drag && (e.ctrlKey || e.metaKey || ["Delete", "Backspace", "r", "R"].includes(e.key)))
      )
        stop();
    }
    function add(id: string, x?: number, y?: number) {
      const state = read();
      const device = state.deviceMap[id];
      if (!device || !isComponentVisible(device, betaOptions) || state.isSimulating) return;
      stop();
      const rect = canvas.getBoundingClientRect();
      aim(x ?? rect.left + rect.width / 2, y ?? rect.top + rect.height / 2);
      const pos = surface(0, []);
      if (!pos) return;
      if (x === undefined) {
        while (state.parts.some((p) => Math.hypot(p.x - pos.x, p.y - pos.z) < 25)) pos.x += 40;
      }
      const added = state.addPart(id, pos.x, pos.z);
      if (added) {
        const moves = createPartSnapper([added])(
          { parts: read().parts, deviceMap: state.deviceMap, viewport: snapViewport },
          { x: 0, y: 0 },
        );
        read().moveParts(moves, false);
      }
    }
    function over(e: DragEvent) {
      if (e.dataTransfer?.types.includes(mime)) e.preventDefault();
    }
    function drop(e: DragEvent) {
      const id = e.dataTransfer?.getData(mime);
      if (id) {
        e.preventDefault();
        add(id, e.clientX, e.clientY);
      }
    }
    canvas.setAttribute("tabindex", "0");
    canvas.setAttribute(
      "aria-label",
      "3D circuit. Drag a part to move it, or select two pins to connect them. Escape cancels.",
    );
    placeRef.current = add;
    cancelRef.current = stop;
    const abort = new AbortController();
    const options = { capture: true, signal: abort.signal };
    canvas.addEventListener("pointerdown", down, options);
    canvas.addEventListener("pointermove", move, options);
    canvas.addEventListener("pointerup", up, options);
    canvas.addEventListener("pointercancel", stop, options);
    canvas.addEventListener(
      "lostpointercapture",
      () => {
        if (drag) stop();
      },
      options,
    );
    canvas.addEventListener("pointerleave", leave, options);
    canvas.addEventListener("dragover", over, options);
    canvas.addEventListener("drop", drop, options);
    window.addEventListener("keydown", key, options);
    window.addEventListener("blur", stop, options);
    return () => {
      abort.abort();
      placeRef.current = null;
      cancelRef.current = null;
      stop();
    };
  }, [root, scene, betaOptions, placeRef, cancelRef, setWiring, camera, canvas, running, simulateInput]);
  return { preview, hover, start, cursor };
}
