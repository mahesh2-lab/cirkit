import { useCallback, useEffect, useRef } from "react";
import { useCircuitStore } from "../../store/useCircuitStore";
import type { SceneModel } from "./layoutCircuit";

const read = useCircuitStore.getState;

// A property update replaces the scene data. Keep pointer capture across those renders.
export function useSimulationInput(canvas: HTMLCanvasElement, running: boolean) {
  const release = useRef<(() => void) | null>(null);
  useEffect(() => () => release.current?.(), [canvas, running]);

  return useCallback(
    (item: SceneModel, event: PointerEvent, control?: string) => {
      release.current?.();
      const { part, device } = item;
      const { id, properties } = part;
      const supply = device.model === "benchSupply";
      const toggle = { switch: "closed", breadboardSupply: "powerOn" }[device.model];
      if (toggle) {
        read().updatePartProperty(id, toggle, !(properties[toggle] ?? toggle !== "closed"), false);
        return;
      }
      const momentary = device.model === "pushButton";
      if (supply && control !== "voltage" && control !== "currentLimit") return;
      if (!supply && !momentary && device.model !== "potentiometer") return;
      const key = supply && control ? control : "wiper";
      const [max, fallback, precision] =
        key === "voltage" ? [30, 5, 100] : key === "currentLimit" ? [5, 1, 1000] : [100, 50, 1];
      const initial = Number(properties[key] ?? fallback);
      const controller = new AbortController();
      const options = { signal: controller.signal, capture: true };
      const pointer = event.pointerId;
      const finish = () => {
        controller.abort();
        release.current = null;
        if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
        if (momentary && read().parts.some((p) => p.id === id && p.properties.pressed))
          read().updatePartProperty(id, "pressed", false, false);
      };
      release.current = finish;
      const end = (e: PointerEvent) => {
        if (e.pointerId === pointer) finish();
      };
      canvas.setPointerCapture(pointer);
      canvas.addEventListener("pointerup", end, options);
      canvas.addEventListener("pointercancel", end, options);
      canvas.addEventListener("lostpointercapture", end, options);
      window.addEventListener("blur", finish, options);
      if (momentary) read().updatePartProperty(id, "pressed", true, false);
      else
        canvas.addEventListener(
          "pointermove",
          (e) => {
            if (e.pointerId !== pointer) return;
            e.stopImmediatePropagation();
            const delta = ((e.clientX - event.clientX + event.clientY - e.clientY) * max) / 200;
            const next = Math.round(Math.max(0, Math.min(max, initial + delta)) * precision) / precision;
            if (read().parts.find((p) => p.id === id)?.properties[key] !== next)
              read().updatePartProperty(id, key, next, false);
          },
          options,
        );
    },
    [canvas],
  );
}
