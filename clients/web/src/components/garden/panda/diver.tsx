import { useEffect, useMemo, useRef } from 'react';
import { Shadow } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as T from 'three';

import { BED } from '../water';
import { BUBBLE_COUNT, DiverBubbles, heightAt, SETTLED } from './motion';
import { createPanda } from './panda';

function bubbleSprite() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  const rim = ctx.createRadialGradient(48, 48, 0, 48, 48, 47);
  rim.addColorStop(0, '#aceeff0a');
  rim.addColorStop(0.68, '#75dcff38');
  rim.addColorStop(0.88, '#b9faffb0');
  rim.addColorStop(0.96, '#e8fffff0');
  rim.addColorStop(1, '#82deff00');
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, 96, 96);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(29, 23, 11, 6, -0.58, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

export default function Diver({ motion }: { motion: number }) {
  const panda = useMemo(() => createPanda(), []);
  const bubbles = useMemo(() => new DiverBubbles(), []);
  const sprite = useMemo(() => bubbleSprite(), []);
  const particles = useRef<T.InstancedMesh>(null);
  const shadow = useRef<T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>>(null);
  // With reduced motion, reveal him already standing on the sand.
  const time = useRef(motion ? 0 : SETTLED);

  // Fiber does not dispose externally constructed primitives. Both coats share one map.
  useEffect(
    () => () => {
      const maps = new Set<T.Texture>();
      for (const mesh of panda.children) {
        if (mesh instanceof T.Mesh) {
          mesh.geometry.dispose();
          mesh.material.dispose();
          if (mesh.material.map) maps.add(mesh.material.map);
        }
      }
      maps.forEach((map) => map.dispose());
    },
    [panda],
  );

  useFrame(({ camera }, delta) => {
    if (!particles.current || !shadow.current) return;
    time.current += Math.min(delta, 0.1) * motion;
    const t = time.current;
    const height = heightAt(t);
    const drift = Math.min(1, height / 3);
    panda.position.set(0.38 * drift * Math.sin(t * 3), height, 0);
    panda.rotation.set(-0.09, 0.53 + drift * 0.24 * Math.sin(t * 3), drift * 0.12 * Math.cos(t * 4), 'YXZ');
    shadow.current.scale.setScalar(2.7 - 1.8 * drift);
    bubbles.update(particles.current, camera.quaternion, t);
  });

  return (
    <group name="Garden diver" position={[-13, BED, -12]} scale={2.35}>
      <Shadow ref={shadow} position={[0, 0.012, 0]} opacity={0.46} color="#062638" />
      <primitive object={panda} />
      <instancedMesh ref={particles} args={[undefined, undefined, BUBBLE_COUNT]} frustumCulled={false}>
        <planeGeometry />
        <meshBasicMaterial transparent depthWrite={false} toneMapped={false}>
          <canvasTexture attach="map" args={[sprite]} colorSpace={T.SRGBColorSpace} />
        </meshBasicMaterial>
      </instancedMesh>
    </group>
  );
}
