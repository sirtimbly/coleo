import { MathUtils, Matrix4, Vector3 } from 'three';
import type { InstancedMesh, Quaternion } from 'three';

// Distances are in model units, with the soles at y=0.
const DROP = 2.15;
const RISE = 3.6;
export const STREAM_COUNT = 9;
const TRAIL_COUNT = 42;
const CLOUD_COUNT = TRAIL_COUNT + 48;
export const BUBBLE_COUNT = STREAM_COUNT + CLOUD_COUNT;
export const SETTLED = DROP + RISE;

export function heightAt(t: number): number {
  if (t < DROP) {
    const u = t / DROP;
    // The diver enters at speed, then brakes near the sand.
    return 13.4 * (1 - u) * (1 - u * u);
  }
  if (t >= DROP + 0.52) return 0;
  const bounce = (t - DROP) / 0.52;
  return 0.13 * Math.sin(Math.PI * bounce) ** 2;
}

// A pocket of air descends with the suit, shedding bubbles into its wake.
// A second burst expands from around the feet as they hit the sand.
const cloud = Array.from({ length: CLOUD_COUNT }, (_, i) => {
  const angle = i * 2.4;
  const trail = i < TRAIL_COUNT;
  const release = trail ? DROP * (i / TRAIL_COUNT) : DROP - 0.25 + 0.58 * ((i % 13) / 13);
  return {
    trail,
    release,
    lifetime: 1.5 + 0.68 * Math.sin(i * 8),
    x: Math.cos(angle),
    z: Math.sin(angle),
    y: 0.18 + (trail ? 3.3 : 1.5) * ((i * 0.618) % 1),
    size: 0.16 + 0.34 * ((i * 0.372) % 1),
  };
});

export class DiverBubbles {
  private readonly position = new Vector3();
  private readonly scale = new Vector3();
  private readonly matrix = new Matrix4();

  update(mesh: InstancedMesh, camera: Quaternion, t: number): void {
    mesh.count = 0;
    if (t < SETTLED) {
      for (const bubble of cloud) {
        const age = t - bubble.release;
        if ((!bubble.trail && age < 0) || age >= bubble.lifetime) continue;
        const rise = Math.max(0, age);
        const u = rise / bubble.lifetime;
        const spread = (bubble.trail ? 1.48 : 0.92) + 1.65 * Math.sqrt(u);
        this.position.set(
          bubble.x * spread + 0.16 * Math.sin(6 * age),
          heightAt(Math.min(t, bubble.release)) + bubble.y + rise * (1.6 + bubble.size * 2),
          bubble.z * spread,
        );
        this.add(mesh, camera, bubble.size, u, bubble.trail);
      }
    }

    // Small groups of bubbles escape from the left grille, even after the cloud clears.
    const elapsed = t - DROP;
    for (let i = 0; i < STREAM_COUNT; i++) {
      const age = elapsed - RISE * (Math.floor(i / 3) / 3 + (i % 3) * 0.061);
      if (age < 0) continue;
      const u = (age % RISE) / RISE;
      this.position.set(
        -1.12 - u * 0.38 + 0.16 * Math.sin(11 * u + i),
        2.42 + 5.8 * u,
        0.52 + 0.18 * Math.sin(i * 3 + 8 * u),
      );
      this.add(mesh, camera, 0.22 + 0.092 * Math.cos(i * 7), u);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  private add(mesh: InstancedMesh, camera: Quaternion, size: number, u: number, carried = false) {
    const growth = carried ? 1 : MathUtils.smoothstep(u, 0, 0.1);
    this.scale.setScalar(size * growth * (1 - MathUtils.smoothstep(u, 0.7, 1)));
    mesh.setMatrixAt(mesh.count++, this.matrix.compose(this.position, camera, this.scale));
  }
}
