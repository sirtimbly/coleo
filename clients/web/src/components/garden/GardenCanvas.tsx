import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls, Sparkles, Text } from '@react-three/drei';
import * as THREE from 'three';

import { Water, BED } from './water';
import { Octopus } from './octopus';
import { Work, Currents } from './work';
import { usePandaEasterEgg } from './use-panda-easter-egg';
import { useWorkMotion } from './use-work-motion';
import type {
  GardenScene,
  GardenSceneAnchor,
  GardenSceneArm,
  GardenSceneBubble,
  GardenSceneBug,
  GardenSceneTask,
  GardenVec3,
} from '@/lib/api';

import type { GardenDisplaySettings, GardenSelection } from './types';

const Diver = lazy(() => import('./panda/diver'));

interface GardenCanvasProps {
  scene: GardenScene;
  settings: GardenDisplaySettings;
  selection: GardenSelection | null;
  onSelect: (selection: GardenSelection | null) => void;
}

type OrbitControlsHandle = ComponentRef<typeof OrbitControls>;
interface LabelCandidate {
  key: string;
  kind: GardenSelection['kind'];
  id: string;
  label: string;
  position: GardenVec3;
  offsetY: number;
  tone: 'default' | 'accent' | 'warning' | 'danger' | 'muted';
  importance: number;
}

function vectorFrom(position: GardenVec3): THREE.Vector3 {
  return new THREE.Vector3(position.x, position.y, position.z);
}

function isSelected(selection: GardenSelection | null, kind: GardenSelection['kind'], id: string): boolean {
  return selection?.kind === kind && selection.id === id;
}

function SceneLabel({
  label,
  position,
  offsetY,
  tone = 'default',
}: {
  label: string;
  position: GardenVec3;
  offsetY: number;
  tone?: LabelCandidate['tone'];
}) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => group.current?.position.set(position.x, position.y + offsetY, position.z));
  const toneClasses: Record<LabelCandidate['tone'], string> = {
    default: 'text-cyan-50',
    accent: 'text-emerald-50',
    warning: 'text-amber-50',
    danger: 'text-rose-50',
    muted: 'text-cyan-100/85',
  };
  return (
    <group ref={group}>
      <Html center style={{ pointerEvents: 'none' }} transform={false} sprite>
        <div
          className={`rounded bg-slate-950/82 px-2.5 py-1 text-[12px] font-medium shadow-lg ${toneClasses[tone]}`}
          style={{
            maxWidth: '180px',
            width: 'max-content',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            lineHeight: 1.25,
            whiteSpace: 'normal',
            overflowWrap: 'anywhere',
          }}
        >
          {label}
        </div>
      </Html>
    </group>
  );
}

function labelImportanceForArm(arm: GardenSceneArm, selected: boolean): number {
  let score = 70;
  if (selected) score += 300;
  switch (arm.lifecycleState || arm.legacyStatus) {
    case 'working':
      score += 60;
      break;
    case 'task_assigned':
    case 'completing':
      score += 48;
      break;
    case 'error':
    case 'disconnected':
      score += 56;
      break;
    case 'idle':
      score += 24;
      break;
    default:
      score += 16;
      break;
  }
  if (arm.currentTaskId || arm.currentBugId) score += 18;
  return score;
}

function labelImportanceForTask(task: GardenSceneTask, selected: boolean): number {
  let score = 54;
  if (selected) score += 300;
  if (task.status === 'blocked') score += 58;
  if (task.status === 'in_progress') score += 44;
  if (task.status === 'completing') score += 36;
  if (task.priority === 'critical') score += 50;
  else if (task.priority === 'high') score += 28;
  if (task.progress != null) score += Math.min(task.progress / 10, 8);
  return score;
}

function labelImportanceForBug(bug: GardenSceneBug, selected: boolean): number {
  let score = 60;
  if (selected) score += 300;
  if (bug.priority === 'critical') score += 64;
  else if (bug.priority === 'high') score += 36;
  if (bug.status === 'open' || bug.status === 'investigating') score += 30;
  return score;
}

