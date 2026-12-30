import type { DeviceDefinition } from "../types/circuit";

export const BETA_DEVICES = new Set(["ldr-module"]);
export const BETA_3D_VIEW_OPTION = "3dView";

export function isComponentVisible(device: Pick<DeviceDefinition, "id" | "visible">, options: string[]) {
  return device.visible !== false && (!BETA_DEVICES.has(device.id) || options.includes(device.id));
}

export function is3dViewEnabled(options: string[]) {
  return options.includes(BETA_3D_VIEW_OPTION);
}

export const betaOptions = [
  ["ldr-module", "LDR light sensor", "Add the legacy light sensor to the component library."],
  [BETA_3D_VIEW_OPTION, "3D workspace", "Enable the interactive 3D circuit editor tab and lesson launches."],
  ["quickPlace", "Single-click placement", "Click a component once to place it on the canvas."],
  ["compact", "Compact grid", "Fit more components in the panel with smaller previews."],
  ["pins", "Pin counts", "Show the number of pins below each grid preview."],
] as const;

export type BetaPreferences = { enabled: boolean; options: string[] };
export const defaultBeta: BetaPreferences = {
  enabled: false,
  options: [],
};

export function isBetaOption(value: unknown): boolean {
  return betaOptions.some(([id]) => id === value);
}
