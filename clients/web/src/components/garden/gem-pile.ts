import { Vector3 } from 'three';

const STEP = 1 / 60;
const RADIUS = 0.49;
const DIAMETER = RADIUS * 2;

interface Stone {
  position: Vector3;
  velocity: Vector3;
  angle: number;
  roll: number;
}

// Local coordinates: the origin is the patch of sand directly below the brain.
export class GemPile {
  readonly stones = new Map<string, Stone>();
  private readonly normal = new Vector3();
  private remaining = 0;
  private accumulator = 0;
  private sequence = 0;

  retain(ids: Set<string>): void {
    for (const id of this.stones.keys()) {
      if (!ids.has(id)) {
        this.stones.delete(id);
        this.remaining = 180;
      }
    }
  }

  drop(id: string, fromArm = false): void {
    const angle = this.sequence++ * 2.4;
    const distance = 0.4 + (this.sequence % 5) * 0.23;
    this.stones.set(id, {
      position: fromArm
        ? new Vector3(0, 6, 0)
        : new Vector3(Math.cos(angle) * distance, 5 + (this.sequence % 6) * 0.76, Math.sin(angle) * distance),
      velocity: fromArm ? new Vector3(Math.cos(angle), 0, Math.sin(angle)) : new Vector3(),
      angle: fromArm ? 0 : angle,
      roll: fromArm ? 0 : Math.sin(angle) * 1.2,
    });
    this.remaining = 180;
  }

  advance(seconds: number, settle = false): void {
    if (!this.remaining) return;
    this.accumulator += seconds;
    while (this.remaining && (settle || this.accumulator >= STEP)) {
      this.step();
      this.remaining--;
      if (!settle) this.accumulator -= STEP;
    }
    if (!this.remaining) this.accumulator = 0;
  }

  private step() {
    for (const { position: p, velocity: v } of this.stones.values()) {
      // A shallow inward current keeps rolling stones in the hollow.
      v.x = (v.x - p.x * 12 * STEP) * 0.94;
      v.z = (v.z - p.z * 12 * STEP) * 0.94;
      v.y = (v.y - 19 * STEP) * 0.984;
      p.addScaledVector(v, STEP);
    }
    for (let pass = 0; pass < 4; pass++) {
      for (const a of this.stones.values()) {
        for (const b of this.stones.values()) {
          if (a === b) break;
          const n = this.normal.subVectors(a.position, b.position);
          if (n.lengthSq() >= DIAMETER * DIAMETER) continue;
          const distance = n.length();
          if (distance) n.divideScalar(distance);
          else n.set(0, 1, 0);
          const correction = (DIAMETER - distance) * 0.5;
          a.position.addScaledVector(n, correction);
          b.position.addScaledVector(n, -correction);
          const closing = b.velocity.dot(n) - a.velocity.dot(n);
          if (closing > 0) {
            a.velocity.addScaledVector(n, closing * 0.56);
            b.velocity.addScaledVector(n, -closing * 0.56);
          }
        }
      }
      for (const { position: p, velocity: v } of this.stones.values()) {
        if (p.y >= RADIUS) continue;
        p.y = RADIUS;
        if (v.y < 0) v.y = v.y < -1 ? -v.y * 0.23 : 0;
        v.x *= 0.76;
        v.z *= 0.76;
      }
    }
    for (const stone of this.stones.values()) {
      stone.roll -= stone.velocity.x * STEP;
      stone.angle += stone.velocity.z * STEP;
    }
  }
}
