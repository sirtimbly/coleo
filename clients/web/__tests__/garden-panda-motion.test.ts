import { describe, expect, it } from 'bun:test';
import { InstancedMesh, Matrix4, PlaneGeometry, Quaternion } from 'three';
import { BUBBLE_COUNT, DiverBubbles, heightAt, SETTLED, STREAM_COUNT } from '../src/components/garden/panda/motion';

describe('Garden diver', () => {
  it('descends, settles on the sand and stays there', () => {
    expect(heightAt(0)).toBeGreaterThan(heightAt(1));
    expect(heightAt(1)).toBeGreaterThan(heightAt(2));
    for (let frame = 0; frame <= SETTLED * 60; frame++) {
      expect(heightAt(frame / 60)).toBeGreaterThanOrEqual(0);
    }
    expect(heightAt(SETTLED)).toBe(0);
    expect(heightAt(600)).toBe(0);
  });

  it('sheds the arrival cloud and keeps only the rising helmet stream', () => {
    const bubbles = new DiverBubbles();
    const mesh = new InstancedMesh(new PlaneGeometry(), undefined, BUBBLE_COUNT);
    const camera = new Quaternion();
    const matrix = new Matrix4();
    function sample(time: number) {
      bubbles.update(mesh, camera, time);
      expect(mesh.count).toBeLessThanOrEqual(BUBBLE_COUNT);
      return Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, matrix);
        return matrix.elements[13];
      });
    }

    const falling = sample(1).filter((y) => y > heightAt(1) && y < heightAt(1) + 4);
    expect(falling.length).toBeGreaterThan(STREAM_COUNT);
    expect(sample(2.5).length).toBeGreaterThan(STREAM_COUNT);
    expect(sample(SETTLED)).toHaveLength(STREAM_COUNT);
    const later = sample(600);
    expect(later).toHaveLength(STREAM_COUNT);
    expect(Math.min(...later)).toBeGreaterThan(2);
    expect(sample(600.1)[0]).toBeGreaterThan(later[0]);
  });
});
