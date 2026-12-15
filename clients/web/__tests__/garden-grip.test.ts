import { describe, expect, it } from 'bun:test';
import { Vector3 } from 'three';
import { ArmGrip, deliverBelowHead, pickupOwners } from '../src/components/garden/arm-grip';
import type { GardenSceneArm, GardenSceneBug, GardenSceneTask } from '../src/lib/api';

describe('Garden pickups', () => {
  it('keeps one grip per arm when a bug and its source task are both reported', () => {
    const arms = [
      { id: 'a', currentTaskId: 'task', currentBugId: 'bug' },
      { id: 'b', currentBugId: 'bug' },
    ] as GardenSceneArm[];
    const tasks = [{ id: 'task', status: 'in_progress', assignedTo: 'a' }] as GardenSceneTask[];
    const bugs = [
      { id: 'bug', status: 'fixing', assigneeArmId: 'a' },
      { id: 'review', status: 'verifying', assigneeArmId: 'b' },
    ] as GardenSceneBug[];
    expect(pickupOwners(arms, tasks, bugs)).toEqual(new Map([['bug', 'a'], ['review', 'b']]));
    bugs[0].status = 'resolved';
    expect(pickupOwners(arms, tasks, bugs)).toEqual(new Map([['task', 'a'], ['review', 'b']]));
  });

  it('reaches across the reef, carries work around the head, then lowers it before crossing under the chin', () => {
    const brain = new Vector3(3, 2, -1);
    const seat = new Vector3(-8, 1, -1);
    const item = { id: 'gem', position: new Vector3(31, 3, -1) };
    const grip = new ArmGrip();
    grip.move(seat, brain, 0, false);
    let reached = false;
    for (let frame = 0; frame < 180; frame++) {
      grip.move(seat, brain, 1 / 60, false, item);
      if (grip.holding && !reached) {
        expect(grip.tip.distanceTo(item.position)).toBeLessThan(0.01);
        reached = true;
      }
      expect(grip.tip.distanceTo(brain)).toBeGreaterThan(6);
    }
    expect(reached).toBe(true);
    expect(grip.tip.distanceTo(seat)).toBeLessThan(0.01);
    const point = new Vector3();
    for (let frame = 0; frame <= 90; frame++) {
      deliverBelowHead(point, grip.tip, brain, -3.8, frame / 90);
      if (point.y > -3.79) expect(point.distanceTo(brain)).toBeGreaterThan(6);
    }
    expect(point.distanceTo(new Vector3(3, -3.8, -1))).toBeLessThan(0.001);
  });
});
