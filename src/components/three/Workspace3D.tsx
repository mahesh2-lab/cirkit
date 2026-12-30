"use client";

import { Component, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Canvas } from "@react-three/fiber";
import { Grid, OrbitControls } from "@react-three/drei";
import { useCircuitStore } from "../../store/useCircuitStore";
import type { EditProps } from "./useSceneEditing";
import { RotateCcw, RotateCw, Undo2, Redo2, Trash2, X } from "lucide-react";
import { LessonGuide, SimulationControls } from "./SceneControls";
import { PropertyInspector } from "../PropertyInspector";
import { CircuitScene } from "./CircuitScene";
import { layoutCircuit, type CircuitInput } from "./layoutCircuit";
import styles from "./Workspace3D.module.css";

const floor = "#f6eee5";
class SceneBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p role="alert">3D view couldn’t start. Check WebGL 2 support or switch to Circuit to continue editing.</p>
    ) : (
      this.props.children
    );
  }
}

export default function Workspace3D({
  parts,
  wires,
  deviceMap,
  place,
  betaOptions,
  lessonSlug,
}: CircuitInput & { lessonSlug?: string } & Pick<EditProps, "place" | "betaOptions">) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const scene = useMemo(() => layoutCircuit({ parts, wires, deviceMap }), [parts, wires, deviceMap]);
  const cancel = useRef<(() => void) | null>(null);
  const [wiring, setWiring] = useState(false);
  const [fit, setFit] = useState(0);
  const running = useCircuitStore((s) => s.isSimulating);
  const hasPart = useCircuitStore((s) => s.selectedPartIds.length > 0);
  const hasWire = useCircuitStore((s) => s.selectedWireIds.length > 0);
  const canUndo = useCircuitStore((s) => s.past.length > 0);
  const canRedo = useCircuitStore((s) => s.future.length > 0);
  const color = useCircuitStore((s) => s.wires.find((w) => w.id === s.selectedWireIds[0])?.color ?? s.wireColor);
  const read = useCircuitStore.getState;
  const [lost, setLost] = useState(false);

  return (
    <section className={styles.scene} aria-label="3D workspace">
      <SceneBoundary>
        <Canvas
          flat
          shadows="percentage"
          frameloop="demand"
          dpr={[1, 1.5]}
          camera={{ position: [-7, 11, 14], fov: 28, near: 0.1, far: 350 }}
          onCreated={({ gl }) => {
            gl.domElement.addEventListener("webglcontextlost", () => setLost(true));
            gl.domElement.addEventListener("webglcontextrestored", () => setLost(false));
          }}
        >
          <color attach="background" args={[floor]} />
          <hemisphereLight args={["#fffaff", "#e3d8d2", 1.45]} />
          <directionalLight
            position={[5, 10, -4]}
            intensity={1.95}
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-normalBias={0.018}
            shadow-radius={4}
            shadow-camera-left={-8}
            shadow-camera-right={8}
            shadow-camera-top={8}
            shadow-camera-bottom={-8}
          />
          <mesh rotation-x={-Math.PI / 2} receiveShadow>
            <planeGeometry args={[600, 600]} />
            <shadowMaterial depthWrite={false} opacity={0.17} color="#645341" />
          </mesh>
          <Grid
            position={[0, 0.002, 0]}
            infiniteGrid
            followCamera
            fadeDistance={90}
            cellSize={2}
            sectionSize={10}
            cellThickness={0.55}
            sectionThickness={0.8}
            cellColor="#e6dbcf"
            sectionColor="#e1d3c6"
          />
          <CircuitScene
            key={fit}
            scene={scene}
            place={place}
            betaOptions={betaOptions}
            cancel={cancel}
            setWiring={setWiring}
          />
          <OrbitControls
            ref={controls}
            screenSpacePanning={false}
            minDistance={3}
            maxDistance={65}
            minPolarAngle={0.04}
            maxPolarAngle={Math.PI * 0.46}
            dampingFactor={0.13}
          />
        </Canvas>
        <div className={styles.panels}>
          <LessonGuide slug={lessonSlug} />
          <PropertyInspector />
        </div>
        {lost && <p role="alert">Graphics connection lost. Switch to Circuit to continue editing.</p>}
        {scene.missing.length > 0 ? (
          <div className={styles.info} role="alert">
            <strong>Some parts or wires could not be displayed</strong>
            <span>{scene.missing.slice(0, 4).join(", ")} — Check the Circuit tab.</span>
          </div>
        ) : (
          parts.length === 0 && <div className={styles.info}>Choose a component or drag it onto the grid.</div>
        )}
        <div className={styles.tools} role="group" aria-label="3D circuit tools">
          <SimulationControls />
          {wiring && (
            <button type="button" onClick={() => cancel.current?.()}>
              <X size={16} />
              Cancel wire
            </button>
          )}
          <button
            type="button"
            title="Undo"
            aria-label="Undo"
            disabled={running || !canUndo}
            onClick={() => read().undo()}
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            title="Redo"
            aria-label="Redo"
            disabled={running || !canRedo}
            onClick={() => read().redo()}
          >
            <Redo2 size={16} />
          </button>
          <button
            type="button"
            title="Rotate (R)"
            aria-label="Rotate"
            disabled={running || !hasPart}
            onClick={() => read().rotateSelected(90)}
          >
            <RotateCw size={16} />
          </button>
          <button
            type="button"
            title="Delete"
            aria-label="Delete"
            disabled={running || !(hasPart || hasWire)}
            onClick={() => read().deleteSelected()}
          >
            <Trash2 size={16} />
          </button>
          <input
            type="color"
            aria-label="Wire color"
            title="Wire color"
            disabled={running}
            value={color}
            onChange={(e) => read().setWireColor(e.target.value)}
          />
          <button
            type="button"
            onClick={() => {
              setFit((n) => n + 1);
              const orbit = controls.current;
              if (!orbit) return;
              // Clear residual pan and rotation before restoring the saved pose.
              orbit.enableDamping = false;
              orbit.update();
              orbit.reset();
              orbit.enableDamping = true;
            }}
          >
            <RotateCcw size={16} /> Reset view
          </button>
        </div>
      </SceneBoundary>
    </section>
  );
}
