import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Outlines, RoundedBox } from "@react-three/drei";
import { BoxGeometry, CanvasTexture, DataTexture, InstancedMesh, Matrix4, RedFormat, SRGBColorSpace } from "three";
import type { DevicePin } from "../../types/circuit";

const bands = new DataTexture(new Uint8Array([64, 154, 255]), 3, 1, RedFormat);
bands.needsUpdate = true;

const metalBands = new DataTexture(new Uint8Array([108, 198, 255]), 3, 1, RedFormat);
metalBands.needsUpdate = true;

export function Finish({
  color,
  edge = true,
  thickness = 0.75,
}: {
  color: string;
  edge?: boolean;
  thickness?: number;
}) {
  return (
    <>
      <meshToonMaterial color={color} gradientMap={bands} />
      {edge && <Outlines thickness={thickness} color="#2e2b36" />}
    </>
  );
}

export function MetalFinish({
  color,
  edge = true,
  thickness = 0.65,
}: {
  color: string;
  edge?: boolean;
  thickness?: number;
}) {
  return (
    <>
      <meshToonMaterial color={color} gradientMap={metalBands} />
      {edge && <Outlines thickness={thickness} color="#3b3a44" />}
    </>
  );
}

export function GlassFinish({
  color,
  opacity = 0.58,
  edge = true,
  thickness = 0.6,
  shininess = 90,
}: {
  color: string;
  opacity?: number;
  edge?: boolean;
  thickness?: number;
  shininess?: number;
}) {
  return (
    <>
      <meshPhongMaterial
        color={color}
        transparent
        opacity={opacity}
        shininess={shininess}
        specular="#ffffff"
        depthWrite={false}
      />
      {edge && <Outlines thickness={thickness} color="#2e2b36" />}
    </>
  );
}

const unitBox = new BoxGeometry();

type Triple = [number, number, number];

export function Block({ at, size, color, radius = 0, edge = true }: {
  at: Triple; size: Triple; color: string; radius?: number; edge?: boolean;
}) {
  return radius ? (
    <RoundedBox position={at} args={size} radius={radius} smoothness={2} castShadow receiveShadow>
      <Finish color={color} edge={edge} />
    </RoundedBox>
  ) : (
    <mesh position={at} geometry={unitBox} scale={size} castShadow receiveShadow>
      <Finish color={color} edge={edge} />
    </mesh>
  );
}

export function pinMatrix(matrix: Matrix4, pin: DevicePin, height: number) {
  return matrix.makeTranslation(pin.x, height, pin.y);
}

// Instance order is the catalog pin order. The hit instanceId resolves to pins[instanceId].
export function Sockets({ pins, height, dark = false }: {
  pins: DevicePin[]; height: number; dark?: boolean;
}) {
  const sockets = useRef<InstancedMesh>(null);
  const headers = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    for (const mesh of [sockets.current, headers.current]) {
      if (!mesh) continue;
      const matrix = new Matrix4();
      const level = mesh === headers.current ? height - 16 : height;
      pins.forEach((pin, i) => mesh.setMatrixAt(i, pinMatrix(matrix, pin, level)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [pins, height, dark]);
  return (
    <>
    {dark && <instancedMesh ref={headers} args={[undefined, undefined, pins.length]} castShadow receiveShadow>
      <boxGeometry args={[9.98, 32, 10]} />
      <Finish color="#292938" edge={false} />
    </instancedMesh>}
    <instancedMesh ref={sockets} args={[undefined, undefined, pins.length]} userData={{ pins }}>
      <cylinderGeometry args={[dark ? 3.8 : 3.2, dark ? 4.6 : 4.4, 0.7, 4, 1, false, Math.PI / 4]} />
      <meshBasicMaterial color={dark ? "#070912" : "#4a4647"} />
    </instancedMesh>
    </>
  );
}

// One transparent silkscreen per board. Coordinates stay in the editor's local units.
export function Print({ width, depth, height, draw }: {
  width: number; depth: number; height: number; draw: (ctx: CanvasRenderingContext2D) => void;
}) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = width * 3;
    canvas.height = depth * 3;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(3, 3);
    ctx.translate(width / 2, depth / 2);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    draw(ctx);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    return map;
  }, [width, depth, draw]);
  useEffect(() => () => texture.dispose(), [texture]);
  return <mesh rotation-x={-Math.PI / 2} position-y={height + 0.12}>
    <planeGeometry args={[width, depth]} />
    <meshBasicMaterial map={texture} transparent depthWrite={false} />
  </mesh>;
}

