import { AppShell } from "../../../components/AppShell";
import { SmallScreenWarning } from "../../../components/SmallScreenWarning";
import { getBetaSettings } from "../../../lib/betaSettings";

export default async function WorkspaceLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { settings } = await getBetaSettings();
  const betaOptions = settings?.enabled ? settings.options : [];

  return (
    <>
      <AppShell betaOptions={betaOptions}>{children}</AppShell>
      <SmallScreenWarning />
    </>
  );
}
