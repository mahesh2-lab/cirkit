import { BenchSupply } from "./BenchSupply";
import { Glow, MotorRotor, SoundRings, ServoArm, useMeterReading } from "./SimulationEffects";
import { useCallback, useEffect, useMemo } from "react";
import { CanvasTexture, ExtrudeGeometry, LatheGeometry, Path, Shape, SRGBColorSpace, Vector2 } from "three";
import { getResistorColorBands } from "../../art/resistorBands";
import { BREADBOARD_SIZES, parseBreadboardColor } from "../../utils/breadboard";
import { Block, Finish, GlassFinish, MetalFinish, Print, Sockets } from "./BoardDetails";
import { Breadboard } from "./Breadboard";
import { Uno } from "./Uno";
import type { SceneModel } from "./layoutCircuit";

const ink = "#252533",
  charcoal = "#323442",
  steel = "#c5c9cf",
  brass = "#d8b464",
  copper = "#c46d3b",
  blue = "#2f6db0",
  cream = "#f7eee1",
  red = "#dd4538",
  gold = "#dcb979",
  pcbGreen = "#187a5b";

type XYZ = [number, number, number];

// Shared Edison pear-shaped glass bulb profile (reused across all light bulbs)
const bulbGeometry = new LatheGeometry(
  [
    new Vector2(0, 0),
    new Vector2(9.2, 0),
    new Vector2(9.6, 2.5),
    new Vector2(12.2, 6.5),
    new Vector2(15.6, 12.5),
    new Vector2(16.2, 17.5),
    new Vector2(14.5, 22.8),
    new Vector2(10.6, 26.8),
    new Vector2(5.4, 29.2),
    new Vector2(0, 29.8),
  ],
  28,
);

// Helper to build a double-D (flat top & bottom, curved sides) profile
function makeDoubleDShape(r = 18.4, flatHalf = 14.0) {
  const alpha = Math.acos(flatHalf / r);
  const shape = new Shape();
  shape.absarc(0, 0, r, alpha, Math.PI - alpha, false);
  shape.lineTo(-flatHalf, -Math.sin(alpha) * r);
  shape.absarc(0, 0, r, Math.PI + alpha, Math.PI * 2 - alpha, false);
  shape.closePath();
  return shape;
}

