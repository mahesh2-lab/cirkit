import { Suspense } from "react";
import { ActiveWorkspaceShell } from "../../../../components/ActiveWorkspaceShell";
import { FullPageLoader } from "../../../../components/ui/CircuitLoader";

export default function EditorLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <Suspense fallback={<FullPageLoader label="Loading workspace…" />}>
      <ActiveWorkspaceShell>{children}</ActiveWorkspaceShell>
    </Suspense>
  );
}