function labelImportanceForBubble(bubble: GardenSceneBubble, selected: boolean): number {
  let score = 24;
  if (selected) score += 300;
  if (bubble.kind === 'proposal') score += bubble.status === 'open' ? 22 : 8;
  if (bubble.kind === 'discovery') score += bubble.severity === 'error' ? 26 : bubble.severity === 'warning' ? 16 : 8;
  if (bubble.kind === 'health') score += bubble.status.includes('error') ? 24 : 6;
  return score;
}

function toneForTask(task: GardenSceneTask): LabelCandidate['tone'] {
  if (task.status === 'blocked') return 'warning';
  if (task.priority === 'critical') return 'danger';
  if (task.status === 'completed') return 'muted';
  return 'accent';
}

function toneForBug(bug: GardenSceneBug): LabelCandidate['tone'] {
  if (bug.priority === 'critical') return 'danger';
  return 'warning';
}

function toneForBubble(bubble: GardenSceneBubble): LabelCandidate['tone'] {
  if (bubble.kind === 'health' && bubble.status.includes('error')) return 'danger';
  if (bubble.kind === 'discovery' && bubble.severity === 'error') return 'danger';
  if (bubble.kind === 'discovery' && bubble.severity === 'warning') return 'warning';
  if (bubble.kind === 'proposal') return 'accent';
  return 'muted';
}

function toneForArm(arm: GardenSceneArm): LabelCandidate['tone'] {
  if (arm.lifecycleState === 'error' || arm.legacyStatus === 'error') return 'danger';
  if (arm.lifecycleState === 'disconnected') return 'warning';
  return 'default';
}

function anchorPosition(anchor: GardenSceneAnchor) {
  return anchor.kind === 'workspace' || anchor.kind === 'domain'
    ? { ...anchor.position, y: BED + 0.05 }
    : anchor.position;
}

