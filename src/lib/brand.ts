export const BRAND_NAME = "Cirkit";
export const BRAND_TAGLINE = "Prototype before you build.";
export const BRAND_DESCRIPTION = "Design, wire and simulate electronic circuits online with Cirkit. Explore Arduino, breadboards, virtual components, schematics and tutorials.";
export const BRAND_ACTIONS = {
  createAccount: "Create free account",
  openWorkspace: "Open workspace",
} as const;

// CSS consumers use src/styles/brand.css; these values are for metadata and
// server-generated imagery, where CSS custom properties are not available.
export const BRAND_COLORS = {
  forest: "#0b2e22",
  mint: "#6ee7b7",
  paper: "#f6f8f6",
} as const;
