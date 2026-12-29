import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { publicSeoPages, shareSlug } from "../../../lib/seo";
import { siteAssets } from "../../../lib/siteAssets";
import { BRAND_COLORS, BRAND_NAME, BRAND_TAGLINE } from "../../../lib/brand";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return publicSeoPages.map((page) => ({ slug: shareSlug(page.path) }));
}

export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = publicSeoPages.find((item) => shareSlug(item.path) === slug);
  if (!page) return new Response(null, { status: 404 });
  const [screenshot, icon] = await Promise.all([
    readFile(path.join(process.cwd(), "public", siteAssets.showcase.socialPreview.src.slice(1))),
    readFile(path.join(process.cwd(), "public", siteAssets.brand.icon192.slice(1))),
  ]);
  const title = page.path === "/" ? BRAND_TAGLINE : page.title.replace(/\s*\|\s*Cirkit$/, "");
  return new ImageResponse(
    <div style={{ display: "flex", height: "100%", width: "100%", background: BRAND_COLORS.forest, color: BRAND_COLORS.paper, padding: 52, alignItems: "center", gap: 36 }}>
      <div style={{ display: "flex", flexDirection: "column", width: 490, gap: 22 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:image/png;base64,${icon.toString("base64")}`} width={58} height={58} alt="" />
          <div style={{ fontSize: 38, fontWeight: 700 }}>{BRAND_NAME}</div>
        </div>
        <div style={{ fontSize: title.length > 50 ? 42 : 50, fontWeight: 700, lineHeight: 1.13 }}>{title}</div>
        <div style={{ fontSize: 21, lineHeight: 1.35, color: "#d5eadc" }}>{page.description}</div>
        <div style={{ fontSize: 19, fontWeight: 600, color: BRAND_COLORS.mint }}>cirkit.heymahesh.in</div>
      </div>
      {/* Satori renders the actual product screenshot directly. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`data:image/png;base64,${screenshot.toString("base64")}`} width={570} height={356} alt="Cirkit circuit workspace" style={{ borderRadius: 8, border: "2px solid #386552" }} />
    </div>,
    { width: 1200, height: 630 },
  );
}
