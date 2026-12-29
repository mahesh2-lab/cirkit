import type { MetadataRoute } from "next";
import { BRAND_COLORS, BRAND_NAME } from "../lib/brand";
import { homeSeo } from "../lib/seo";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND_NAME,
    short_name: BRAND_NAME,
    description: homeSeo.description,
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "browser",
    theme_color: BRAND_COLORS.forest,
    background_color: BRAND_COLORS.paper,
    icons: [
      ...[192, 512].map((size) => ({
        src: `/assets/brand/icon-${size}.png`,
        sizes: `${size}x${size}`,
        type: "image/png",
      })),
      { src: "/assets/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
