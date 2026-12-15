import { Vector3 } from 'three';
import type { GardenSceneArm, GardenSceneBug, GardenSceneTask, GardenVec3 } from '@/lib/api';

// Keep the mantle, eyes and a full-size gem clear of each other, even at the
// peak of the tide. Only the final delivery travels inside this radius.
const CLEARANCE = 7;

// The arm can report both IDs (a bug and its source task). Explicit work
// takes precedence over the queue, and only one arm can carry each object.
export function pickupOwners(
  arms: GardenSceneArm[],
  tasks: GardenSceneTask[],
  bugs: GardenSceneBug[],
): Map<string, string> {
  const owners = new Map<string, string>();
  const busy = new Set<string>();
  const available = new Set(arms.map((arm) => arm.id));
  function claim(id: string, armId: string | null) {
    if (!armId || !available.has(armId) || busy.has(armId) || owners.has(id)) return;
    owners.set(id, armId);
    busy.add(armId);
  }
  const activeBugs = bugs.filter((bug) => bug.status !== 'resolved' && bug.status !== 'closed');
  const bugById = new Map(activeBugs.map((bug) => [bug.id, bug]));
  const activeTasks = tasks.filter((task) => ['claimed', 'in_progress', 'completing'].includes(task.status));
  const taskIds = new Set(activeTasks.map((task) => task.id));
  for (const arm of arms) {
    const bug = arm.currentBugId && bugById.get(arm.currentBugId);
    if (bug && (!bug.assigneeArmId || bug.assigneeArmId === arm.id)) claim(bug.id, arm.id);
  }
  for (const arm of arms) {
    if (arm.currentTaskId && taskIds.has(arm.currentTaskId)) claim(arm.currentTaskId, arm.id);
  }
  for (const bug of activeBugs) {
    if (bug.status !== 'open') claim(bug.id, bug.assigneeArmId);
  }
  for (const task of activeTasks) claim(task.id, task.assignedTo);
  return owners;
}

export function approachAroundHead(point: Vector3, target: GardenVec3, brain: GardenVec3, ease: number): void {
  const x = point.x - brain.x,
    z = point.z - brain.z;
  const tx = target.x - brain.x,
    tz = target.z - brain.z;
  const radius = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  const end = Math.atan2(tz, tx);
  const nextRadius = radius + (Math.max(CLEARANCE, Math.hypot(tx, tz)) - radius) * ease;
  // Take the shorter arc when crossing the garden, rather than cutting through the face.
  const turn = Math.atan2(Math.sin(end - angle), Math.cos(end - angle));
  const nextAngle = radius < CLEARANCE ? end : angle + turn * ease;
  point.x = brain.x + Math.cos(nextAngle) * nextRadius;
  point.z = brain.z + Math.sin(nextAngle) * nextRadius;
  // A returning arm or reopened gem must leave the pile before rising.
  if (nextRadius >= CLEARANCE) point.y += (target.y - point.y) * ease;
}

export function deliverBelowHead(
  point: Vector3,
  start: GardenVec3,
  brain: GardenVec3,
  dropY: number,
  progress: number,
): void {
  // Lower the gem beside the body, then tuck it under the chin for release.
  const lower = Math.min(1, progress / 0.55);
  const inward = Math.max(0, (progress - 0.55) / 0.45);
  point.copy(start).lerp(brain, inward * inward * (3 - 2 * inward));
  point.y = start.y + (dropY - start.y) * lower * lower * (3 - 2 * lower);
}

// One world-space endpoint per arm, retained across scene snapshots. Only the
// tentacle reaches during pickup; once contact is made the gem travels with it.
export class ArmGrip {
  readonly tip = new Vector3();
  holding: string | null = null;
  delivery: GardenVec3 | null = null;
  private initialized = false;

  move(
    target: GardenVec3,
    brain: GardenVec3,
    dt: number,
    paused: boolean,
    pickup?: { id: string; position: GardenVec3 },
  ): void {
    this.delivery = null;
    const snap = paused || !this.initialized;
    this.initialized = true;
    if (this.holding !== pickup?.id) this.holding = null;
    if (pickup && !this.holding && !snap) {
      approachAroundHead(this.tip, pickup.position, brain, 1 - Math.exp(-dt * 9));
      if (this.tip.distanceToSquared(pickup.position) > 0.04) return;
      this.tip.copy(pickup.position);
    } else {
      approachAroundHead(this.tip, target, brain, snap ? 1 : 1 - Math.exp(-dt * 5));
    }
    this.holding = pickup?.id ?? null;
  }
}
