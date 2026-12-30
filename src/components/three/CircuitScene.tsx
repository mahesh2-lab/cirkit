import { memo, useLayoutEffect, useRef, useState } from "react";
import { Html } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { Box3, Group, Vector3, Mesh, InstancedMesh } from "three";
import { useCircuitStore } from "../../store/useCircuitStore";
import { Finish } from "./BoardDetails";
import { PartModel } from "./PartModel";
import { wireCurve, type SceneModel } from "./layoutCircuit";
import { useSceneEditing, type EditProps } from "./useSceneEditing";
import styles from "./Workspace3D.module.css";

const Body = memo(PartModel, (a, b) => a.item.part === b.item.part && a.item.device === b.item.device);

function Part({ item }: { item: SceneModel }) {
  const selected = useCircuitStore((s) => s.selectedPartIds.includes(item.part.id));
  const ref = useRef<Group>(null);
  const [box] = useState(() => new Box3());
  useLayoutEffect(() => {
    if (!selected) return;
    const body = ref.current!;
    body.updateWorldMatrix(true, true);
    box.makeEmpty();
    body.traverse((obj) => {
      if (!(obj instanceof Mesh)) return;
      const matrix = body.matrixWorld.clone().invert().multiply(obj.matrixWorld);
      const geometry = obj instanceof InstancedMesh ? obj : obj.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      if (geometry.boundingBox) box.union(geometry.boundingBox.clone().applyMatrix4(matrix));
    });
    box.expandByScalar(4);
  }, [selected, item, box]);
  return (
    <group
      userData={{ partId: item.part.id }}
      name={item.part.id}
      position={[item.part.x, item.base, item.part.y]}
      rotation-y={(-item.part.rotation * Math.PI) / 180}
    >
      <group ref={ref}>
        <Body item={item} />
      </group>
      {selected && <box3Helper args={[box, 0x00946c]} raycast={() => {}} />}
    </group>
  );
}

export function CircuitScene(props: EditProps) {
  const aspect = useThree((s) => s.size.width / s.size.height);
  const root = useRef<Group>(null);
  const { preview, hover, start, cursor } = useSceneEditing(root, props);
  const { models, cables } = preview ?? props.scene;
  const get = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  const selected = useCircuitStore((s) => s.selectedWireIds);
  // Orbit and glow changes don't move shadow casters.
  useLayoutEffect(() => {
    const shadows = get().gl.shadowMap;
    shadows.autoUpdate = false;
    shadows.needsUpdate = true;
    invalidate();
    return () => {
      shadows.autoUpdate = true;
    };
  }, [get, invalidate, models, cables, selected, aspect]);
  const color = useCircuitStore((s) => s.wireColor);
  // Keep the same projection when a part moves. Reset view remounts this group to refit.
  const [bounds] = useState(props.scene.bounds);
  const center = bounds.getCenter(new Vector3());
  const { x, y, z } = bounds.getSize(new Vector3());
  const scale = bounds.isEmpty()
    ? 0.017
    : Math.min(
        0.048,
        (7.4 * aspect) / (0.9 * x + 0.45 * z || 1),
        7.4 / (0.26 * x + 0.52 * z + 1.64 * y || 1),
        13 / Math.max(x, z, 1),
      );
  const target = hover ?? start;
  return (
    <group scale={scale}>
      <group position={[-center.x, 0, -center.z]}>
        <group ref={root}>
          {models.map((item) => (
            <Part key={item.part.id} item={item} />
          ))}
          {cables.map(({ wire, start, end, curve }) => (
            <group key={wire.id} name={wire.id} userData={{ wireId: wire.id }}>
              <mesh castShadow>
                <tubeGeometry
                  args={[
                    curve,
                    Math.min(240, curve.points.length * 12),
                    selected.includes(wire.id) ? 3.3 : 2.2,
                    10,
                    false,
                  ]}
                />
                <Finish color={selected.includes(wire.id) ? "#00b888" : wire.color} />
              </mesh>
              {[start, end].map((pt, i) => (
                <group key={i} position={[pt.x, pt.y, pt.z]}>
                  {/* Metal jumper pin neck */}
                  <mesh position-y={2}>
                    <cylinderGeometry args={[1.3, 1.3, 4, 8]} />
                    <meshBasicMaterial color="#c9cdd4" />
                  </mesh>
                  {/* DuPont connector housing */}
                  <mesh position-y={12} castShadow>
                    <boxGeometry args={[7.4, 16, 7.4]} />
                    <Finish color="#292837" />
                  </mesh>
                  {/* Strain-relief boot collar */}
                  <mesh position-y={21.5} castShadow>
                    <cylinderGeometry args={[3, 4.1, 4, 10]} />
                    <Finish color="#1e1e2b" edge={false} />
                  </mesh>
                </group>
              ))}
            </group>
          ))}
        </group>
        {start && cursor && start.point.distanceTo(cursor) > 1 && (
          <mesh>
            <tubeGeometry args={[wireCurve(start.point, cursor, [], cables.length), 48, 2.2, 8, false]} />
            <meshBasicMaterial color={color} transparent opacity={0.8} />
          </mesh>
        )}
        {target && (
          <>
            <mesh position={target.point} renderOrder={10}>
              <sphereGeometry args={[4, 16, 12]} />
              <meshBasicMaterial color="#02bd87" depthTest={false} transparent />
            </mesh>
            <Html position={target.point} center style={{ pointerEvents: "none" }}>
              <span className={styles.pin}>{target.name}</span>
            </Html>
          </>
        )}
      </group>
    </group>
  );
}
