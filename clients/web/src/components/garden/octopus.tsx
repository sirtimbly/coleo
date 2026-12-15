import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as T from 'three';
import { placeholderSlots } from './arm-layout';
import { bodyBob } from './use-work-motion';
import type { GardenScene, GardenSceneArm, GardenVec3 } from '@/lib/api';
import type { GardenSelection } from './types';

const RINGS = 36,
  SIDES = 12;
const TAU = Math.PI * 2;

function skin() {
  const g = new T.BufferGeometry();
  const count = (RINGS + 1) * SIDES;
  const colors = new Float32Array(count * 3);
  const index = [];
  for (let i = 0; i <= RINGS; i++) {
    for (let j = 0; j < SIDES; j++) {
      const k = i * SIDES + j,
        next = i * SIDES + ((j + 1) % SIDES);
      const belly = j >= 7 && j <= 11;
      const color = belly ? (i % 3 === 1 && (j === 7 || j === 11) ? '#ffead1' : '#ff9981') : '#ff593f';
      new T.Color(color).toArray(colors, k * 3);
      if (i < RINGS) index.push(k, next, k + SIDES, next, next + SIDES, k + SIDES);
    }
  }
  for (const attr of ['position', 'normal'])
    g.setAttribute(attr, new T.BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage));
  g.setAttribute('color', new T.BufferAttribute(colors, 3));
  g.setIndex(index);
  return g;
}

function Limb({
  arm,
  restingAngle = 0,
  index,
  origin,
  motion,
  selected,
  pick,
}: {
  arm?: GardenSceneArm;
  restingAngle?: number;
  index: number;
  origin: GardenVec3;
  motion: number;
  selected: boolean;
  pick: () => void;
}) {
  const g = useMemo(() => skin(), []);
  useEffect(() => () => g.dispose(), [g]);
  const target = arm?.position;
  const bearing = useRef<number | null>(null);
  const path = useMemo(() => Array.from({ length: RINGS + 1 }, () => new T.Vector3()), []);
  const frame = useMemo(
    () => ({ tangent: new T.Vector3(), side: new T.Vector3(), up: new T.Vector3(), normal: new T.Vector3() }),
    [],
  );
  const active = arm?.currentTaskId || arm?.currentBugId || arm?.lifecycleState === 'working';
  useFrame(({ clock }, delta) => {
    const time = clock.elapsedTime * motion;
    const phase = time * (active ? 1.68 : 0.86) + index * 2.4;
    // Retain the bend direction when the grip passes directly under the body.
    // atan2(0, 0) would otherwise flip the whole limb on the release frame.
    const x = target ? target.x - origin.x : 0;
    const z = target ? target.z - origin.z : 0;
    const desired = target ? Math.atan2(z, x) : restingAngle;
    if (bearing.current === null || !motion) bearing.current = desired;
    else if (x * x + z * z > 0.04) {
      const turn = desired - bearing.current;
      bearing.current += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-delta * 8));
    }
    const angle = bearing.current;
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    // The grip is in world space, but the limb inherits the body's vertical tide.
    const rise = target ? target.y - origin.y - bodyBob(time) : 0;
    for (let i = 0; i <= RINGS; i++) {
      const u = i / RINGS;
      const wave = Math.sin(phase - 7 * u);
      const sway = Math.sin(Math.PI * u) * (wave * (target ? 1.45 : 0.55) + Math.sin(index * 6.71) * 1.1);
      const curl = Math.max(0, u - 0.62) * 8;
      const reach = Math.min(u, 0.62) * 6.3 + Math.sin(curl) * 0.91;
      const y = target
        ? T.MathUtils.lerp(-1.4, rise, u * u) - Math.sin(Math.PI * u) * (1.55 + Math.cos(phase - u * 8) * 1.18)
        : -1.45 - 1.97 * Math.sin(u * 2.6) + u * wave * 0.42 + (1 - Math.cos(curl)) * 0.72;
      path[i].set((target ? x * u : dx * reach) - dz * sway, y, (target ? z * u : dz * reach) + dx * sway);
    }
    const { tangent, side, up, normal } = frame;
    side.set(dz, 0, -dx);
    for (let i = 0; i <= RINGS; i++) {
      tangent.subVectors(path[Math.min(i + 1, RINGS)], path[Math.max(i - 1, 0)]).normalize();
      up.crossVectors(tangent, side).normalize();
      side.crossVectors(up, tangent).normalize();
      const u = i / RINGS;
      const radius = (target ? 0.82 : 1.21) * (1 - u * 0.9) * Math.min(1, (1 - u) * 30) * (selected ? 1.24 : 1);
      for (let j = 0; j < SIDES; j++) {
        const a = (j * TAU) / SIDES;
        normal.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
        const k = i * SIDES + j;
        g.attributes.normal.setXYZ(k, normal.x, normal.y, normal.z);
        normal.multiplyScalar(radius).add(path[i]);
        g.attributes.position.setXYZ(k, normal.x, normal.y, normal.z);
      }
    }
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
    g.boundingSphere = null;
  });
  return (
    <mesh
      geometry={g}
      frustumCulled={false}
      onClick={(e) => {
        e.stopPropagation();
        pick();
      }}
    >
      <meshPhongMaterial
        vertexColors
        shininess={24}
        specular="#582e34"
        emissive={selected ? '#ff9437' : active ? '#a83225' : '#4c1122'}
      />
    </mesh>
  );
}

