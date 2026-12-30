import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { Color, Group, Mesh, MeshBasicMaterial } from "three";
import { useCircuitStore } from "../../store/useCircuitStore";
import type { ComponentSimOutput } from "../../types/circuit";

export function buzzerActive(out?: ComponentSimOutput) {
  return !!out && Math.abs((out.pinVoltages.plus ?? 0) - (out.pinVoltages.minus ?? 0)) > 1;
}

function Waves() {
  const ref = useRef<Group>(null);
  useFrame(({ invalidate }) => {
    const group = ref.current;
    if (!group || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const time = performance.now() / 1100;
    group.children.forEach((ring, i) => {
      const phase = (time + i / 3) % 1;
      ring.scale.setScalar(9 + phase * 26);
      ring.position.y = 36 + phase * 17;
      ((ring as Mesh).material as MeshBasicMaterial).opacity = 1 - phase;
    });
    invalidate();
  });
  return (
    <group ref={ref}>
      {[0, 1, 2].map((i) => (
        <mesh key={i} position-y={37 + 5 * i} scale={13 + i * 7} rotation-x={-Math.PI / 2} raycast={() => {}}>
          <torusGeometry args={[1, 0.035, 5, 42]} />
          <meshBasicMaterial color="#218b87" transparent opacity={0.65} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

export function SoundRings({ id }: { id: string }) {
  const active = useCircuitStore((s) => s.isSimulating && buzzerActive(s.simulationResult?.componentOutputs[id]));
  return active ? <Waves /> : null;
}

export function Glow({
  id,
  color,
  radius,
  onboard = false,
}: {
  id: string;
  color: string;
  radius: number;
  onboard?: boolean;
}) {
  const level = useCircuitStore((s) => {
    const out = s.isSimulating ? s.simulationResult?.componentOutputs[id] : undefined;
    return (onboard ? out?.mcuLedBrightness : out?.ledBrightness) ?? 0;
  });
  const rgb = useCircuitStore((s) =>
    s.isSimulating ? s.simulationResult?.componentOutputs[id]?.rgbBrightness : undefined,
  );
  if (!(level > 0)) return null;
  const tint = rgb
    ? new Color(rgb.r / level, rgb.g / level, rgb.b / level)
    : new Color(color === "green" ? "#14ff59" : color);
  const intensity = Math.sqrt(Math.min(1, level));
  return (
    <>
      {[1.06, 1.3, 1.65].map((scale, i) => (
        <mesh key={scale} scale={radius * scale} raycast={() => {}}>
          <sphereGeometry args={[1, 20, 12]} />
          <meshBasicMaterial
            color={i ? tint : tint.clone().lerp(new Color("white"), 0.34)}
            transparent
            opacity={intensity * [0.98, 0.26, 0.12][i]}
            depthWrite={false}
          />
        </mesh>
      ))}
    </>
  );
}

export function MotorRotor({ id }: { id: string }) {
  const ref = useRef<Group>(null);
  const rpm = useCircuitStore((s) =>
    s.isSimulating ? (s.simulationResult?.componentOutputs[id]?.motorRpm ?? 0) : 0,
  );
  useFrame(({ invalidate }, delta) => {
    const group = ref.current;
    if (!group || !rpm || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Scale real RPM down gently so direction and speed stay legible in 3D.
    const radPerSec = Math.sign(rpm) * Math.min(24, Math.max(1.2, Math.abs(rpm) / 220));
    group.rotation.y += radPerSec * Math.min(delta, 0.05);
    invalidate();
  });
  return (
    <group ref={ref}>
      {/* Clean cylindrical steel output shaft */}
      <mesh position-y={31} castShadow>
        <cylinderGeometry args={[2.5, 2.5, 26, 20]} />
        <meshStandardMaterial color="#cfd4db" metalness={0.38} roughness={0.28} />
      </mesh>
      {/* Subtle flat highlight/D-cut along shaft so spin direction is legible */}
      <mesh position={[1.9, 32, 0]}>
        <boxGeometry args={[0.9, 22, 2.4]} />
        <meshBasicMaterial color="#9aa1ab" />
      </mesh>
      {/* Shaft end chamfer cap */}
      <mesh position-y={44.1}>
        <cylinderGeometry args={[2.0, 2.5, 0.7, 18]} />
        <meshStandardMaterial color="#dce0e6" metalness={0.4} roughness={0.25} />
      </mesh>
    </group>
  );
}

export function ServoArm({ id, angle }: { id: string; angle: number }) {
  const degrees = useCircuitStore((s) =>
    s.isSimulating ? (s.simulationResult?.componentOutputs[id]?.servoAngle ?? angle) : angle,
  );
  return (
    <group position={[0, 44, 15]} rotation-y={((90 - degrees) * Math.PI) / 180}>
      {/* Central hub */}
      <mesh castShadow>
        <cylinderGeometry args={[8.5, 9, 4.5, 20]} />
        <meshToonMaterial color="#f7eee1" />
      </mesh>
      {/* Tapered horn arm */}
      <mesh position={[19, 0, 0]} rotation-z={Math.PI / 2} castShadow>
        <cylinderGeometry args={[4.2, 6.8, 36, 12]} />
        <meshToonMaterial color="#f7eee1" />
      </mesh>
      <mesh position={[37, 0, 0]} castShadow>
        <cylinderGeometry args={[4.2, 4.2, 4.5, 16]} />
        <meshToonMaterial color="#f7eee1" />
      </mesh>
      {/* Horn mounting hole accents */}
      {[16, 24, 32].map((x) => (
        <mesh key={x} position={[x, 2.5, 0]}>
          <cylinderGeometry args={[1.3, 1.3, 0.5, 12]} />
          <meshBasicMaterial color="#4a4a55" />
        </mesh>
      ))}
      <mesh position={[0, 2.6, 0]}>
        <cylinderGeometry args={[2.4, 2.4, 0.6, 14]} />
        <meshBasicMaterial color="#b9c0c9" />
      </mesh>
    </group>
  );
}

export function useMeterReading(id: string) {
  const text = useCircuitStore((s) => {
    const out = s.isSimulating ? s.simulationResult?.componentOutputs[id] : undefined;
    return out?.meterValue == null ? "" : out.meterValue.toFixed(2) + " " + (out.meterUnit ?? "");
  });
  return text;
}