// Satin silver 130 hobby motor metal can with rounded front bevel
const motorBodyGeo = (() => {
  const geo = new ExtrudeGeometry(makeDoubleDShape(18.4, 14.0), {
    depth: 32,
    bevelEnabled: true,
    bevelThickness: 1.8,
    bevelSize: 0.7,
    bevelSegments: 4,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
})();

// Red molded plastic rear end-cap matching the double-D housing
const motorEndCapGeo = (() => {
  const geo = new ExtrudeGeometry(makeDoubleDShape(18.2, 13.8), {
    depth: 9.5,
    bevelEnabled: true,
    bevelThickness: 1.6,
    bevelSize: 0.7,
    bevelSegments: 3,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
})();

// Perforated copper/brass solder lug
const motorTabGeo = (() => {
  const shape = new Shape();
  const hw = 2.6;
  const hh = 3.2;
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();
  const hole = new Path();
  hole.absarc(0, 0.4, 1.25, 0, Math.PI * 2);
  shape.holes.push(hole);
  const geo = new ExtrudeGeometry(shape, {
    depth: 1.0,
    bevelEnabled: false,
  });
  geo.center();
  return geo;
})();

function useBrushedMetalTextures() {
  const textures = useMemo(() => {
    const w = 512;
    const h = 512;

    // Color map: rich brushed steel with subtle tonal bands and micro-grain
    const colorCanvas = document.createElement("canvas");
    colorCanvas.width = w;
    colorCanvas.height = h;
    const ctx = colorCanvas.getContext("2d")!;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#9ea4ad");
    grad.addColorStop(0.18, "#c8cdd4");
    grad.addColorStop(0.38, "#aeb4bc");
    grad.addColorStop(0.58, "#d4d8de");
    grad.addColorStop(0.8, "#a6acb5");
    grad.addColorStop(1, "#bcc1c9");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Bump map: matching horizontal brushing grooves for light-catching surface texture
    const bumpCanvas = document.createElement("canvas");
    bumpCanvas.width = w;
    bumpCanvas.height = h;
    const bctx = bumpCanvas.getContext("2d")!;
    bctx.fillStyle = "#808080";
    bctx.fillRect(0, 0, w, h);

    // Deterministic pseudo-random helper so SSR/re-renders stay stable
    const hash = (n: number) => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
      return s - Math.floor(s);
    };

    for (let y = 0; y < h; y++) {
      const fine = hash(y) - 0.5;
      const band = Math.sin(y * 0.21) * 0.35 + Math.cos(y * 0.67) * 0.25;
      const tone = fine * 0.9 + band * 0.4;
      const alpha = Math.min(0.24, 0.04 + Math.abs(tone) * 0.16);
      ctx.fillStyle = tone > 0 ? `rgba(255,255,255,${alpha})` : `rgba(38,42,50,${alpha})`;
      ctx.fillRect(0, y, w, 1);

      const bv = Math.max(0, Math.min(255, Math.round(128 + tone * 95)));
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(0, y, w, 1);
    }

    // Subtle longer brushed streaks
    for (let i = 0; i < 180; i++) {
      const sx = hash(i * 3.1) * w;
      const sy = hash(i * 7.3) * h;
      const len = 45 + hash(i * 11.7) * 180;
      const bright = hash(i * 5.9) > 0.5;
      ctx.fillStyle = bright ? "rgba(255,255,255,0.14)" : "rgba(42,46,54,0.12)";
      ctx.fillRect(sx, sy, len, 1);
      bctx.fillStyle = bright ? "rgba(230,230,230,0.4)" : "rgba(35,35,35,0.4)";
      bctx.fillRect(sx, sy, len, 1);
    }

    const map = new CanvasTexture(colorCanvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;

    const bumpMap = new CanvasTexture(bumpCanvas);
    bumpMap.anisotropy = 4;

    return { map, bumpMap };
  }, []);

  useEffect(
    () => () => {
      textures.map.dispose();
      textures.bumpMap.dispose();
    },
    [textures],
  );
  return textures;
}

function HobbyDcMotor130({ id }: { id: string }) {
  const { map, bumpMap } = useBrushedMetalTextures();
  return (
    <group position-y={14.7}>
      {/* Satin brushed silver double-D metal can */}
      <mesh geometry={motorBodyGeo} position={[1, 0, 0]} rotation-z={-Math.PI / 2} castShadow receiveShadow>
        <meshStandardMaterial map={map} bumpMap={bumpMap} bumpScale={0.22} metalness={0.28} roughness={0.36} />
      </mesh>
      {/* Flat top brushed steel plate */}
      <mesh position={[1, 14.72, 0]} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[32, 22]} />
        <meshStandardMaterial map={map} bumpMap={bumpMap} bumpScale={0.2} metalness={0.28} roughness={0.36} />
      </mesh>
      {/* Pair of dark rectangular top vent slots near the red cap seam */}
      {[-3.2, 3.2].map((z) => (
        <Block key={z} at={[-10.5, 14.78, z]} size={[4.2, 0.6, 2.2]} color="#4a1612" edge={false} />
      ))}
      {/* Small silver crimp latch windows on both curved sides near the front */}
      {[-1, 1].map((side) => (
        <Block key={side} at={[10.5, -1.5, side * 18.9]} size={[3.6, 5.2, 0.8]} color="#eceff3" edge={false} />
      ))}
      {/* Bright glossy red molded rear end-cap */}
      <mesh geometry={motorEndCapGeo} position={[-20.5, 0, 0]} rotation-z={-Math.PI / 2} castShadow receiveShadow>
        <meshPhongMaterial color="#e01e1b" shininess={75} specular="#ff9c9a" />
      </mesh>
      {/* Side molded crimp notches on the red end-cap */}
      {[-1, 1].map((side) => (
        <Block key={side} at={[-18.8, -0.5, side * 18.6]} size={[7.2, 5.2, 1.4]} color="#b01412" edge={false} />
      ))}
      {/* Raised red cylindrical rear bearing nub */}
      <group position={[-27.2, 0, 0]} rotation-z={-Math.PI / 2}>
        <mesh castShadow>
          <cylinderGeometry args={[6.8, 7.6, 4.2, 24]} />
          <meshPhongMaterial color="#e01e1b" shininess={70} specular="#ff9c9a" />
        </mesh>
      </group>
      {/* White molded terminal retainer block centered on top of red cap */}
      <Block at={[-18.5, 14.8, 0]} size={[4.8, 2.8, 13.5]} color="#f4f3ef" radius={0.6} edge={false} />
      {/* Curved brass/copper solder lugs flanking the white block (aligned near pos/neg pins) */}
      {([-10, 10] as const).map((z) => (
        <group key={z} position={[-19.5, 15.6, z]}>
          <mesh geometry={motorTabGeo} rotation-z={Math.PI / 6} castShadow>
            <meshStandardMaterial color="#e0a63b" metalness={0.45} roughness={0.32} />
          </mesh>
        </group>
      ))}
      {/* Also subtle brass pin-side tab bridges reaching back to the electrical anchor face */}
      {([-10, 10] as const).map((z) => (
        <group key={z} position={[-26.2, -1.5, z]}>
          <mesh geometry={motorTabGeo} rotation-y={Math.PI / 2} castShadow>
            <meshStandardMaterial color="#e0a63b" metalness={0.45} roughness={0.32} />
          </mesh>
        </group>
      ))}
      {/* Front stepped cylindrical bearing boss with dark recessed inner bore */}
      <group position={[20.2, 0, 0]} rotation-z={-Math.PI / 2}>
        <mesh castShadow receiveShadow>
          <cylinderGeometry args={[6.8, 7.2, 4.8, 28]} />
          <meshStandardMaterial map={map} bumpMap={bumpMap} bumpScale={0.18} metalness={0.3} roughness={0.34} />
        </mesh>
        <mesh position-y={2.45}>
          <cylinderGeometry args={[4.4, 4.4, 0.5, 24]} />
          <meshBasicMaterial color="#3c4048" />
        </mesh>
      </group>
      {/* Clean spinning output shaft */}
      <group rotation-z={-Math.PI / 2}>
        <MotorRotor id={id} />
      </group>
    </group>
  );
}

const matrixDots = Array.from({ length: 64 }, (_, i) => ({
  id: String(i),
  name: String(i),
  x: ((i % 8) - 3.5) * 10,
  y: (Math.floor(i / 8) - 3.5) * 10,
}));

const sevenSegBars: Array<{ at: XYZ; size: XYZ }> = [
  { at: [0, 15.2, -16], size: [16, 1.4, 3.6] }, // A
  { at: [9.2, 15.2, -8], size: [3.6, 1.4, 14] }, // B
  { at: [9.2, 15.2, 8], size: [3.6, 1.4, 14] }, // C
  { at: [0, 15.2, 16], size: [16, 1.4, 3.6] }, // D
  { at: [-9.2, 15.2, 8], size: [3.6, 1.4, 14] }, // E
  { at: [-9.2, 15.2, -8], size: [3.6, 1.4, 14] }, // F
  { at: [0, 15.2, 0], size: [16, 1.4, 3.6] }, // G
];

function Drum({
  at,
  r,
  topR,
  h,
  color,
  edge = true,
  metal = false,
  segments = 28,
}: {
  at: XYZ;
  r: number;
  topR?: number;
  h: number;
  color: string;
  edge?: boolean;
  metal?: boolean;
  segments?: number;
}) {
  return (
    <mesh position={at} castShadow receiveShadow>
      <cylinderGeometry args={[topR ?? r, r, h, segments]} />
      {metal ? <MetalFinish color={color} edge={edge} /> : <Finish color={color} edge={edge} />}
    </mesh>
  );
}

function Globe({
  at,
  r,
  color,
  edge = true,
  glass = false,
  opacity = 0.58,
}: {
  at: XYZ;
  r: number;
  color: string;
  edge?: boolean;
  glass?: boolean;
  opacity?: number;
}) {
  return (
    <mesh position={at} castShadow={!glass}>
      <sphereGeometry args={[r, 24, 16]} />
      {glass ? <GlassFinish color={color} opacity={opacity} edge={edge} /> : <Finish color={color} edge={edge} />}
    </mesh>
  );
}

function Mark({
  text,
  y,
  width = 38,
  depth = 13,
  color = cream,
}: {
  text: string;
  y: number;
  width?: number;
  depth?: number;
  color?: string;
}) {
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      ctx.font = "bold " + depth * 0.72 + "px Arial";
      ctx.fillStyle = color;
      ctx.fillText(text, 0, 0, width);
    },
    [text, width, depth, color],
  );
  return <Print width={width} depth={depth} height={y} draw={draw} />;
}

function Meter({ id, mode }: { id: string; mode: string }) {
  const value = useMeterReading(id);
  return <Mark text={value || mode} y={23.2} width={50} depth={14} color="#82f5cb" />;
}

function Axial({ model, resistance }: { model: string; resistance: number }) {
  const resistor = model === "resistor";
  const diode = model === "diode";
  const bands = resistor ? getResistorColorBands(resistance) : [steel];
  const bodyColor = resistor ? "#e5be84" : diode ? charcoal : "#5b9468";
  return (
    <group position-y={10} rotation={resistor ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2]}>
      {/* Central axial lead */}
      <Drum at={[0, 0, 0]} r={1.2} h={42} color={steel} edge={false} metal segments={16} />
      {/* Body */}
      {resistor ? (
        <>
          <Drum at={[0, 0, 0]} r={4.6} h={16} color={bodyColor} />
          <Drum at={[0, -9.5, 0]} r={5.4} h={5.5} color={bodyColor} />
          <Drum at={[0, 9.5, 0]} r={5.4} h={5.5} color={bodyColor} />
          <Globe at={[0, -11.5, 0]} r={5.1} color={bodyColor} edge={false} />
          <Globe at={[0, 11.5, 0]} r={5.1} color={bodyColor} edge={false} />
          {bands.map((color, i) => (
            <Drum
              key={i}
              at={[0, [-6.5, -2.5, 1.5, 9.2][i], 0]}
              r={i === 3 ? 5.6 : 4.85}
              h={2.2}
              color={color}
              edge={false}
            />
          ))}
        </>
      ) : (
        <>
          <Drum at={[0, 0, 0]} r={5.2} h={24} color={bodyColor} metal={!diode} />
          {diode ? (
            <Drum at={[0, 7.6, 0]} r={5.4} h={3.2} color={steel} edge={false} metal />
          ) : (
            <>
              <Drum at={[0, 11.2, 0]} r={5.4} h={3.2} color={gold} edge={false} metal />
              <Drum at={[0, -11.2, 0]} r={5.35} h={2.2} color={steel} edge={false} metal />
            </>
          )}
        </>
      )}
    </group>
  );
}

