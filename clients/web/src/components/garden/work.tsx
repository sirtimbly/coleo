import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as T from 'three';
import { crab, gem, glint, jelly } from './models';
import { BUG_COLORS, TASK_COLORS } from './use-work-motion';
import type { MovingBug, MovingTask } from './use-work-motion';
import type { GardenScene, GardenSceneBubble, GardenVec3 } from '@/lib/api';
import type { GardenDisplaySettings, GardenSelection } from './types';

interface Display {
  settings: GardenDisplaySettings;
  selection: GardenSelection | null;
}
interface Props extends Display {
  tasks: MovingTask[];
  bugs: MovingBug[];
  bubbles: GardenSceneBubble[];
  onSelect: (s: GardenSelection) => void;
}

function taskColor(task: MovingTask) {
  return TASK_COLORS[task.status] ?? '#b3dcff';
}

function bugColor(bug: MovingBug) {
  return BUG_COLORS[bug.status] ?? '#ffb038';
}

function bubbleColor(b: GardenSceneBubble) {
  if (b.kind === 'proposal') return b.status === 'open' ? '#eb86ff' : '#c084fc';
  if (b.kind === 'health')
    return b.status.includes('error') ? '#fb7185' : b.status.includes('optional') ? '#ffa625' : '#34d399';
  if (b.kind === 'discovery')
    return b.severity === 'error' ? '#34f5c5' : b.severity === 'warning' ? '#5eead4' : '#7dd3fc';
  return b.severity === 'error' ? '#fb7185' : b.severity === 'warning' ? '#ffcb37' : '#67e8f9';
}

function pearl() {
  return new T.SphereGeometry(1, 14, 10);
}

function drift(out: T.Vector3, t: number, p: GardenVec3) {
  const phase = p.x * 0.24 + p.z * 0.19 + p.y * 0.12;
  const wave = Math.sin(t * 1.29 + phase);
  out.set(
    0.32 * Math.sin(t * 0.76 + phase),
    0.4 * wave + 0.08 * Math.sin(t * 2.11 + phase),
    0.25 * Math.cos(t * 0.76 + phase),
  );
  return wave;
}

function Colony<Item extends MovingTask | MovingBug | GardenSceneBubble>({
  items,
  kind,
  model,
  color,
  settings,
  selection,
  onSelect,
}: Display & {
  items: Item[];
  kind: 'task' | 'bug' | 'bubble';
  model: () => T.BufferGeometry;
  color: (item: Item) => string;
  onSelect: Props['onSelect'];
}) {
  const ref = useRef<T.InstancedMesh>(null);
  const flash = useRef<T.Mesh>(null);
  const glimmer = useRef({ id: '', next: 0, start: 0, side: 1 });
  const star = useMemo(() => (kind === 'task' ? glint() : null), [kind]);
  useEffect(() => () => star?.dispose(), [star]);
  const geometry = useMemo(() => model(), [model]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const dummy = useMemo(() => new T.Object3D(), []);
  const isPearl = model === pearl;
  const rows = useMemo(
    () =>
      items.map((item) => {
        const selected = selection?.kind === kind && selection.id === item.id;
        const { x, y, z } = item.position;
        return {
          item,
          phase: x * 0.24 + z * 0.19 + y * 0.12,
          size: selected ? 1.35 : T.MathUtils.clamp(Math.sqrt(44 / items.length), 0.32, 1),
          color: new T.Color(color(item)).multiplyScalar(selected ? 1.8 : 1),
        };
      }),
    [items, selection, kind, color],
  );
  const lastRows = useRef<typeof rows | null>(null);
  useFrame(({ clock, camera }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const t = clock.elapsedTime * settings.motion * (kind === 'bubble' ? 0.42 : 1);
    const scale = kind === 'bubble' ? (isPearl ? 0.77 : 1) * settings.bubbleScale : 1;
    const paint = lastRows.current !== rows || !mesh.instanceColor;
    const light = flash.current;
    const event = glimmer.current;
    const now = clock.elapsedTime;
    if (light) {
      light.visible = false;
      if (!settings.motion) {
        event.next = 0;
        event.id = '';
      } else if (now >= event.next) {
        // One shared glint, regardless of the number of active or piled gems.
        if (event.next) {
          const visible = rows.filter(({ item }) => {
            const p = dummy.position.copy(item.position).project(camera);
            return Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1;
          });
          const choices = visible.length > 1 ? visible.filter(({ item }) => item.id !== event.id) : visible;
          event.id = choices[Math.floor(Math.random() * choices.length)]?.item.id ?? '';
          event.start = now;
          event.side = Math.random() < 0.5 ? -1 : 1;
        }
        event.next = now + 0.5 + Math.random();
      }
    }
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i],
        phase = r.phase;
      const item = r.item;
      const piled = kind === 'task' && item.status === 'completed';
      if (piled) dummy.quaternion.identity();
      else dummy.quaternion.copy(camera.quaternion);
      let stretch = 1,
        size = 1;
      if ('spin' in item) {
        dummy.position.copy(item.position);
        dummy.rotateZ(item.roll);
        if (kind === 'task') dummy.rotateX(0.25);
        dummy.rotateY(item.spin);
        size = item.size;
      } else {
        const wave = drift(dummy.position, t, item.position);
        dummy.position.add(item.position);
        dummy.rotateZ(0.1 * Math.cos(t * 1.29 + phase));
        dummy.rotateY(0.22 * Math.sin(t * 0.72 + phase));
        if (!isPearl) stretch += 0.13 * wave;
      }
      const distance = camera.position.distanceTo(dummy.position);
      const radius = piled
        ? size
        : size * r.size * scale * Math.min(distance * 0.052, T.MathUtils.clamp(distance * 0.022, 0.83, 1.63));
      dummy.scale.set(radius, radius * stretch, radius);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (light && item.id === event.id && now - event.start < 0.32) {
        const progress = (now - event.start) / 0.32;
        light.visible = true;
        light.position.copy(dummy.position);
        light.quaternion.copy(camera.quaternion);
        light.translateX(radius * 0.53 * event.side);
        light.translateY(radius * 0.39);
        light.translateZ(radius * 0.84);
        light.rotateZ((progress - 0.5) * 0.45);
        light.scale.setScalar(radius * 0.48 * Math.sin(Math.PI * progress) ** 2);
      }
      if (paint) mesh.setColorAt(i, r.color);
    }
    lastRows.current = rows;
    if (paint && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.boundingSphere = null;
  });
  if (!items.length) return null;
  return (
    <>
      {star && (
        <mesh ref={flash} geometry={star} raycast={() => null}>
          <meshBasicMaterial color="#fffef2" transparent depthWrite={false} blending={T.AdditiveBlending} />
        </mesh>
      )}
      <instancedMesh
        ref={ref}
        args={[geometry, undefined, items.length]}
        frustumCulled={false}
        onClick={(e) => {
          e.stopPropagation();
          if (e.instanceId !== undefined) onSelect({ kind, id: items[e.instanceId].id });
        }}
      >
        <meshPhongMaterial
          flatShading={kind === 'task'}
          vertexColors={!isPearl}
          transparent={isPearl}
          opacity={isPearl ? 0.67 : 1}
          shininess={kind === 'task' ? 48 : isPearl ? 30 : 14}
          specular={isPearl ? '#ffffff' : '#94849e'}
          emissive={isPearl ? '#124054' : '#10112a'}
        />
      </instancedMesh>
    </>
  );
}

