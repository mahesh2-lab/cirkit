import { useCallback } from "react";
import { Path, Shape } from "three";
import type { DevicePin } from "../../types/circuit";
import { Block, Finish, MetalFinish, Print, Sockets } from "./BoardDetails";

const black = "#242533",
  charcoal = "#353747",
  metal = "#c9c6be",
  gold = "#dcb979",
  pcbBlue = "#1f5f7a",
  cream = "#fffdf3",
  red = "#ce4741";

const pcb = new Shape();
pcb.moveTo(-122, 94);
for (const [x, y] of [
  [118, 94],
  [126, 86],
  [126, 24],
  [131, 18],
  [131, -66],
  [123, -74],
  [123, -94],
  [-122, -94],
])
  pcb.lineTo(x, y);
pcb.closePath();

const mounts = [
  [-103, 15],
  [-82, 85],
  [116, -70],
  [116, 61],
];
for (const [x, z] of mounts) {
  const hole = new Path();
  hole.absarc(x, -z, 5.6, 0, Math.PI * 2);
  pcb.holes.push(hole);
}

const labels: Record<string, string> = {
  gnd1: "GND",
  gnd2: "GND",
  gnd3: "GND",
  reset: "RST",
  d1: "TX1",
  d0: "RX0",
};

const smdLeds = [
  { x: -35, label: "L", color: "#f4ca73" },
  { x: -21, label: "TX", color: "#f4ca73" },
  { x: -7, label: "RX", color: "#f4ca73" },
  { x: 7, label: "ON", color: "#2be084" },
];

