import type { Metadata } from "next";
import { EditorWorkbench } from "../../../../../components/EditorWorkbench";
import { getBetaSettings } from "../../../../../lib/betaSettings";

export const metadata: Metadata = {
  title: "Circuit editor — Cirkit",
};

export default async function CircuitEditorPage() {
  const { settings } = await getBetaSettings();
  return <EditorWorkbench
    betaOptions={settings?.enabled ? settings.options : []}
  />;
}
