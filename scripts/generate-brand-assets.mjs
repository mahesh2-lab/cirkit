import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { fileURLToPath } from "node:url";

const source = await readFile(new URL("../design-assets/originals/brand/final/circuit-interlock.svg", import.meta.url), "utf8");
const paths = source.match(/<path d="[^"]+"\s*\/>/g)?.join("\n  ");
if (!paths) throw new Error("Missing Circuit Interlock paths");

const palette = { emerald: "#16734C", mint: "#6EE7B7", forest: "#0B2E22", ink: "#18181B" };
const brand = new URL("../public/assets/brand/", import.meta.url);
const standalone = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="${fill}">\n  ${paths}\n</svg>\n`;
const tile = (maskable = false) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">\n  <rect width="48" height="48" rx="${maskable ? 0 : 8}" fill="${palette.forest}"/>\n  <g transform="${maskable ? "translate(9 9) scale(.625)" : "translate(4.8 4.8) scale(.8)"}" fill="${palette.mint}">\n    ${paths}\n  </g>\n</svg>\n`;

for (const [name, fill] of Object.entries({ "mark-light": palette.emerald, "mark-dark": palette.mint, "mark-mono": palette.ink, "mark-white": "#FFFFFF" })) {
  await writeFile(new URL(`${name}.svg`, brand), standalone(fill));
}
const wordmark = await readFile(new URL("../design-assets/originals/brand/final/wordmark.svg", import.meta.url), "utf8");
const wordmarkWidth = Number(wordmark.match(/viewBox="0 0 ([\d.]+) 48"/)?.[1]);
const wordmarkPaths = wordmark.match(/<g[\s\S]*<\/g>/)?.[0];
if (!wordmarkWidth || !wordmarkPaths) throw new Error("Missing outlined Cirkit wordmark");
for (const [name, mark, text] of [["logo-light", palette.emerald, palette.ink], ["logo-dark", palette.mint, "#FFFFFF"], ["logo-mono", palette.ink, palette.ink], ["logo-white", "#FFFFFF", "#FFFFFF"]]) {
  const lockup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${56 + wordmarkWidth} 48" role="img" aria-label="Cirkit"><g fill="${mark}">${paths}</g><g transform="translate(56 0)" fill="${text}">${wordmarkPaths}</g></svg>\n`;
  await writeFile(new URL(`${name}.svg`, brand), lockup);
}
const favicon = tile();
await writeFile(new URL("../public/favicon.svg", import.meta.url), favicon);
for (const size of [180, 192, 512]) {
  await sharp(Buffer.from(favicon)).resize(size, size).png().toFile(fileURLToPath(new URL(`icon-${size}.png`, brand)));
}
await sharp(Buffer.from(tile(true))).resize(512, 512).png().toFile(fileURLToPath(new URL("icon-maskable-512.png", brand)));
console.log("Cirkit SVG variants and PNG icons generated.");

