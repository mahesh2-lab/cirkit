import { describe, expect, it } from "vitest";
import registry from "../../../devices.json";
import { circuitLessons } from "../../content/lessons";
import { circuitTemplates } from "../../content/templates";
import { validateDevicesRegistry } from "../../registry/deviceLoader";
import { solveCircuit } from "../../simulation/mnaSolver";
import { lessonSteps } from "./SceneControls";
import { buzzerActive } from "./SimulationEffects";

describe("3D simulation and lessons", () => {
  it("uses instructions when present and section headings otherwise", () => {
    expect(circuitLessons.map((lesson) => lessonSteps(lesson).length)).toEqual([4, 2, 2]);
    expect(lessonSteps(circuitLessons[2])[1]).toBe("Measure it");
  });

  it("shows sound rings only with a sufficient voltage difference", () => {
    const devices = Object.fromEntries(validateDevicesRegistry(registry).devices.map((d) => [d.id, d]));
    const { parts, wires } = structuredClone(circuitTemplates[0].project);
    const led = parts.find((p) => p.id === "d1")!;
    led.deviceId = "piezo-buzzer";
    led.properties = { resistance: 500 };
    wires[1].to.pinId = "plus";
    wires[2].from.pinId = "minus";
    const out = solveCircuit("buzzer", parts, wires, devices).componentOutputs.d1;
    expect(buzzerActive(out)).toBe(true);
    expect(buzzerActive({ ...out, pinVoltages: { plus: 5, minus: 4 } })).toBe(false);
    expect(buzzerActive(undefined)).toBe(false);
  });
});
