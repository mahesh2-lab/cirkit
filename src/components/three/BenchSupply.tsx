import { useCallback } from "react";
import { useCircuitStore } from "../../store/useCircuitStore";
import { Block, Finish, MetalFinish, Print } from "./BoardDetails";
import type { SceneModel } from "./layoutCircuit";

const graphite = "#293343";
const panelZ = -15;
const voltageZ = -44;
const currentZ = -9;

function Dial({ z, value, control }: { z: number; value: number; control: string }) {
  return (
    <group position={[36, 34, z]} userData={{ control }}>
      <mesh castShadow>
        <cylinderGeometry args={[12, 13, 4, 32]} />
        <Finish color={graphite} />
      </mesh>
      <mesh position-y={5} castShadow>
        <cylinderGeometry args={[10, 10.8, 9, 24]} />
        <MetalFinish color="#b4beca" />
      </mesh>
      <group rotation-y={(0.5 - value) * Math.PI * 1.5}>
        <Block at={[0, 9.7, -6]} size={[2, 0.6, 7]} color={graphite} edge={false} />
      </group>
    </group>
  );
}

function panel(ctx: CanvasRenderingContext2D) {
  // Draw in chassis coordinates even though the print is centered on the inset panel.
  ctx.translate(0, -panelZ);
  ctx.fillStyle = "#3b4553";
  ctx.font = "bold 5px Arial";
  for (const z of [voltageZ, currentZ]) {
    for (let i = -10; i <= 10; i++) {
      ctx.save();
      ctx.translate(36, z);
      ctx.rotate(i * Math.PI * 0.075);
      ctx.fillRect(-0.4, -16, 0.8, i % 5 === 0 ? 3 : 1.6);
      ctx.restore();
    }
    ctx.fillText("0", 23, z + 14);
    ctx.fillText(z === voltageZ ? "30 V" : "5 A", 50, z + 14);
  }
  ctx.fillRect(-62, 11, 124, 0.6);
  ctx.fillText("OUTPUT", -44, 15.5);
  ctx.fillText("DC POWER", 43, 20);
  ctx.fillText("30 V  /  5 A", 43, 27);
  ctx.font = "bold 11px Arial";
  ctx.fillText("−", 10, 21);
  ctx.fillStyle = "#bc3028";
  ctx.fillText("+", -10, 21);
}

export function BenchSupply({ item }: { item: SceneModel }) {
  const { part, pins, height } = item;
  const { voltage = 5, currentLimit = 1, on = true } = part.properties;
  const mode = useCircuitStore((s) =>
    !on ? "OFF" : s.isSimulating ? (s.simulationResult?.componentOutputs[part.id]?.supplyMode ?? "SET") : "SET",
  );
  const volts = useCircuitStore((s) =>
    (mode === "OFF"
      ? 0
      : mode === "SET"
        ? Number(voltage)
        : (s.simulationResult?.componentOutputs[part.id]?.supplyVoltage ?? 0)
    ).toFixed(2),
  );
  const amps = useCircuitStore((s) =>
    (mode === "OFF"
      ? 0
      : mode === "SET"
        ? Number(currentLimit)
        : (s.simulationResult?.componentOutputs[part.id]?.supplyCurrent ?? 0)
    ).toFixed(3),
  );
  const display = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      ctx.fillStyle = "#101e29";
      ctx.fillRect(-36, -31, 72, 62);
      ctx.fillStyle = "#344655";
      ctx.fillRect(-32, 0, 64, 0.6);
      const muted = mode === "OFF";
      ctx.font = "bold 6px Arial";
      ctx.fillStyle = muted ? "#a7b0bc" : "#75f4cc";
      ctx.fillText(mode, -23, -24);
      ctx.font = "bold 15px monospace";
      ctx.fillText(volts + " V", 0, -11);
      ctx.fillStyle = muted ? "#a7b0bc" : "#ffbf65";
      ctx.font = "bold 6px Arial";
      ctx.fillText(mode === "SET" ? "LIMIT" : "CURRENT", -16, 7);
      ctx.font = "bold 14px monospace";
      ctx.fillText(amps + " A", 0, 20);
    },
    [mode, volts, amps],
  );
  const enabled = mode !== "OFF";
  const switchLabel = useCallback((ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 6px Arial";
    ctx.fillText(enabled ? "ON" : "OFF", 0, 0);
  }, [enabled]);
  return (
    <>
      <Block at={[0, 15, -15]} size={[136, 30, 102]} radius={5} color={graphite} />
      <Block at={[0, 28, -15]} size={[135, 8, 101]} radius={3} color="#e4e7e9" />
      <group position-z={panelZ}>
        <Print width={128} depth={96} height={32} draw={panel} />
      </group>
      <group position={[-24, 0, -26]}>
        <Block at={[0, 33, 0]} size={[76, 4, 66]} radius={1.9} color="#394655" />
        <Print width={72} depth={62} height={35} draw={display} />
      </group>
      <Dial z={voltageZ} value={Number(voltage) / 30} control="voltage" />
      <Dial z={currentZ} value={Number(currentLimit) / 5} control="currentLimit" />
      <group position={[-44, 33, 25]} userData={{ control: "on" }}>
        <Block at={[0, 0, 0]} size={[29, 4, 12]} radius={2} color={enabled ? "#059072" : "#586170"} />
        <group position-x={enabled ? -7 : 7}>
          <Print width={14} depth={9} height={2} draw={switchLabel} />
        </group>
        <Block at={[enabled ? 7 : -7, 3, 0]} size={[12, 4, 10]} radius={1.7} color="#fcfaf0" />
      </group>
      {/* Output status indicator LED */}
      <mesh position={[-23, 33, 25]}>
        <cylinderGeometry args={[2.8, 2.8, 2, 16]} />
        <meshBasicMaterial color={mode === "CV" || mode === "CC" ? "#24e89a" : "#444c59"} />
      </mesh>
      <Block at={[0, 19, 37]} size={[42, 22, 22]} radius={3} color="#bfc8cf" />
      {pins.map((pin) => (
        <group key={pin.id} position={[pin.x, height, pin.y]}>
          <mesh position-y={-5} castShadow>
            <cylinderGeometry args={[7.5, 8.5, 10, 16]} />
            <Finish color={pin.id === "pos" ? "#df3227" : "#252633"} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position-y={0.1}>
            <ringGeometry args={[3, 4.8, 24]} />
            <meshBasicMaterial color="#eac17d" />
          </mesh>
          <mesh position-y={0.1}>
            <cylinderGeometry args={[3, 3, 0.2, 24]} />
            <meshBasicMaterial color="#090d14" />
          </mesh>
        </group>
      ))}
      {[-1, 1].map((side) => (
        <group key={side} position-x={side * 68}>
          {Array.from({ length: 8 }, (_, i) => (
            <Block key={i} at={[0, 15, i * 6 - 53]} size={[0.5, 13, 3]} color="#101722" edge={false} />
          ))}
        </group>
      ))}
    </>
  );
}