function Anchor({
  anchor,
  selected,
  onSelect,
}: {
  anchor: GardenSceneAnchor;
  selected: boolean;
  onSelect: () => void;
}) {
  const color = anchor.kind === 'workspace' ? '#fff1aa' : '#9fffee';
  const { x, y, z } = anchorPosition(anchor);
  if (anchor.kind !== 'workspace' && anchor.kind !== 'domain') {
    return (
      <mesh
        position={[x, y, z]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <octahedronGeometry args={[1.12]} />
        <meshPhongMaterial color={color} transparent opacity={selected ? 0.85 : 0.46} />
      </mesh>
    );
  }
  return (
    <group
      position={[x, y, z]}
      rotation={[-Math.PI / 2, 0, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      <mesh>
        <circleGeometry args={[5, 48]} />
        <meshBasicMaterial transparent opacity={selected ? 0.6 : 0.19} color={color} depthWrite={false} />
      </mesh>
      <mesh>
        <ringGeometry args={[4.88, 5, 48]} />
        <meshBasicMaterial transparent opacity={0.7} color={color} />
      </mesh>
      <Text position={[0, 0, 0.04]} maxWidth={8} fontSize={1.27} color="#0b3644" anchorX="center" anchorY="middle">
        {anchor.label}
      </Text>
    </group>
  );
}

function KeyboardNavigator({ controlsRef }: { controlsRef: RefObject<OrbitControlsHandle | null> }) {
  const keysRef = useRef<Record<string, boolean>>({});
  const { camera } = useThree();

  useEffect(() => {
    const handledKeys = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const key = event.key.toLowerCase();
      if (!handledKeys.has(key)) return;
      keysRef.current[key] = true;
      event.preventDefault();
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (!handledKeys.has(key)) return;
      keysRef.current[key] = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;

    const forwardAmount =
      (keysRef.current.w || keysRef.current.arrowup ? 1 : 0) - (keysRef.current.s || keysRef.current.arrowdown ? 1 : 0);
    const rightAmount =
      (keysRef.current.d || keysRef.current.arrowright ? 1 : 0) -
      (keysRef.current.a || keysRef.current.arrowleft ? 1 : 0);

    if (forwardAmount === 0 && rightAmount === 0) return;

    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();

    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    const translation = new THREE.Vector3()
      .addScaledVector(forward, forwardAmount * delta * 18)
      .addScaledVector(right, rightAmount * delta * 18);

    controls.object.position.add(translation);
    controls.target.add(translation);
    controls.update();
  });

  return null;
}

function FollowSelection({
  controlsRef,
  targetPosition,
  enabled,
}: {
  controlsRef: RefObject<OrbitControlsHandle | null>;
  targetPosition: GardenVec3 | null;
  enabled: boolean;
}) {
  const desiredTargetRef = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    if (!enabled || !targetPosition || !controlsRef.current) {
      desiredTargetRef.current = null;
      return;
    }
    desiredTargetRef.current = vectorFrom(targetPosition);
  }, [controlsRef, enabled, targetPosition]);

  useFrame(() => {
    const controls = controlsRef.current;
    const desiredTarget = desiredTargetRef.current;
    if (!controls || !desiredTarget) return;
    if (targetPosition) desiredTarget.copy(targetPosition);

    controls.target.lerp(desiredTarget, 0.08);

    const offset = new THREE.Vector3(9, 5.5, 9.5);
    const desiredCamera = desiredTarget.clone().add(offset);
    controls.object.position.lerp(desiredCamera, 0.04);
    controls.update();

    if (controls.target.distanceTo(desiredTarget) < 0.2) {
      desiredTargetRef.current = null;
    }
  });

  return null;
}

function SceneContent({ scene: snapshot, settings, selection, onSelect }: GardenCanvasProps) {
  const controlsRef = useRef<OrbitControlsHandle | null>(null);
  const showDiver = usePandaEasterEgg();
  const { camera, size } = useThree();
  const [visibleLabelKeys, setVisibleLabelKeys] = useState<string[]>([]);
  const labelUpdateRef = useRef(0);
  const visibleLabelSignatureRef = useRef('');

  const animated = useWorkMotion(snapshot.arms, snapshot.tasks, snapshot.bugs, settings.motion, snapshot.brain.position, BED);
  const scene = useMemo(() => ({ ...snapshot, arms: animated.arms }), [snapshot, animated.arms]);
  const { tasks: visibleTasks, bugs: visibleBugs } = animated;
  const visibleBubbles = scene.bubbles;

  const positions = useMemo(() => {
    const map = new Map<string, GardenVec3>();
    map.set(scene.brain.id, scene.brain.position);
    for (const anchor of scene.anchors) {
      map.set(anchor.id, anchorPosition(anchor));
    }
    for (const arm of scene.arms) {
      map.set(arm.id, arm.position);
    }
    for (const task of visibleTasks) {
      map.set(task.id, task.position);
    }
    for (const bug of visibleBugs) {
      map.set(bug.id, bug.position);
    }
    for (const bubble of visibleBubbles) {
      map.set(bubble.id, bubble.position);
    }
    return map;
  }, [visibleBubbles, visibleBugs, scene, visibleTasks]);

  const selectedPosition = selection ? positions.get(selection.id) || null : null;
  const links = useMemo(
    () => [
      ...scene.links,
      ...scene.arms.flatMap((arm) =>
        arm.currentBugId
          ? [
              {
                id: `arm-bug:${arm.id}:${arm.currentBugId}`,
                sourceId: arm.id,
                targetId: arm.currentBugId,
                kind: 'task_assignment' as const,
                opacity: 0.42,
                weight: 1.4,
              },
            ]
          : [],
      ),
    ],
    [scene.links, scene.arms],
  );

  const labelCandidates = useMemo<LabelCandidate[]>(() => {
    const candidates: LabelCandidate[] = [
      {
        key: `brain:${scene.brain.id}`,
        kind: 'brain',
        id: scene.brain.id,
        label: scene.brain.label,
        position: scene.brain.position,
        offsetY: 5.4,
        tone: 'default',
        importance: selection?.kind === 'brain' ? 1000 : 88,
      },
    ];

    scene.arms.forEach((arm) => {
      const selected = isSelected(selection, 'arm', arm.id);
      candidates.push({
        key: `arm:${arm.id}`,
        kind: 'arm',
        id: arm.id,
        label: arm.label,
        position: arm.position,
        offsetY: 2.2,
        tone: toneForArm(arm),
        importance: labelImportanceForArm(arm, selected),
      });
    });

    visibleTasks.forEach((task) => {
      const selected = isSelected(selection, 'task', task.id);
      if (task.status === 'completed' && !selected) return;
      candidates.push({
        key: `task:${task.id}`,
        kind: 'task',
        id: task.id,
        label: `${task.status.replaceAll('_', ' ')} · ${task.label}`,
        position: task.position,
        offsetY: 2.5,
        tone: toneForTask(task),
        importance: labelImportanceForTask(task, selected),
      });
    });

    visibleBugs.forEach((bug) => {
      const selected = isSelected(selection, 'bug', bug.id);
      candidates.push({
        key: `bug:${bug.id}`,
        kind: 'bug',
        id: bug.id,
        label: `${bug.status} · ${bug.label}`,
        position: bug.position,
        offsetY: 2.3,
        tone: toneForBug(bug),
        importance: labelImportanceForBug(bug, selected),
      });
    });

    visibleBubbles.forEach((bubble) => {
      const selected = isSelected(selection, 'bubble', bubble.id);
      candidates.push({
        key: `bubble:${bubble.id}`,
        kind: 'bubble',
        id: bubble.id,
        label: bubble.label,
        position: bubble.position,
        offsetY: 2,
        tone: toneForBubble(bubble),
        importance: labelImportanceForBubble(bubble, selected),
      });
    });

    scene.anchors.forEach((anchor) => {
      const selected = isSelected(selection, 'anchor', anchor.id);
      candidates.push({
        key: `anchor:${anchor.id}`,
        kind: 'anchor',
        id: anchor.id,
        label: anchor.label,
        position: anchorPosition(anchor),
        offsetY: 1.8,
        tone: 'muted',
        importance: (selected ? 250 : 6) + Math.min(anchor.itemCount, 8),
      });
    });

    return candidates;
  }, [visibleBubbles, visibleBugs, scene, selection, visibleTasks]);

  const applyVisibleLabels = useCallback((nextKeys: string[]) => {
    const nextSignature = nextKeys.join('|');
    if (nextSignature === visibleLabelSignatureRef.current) {
      return;
    }
    visibleLabelSignatureRef.current = nextSignature;
    setVisibleLabelKeys(nextKeys);
  }, []);

  useEffect(() => {
    if (!settings.showLabels) {
      if (selection) {
        applyVisibleLabels([`${selection.kind}:${selection.id}`]);
      } else {
        applyVisibleLabels([]);
      }
    }
  }, [applyVisibleLabels, selection, settings.showLabels]);

  useFrame((_, delta) => {
    labelUpdateRef.current += delta;
    if (labelUpdateRef.current < 0.16) {
      return;
    }
    labelUpdateRef.current = 0;

    const selectedKeys = new Set<string>();
    if (selection) {
      selectedKeys.add(`${selection.kind}:${selection.id}`);
    }

    if (!settings.showLabels) {
      const fallback = Array.from(selectedKeys);
      applyVisibleLabels(fallback);
      return;
    }

    const projectedCandidates = labelCandidates
      .map((candidate) => {
        const world = vectorFrom(candidate.position);
        const screen = world.clone().project(camera);
        if (screen.z < -1 || screen.z > 1.15) {
          return null;
        }
        const x = ((screen.x + 1) / 2) * size.width;
        const y = ((1 - screen.y) / 2) * size.height;
        if (x < -120 || x > size.width + 120 || y < -80 || y > size.height + 80) {
          return null;
        }

        const distance = camera.position.distanceTo(world);
        const distanceBonus = THREE.MathUtils.clamp(40 - distance, -12, 22);
        return {
          ...candidate,
          screenX: x,
          screenY: y,
          distance,
          score: candidate.importance + distanceBonus,
        };
      })
      .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null)
      .sort((left, right) => right.score - left.score);

    const kept = new Set<string>(selectedKeys);
    const cellCounts = new Map<string, number>();
    const volumeCounts = new Map<string, number>();
    const keptPositions: Array<{ x: number; y: number }> = [];
    const nextKeys: string[] = [];
    const maxLabels = 24;
    const cellWidth = 240;
    const cellHeight = 148;

    for (const key of selectedKeys) {
      nextKeys.push(key);
    }

    for (const candidate of projectedCandidates) {
      if (nextKeys.length >= maxLabels) {
        break;
      }
      if (kept.has(candidate.key)) {
        continue;
      }

      const cellKey = `${Math.floor(candidate.screenX / cellWidth)}:${Math.floor(candidate.screenY / cellHeight)}`;
      const volumeKey = `${Math.floor(candidate.position.x / 18)}:${Math.floor(candidate.position.y / 12)}:${Math.floor(candidate.position.z / 18)}`;
      const cellLimit =
        candidate.kind === 'brain'
          ? 1
          : candidate.kind === 'arm' || candidate.kind === 'bug' || candidate.kind === 'task'
            ? 2
            : 1;
      const volumeLimit =
        candidate.kind === 'brain'
          ? 1
          : candidate.kind === 'arm' || candidate.kind === 'task' || candidate.kind === 'bug'
            ? 2
            : 1;

      if ((cellCounts.get(cellKey) || 0) >= cellLimit) {
        continue;
      }
      if ((volumeCounts.get(volumeKey) || 0) >= volumeLimit) {
        continue;
      }

      const tooClose = keptPositions.some((position) => {
        const dx = Math.abs(position.x - candidate.screenX);
        const dy = Math.abs(position.y - candidate.screenY);
        return dx < 124 && dy < 50;
      });
      if (tooClose) {
        continue;
      }

      kept.add(candidate.key);
      nextKeys.push(candidate.key);
      keptPositions.push({ x: candidate.screenX, y: candidate.screenY });
      cellCounts.set(cellKey, (cellCounts.get(cellKey) || 0) + 1);
      volumeCounts.set(volumeKey, (volumeCounts.get(volumeKey) || 0) + 1);
    }

    applyVisibleLabels(nextKeys);
  });

  return (
    <>
      <Water motion={settings.motion} brightness={settings.brightness} />
      {showDiver && (
        <Suspense fallback={null}>
          <Diver motion={settings.motion} />
        </Suspense>
      )}
      <Sparkles count={330} size={2.4} speed={0.1 * settings.motion} scale={[95, 36, 95]} color="#abfaff" />
      <Octopus scene={scene} motion={settings.motion} selection={selection} onSelect={onSelect} />
      <Currents links={links} positions={positions} selection={selection} settings={settings} />
      {scene.anchors.map((anchor) => (
        <Anchor
          key={anchor.id}
          anchor={anchor}
          selected={selection?.id === anchor.id}
          onSelect={() => onSelect({ kind: 'anchor', id: anchor.id })}
        />
      ))}
      <Work
        tasks={visibleTasks}
        bugs={visibleBugs}
        bubbles={visibleBubbles}
        settings={settings}
        selection={selection}
        onSelect={onSelect}
      />
      {labelCandidates
        .filter((c) => visibleLabelKeys.includes(c.key))
        .map((c) => (
          <SceneLabel key={c.key} position={c.position} offsetY={c.offsetY} label={c.label} tone={c.tone} />
        ))}
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enablePan
        enableZoom
        enableRotate
        dampingFactor={0.08}
        minDistance={8}
        maxDistance={84}
        maxPolarAngle={Math.PI * 0.48}
      />
      <KeyboardNavigator controlsRef={controlsRef} />
      <FollowSelection controlsRef={controlsRef} targetPosition={selectedPosition} enabled={settings.followSelection} />
    </>
  );
}

export function GardenCanvas({ scene, settings, selection, onSelect }: GardenCanvasProps) {
  return (
    <div className="h-[74vh] min-h-[620px] overflow-hidden rounded-2xl border border-cyan-400/20 bg-[#020817] shadow-[0_0_0_1px_rgba(8,145,178,0.05),0_22px_60px_rgba(2,8,23,0.65)] lg:h-[78vh]">
      <Canvas
        camera={{ position: [0, 8, 39], fov: 48, near: 0.15, far: 260 }}
        onPointerMissed={() => onSelect(null)}
        frameloop="always"
        performance={{ min: 0.5 }}
        gl={{ powerPreference: 'high-performance', antialias: true }}
        dpr={[1, 1.25]}
      >
        <SceneContent scene={scene} settings={settings} selection={selection} onSelect={onSelect} />
      </Canvas>
      <div className="border-t border-cyan-400/10 bg-slate-950/80 px-4 py-2 text-xs text-cyan-100/75">
        Drag to orbit, right-drag to pan, wheel to zoom, and use WASD or arrow keys to move through the water.
      </div>
    </div>
  );
}