const expressions = {
  calm: { lift: 1.64, slope: -0.08, eyes: 1, pupil: 1, smile: 0.31, width: 0.46, tilt: -0.04 },
  focused: { lift: 1.69, slope: -0.06, eyes: 1, pupil: 1.04, smile: 0.33, width: 0.49, tilt: 0.055 },
  curious: { lift: 1.82, slope: -0.12, eyes: 1.09, pupil: 1.08, smile: 0.24, width: 0.38, tilt: 0.19 },
  delighted: { lift: 1.94, slope: 0.04, eyes: 0.84, pupil: 1.1, smile: 0.47, width: 0.59, tilt: -0.12 },
  worried: { lift: 1.62, slope: -0.49, eyes: 1.03, pupil: 0.85, smile: -0.23, width: 0.4, tilt: 0.08 },
  sleepy: { lift: 1.17, slope: -0.18, eyes: 0.38, pupil: 0.92, smile: 0.09, width: 0.33, tilt: -0.17 },
};
type Mood = keyof typeof expressions;

// Bend a rounded ridge over the eye and wrap its outer end around the mantle.
function browGeometry(side: number) {
  const geometry = new T.SphereGeometry(1, 32, 16);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const outer = x * side;
    positions.setXYZ(
      i,
      x * 0.82,
      positions.getY(i) * 0.17 - 0.19 * x * x,
      positions.getZ(i) * 0.24 - 0.33 * outer - 0.13 * x * x,
    );
  }
  geometry.computeVertexNormals();
  return geometry;
}

function Eye({ side, motion, mood }: { side: number; motion: number; mood: React.RefObject<Mood> }) {
  const eye = useRef<T.Group>(null),
    pupil = useRef<T.Group>(null),
    brow = useRef<T.Mesh>(null);
  const ridge = useMemo(() => browGeometry(side), [side]);
  useFrame(({ clock }, dt) => {
    if (!eye.current || !pupil.current || !brow.current) return;
    const t = clock.elapsedTime * motion;
    const face = expressions[mood.current];
    const blend = motion ? 1 - Math.exp(-dt * 8) : 1;
    const blink = Math.pow(Math.max(0, Math.sin(t * 1.38)), 320);
    const raise = mood.current === 'curious' ? 0.28 * side : 0.045 * Math.sin(t * 1.7 + side);
    brow.current.position.y += (face.lift + raise - brow.current.position.y) * blend;
    brow.current.rotation.z += (side * face.slope - brow.current.rotation.z) * blend;
    eye.current.scale.y += (face.eyes - eye.current.scale.y) * blend;
    eye.current.scale.y = Math.min(eye.current.scale.y, 1.12 - 1.09 * blink);
    pupil.current.scale.setScalar(T.MathUtils.lerp(pupil.current.scale.x, face.pupil, blend));
    pupil.current.position.x = 0.12 * Math.tanh(6 * Math.sin(t * 0.87)) - 0.07 * side;
    pupil.current.position.y += ((mood.current === 'focused' ? -0.12 : 0.02) - pupil.current.position.y) * blend;
  });
  return (
    <>
      <mesh ref={brow} geometry={ridge} position={[side * 1.25, 1.64, 2.73]}>
        <meshPhongMaterial color="#ee5941" emissive="#641a29" specular="#794138" shininess={14} />
      </mesh>
      <group ref={eye} position={[side * 1.25, 0.36, 2.61]}>
        <mesh scale={[0.86, 0.98, 0.64]}>
          <sphereGeometry args={[1, 32, 24]} />
          <meshPhongMaterial color="#fff8df" />
        </mesh>
        <group ref={pupil} position={[0, 0.02, 0.49]}>
          <mesh scale={[0.59, 0.68, 0.27]}>
            <sphereGeometry args={[1, 24, 18]} />
            <meshPhongMaterial color="#211839" shininess={52} />
          </mesh>
          <mesh position={[-0.18, 0.25, 0.23]}>
            <sphereGeometry args={[0.155, 12, 10]} />
            <meshBasicMaterial color="white" />
          </mesh>
          <mesh position={[0.19, -0.18, 0.26]}>
            <sphereGeometry args={[0.068, 10, 8]} />
            <meshBasicMaterial color="#bceeff" />
          </mesh>
        </group>
      </group>
    </>
  );
}

