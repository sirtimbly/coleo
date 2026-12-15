import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type XYZ = [number, number, number];

// Bake each species into one vertex-painted mesh, then instance the entire animal.
export class Model {
  private parts: T.BufferGeometry[] = [];

  add(shape: T.BufferGeometry, color: string, at: XYZ, scale: XYZ, rotation: XYZ = [0, 0, 0]) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    g.deleteAttribute('uv');
    g.scale(...scale)
      .applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...rotation)))
      .translate(...at);
    const paint = new T.Color(color);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) paint.toArray(colors, i);
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    this.parts.push(g);
  }

  oval(color: string, at: XYZ, scale: XYZ, rotation?: XYZ) {
    this.add(new T.IcosahedronGeometry(1, 0), color, at, scale, rotation);
  }

  finish() {
    return mergeGeometries(this.parts);
  }
}

// Offset the table from the girdle so each cut catches the light at a different angle.
export function gem(): T.BufferGeometry {
  const vertices: number[] = [],
    colors: number[] = [];
  function ring(i: number, r: number, y: number): XYZ {
    return [Math.cos((i * Math.PI) / 4) * r, y, Math.sin((i * Math.PI) / 4) * r];
  }
  function facet(a: XYZ, b: XYZ, c: XYZ, shade: number) {
    vertices.push(...a, ...b, ...c);
    for (let j = 0; j < 3; j++) colors.push(shade, shade, shade);
  }
  for (let i = 0; i < 8; i++) {
    const a = ring(i, 0.94, 0.19),
      b = ring(i + 1, 0.94, 0.19);
    const c = ring(i + 0.5, 0.49, 0.66),
      d = ring(i + 1.5, 0.49, 0.66);
    facet([0, 0.66, 0], d, c, 1);
    facet(a, c, b, i % 2 ? 0.72 : 1);
    facet(c, d, b, 0.53);
    facet(a, b, [0, -1.05, 0], i % 2 ? 0.44 : 0.93);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function glint(): T.BufferGeometry {
  const star = new T.Shape();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4,
      r = i % 2 ? 0.19 : 1;
    const x = Math.cos(angle) * r,
      y = Math.sin(angle) * r * 1.24;
    if (i === 0) star.moveTo(x, y);
    else star.lineTo(x, y);
  }
  return new T.ShapeGeometry(star);
}

export function jelly(): T.BufferGeometry {
  const m = new Model();
  m.add(new T.SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, 1.77), '#ffffff', [0, 0.06, 0], [1, 0.91, 1]);
  m.add(new T.TorusGeometry(0.88, 0.12, 5, 12), '#b4d6ff', [0, -0.1, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
  for (let i = -2; i <= 2; i++) {
    m.oval('#afcaff', [i * 0.32, -0.45, 0], [0.13, 0.75 - 0.1 * Math.abs(i), 0.13], [0, 0, i * 0.12]);
    m.oval('#ffffff', [i * 0.32, 0.52, Math.sqrt(0.7 - i * i * 0.1)], [0.09, 0.09, 0.09]);
  }
  return m.finish();
}

export function crab(): T.BufferGeometry {
  const m = new Model();
  m.add(new T.IcosahedronGeometry(1, 1), '#ffffff', [0, 0, 0], [0.89, 0.54, 0.66]);
  for (const side of [-1, 1]) {
    for (let j = -1; j <= 1; j++)
      m.oval(
        '#ffb494',
        [side * (1 - 0.16 * Math.abs(j)), -0.32, j * 0.42],
        [0.49, 0.12, 0.13],
        [0, -side * j * 0.5, -side * 0.5],
      );
    m.oval('#ffffff', [side * 0.99, 0.25, 0.38], [0.41, 0.42, 0.28]);
    m.oval('#ffffff', [side * 1.23, 0.58, 0.38], [0.14, 0.29, 0.16], [0, 0, side * 0.2]);
    m.oval('#ffffff', [side * 0.89, 0.58, 0.38], [0.14, 0.24, 0.16], [0, 0, side * 0.45]);
    m.oval('#ffffff', [side * 0.34, 0.5, 0.29], [0.2, 0.26, 0.2]);
    m.oval('#22162c', [side * 0.34, 0.55, 0.44], [0.13, 0.16, 0.12]);
  }
  return m.finish();
}

export function fish(): T.BufferGeometry {
  const m = new Model();
  m.add(new T.IcosahedronGeometry(1, 1), '#fff6d8', [0, 0, 0], [1, 0.49, 0.29]);
  m.add(new T.ConeGeometry(0.53, 0.75, 5), '#ffb247', [-1.05, 0, 0], [1, 1, 0.26], [0, 0, -Math.PI / 2]);
  m.oval('#ffad35', [-0.13, 0.4, 0], [0.46, 0.25, 0.08], [0, 0, -0.35]);
  for (const s of [-1, 1]) {
    m.oval('#342343', [0.56, 0.09, s * 0.22], [0.11, 0.11, 0.075]);
    m.oval('#ffb342', [-0.16, -0.08, s * 0.28], [0.32, 0.14, 0.1], [0, 0, 0.36]);
  }
  return m.finish();
}

export function reefModel(kind: string): T.BufferGeometry {
  const m = new Model();
  if (kind === 'star') {
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 0.4;
      m.add(
        new T.ConeGeometry(0.34, 1.15, 7).rotateX(Math.PI / 2),
        '#ff7044',
        [0.49 * Math.sin(a), 0.11, 0.49 * Math.cos(a)],
        [1, 0.5, 1],
        [0, a, 0],
      );
      for (let j = 1; j < 4; j++)
        m.oval('#ffc277', [0.21 * j * Math.sin(a), 0.26 - 0.025 * j, 0.21 * j * Math.cos(a)], [0.055, 0.055, 0.055]);
    }
  } else if (kind === 'shell') {
    for (let i = -4; i <= 4; i++) {
      const a = i * 0.29;
      m.oval(
        i % 2 ? '#ffb9a0' : '#fff1d2',
        [0.35 * Math.sin(a), 0.12, 0.35 * Math.cos(a)],
        [0.135, 0.21, 0.55],
        [0, a, 0],
      );
    }
  } else if (kind === 'sponge') {
    for (let i = -1; i <= 1; i++) {
      const h = i === 0 ? 2.6 : 1.6 + i * 0.3;
      m.add(new T.CylinderGeometry(0.38, 0.26, 1, 9), '#ff973b', [i * 0.61, h / 2, 0], [1, h, 1], [0, 0, -i * 0.24]);
      m.add(
        new T.TorusGeometry(0.33, 0.085, 5, 9),
        '#ffcf57',
        [i * (0.61 + h * 0.12), h, 0],
        [1, 1, 1],
        [Math.PI / 2, -i * 0.24, 0],
      );
      m.oval('#913348', [i * (0.61 + h * 0.12), h + 0.01, 0], [0.33, 0.06, 0.33], [0, 0, -i * 0.24]);
    }
  } else if (kind === 'kelp') {
    for (let i = -3; i <= 3; i++) {
      const h = 2.6 - 0.42 * Math.abs(i);
      m.add(
        new T.IcosahedronGeometry(1, 1),
        ['#17ac94', '#66d69b', '#15868a'][Math.abs(i) % 3],
        [i * 0.44, h * 0.85, (i % 2) * 0.39],
        [0.32, h, 0.11],
        [0.15 * (i % 2), 0.3 * i, -0.25 * i],
      );
    }
  } else if (kind === 'coral') {
    for (let i = -2; i <= 2; i++) {
      const h = 2.5 - 0.6 * Math.abs(i);
      m.oval('#ff5174', [i * 0.48, h * 0.48, 0], [0.29, h * 0.77, 0.28], [0, 0, -i * 0.34]);
      m.oval('#ff8279', [i * 0.74, h * 1.03, 0], [0.19, 0.58, 0.2]);
      m.oval('#ffac80', [i * 0.74, h * 1.03 + 0.46, 0], [0.18, 0.22, 0.18]);
    }
  } else {
    m.add(new T.DodecahedronGeometry(1), '#ffffff', [0, 0, 0], [1, 0.8, 0.89]);
  }
  return m.finish();
}
