"use client";

import { useSearchParams } from "next/navigation";
import { useRef } from "react";
import { useCircuitStore } from "../../store/useCircuitStore";
import { EditorWorkbench } from "../EditorWorkbench";
import Workspace3D from "./Workspace3D";

export default function ProjectScene({ betaOptions }: { betaOptions: string[] }) {
  const lessonSlug = useSearchParams().get("lesson") ?? undefined;
  const place = useRef<((deviceId: string) => void) | null>(null);
  const parts = useCircuitStore((state) => state.parts);
  const wires = useCircuitStore((state) => state.wires);
  const deviceMap = useCircuitStore((state) => state.deviceMap);
  const loading = useCircuitStore((state) => state.devicesLoading || state.projectLoading);
  return loading ? null : (
    <EditorWorkbench betaOptions={betaOptions} onPlace={(id) => place.current?.(id)}>
      <Workspace3D
        lessonSlug={lessonSlug}
        parts={parts}
        wires={wires}
        deviceMap={deviceMap}
        place={place}
        betaOptions={betaOptions}
      />
    </EditorWorkbench>
  );
}