export function Uno({ pins }: { pins: DevicePin[] }) {
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      // Subtle copper PCB traces under silkscreen
      ctx.strokeStyle = "rgba(116, 200, 218, 0.24)";
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 10; i++) {
        const px = -27 + i * 10;
        ctx.beginPath();
        ctx.moveTo(px, 12);
        ctx.lineTo(px, -34);
        ctx.lineTo(px + (i < 5 ? -10 : 8), -52);
        ctx.lineTo(px + (i < 5 ? -10 : 8), -76);
        ctx.stroke();
      }
      for (let i = 0; i < 6; i++) {
        const px = 60 + i * 10;
        ctx.beginPath();
        ctx.moveTo(px - 22, 40);
        ctx.lineTo(px - 22, 58);
        ctx.lineTo(px, 68);
        ctx.lineTo(px, 78);
        ctx.stroke();
      }

      // Pin labels
      ctx.fillStyle = cream;
      ctx.font = "bold 6.5px Arial";
      for (const { id, x, y } of pins) {
        ctx.save();
        ctx.translate(x, y - Math.sign(y) * 18);
        ctx.rotate(-Math.PI / 2);
        const pwm = /^d(3|5|6|9|10|11)$/.test(id);
        ctx.fillText(labels[id] ?? (pwm ? "~" : "") + id.replace(/^d/, "").toUpperCase(), 0, 0, 22);
        ctx.restore();
      }

      // Group header bars & titles
      ctx.strokeStyle = "rgba(255, 253, 243, 0.72)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-62, -57);
      ctx.lineTo(104, -57);
      ctx.moveTo(-24, 59);
      ctx.lineTo(44, 59);
      ctx.moveTo(56, 59);
      ctx.lineTo(114, 59);
      ctx.stroke();

      ctx.font = "bold 6.8px Arial";
      ctx.fillText("DIGITAL (PWM ~)", 30, -51);
      ctx.fillText("POWER", 10, 53);
      ctx.fillText("ANALOG IN", 85, 53);

      // Brand badge
      ctx.fillStyle = cream;
      ctx.fillRect(10, -32, 86, 26);
      ctx.fillStyle = pcbBlue;
      ctx.font = "bold 16px Arial";
      ctx.fillText("UNO R3", 53, -19);

      // Micro markings
      ctx.fillStyle = cream;
      ctx.font = "bold 5px Arial";
      ctx.fillText("ICSP", 108, -17);
      ctx.fillText("RESET", -100, -64);
      for (const led of smdLeds) {
        ctx.fillText(led.label, led.x, -34);
      }

      // Mounting hole rings
      ctx.strokeStyle = "#e3c584";
      ctx.lineWidth = 1.8;
      for (const [x, z] of mounts) {
        ctx.beginPath();
        ctx.arc(x, z, 7.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    },
    [pins],
  );

  const drawDip = useCallback((ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = "#b9bcc7";
    ctx.font = "bold 6.5px monospace";
    ctx.fillText("ATMEGA328P-PU", 0, -2.5, 110);
    ctx.font = "5px monospace";
    ctx.fillStyle = "#8a8f9e";
    ctx.fillText("CIRKIT  REV 3", 0, 5, 80);
  }, []);

  const drawCrystal = useCallback((ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = "#484a56";
    ctx.font = "bold 4.8px monospace";
    ctx.fillText("16.000", 0, 0, 22);
  }, []);

  return (
    <>
      {/* Main beveled PCB */}
      <mesh rotation-x={-Math.PI / 2} position-y={2} castShadow receiveShadow>
        <extrudeGeometry
          args={[pcb, { depth: 6, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.45, bevelSegments: 1 }]}
        />
        <Finish color={pcbBlue} />
      </mesh>

      {/* Gold mounting-hole annular pads */}
      {mounts.map(([x, z]) => (
        <mesh key={`${x}:${z}`} rotation-x={-Math.PI / 2} position={[x, 8.65, z]}>
          <ringGeometry args={[5.5, 7.8, 20]} />
          <meshBasicMaterial color={gold} />
        </mesh>
      ))}

      <Print width={262} depth={188} height={8.5} draw={draw} />

      {/* Female pin header sockets (exact catalog pin order/positions) */}
      <Sockets pins={pins} height={40} dark />

      {/* USB Type-B metal shell, dark cavity, ivory tongue & 4 gold contacts */}
      <mesh position={[-112, 29, -37]} castShadow receiveShadow>
        <boxGeometry args={[62, 42, 46]} />
        <MetalFinish color={metal} />
      </mesh>
      <Block at={[-112, 50.4, -37]} size={[56, 1, 40]} color="#d8d5ce" edge={false} />
      <Block at={[-143.1, 29, -37]} size={[1, 33, 37]} color={black} />
      <Block at={[-143.8, 28, -37]} size={[1, 16, 22]} color="#ece6d5" edge={false} />
      {[-7, -2.4, 2.4, 7].map((dz) => (
        <Block key={dz} at={[-144.3, 29, -37 + dz]} size={[0.5, 4, 2.2]} color={gold} edge={false} />
      ))}

      {/* DC Barrel Power Jack with bezel collar and center pin */}
      <Block at={[-102, 23, 54]} size={[51, 30, 35]} color={black} radius={2} />
      <group position={[-122, 27, 54]} rotation-z={Math.PI / 2}>
        {(
          [
            [17, 21, 0, black],
            [12.5, 1.2, 10.6, "#0d0f17"],
            [3.6, 2.6, 11.2, metal],
          ] as const
        ).map(([r, h, y, c]) => (
          <mesh key={r} position-y={y} castShadow>
            <cylinderGeometry args={[r, r, h, 32]} />
            <Finish color={c} edge={false} />
          </mesh>
        ))}
      </group>

      {/* Reset tactile pushbutton with steel frame & 4 corner pads */}
      <Block at={[-100, 11.5, -79]} size={[21, 7, 20]} color={metal} radius={1} />
      {[-11, 11].map((dx) =>
        [-10, 10].map((dz) => (
          <Block key={`${dx}:${dz}`} at={[-100 + dx, 9.2, -79 + dz]} size={[4, 1.6, 4]} color={gold} edge={false} />
        )),
      )}
      <mesh position={[-100, 16, -79]}>
        <cylinderGeometry args={[7.2, 7.6, 2.2, 16]} />
        <Finish color={charcoal} edge={false} />
      </mesh>
      <mesh position={[-100, 19.6, -79]} castShadow>
        <cylinderGeometry args={[5.8, 6.2, 6, 16]} />
        <Finish color={red} />
      </mesh>

      {/* ATmega328P DIP-28 socket, chip body, notch, pin-1 dimple & 28 leads */}
      <Block at={[38, 12.2, 26]} size={[146, 8, 32]} color={charcoal} radius={1} />
      <Block at={[38, 20, 26]} size={[140, 12, 27]} color={black} radius={1.6} />
      {/* Orientation notch & pin-1 dimple */}
      <mesh position={[-31.5, 26.2, 26]}>
        <cylinderGeometry args={[4.4, 4.4, 1, 16]} />
        <Finish color={charcoal} edge={false} />
      </mesh>
      <mesh position={[-25, 26.2, 33]}>
        <cylinderGeometry args={[1.8, 1.8, 0.7, 12]} />
        <Finish color="#7c8290" edge={false} />
      </mesh>
      <group position={[38, 0, 26]}>
        <Print width={120} depth={22} height={26.1} draw={drawDip} />
      </group>
      {Array.from({ length: 14 }, (_, i) =>
        [-1, 1].map((side) => (
          <Block
            key={i * 2 + side / 2}
            at={[-27 + i * 10, 14, 26 + side * 15]}
            size={[3.8, 11, 3.8]}
            color={metal}
            edge={false}
          />
        )),
      )}

      {/* ATmega16U2 USB-UART QFN-32 chip with 4-side solder pads */}
      <Block at={[-51, 12.5, -21]} size={[22, 8.5, 22]} color={black} radius={0.8} />
      {[-12, 12].map((off) =>
        Array.from({ length: 6 }, (_, i) => {
          const p = (i - 2.5) * 3.4;
          return (
            <group key={`${off}:${i}`}>
              <Block at={[-51 + off, 9.2, -21 + p]} size={[2.2, 1.4, 1.5]} color={gold} edge={false} />
              <Block at={[-51 + p, 9.2, -21 + off]} size={[1.5, 1.4, 2.2]} color={gold} edge={false} />
            </group>
          );
        }),
      )}

      {/* 16.000 MHz HC-49S Crystal Oscillator */}
      <Block at={[-18, 9.6, -19]} size={[33, 2.2, 15]} color={charcoal} radius={1} edge={false} />
      <mesh position={[-18, 14.5, -19]} castShadow>
        <boxGeometry args={[29, 9.5, 12]} />
        <MetalFinish color={metal} />
      </mesh>
      <group position={[-18, 0, -19]}>
        <Print width={26} depth={9} height={19.4} draw={drawCrystal} />
      </group>

      {/* Gold/green 500 mA resettable PTC polyfuse */}
      <Block at={[-74, 10.5, -13]} size={[12, 4.5, 17]} color={gold} radius={0.8} />
      <Block at={[-74, 11.2, -13]} size={[10, 4.5, 11]} color="#256c4d" edge={false} />

      {/* Voltage regulator (AMS1117 / NCP1117) with heatsink tab */}
      <Block at={[-82, 11.5, 26]} size={[20, 6.5, 14]} color={black} radius={0.8} />
      <Block at={[-82, 9.6, 17.5]} size={[14, 2.2, 6]} color={metal} edge={false} />
      {[-6, 0, 6].map((dx) => (
        <Block key={dx} at={[-82 + dx, 9.6, 34]} size={[2.2, 2.2, 5]} color={metal} edge={false} />
      ))}

      {/* LM358 SOIC-8 op-amp & tiny reverse-polarity diode */}
      <Block at={[-63, 11, 2]} size={[14, 5, 12]} color={black} radius={0.6} />
      <Block at={[-63, 11, 28]} size={[12, 5.5, 8]} color={black} radius={0.6} />
      <Block at={[-59.5, 11.2, 28]} size={[2.2, 5.7, 8.2]} color={metal} edge={false} />

      {/* Dual electrolytic power capacitors with stamped X-score vents */}
      {[-62, -41].map((x) => (
        <group key={x} position={[x, 8, 54]}>
          <mesh position-y={13} castShadow>
            <cylinderGeometry args={[9, 9, 26, 24]} />
            <Finish color="#3d3f50" />
          </mesh>
          <mesh position-y={26.4}>
            <cylinderGeometry args={[8.5, 8.5, 1, 24]} />
            <MetalFinish color={metal} edge={false} />
          </mesh>
          <Block at={[0, 27.1, 0]} size={[11, 0.4, 0.8]} color="#6f737f" edge={false} />
          <Block at={[0, 27.1, 0]} size={[0.8, 0.4, 11]} color="#6f737f" edge={false} />
        </group>
      ))}

      {/* SMD status LEDs (L at exact [-35, 13, -43] anchor for Glow!) & neighboring resistor packs */}
      <Block at={[-56, 10, -43]} size={[10, 4, 6]} color={charcoal} edge={false} />
      <Block at={[-49, 10, -43]} size={[8, 3.6, 5]} color="#d6b47a" edge={false} />
      {smdLeds.map((led) => (
        <group key={led.label} position={[led.x, 10, -43]}>
          <Block at={[0, 0, 0]} size={[9, 4, 5]} color={metal} edge={false} />
          <Block at={[0, 1, 0]} size={[5, 3, 5]} color={led.color} edge={false} />
        </group>
      ))}

      {/* Primary ICSP 2x3 header with plastic shroud base */}
      <Block at={[108, 12, -3]} size={[28, 7.5, 18]} color={black} radius={0.8} />
      {[-8, 2].map((z) =>
        [98, 108, 118].map((x) => (
          <Block key={`${x}:${z}`} at={[x, 21, z]} size={[3, 21, 3]} color={gold} edge={false} />
        )),
      )}

      {/* Secondary ICSP1 (ATmega16U2) 2x3 header near top-left */}
      <Block at={[-74, 11.5, -54]} size={[18, 6.5, 28]} color={black} radius={0.8} />
      {[-64, -54, -44].map((z) =>
        [-79, -69].map((x) => (
          <Block key={`${x}:${z}`} at={[x, 19.5, z]} size={[2.8, 17, 2.8]} color={gold} edge={false} />
        )),
      )}

      {/* Small decoupling ceramic SMD caps */}
      {[
        [-30, 8],
        [44, -43],
        [72, -43],
        [82, 42],
      ].map(([x, z]) => (
        <Block key={`${x}:${z}`} at={[x, 9.8, z]} size={[6, 3, 3.6]} color="#cfa96e" edge={false} />
      ))}
    </>
  );
}