function LedPackage({ id, model, color }: { id: string; model: string; color: string }) {
  const rgb = model === "rgbLedCommonCathode";
  const lensColor = rgb ? "#eef3f5" : color;
  const glowColor = rgb ? "#ffffff" : color;
  return (
    <>
      {/* Base rim flange with subtle cathode flat notch */}
      <Drum at={[0, 11.2, 0]} r={12.4} h={3.6} color={lensColor} />
      <Block at={[0, 11.2, 11]} size={[11, 3.6, 3]} color={lensColor} edge={false} />
      {/* Internal metal anvil & post lead-frame electrodes */}
      <Block at={[-3.2, 17, 0]} size={[2.2, 12, 1.6]} color={steel} edge={false} />
      <Block at={[-2.2, 22, 0]} size={[5.2, 2.2, 2.2]} color={steel} edge={false} />
      <Block at={[3.2, 17, 0]} size={[2.2, 12, 1.6]} color={steel} edge={false} />
      <Block at={[2.2, 21.5, 0]} size={[3.6, 3.2, 1.8]} color={steel} edge={false} />
      {rgb && (
        <>
          <Globe at={[-2.5, 22.8, 0]} r={1.6} color="#ff4a42" edge={false} />
          <Globe at={[0, 22.8, 0]} r={1.6} color="#28e06c" edge={false} />
          <Globe at={[2.5, 22.8, 0]} r={1.6} color="#3a86ff" edge={false} />
        </>
      )}
      {/* Translucent resin barrel and dome */}
      <mesh position={[0, 19, 0]}>
        <cylinderGeometry args={[10.4, 10.6, 13, 28]} />
        <GlassFinish color={lensColor} opacity={rgb ? 0.52 : 0.62} edge />
      </mesh>
      <Globe at={[0, 25.5, 0]} r={10.4} color={lensColor} glass opacity={rgb ? 0.52 : 0.62} />
      <group position-y={24}>
        <Glow id={id} color={glowColor} radius={10.2} />
      </group>
    </>
  );
}

