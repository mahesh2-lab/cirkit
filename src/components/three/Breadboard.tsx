import { useCallback } from "react";
import { BREADBOARD_SIZES, generateBreadboardPins, type BreadboardSize, type BreadboardColor } from "../../utils/breadboard";
import { Block, Print, Sockets } from "./BoardDetails";

const colors = { white: "#fff9ea", blue: "#87bad6", black: "#42434b", translucent: "#e0e8e6" };

export function Breadboard({ size, color = "white" }: { size: BreadboardSize; color?: BreadboardColor }) {
  const spec = BREADBOARD_SIZES[size];
  const { bodyWidth: width, bodyHeight: depth, cols, sections, hasRails } = spec;
  const pins = generateBreadboardPins(size, false);
  const draw = useCallback((ctx: CanvasRenderingContext2D) => {
    ctx.font = "bold 6px Arial";
    for (let s = 0; s < sections; s++) {
      const center = (s - (sections - 1) / 2) * 220;
      ctx.fillStyle = color === "black" ? "#faf6ee" : "#65605b";
      for (const side of [-1, 1]) {
        for (let i = 1; i <= cols; i++) {
          if (i === 1 || i % 5 === 0 || i === cols)
            ctx.fillText(String(i), (i - (cols + 1) / 2) * 10, center + side * 65);
        }
        for (const pin of pins) {
          const row = /(?:^|_)([a-j])1$/.exec(pin.id);
          if (row && Math.abs(pin.y - center) < 60)
            ctx.fillText(row[1].toUpperCase(), side * (width / 2 - 7), pin.y);
        }
      }
      if (!hasRails) continue;
      for (const [y, sign] of [[-101, "−"], [-79, "+"], [79, "−"], [101, "+"]] as const) {
        ctx.fillStyle = sign === "+" ? "#df4840" : "#387dce";
        ctx.fillRect(-width / 2 + 13, center + y, width - 26, 1.6);
        for (const side of [-1, 1]) ctx.fillText(sign, side * (width / 2 - 7), center + y);
      }
    }
  }, [color, cols, hasRails, pins, sections, width]);
  return <>
    <Block at={[0, 11, 0]} size={[width, 22, depth]} color={colors[color]} radius={3} />
    {Array.from({ length: sections }, (_, s) => (
      <group key={s} position-z={(s - (sections - 1) / 2) * 220}>
        {[-1, 1].map(side => <group key={side}>
          <Block at={[0, 26, side * 39]} size={[width, 8, 66]} color={colors[color]} radius={1.7} edge={false} />
          {hasRails && <Block at={[0, 26, side * 90]} size={[width, 8, 32]} color={colors[color]} radius={1.5} edge={false} />}
        </group>)}
        <Block at={[0, 22, 0]} size={[width - 3, 1, 12]} color={color === "black" ? "#292932" : "#c9bfae"} edge={false} />
      </group>
    ))}
    <Print width={width} depth={depth} height={30} draw={draw} />
    <Sockets pins={pins} height={30} />
  </>;
}
