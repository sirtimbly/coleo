import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Vector3 } from 'three';
import { ArmGrip, approachAroundHead, deliverBelowHead, pickupOwners } from './arm-grip';
import { GemPile } from './gem-pile';
import type { GardenSceneArm, GardenSceneBug, GardenSceneTask, GardenVec3 } from '@/lib/api';

export const TASK_COLORS: Record<string, string> = {
  draft: '#abbad7',
  pending: '#438aff',
  claimed: '#b66aff',
  in_progress: '#00edff',
  completing: '#ffdd33',
  completed: '#28ed81',
  blocked: '#ff8614',
  failed: '#ff1746',
  cancelled: '#736880',
};
export const BUG_COLORS: Record<string, string> = {
  open: '#ff354d',
  investigating: '#ffae13',
  fixing: '#04dff5',
  verifying: '#c675ff',
  resolved: '#32e780',
  closed: '#78849c',
};

export function bodyBob(t: number): number {
  return 0.32 * Math.sin(t * 1.16) + 0.13 * Math.sin(t * 0.51);
}

interface Pose {
  position: Vector3;
  spin: number;
  roll: number;
  size: number;
}
export type MovingTask = GardenSceneTask & Pose;
export type MovingBug = GardenSceneBug & Pose;

function moving<T extends { position: GardenVec3 }>(item: T): T & Pose {
  return { ...item, position: new Vector3().copy(item.position), spin: 0, roll: 0, size: 1 };
}

interface Track {
  center: Vector3;
  status: string;
  changed: number;
}

