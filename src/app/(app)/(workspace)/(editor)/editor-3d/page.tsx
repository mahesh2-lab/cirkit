import Link from "next/link";
import { is3dViewEnabled } from "../../../../../components/betaOptions";
import { getBetaSettings } from "../../../../../lib/betaSettings";
import ProjectScene from "../../../../../components/three/ProjectScene";

export const metadata = { title: "3D View - Cirkit" };

export default async function ThreeEditorPage() {
  const { settings } = await getBetaSettings();
  const betaOptions = settings?.enabled ? settings.options : [];
  if (!is3dViewEnabled(betaOptions)) {
    return (
      <main className="cb-app-page">
        <section className="cb-settings-section" aria-labelledby="beta-3d-heading">
          <div className="cb-settings-card" style={{ padding: 24, maxWidth: 520 }}>
            <h1 id="beta-3d-heading" style={{ fontSize: "1.15rem", marginBottom: 8 }}>
              3D workspace is a beta feature
            </h1>
            <p style={{ marginBottom: 16, opacity: 0.85 }}>
              Turn on <strong>Test as a beta user</strong> and enable <strong>3D workspace</strong> in Settings to access the 3D circuit editor.
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Link href="/settings" className="cb-dash-button primary">
                Open Beta settings
              </Link>
              <Link href="/editor" className="cb-settings-btn">
                Back to Circuit editor
              </Link>
            </div>
          </div>
        </section>
      </main>
    );
  }
  return <ProjectScene betaOptions={betaOptions} />;
}