function LightBulbPackage({ id }: { id: string }) {
  return (
    <>
      {/* Insulated bottom contact */}
      <Drum at={[0, 9.5, 0]} r={5.5} h={3} color={ink} edge={false} />
      {/* Ribbed screw base collar */}
      <Drum at={[0, 14.5, 0]} r={10.5} h={10} color={brass} metal />
      {[12, 14.8, 17.6].map((y) => (
        <Drum key={y} at={[0, y, 0]} r={11.1} h={1.2} color={gold} edge={false} metal />
      ))}
      {/* Glass mount stem + filament supports */}
      <Drum at={[0, 22, 0]} r={3.2} h={8} color="#cfd6da" edge={false} />
      <Block at={[-4.2, 27, 0]} size={[1.1, 10, 1.1]} color={steel} edge={false} />
      <Block at={[4.2, 27, 0]} size={[1.1, 10, 1.1]} color={steel} edge={false} />
      <Block at={[0, 31.8, 0]} size={[9, 1.1, 1.1]} color="#ffb94d" edge={false} />
      {/* Edison pear glass globe */}
      <mesh geometry={bulbGeometry} position={[0, 18.5, 0]}>
        <GlassFinish color="#f9f1dc" opacity={0.44} shininess={120} />
      </mesh>
      <group position-y={33}>
        <Glow id={id} color="#ffc45d" radius={15.5} />
      </group>
    </>
  );
}