export function Octopus({
  scene,
  minimumTentacles = 8,
  motion,
  selection,
  onSelect,
}: {
  scene: GardenScene;
  minimumTentacles?: number;
  motion: number;
  selection: GardenSelection | null;
  onSelect: (s: GardenSelection) => void;
}) {
  const head = useRef<T.Group>(null),
    body = useRef<T.Group>(null);
  const { brain, arms } = scene;
  const p = brain.position;
  const placeholders = useMemo(() => placeholderSlots(arms, p, minimumTentacles), [arms, p, minimumTentacles]);
  const mood = useRef<Mood>('calm');
  const mouth = useRef<T.Mesh>(null);
  const tilt = useRef(0);
  const lastCompleted = useRef(brain.completedToday);
  const celebrateUntil = useRef(0);
  const worried =
    brain.status === 'stopped' ||
    scene.stats.conflictZones > 0 ||
    arms.some((arm) => arm.lifecycleState === 'stuck' || arm.lifecycleState === 'dead');
  const working = arms.some((arm) => arm.legacyStatus === 'busy' || arm.lifecycleState === 'working');
  const pick = () => onSelect({ kind: 'brain', id: brain.id });
  const selected = selection?.kind === 'brain';
  useFrame(({ camera, clock }, dt) => {
    if (!head.current || !body.current || !mouth.current) return;
    const t = clock.elapsedTime * motion;
    if (brain.completedToday > lastCompleted.current && motion) celebrateUntil.current = clock.elapsedTime + 2.8;
    lastCompleted.current = brain.completedToday;
    if (worried) mood.current = 'worried';
    else if (brain.status === 'paused') mood.current = 'sleepy';
    else if (clock.elapsedTime < celebrateUntil.current) mood.current = 'delighted';
    else if (selected) mood.current = 'curious';
    else mood.current = working ? 'focused' : 'calm';
    const face = expressions[mood.current];
    const blend = motion ? 1 - Math.exp(-dt * 7) : 1;
    tilt.current += (face.tilt - tilt.current) * blend;
    const lip = mouth.current;
    lip.scale.x += (face.width / 0.43 - lip.scale.x) * blend;
    lip.rotation.x += (Math.acos(-face.smile / 0.5) - lip.rotation.x) * blend;
    lip.position.y += (-0.65 + face.smile * 0.5 - lip.position.y) * blend;
    body.current.position.y = p.y + bodyBob(t);
    head.current.lookAt(camera.position);
    head.current.rotateZ(0.065 * Math.sin(t * 0.81) + tilt.current);
    head.current.rotateY(0.085 * Math.sin(t * 0.87));
    head.current.scale.y = 1 + 0.024 * Math.cos(t * 1.16);
  });
  return (
    <group ref={body} position={[p.x, p.y, p.z]}>
      <group
        ref={head}
        onClick={(e) => {
          e.stopPropagation();
          pick();
        }}
      >
        <mesh position={[0, 0.92, -0.25]} scale={[3.34, 3.52, 3.14]}>
          <sphereGeometry args={[1, 48, 36]} />
          <meshPhongMaterial
            color="#ff5d42"
            emissive={selected ? '#ff8421' : '#681429'}
            specular="#885149"
            shininess={18}
          />
        </mesh>
        {[-1, 1].map((side) => (
          <group key={side}>
            <Eye side={side} motion={motion} mood={mood} />
            <mesh position={[side * 1.85, -0.42, 2.01]} rotation={[0.37, side * 0.62, 0]} scale={[0.48, 0.235, 0.16]}>
              <sphereGeometry args={[1, 18, 12]} />
              <meshBasicMaterial color="#ff9a86" />
            </mesh>
            {[0, 1, 2].map((i) => (
              <mesh
                key={i}
                position={[side * (1.84 + i * 0.42), 3.36 - i * 0.45, 1.23 - i * 0.09]}
                scale={[0.18, 0.13, 0.2]}
              >
                <sphereGeometry args={[1, 12, 8]} />
                <meshLambertMaterial color="#ffb25b" />
              </mesh>
            ))}
          </group>
        ))}
        <mesh ref={mouth} position={[0, -0.44, 2.64]} rotation={[2.24, 0, 0]}>
          <torusGeometry args={[0.43, 0.097, 10, 24, Math.PI]} />
          <meshBasicMaterial color="#4b1531" />
        </mesh>
      </group>
      {placeholders.map((angle, i) => (
        <Limb key={angle} restingAngle={angle} origin={p} index={i} motion={motion} selected={selected} pick={pick} />
      ))}
      {arms.map((arm, i) => (
        <Limb
          key={`arm:${arm.id}`}
          arm={arm}
          origin={p}
          index={i}
          motion={motion}
          selected={selection?.id === arm.id}
          pick={() => onSelect({ kind: 'arm', id: arm.id })}
        />
      ))}
    </group>
  );
}