export function Work({ tasks, bugs, bubbles, ...display }: Props) {
  const proposals = useMemo(() => bubbles.filter((b) => b.kind === 'proposal'), [bubbles]);
  const pearls = useMemo(() => bubbles.filter((b) => b.kind !== 'proposal'), [bubbles]);
  return (
    <>
      <Colony {...display} items={tasks} kind="task" color={taskColor} model={gem} />
      <Colony {...display} items={bugs} kind="bug" color={bugColor} model={crab} />
      <Colony {...display} items={proposals} kind="bubble" color={bubbleColor} model={jelly} />
      <Colony {...display} items={pearls} kind="bubble" color={bubbleColor} model={pearl} />
    </>
  );
}

export function Currents({
  links,
  positions,
  settings,
  selection,
}: Display & {
  links: GardenScene['links'];
  positions: Map<string, GardenVec3>;
}) {
  const { showLinks, showClaims } = settings;
  const { geometry, ranges } = useMemo(() => {
    const ranges: { start: number; end: number; source: GardenVec3; target: GardenVec3; dashed: boolean }[] = [];
    const density = Math.min(1, Math.sqrt(30 / links.length));
    const coords: number[] = [],
      colors: number[] = [];
    for (const link of links) {
      // The modeled limb itself connects the brain to the arm's live position.
      if (link.kind === 'brain_arm' || !(link.kind === 'claim' ? showClaims : showLinks)) continue;
      const a = positions.get(link.sourceId),
        b = positions.get(link.targetId);
      if (!a || !b) continue;
      const selected = selection?.id === link.sourceId || selection?.id === link.targetId;
      const start = coords.length / 3;
      const color = new T.Color(
        link.kind === 'claim' ? '#54dfff' : link.kind === 'task_assignment' ? '#edff85' : '#ffaaff',
      );
      for (let i = 0; i < 24; i++) {
        if (link.kind === 'consensus' && i % 2) continue;
        for (let j = i; j <= i + 1; j++) {
          coords.push(0, 0, 0);
          colors.push(color.r, color.g, color.b, selected ? 0.94 : link.opacity * density);
        }
      }
      ranges.push({
        start,
        end: coords.length / 3,
        source: a,
        target: b,
        dashed: link.kind === 'consensus',
      });
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(coords, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(colors, 4));
    return { geometry: g, ranges };
  }, [links, positions, selection, showLinks, showClaims]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => {
    const attr = geometry.attributes.position;
    for (const range of ranges) {
      const a = range.source,
        b = range.target;
      const lift = Math.min(10, Math.abs(a.x - b.x) + Math.abs(a.z - b.z));
      for (let i = range.start; i < range.end; i++) {
        const n = i - range.start;
        const u = ((n >> 1) * (range.dashed ? 2 : 1) + (n & 1)) / 24;
        attr.setXYZ(
          i,
          T.MathUtils.lerp(a.x, b.x, u),
          T.MathUtils.lerp(a.y, b.y, u) + lift * u * (1 - u),
          T.MathUtils.lerp(a.z, b.z, u),
        );
      }
    }
    attr.needsUpdate = true;
  });
  return (
    <lineSegments geometry={geometry} frustumCulled={false}>
      <lineBasicMaterial vertexColors transparent depthWrite={false} />
    </lineSegments>
  );
}