function Package({ item }: { item: SceneModel }) {
  const model = item.device.model;
  const p = item.part.properties;
  switch (model) {
    case "resistor":
    case "diode":
    case "tiltSwitch":
      return <Axial model={model} resistance={Number(p.resistance)} />;
    case "led":
    case "rgbLedCommonCathode":
      return <LedPackage id={item.part.id} model={model} color={String(p.color ?? "red")} />;
    case "lightBulb":
      return <LightBulbPackage id={item.part.id} />;
    case "pushButton":
      return (
        <>
          <Block at={[0, 7, 0]} size={[30, 12, 29]} color={ink} radius={2.2} />
          <Block at={[0, 13.8, 0]} size={[29, 2.8, 28]} color={steel} radius={0.8} />
          {/* Four corner crimp rivets */}
          {[-11, 11].map((x) =>
            [-10.5, 10.5].map((z) => (
              <Drum key={`${x}:${z}`} at={[x, 15.6, z]} r={2} h={1.2} color={charcoal} edge={false} />
            )),
          )}
          {/* Bezel collar + tactile button cap */}
          <Drum at={[0, 16, 0]} r={10.2} h={2} color={charcoal} edge={false} />
          <Drum at={[0, p.pressed ? 16 : 19.6, 0]} r={8.4} topR={7.6} h={p.pressed ? 6 : 8.5} color={red} />
          <Drum at={[0, p.pressed ? 19.2 : 24, 0]} r={6.2} h={0.7} color="#eb6155" edge={false} />
        </>
      );
    case "switch":
      return (
        <>
          {/* Mounting flange base */}
          <Block at={[0, 6.5, 0]} size={[34, 11, 22]} color={steel} radius={1.6} />
          <Block at={[0, 12.2, 0]} size={[28, 3, 20]} color={ink} />
          {/* Recessed slide track */}
          <Block at={[0, 14, 0]} size={[22, 1.5, 10]} color="#101219" edge={false} />
          {/* Slide actuator with grip ribs */}
          <group position-x={p.closed ? 6.5 : -6.5}>
            <Block at={[0, 19.5, 0]} size={[10, 10.5, 14]} color={charcoal} radius={1.2} />
            {[-2.5, 0, 2.5].map((x) => (
              <Block key={x} at={[x, 25, 0]} size={[1, 0.8, 12]} color={steel} edge={false} />
            ))}
          </group>
        </>
      );
    case "capacitor":
      return (
        <>
          <Drum at={[0, 18.5, 0]} r={12.5} h={31} color={blue} />
          {/* Polarity stripe */}
          <mesh position={[9.8, 18.5, 0]} rotation-y={Math.PI / 2}>
            <boxGeometry args={[6.5, 29, 5.8]} />
            <Finish color="#dde3e8" edge={false} />
          </mesh>
          <Drum at={[0, 34.2, 0]} r={11.8} h={1.2} color={steel} edge={false} metal />
          {/* Top stamped X-score vent lines */}
          <Block at={[0, 35, 0]} size={[18, 0.5, 0.9]} color="#7a808a" edge={false} />
          <Block at={[0, 35, 0]} size={[0.9, 0.5, 18]} color="#7a808a" edge={false} />
          <Drum at={[0, 8, 0]} r={12.6} h={2} color={charcoal} edge={false} />
        </>
      );
    case "piezoBuzzer":
      return (
        <>
          <Drum at={[0, 18, 0]} r={17} h={31} color={ink} />
          <Drum at={[0, 33.8, 0]} r={16.5} topR={15.2} h={1.6} color={charcoal} edge={false} />
          {/* Recessed brass diaphragm visible inside sound port */}
          <Drum at={[0, 34.2, 0]} r={7.2} h={0.8} color={brass} edge={false} metal />
          <Drum at={[0, 34.7, 0]} r={4.2} h={0.6} color="#090a10" edge={false} />
          <group position-x={-10}>
            <Mark text="+" y={34.8} width={10} depth={9} />
          </group>
          <SoundRings id={item.part.id} />
        </>
      );
    case "potentiometer":
      return (
        <>
          <Block at={[0, 8, 0]} size={[36, 14, 33]} color={blue} radius={3} />
          {/* Threaded collar & hex nut */}
          <Drum at={[0, 16, 0]} r={10.5} h={3} color={steel} edge={false} metal segments={6} />
          <Drum at={[0, 18, 0]} r={8.5} h={2.5} color={brass} edge={false} metal />
          {/* Fluted rotary knob */}
          <group rotation-y={(50 - Number(p.wiper ?? 50)) * 0.048}>
            <Drum at={[0, 24.5, 0]} r={14} topR={13} h={12} color={cream} segments={18} />
            <Drum at={[0, 30.7, 0]} r={11.5} h={0.7} color={charcoal} edge={false} />
            <Block at={[0, 31.3, -5]} size={[2.6, 1.1, 13]} color={cream} edge={false} />
          </group>
        </>
      );
    case "tmp36":
    case "npnBjt":
      return (
        <>
          {/* Classic TO-92 D-profile body */}
          <Drum at={[0, 21, -1]} r={11.5} h={21} color={ink} />
          <Block at={[0, 21, 5.2]} size={[22, 21, 10.5]} color={ink} radius={1.2} edge={false} />
          <group position-z={1.5}>
            <Mark text={model === "tmp36" ? "TMP36" : "2N2222"} y={31.8} width={20} depth={6.5} />
          </group>
        </>
      );
    case "rpiPico":
      return (
        <>
          <Block at={[0, 3, 0]} size={[86, 6, 202]} color={pcbGreen} radius={2.4} />
          {/* Gold castellated side pads */}
          {[-42.2, 42.2].map((x) => (
            <Block key={x} at={[x, 3.2, 0]} size={[2.4, 5.2, 186]} color={gold} edge={false} />
          ))}
          {/* RP2040 QFN chip */}
          <Block at={[0, 8.2, 4]} size={[32, 4.5, 32]} color={ink} radius={1} />
          <group position-z={4}>
            <Mark text="RP2040" y={10.8} width={28} depth={7} color="#cfd6da" />
          </group>
          {/* USB Micro-B shell & tongue */}
          <Block at={[0, 10, -96]} size={[31, 10, 22]} color={steel} radius={2} />
          <Block at={[0, 9.8, -106.8]} size={[24, 6, 1.4]} color={ink} edge={false} />
          {/* Crystal oscillator & inductor */}
          <Block at={[-20, 8, -32]} size={[11, 4, 14]} color={steel} radius={1} />
          <Block at={[20, 8, -50]} size={[12, 5, 12]} color={charcoal} radius={1} />
          {/* BOOTSEL button */}
          <Block at={[0, 8.2, -52]} size={[13, 4.5, 17]} color={steel} radius={1.2} />
          <Drum at={[0, 11.2, -52]} r={4.2} h={2.2} color={cream} edge={false} />
          {/* Onboard LED */}
          <group position={[20, 8, -74]}>
            <Glow onboard id={item.part.id} color="#20f789" radius={3.2} />
          </group>
          <group position-z={50}>
            <Mark text="PICO" y={6.2} width={36} depth={12} />
          </group>
        </>
      );
    case "esp32DevKitV1":
      return (
        <>
          <Block at={[0, 3, 0]} size={[98, 6, 202]} color={ink} radius={2.4} />
          {/* 2.4 GHz PCB meander antenna */}
          <Block at={[0, 6.2, -84]} size={[52, 0.8, 22]} color={charcoal} edge={false} />
          {[-18, -9, 0, 9, 18].map((x) => (
            <Block key={x} at={[x, 6.8, -84]} size={[2.2, 0.6, 18]} color={gold} edge={false} />
          ))}
          {/* ESP-WROOM-32 brushed RF shield can */}
          <Block at={[0, 10.5, -36]} size={[60, 9, 68]} color={steel} radius={1.6} />
          <group position-z={-36}>
            <Mark text="ESP32" y={15.2} width={44} depth={12} color={charcoal} />
          </group>
          {/* CP2102 USB-UART IC + voltage regulator */}
          <Block at={[0, 8.2, 32]} size={[22, 4.5, 22]} color={charcoal} radius={0.8} />
          <Block at={[-24, 8.2, 62]} size={[18, 4.5, 13]} color={charcoal} radius={0.8} />
          {/* USB Micro-B connector */}
          <Block at={[0, 10, 96]} size={[32, 11, 24]} color={steel} radius={2} />
          <Block at={[0, 9.8, 107.8]} size={[25, 6.5, 1.4]} color={ink} edge={false} />
          {/* EN & BOOT buttons */}
          {[-24, 24].map((x) => (
            <group key={x} position={[x, 0, 82]}>
              <Block at={[0, 8, 0]} size={[12, 4.2, 14]} color={steel} radius={1} />
              <Drum at={[0, 10.8, 0]} r={3.6} h={2} color={charcoal} edge={false} />
            </group>
          ))}
          <group position={[22, 8.5, 42]}>
            <Glow onboard id={item.part.id} color="#2ea8ff" radius={3} />
          </group>
        </>
      );
    case "battery9v":
      return (
        <>
          <Block at={[0, 15, 0]} size={[72, 30, 42]} color={ink} radius={4} />
          {/* Copper top band */}
          <Block at={[-18, 15.2, 0]} size={[26, 30.2, 42.2]} color={copper} radius={2} edge={false} />
          {/* Snap terminals (+ hex, - round) */}
          <Drum at={[-39, 15, -10]} r={5.2} h={8} color={steel} metal segments={6} />
          <Drum at={[-39, 15, 10]} r={4.8} h={8} color={brass} metal segments={20} />
          <group position-x={12}>
            <Mark text="9V" y={30.4} width={28} depth={16} color={cream} />
          </group>
        </>
      );
    case "batteryPack": {
      const count = Math.max(1, Math.min(4, Number(p.count ?? 2)));
      return (
        <>
          <Block at={[0, 12, 0]} size={[52, 24, 92]} color={charcoal} radius={3} />
          {/* Individual rounded AA cells */}
          {Array.from({ length: count }, (_, i) => {
            const x = ((i - (count - 1) / 2) * 34) / Math.max(1, count - 0.1);
            return (
              <group key={i} position={[count === 1 ? 0 : x, 19, 0]} rotation-x={Math.PI / 2}>
                <Drum at={[0, 0, 0]} r={10} h={76} color={ink} />
                <Drum at={[0, -28, 0]} r={10.1} h={18} color={copper} edge={false} />
                <Drum at={[0, 39, 0]} r={4.5} h={3} color={steel} edge={false} metal />
              </group>
            );
          })}
          <Mark text={`${count} × AA`} y={29.4} width={44} depth={11} />
        </>
      );
    }
    case "multimeter":
      return (
        <>
          {/* Yellow rubberized holster + dark slate face */}
          <Block at={[0, 10, 0]} size={[68, 20, 76]} color="#eba92d" radius={4.5} />
          <Block at={[0, 18.5, 0]} size={[60, 5, 68]} color={charcoal} radius={2.5} />
          {/* Recessed LCD bezel & live reading */}
          <Block at={[0, 21.5, -18]} size={[54, 2.5, 22]} color="#1c2a30" radius={1.2} />
          <group position-z={-18}>
            <Meter id={item.part.id} mode={String(p.mode ?? "V")} />
          </group>
          {/* Rotary range dial */}
          <Drum at={[0, 22.8, 10]} r={13.5} h={4} color={ink} />
          <Block at={[0, 25.8, 10]} size={[4.5, 3, 22]} color="#4a5060" radius={1} />
          {/* Banana jack sockets */}
          {[-14, 14].map((x) => (
            <group key={x} position={[x, 21.2, 29]}>
              <Drum at={[0, 0, 0]} r={5} h={2} color={x < 0 ? red : ink} edge={false} />
              <Drum at={[0, 0.8, 0]} r={2.6} h={1} color="#090b10" edge={false} />
            </group>
          ))}
        </>
      );
    case "dcMotor":
      return <HobbyDcMotor130 id={item.part.id} />;
    case "positionalServo":
      return (
        <>
          {/* Classic SG90 blue body + mounting flange ears */}
          <Block at={[0, 18, 0]} size={[43, 36, 76]} color={blue} radius={3} />
          <Block at={[0, 27, 0]} size={[43, 6, 102]} color={blue} radius={1.5} />
          {[-45, 45].map((z) => (
            <Drum key={z} at={[0, 30.2, z]} r={3.6} h={0.8} color="#0e1a2b" edge={false} />
          ))}
          {/* Gearbox dome & white nylon output hub */}
          <Drum at={[0, 37.5, 15]} r={13} h={6} color={blue} />
          <Drum at={[0, 41, 15]} r={7} h={4} color={cream} edge={false} />
          <ServoArm id={item.part.id} angle={Number(p.angle ?? 90)} />
        </>
      );
    case "keypad4x4":
      return (
        <>
          <Block at={[0, 4, 0]} size={[114, 8, 118]} color={ink} radius={2} />
          {/* Bottom flex ribbon tail hint */}
          <Block at={[0, 2.5, 62]} size={[34, 2, 10]} color={charcoal} edge={false} />
          {Array.from("123A456B789C*0#D", (key, i) => {
            const col = i % 4;
            const row = Math.floor(i / 4);
            const keyColor = col === 3 ? red : row === 3 && col !== 1 ? charcoal : blue;
            return (
              <group key={key} position={[(col - 1.5) * 26.5, 0, (row - 1.5) * 26.5]}>
                <Block at={[0, 10.5, 0]} size={[22, 6.5, 22]} color={keyColor} radius={2.5} />
                <Mark text={key} y={14} width={16} depth={15} />
              </group>
            );
          })}
        </>
      );
    case "i2cLcd16x2":
      return (
        <>
          <Block at={[0, 4, 0]} size={[148, 8, 70]} color={pcbGreen} radius={2} />
          {/* Corner brass mounting rings */}
          {[-66, 66].map((x) =>
            [-27, 27].map((z) => (
              <Drum key={`${x}:${z}`} at={[x, 8.2, z]} r={4.2} h={0.8} color={gold} edge={false} metal />
            )),
          )}
          {/* Matte black bezel frame */}
          <Block at={[0, 11, 0]} size={[132, 8, 56]} color={ink} radius={1.6} />
          {/* Backlit blue LCD glass */}
          <Block at={[0, 15.2, 0]} size={[118, 1.4, 42]} color="#2557b8" edge={false} />
          {/* Subtle 16x2 character cell blocks */}
          {[-9, 9].map((z) =>
            Array.from({ length: 16 }, (_, c) => (
              <Block key={`${z}:${c}`} at={[(c - 7.5) * 6.8, 16, z]} size={[5.2, 0.3, 12]} color="#3a72dc" edge={false} />
            )),
          )}
        </>
      );
    case "ssd1306Oled":
      return (
        <>
          <Block at={[0, 4, 0]} size={[82, 8, 58]} color={blue} radius={2} />
          {[-34, 34].map((x) =>
            [-22, 22].map((z) => (
              <Drum key={`${x}:${z}`} at={[x, 8.2, z]} r={3.5} h={0.8} color={gold} edge={false} metal />
            )),
          )}
          {/* Glossy black OLED glass panel */}
          <Block at={[0, 10, 2]} size={[74, 5, 44]} color="#0f131c" radius={1.2} />
          <Block at={[0, 12.8, -13]} size={[68, 0.4, 8]} color="#232c3d" edge={false} />
          <Block at={[0, 12.8, 5]} size={[68, 0.4, 24]} color="#171f2d" edge={false} />
        </>
      );
    case "sevenSegmentDisplay":
      return (
        <>
          <Block at={[0, 4, 0]} size={[48, 8, 54]} color={blue} radius={1.5} />
          <Block at={[0, 11, 0]} size={[40, 8, 48]} color={ink} radius={1} />
          {sevenSegBars.map((seg, i) => (
            <Block key={i} at={seg.at} size={seg.size} color="#46353a" radius={0.5} edge={false} />
          ))}
          <Drum at={[14.5, 15.2, 16]} r={2.2} h={1.2} color="#46353a" edge={false} />
        </>
      );
    case "ledMatrix8x8":
      return (
        <>
          <Block at={[0, 4, 0]} size={[96, 8, 92]} color={blue} radius={2} />
          <Block at={[0, 11, 0]} size={[88, 8, 86]} color={charcoal} radius={1.5} />
          <Sockets pins={matrixDots} height={15.2} />
        </>
      );
    default:
      if (model.startsWith("logic"))
        return (
          <>
            <Block at={[0, 8, 0]} size={[48, 16, 32]} color={ink} radius={2} />
            {/* DIP orientation notch & pin-1 dimple */}
            <Drum at={[-23, 16, 0]} r={4.2} h={1.2} color={charcoal} edge={false} />
            <Drum at={[-17, 16.2, 10]} r={1.8} h={0.6} color="#8b909a" edge={false} />
            <Mark text={model.slice(5).toUpperCase()} y={16.2} width={34} depth={11} />
          </>
        );
      return <Sensor model={model} name={item.device.name} />;
  }
}

