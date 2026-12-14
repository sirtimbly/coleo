import { Vector3 } from 'three';
import type { GardenVec3 } from '@/lib/api';

// One world-space endpoint per arm, retained across scene snapshots. Only the
// tentacle reaches during pickup; once contact is made the gem travels with it.
export class ArmGrip {
  readonly tip = new Vector3();
  holding: string | null = null;
  delivery: GardenVec3 | null = null;
  private initialized = false;

  move(target: GardenVec3, dt: number, paused: boolean, pickup?: { id: string; position: GardenVec3 }): void {
    this.delivery = null;
    const snap = paused || !this.initialized;
    this.initialized = true;
    if (this.holding !== pickup?.id) this.holding = null;
    if (pickup && !this.holding && !snap) {
      this.tip.lerp(pickup.position, 1 - Math.exp(-dt * 9));
      if (this.tip.distanceToSquared(pickup.position) > 0.01) return;
      this.tip.copy(pickup.position);
    } else {
      this.tip.lerp(target, snap ? 1 : 1 - Math.exp(-dt * 5));
    }
    this.holding = pickup?.id ?? null;
  }
}