// Run before the meshes, labels and links so all consumers see the same world coordinates.
export function useWorkMotion(
  arms: GardenSceneArm[],
  tasks: GardenSceneTask[],
  bugs: GardenSceneBug[],
  motion: number,
  brain: GardenVec3,
  bed: number,
): {
  arms: GardenSceneArm[];
  tasks: MovingTask[];
  bugs: MovingBug[];
} {
  const tracks = useRef(new Map<string, Track>());
  const grips = useRef(new Map<string, ArmGrip>());
  const pile = useMemo(() => new GemPile(), []);
  const view = useMemo(() => {
    const tips = arms.map(moving);
    // The server orders arms by activity. Stable seats keep a heartbeat from
    // moving a held gem to another side of the octopus.
    const seats = new Map(
      tips
        .map((arm) => arm.id)
        .sort()
        .map((id, i) => [id, i]),
    );
    const byId = new Map(tips.map((a) => [a.id, a]));
    const owners = pickupOwners(arms, tasks, bugs);
    const pickups = new Map<string, MovingTask | MovingBug>();
    const gems = tasks.map(moving),
      crabs = bugs.map(moving);
    const rows = [...tasks, ...bugs].map((item, i) => {
      const task = i < tasks.length;
      const node = task ? gems[i] : crabs[i - tasks.length];
      const owner = byId.get(owners.get(item.id) ?? '');
      if (owner) pickups.set(owner.id, node);
      return {
        node,
        home: item.position,
        owner,
        phase: item.position.x * 0.27 + item.position.z * 0.36,
      };
    });
    const completed = new Set(gems.filter((g) => g.status === 'completed').map((g) => g.id));
    const workById = new Map(rows.map(({ node }) => [node.id, node]));
    return {
      arms: tips,
      seats,
      byId,
      pickups,
      tasks: gems,
      workById,
      bugs: crabs,
      rows,
      completed,
    };
  }, [arms, tasks, bugs]);
  const previous = useRef<typeof view | null>(null);
  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime * motion,
      dt = Math.min(delta, 0.1) * motion;
    const history = tracks.current;
    if (previous.current !== view) {
      pile.retain(view.completed);
      for (const id of grips.current.keys()) if (!view.byId.has(id)) grips.current.delete(id);
      for (const id of history.keys()) if (!view.workById.has(id)) history.delete(id);
      previous.current = view;
    }
    // Existing history starts settled. Newly finished work first travels from the arm
    // to the drop point, then joins the fixed-step simulation.
    let loadingHistory = false;
    for (const id of view.completed) {
      if (pile.stones.has(id)) continue;
      const track = history.get(id);
      if (!track || !motion) {
        pile.drop(id);
        loadingHistory = true;
      }
    }
    if (loadingHistory) pile.advance(0, true);
    for (const id of view.completed) {
      if (pile.stones.has(id)) continue;
      const track = history.get(id);
      if (track?.status === 'completed' && !track.changed) pile.drop(id, true);
    }
    pile.advance(dt, !motion);
    const bob = bodyBob(t);
    for (let i = 0; i < arms.length; i++) {
      const arm = view.arms[i],
        p = arm.position;
      let grip = grips.current.get(arm.id);
      if (!grip) {
        grip = new ArmGrip();
        grips.current.set(arm.id, grip);
      }
      // The server may already have cleared the assignment or queued another
      // task. Finish the current delivery before reaching for the next gem.
      if (grip.holding) {
        const id = grip.holding;
        const item = view.workById.get(id);
        if (item && !pile.stones.has(id)) {
          const track = history.get(id);
          const returning =
            track &&
            (track.status !== item.status || track.changed > 0) &&
            ['blocked', 'failed', 'cancelled', 'pending', 'resolved', 'closed', 'open'].includes(item.status) &&
            view.pickups.get(arm.id)?.id !== id;
          if (item.status === 'completed' || returning) {
            grip.delivery = item.position;
            continue;
          }
        }
      }
      p.copy(arms[i].position);
      p.y += bob;
      const pickup = view.pickups.get(arm.id);
      if (pickup) {
        const seat = view.seats.get(arm.id)!;
        const phase = t * 0.95 + seat * 2.4;
        const angle = (seat * Math.PI * 2) / arms.length + 0.18 + 0.055 * Math.sin(phase);
        const radius = 11 + 0.64 * Math.cos(phase) + (seat % 2) * 1.5;
        p.x = brain.x + Math.cos(angle) * radius;
        p.z = brain.z + Math.sin(angle) * radius;
        p.y = brain.y - 1.8 + bob + 0.42 * Math.sin(phase * 1.3);
        if (pickup.status === 'completing') p.y += 0.38;
      }
      grip.move(p, brain, dt, !motion, pickup);
      p.copy(grip.tip);
    }
    const ease = motion === 0 ? 1 : 1 - Math.exp(-dt * 4.6);
    for (const { node, home, owner, phase } of view.rows) {
      const { id, status, position: p } = node;
      const tip = owner && grips.current.get(owner.id)?.holding === id ? owner.position : null;
      let track = history.get(id);
      if (!track) {
        track = { center: new Vector3().copy(tip ?? home), status, changed: 0 };
        history.set(id, track);
      }
      if (track.status !== status) {
        track.status = status;
        track.changed = motion ? 1 : 0;
      }
      track.changed = Math.max(0, track.changed - dt * (status === 'completed' ? 0.65 : 1.3));
      if (status === 'completed') {
        const stone = pile.stones.get(id);
        if (stone) {
          p.set(brain.x + stone.position.x, bed + stone.position.y, brain.z + stone.position.z);
          track.center.copy(p);
          node.spin = stone.angle;
          node.roll = stone.roll;
          node.size = 0.54;
        } else {
          const u = 1 - track.changed;
          deliverBelowHead(p, track.center, brain, bed + 6, u);
          node.size = 1 - 0.46 * u;
          node.spin = (1 - u) * 0.5;
          node.roll = 0;
        }
        continue;
      }
      const wave = t * 1.25 + phase,
        pulse = Math.sin(wave);
      if (tip) {
        track.center.copy(tip);
      } else {
        approachAroundHead(track.center, home, brain, ease);
      }
      p.copy(track.center);
      if (!owner) p.y += 0.29 * pulse;
      node.size = 1;
      node.roll = 0.08 * pulse;
      node.spin = 0.18 * Math.cos(wave);
      switch (status) {
        case 'draft':
          node.size = 0.73;
          node.roll = 0.22;
          break;
        case 'pending':
          node.spin = t * 0.09 + phase;
          break;
        case 'claimed':
          node.spin = t * 0.17 + phase;
          node.size = 1 + 0.1 * Math.sin(3 * t);
          break;
        case 'in_progress':
          node.spin = t * 0.28 + phase;
          node.roll = 0.12 * pulse;
          node.size = 1.18;
          break;
        case 'completing':
          node.spin = t * 0.4 + phase;
          node.size = 1.26 + 0.16 * Math.sin(t * 6);
          if (!owner) p.y += 0.38;
          break;
        case 'blocked':
          node.spin = 0;
          node.roll = 0.29 * Math.sin(t * 8) * Math.max(0, pulse);
          break;
        case 'failed':
          p.x += 0.17 * Math.sin(t * 21) * Math.max(0, pulse);
          node.size = 1 + 0.18 * Math.sin(t * 5);
          break;
        case 'cancelled':
          node.size = 0.64;
          node.roll = 1.12;
          p.y -= 0.85;
          break;
        case 'open':
          if (!owner) p.x += 0.56 * Math.sin(wave * 2);
          node.roll = 0.13 * Math.sin(wave * 5);
          break;
        case 'investigating':
          node.spin = 0.86 * Math.sin(wave * 1.5);
          if (!owner) p.x += 0.9 * pulse;
          break;
        case 'fixing':
          if (!owner) p.y += 0.68 * Math.abs(Math.sin(4 * t + phase));
          node.roll = 0.24 * Math.sin(8 * t);
          break;
        case 'verifying':
          if (!owner) p.y += 0.59 * Math.cos(wave * 2);
          node.size = 1 + 0.17 * Math.sin(wave * 3);
          break;
        case 'resolved':
          p.y += 0.88;
          node.roll = 0.23 * Math.sin(wave * 0.6);
          break;
        case 'closed':
          p.y -= 0.86;
          node.size = 0.68;
          node.roll = 0;
          node.spin = 0;
          break;
      }
      const pop = Math.sin(track.changed * Math.PI);
      node.size += 0.4 * pop;
    }
    for (const arm of view.arms) {
      const grip = grips.current.get(arm.id);
      if (!grip?.delivery) continue;
      grip.tip.copy(grip.delivery);
      arm.position.copy(grip.tip);
    }
  }, -2);
  return view;
}