function Sensor({ model, name }: { model: string; name: string }) {
  let head;
  switch (model) {
    case "ultrasonicDistance":
      return (
        <>
          <Block at={[0, 4, 0]} size={[92, 8, 36]} color={blue} radius={2} />
          {/* Central 4 MHz crystal oscillator can */}
          <Block at={[0, 11, 8]} size={[14, 6, 8]} color={steel} radius={3} />
          {[-23, 23].map((x) => (
            <group key={x}>
              <Drum at={[x, 20, 0]} r={16.5} h={26} color={steel} metal />
              <Drum at={[x, 33.4, 0]} r={15.5} h={1.2} color="#dde2e8" edge={false} metal />
              {/* Recessed acoustic mesh grille */}
              <Drum at={[x, 33.8, 0]} r={12.6} h={0.8} color={charcoal} edge={false} />
              <Drum at={[x, 34.1, 0]} r={5.5} h={0.6} color={steel} edge={false} metal />
            </group>
          ))}
        </>
      );
    case "photoresistor":
    case "ldrModule":
    case "ldrDigitalModule":
      head = (
        <>
          <Drum at={[0, 12, 0]} r={13.5} h={7} color="#c98842" />
          <Drum at={[0, 15.8, 0]} r={11.8} h={0.6} color="#f1d3a8" edge={false} />
          <Mark text="∿∿" y={16.2} width={22} depth={12} color="#9c3f28" />
          {model !== "photoresistor" && (
            <>
              <Block at={[-11, 12, 8]} size={[12, 8, 12]} color={blue} radius={1} />
              <Drum at={[-11, 16.5, 8]} r={3.6} h={1.4} color={brass} edge={false} metal />
              <Block at={[11, 10, 8]} size={[9, 4, 11]} color={ink} />
            </>
          )}
        </>
      );
      if (model === "photoresistor") return head;
      break;
    case "gasSensor":
      head = (
        <>
          <Drum at={[0, 10, 0]} r={18} h={5} color={charcoal} />
          <Drum at={[0, 20, 0]} r={16.5} h={18} color={steel} metal />
          <Globe at={[0, 29, 0]} r={16.2} color="#b4bac2" edge={false} />
          <Drum at={[0, 31, 0]} r={13} h={1.2} color={charcoal} edge={false} />
        </>
      );
      break;
    case "soundSensorModule":
      head = (
        <>
          {/* Electret mic capsule */}
          <Drum at={[0, 17, -4]} r={10.5} h={18} color={steel} metal />
          <Drum at={[0, 26.2, -4]} r={9} h={0.8} color="#171923" edge={false} />
          {/* Onboard trimpot */}
          <Block at={[12, 12, 8]} size={[11, 8, 11]} color={blue} radius={1} />
          <Drum at={[12, 16.5, 8]} r={3.2} h={1.2} color={brass} edge={false} metal />
        </>
      );
      break;
    case "pirSensor":
      head = (
        <>
          <Block at={[0, 10, 0]} size={[34, 6, 34]} color={cream} radius={1.5} />
          <mesh position={[0, 13, 0]}>
            <sphereGeometry args={[15.5, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <GlassFinish color={cream} opacity={0.86} shininess={45} />
          </mesh>
        </>
      );
      break;
    case "joystickModule":
      head = (
        <>
          {/* Dual-axis gimbal box */}
          <Block at={[0, 12, 0]} size={[28, 12, 28]} color={charcoal} radius={1.5} />
          <Drum at={[0, 20, 0]} r={5.5} h={8} color={steel} edge={false} metal />
          {/* Contoured matte-black thumb-cap dome */}
          <Drum at={[0, 25, 0]} r={15.5} topR={14.5} h={6} color={ink} />
          <Drum at={[0, 28.4, 0]} r={11.5} h={0.8} color={charcoal} edge={false} />
        </>
      );
      break;
    case "irObstacleSensor":
      head = (
        <>
          {[-9, 9].map((x) => (
            <group key={x} position={[x, 12, -10]} rotation-x={-Math.PI / 2}>
              <Drum at={[0, 0, 0]} r={5.8} h={12} color={x < 0 ? ink : "#dce8f5"} />
              <Globe at={[0, 6, 0]} r={5.6} color={x < 0 ? charcoal : "#e8f2ff"} edge={false} />
            </group>
          ))}
          <Block at={[0, 12, 8]} size={[13, 8, 13]} color={blue} radius={1} />
          <Drum at={[0, 16.5, 8]} r={3.8} h={1.2} color={brass} edge={false} metal />
        </>
      );
      break;
    case "soilMoistureSensor":
      return (
        <>
          <Block at={[0, 5, 0]} size={[68, 9, 16]} color={blue} radius={1.5} />
          {/* Tapered gold/steel fork prongs */}
          {[-17, 17].map((x) => (
            <group key={x}>
              <Block at={[x, 5, -34]} size={[11, 3.6, 56]} color={steel} radius={0.8} />
              <Block at={[x, 5, -63]} size={[7.5, 3.6, 10]} color={gold} edge={false} />
            </group>
          ))}
        </>
      );
    case "flexSensor":
      return (
        <>
          <Block at={[0, 5, -28]} size={[17, 4, 92]} color="#bda360" radius={1} />
          {[-60, -44, -28, -12, 4].map((z) => (
            <Block key={z} at={[0, 7.2, z]} size={[12, 0.5, 9]} color={charcoal} edge={false} />
          ))}
          <Block at={[0, 6, 15]} size={[19, 6, 8]} color={steel} />
        </>
      );
    default:
      head = <Mark text={name} y={8.2} />;
  }
  return (
    <>
      <Block at={[0, 4, 0]} size={[44, 8, 38]} color={blue} radius={2} />
      {head}
    </>
  );
}

export function PartModel({ item }: { item: SceneModel }) {
  const { device, part, pins, size, height } = item;
  if (device.model === "benchSupply") return <BenchSupply item={item} />;
  if (device.model === "arduinoUno")
    return (
      <>
        <Uno pins={item.pins} />
        <group position={[-35, 13, -43]}>
          <Glow onboard id={part.id} color="#ffae17" radius={4} />
        </group>
      </>
    );
  if (device.model === "wireJunction") return <Globe at={[0, 4, 0]} r={4} color={ink} />;
  if (device.model === "breadboard" || device.model === "breadboardSupply") {
    const x = -BREADBOARD_SIZES[size].bodyWidth / 2 - 32;
    return (
      <>
        <Breadboard size={size} color={parseBreadboardColor(part.properties.color)} />
        {device.model === "breadboardSupply" && (
          <>
            <Block at={[x, 15, 0]} size={[64, 30, 128]} color={pcbGreen} radius={2} />
            <Block at={[x, 38, -43]} size={[27, 16, 29]} color={steel} radius={1.8} />
            <Block at={[x, 38, 43]} size={[24, 16, 29]} color={ink} radius={1.8} />
            <Drum at={[x + 18, 32, 0]} r={4.2} h={4} color="#28e06c" edge={false} />
            {size === "mini" && <Sockets pins={pins.filter((p) => p.id.startsWith("pwr_"))} height={30} />}
          </>
        )}
      </>
    );
  }
  const header = ["esp32DevKitV1", "rpiPico"].includes(device.model);
  return (
    <>
      <Package item={item} />
      {header ? (
        <Sockets pins={pins} height={6} />
      ) : (
        pins.map((pin) => (
          <group key={pin.id}>
            <Block at={[pin.x, height / 2, pin.y]} size={[2, height, 2]} color={steel} edge={false} />
            {Math.abs(pin.y) >= Math.abs(pin.x) ? (
              <Block
                at={[pin.x, height - 1, pin.y / 2]}
                size={[2, 2, Math.max(2, Math.abs(pin.y))]}
                color={steel}
                edge={false}
              />
            ) : (
              <Block
                at={[pin.x / 2, height - 1, pin.y]}
                size={[Math.abs(pin.x), 2, 2]}
                color={steel}
                edge={false}
              />
            )}
          </group>
        ))
      )}
    </>
  );
}
