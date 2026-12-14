import type { GardenScene, GardenSceneArm, GardenVec3 } from '@/lib/api';

const INACTIVE = new Set(['spawning', 'disconnected', 'stopped', 'error', 'dead']);

export function runningGardenScene(scene: GardenScene): GardenScene {
  const arms = scene.arms.filter(
    (arm) => !INACTIVE.has(arm.legacyStatus) && !INACTIVE.has(arm.lifecycleState ?? ''),
  );
  if (arms.length === scene.arms.length && arms.length === scene.stats.activeArms) return scene;
  const ids = new Set(arms.map((arm) => arm.id));
  return {
    ...scene,
    arms,
    links: scene.links.filter((link) => ids.has(link.kind === 'brain_arm' ? link.targetId : link.sourceId)),
    stats: { ...scene.stats, activeArms: arms.length },
  };
}

export function placeholderSlots(arms: GardenSceneArm[], origin: GardenVec3, minimum: number): number[] {
  if (arms.length >= minimum) return [];
  const slots = Array.from({ length: minimum }, (_, i) => (i * Math.PI * 2) / minimum + 0.37);
  // Each real limb replaces the nearest free slot, including across the angle wrap.
  for (const { position } of arms) {
    const angle = Math.atan2(position.z - origin.z, position.x - origin.x);
    let nearest = 0;
    for (let i = 1; i < slots.length; i++) {
      if (Math.cos(slots[i] - angle) > Math.cos(slots[nearest] - angle)) nearest = i;
    }
    slots.splice(nearest, 1);
  }
  return slots;
}
