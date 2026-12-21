import * as T from 'three';
import { ParametricGeometry } from 'three/addons/geometries/ParametricGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { makePlushMap } from './plush';

export function createPanda(): T.Group {
  const bear = new T.Group();
  const brass = '#d98a35',
    gold = '#ffca63',
    bronze = '#834323',
    seal = '#253336';
  const fur = '#292a3b',
    white = '#fff7e8',
    black = '#0d0b16',
    jade = '#259489';
  const parts = new Map<string, T.BufferGeometry[]>();
  const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
  const tau = Math.PI * 2;
  function add(color: string, shape: T.BufferGeometry) {
    if (!parts.has(color)) parts.set(color, []);
    parts.get(color)!.push(shape);
  }
  const plush = makePlushMap();
  function ball(c: string, x: number, y: number, z: number, a: number, b = a, d = a, r = 0) {
    const fabric = c === fur || c === white;
    const segments = a > 0.4 ? 40 : fabric || a > 0.15 ? 28 : 16;
    const shape = new T.SphereGeometry(1, segments, Math.round(segments * 0.65));
    if (fabric) {
      // Match the scale of the nap between the large belly and the small toes.
      const uv = shape.getAttribute('uv');
      const tiles = Math.max(1, Math.round((Math.PI * (a + d)) / 0.78));
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * tiles, (uv.getY(i) * Math.PI * b) / 0.78);
      }
    }
    add(c, shape.scale(a, b, d).rotateZ(r).translate(x, y, z));
  }
  function ring(c: string, p: T.Vector3, a: number, b: number, rx = 0, ry = 0) {
    add(
      c,
      new T.TorusGeometry(a, b, 10, 56)
        .rotateX(rx)
        .rotateY(ry)
        .translate(...p.toArray()),
    );
  }
  function line(c: string, r: number, ...points: T.Vector3[]) {
    add(
      c,
      new T.TubeGeometry(
        new T.CatmullRomCurve3(points),
        points.length * (r > 0.04 ? 5 : 2),
        r,
        r > 0.04 ? 16 : 8,
        false,
      ),
    );
  }
  ball(white, 0, 0.85, 0, 0.76, 0.81, 0.63);
  ball(fur, 0, 1.22, 0, 0.8, 0.43, 0.61);
  ball(white, 0, 0.62, -0.61, 0.2);
  for (const s of [-1, 1]) {
    ball(fur, s * 0.44, 0.28, 0.12, 0.35, 0.28, 0.47);
  }
  // Raised collar and helmet
  for (const [y, c] of [
    [1.46, bronze],
    [1.55, gold],
  ] as const)
    add(
      c,
      new T.TorusGeometry(0.73, 0.064, 16, 64)
        .rotateX(Math.PI / 2)
        .scale(1, 1, 0.78)
        .translate(0, y, 0),
    );
  const cut = Math.asin(0.82 / 1.1);
  add(brass, new T.SphereGeometry(1.1, 64, 40, 0, tau, cut, Math.PI - cut).rotateX(Math.PI / 2).translate(0, 2.37, 0));
  ball(seal, 0, 2.37, 0.09, 0.96, 0.96, 0.32);
  ring(seal, v(0, 2.37, 0.53), 0.784, 0.053);
  add(seal, new T.CylinderGeometry(0.79, 0.79, 0.58, 64, 1, true).rotateX(Math.PI / 2).translate(0, 2.37, 0.435));
  ring(gold, v(0, 2.37, 0), 1.1, 0.034);
  for (const s of [-1, 1]) {
    ball(fur, s * 0.77, 3.15, 0, 0.31, 0.32, 0.25);
    ball('#59454c', s * 0.79, 3.17, 0.155, 0.19, 0.2, 0.121);
    // Cant the side ports slightly forward, with depth measured from the dome center.
    const yaw = s * (Math.PI / 2 - 0.115);
    const port = (x: number, y: number, depth: number) =>
      v(x, y, depth)
        .applyAxisAngle(v(0, 1, 0), yaw)
        .add(v(0, 2.37, 0));
    const flange = (color: string, start: number, end: number, base: number, lip = base) =>
      add(
        color,
        new T.CylinderGeometry(lip, base, end - start, 40)
          .rotateX(Math.PI / 2)
          .rotateY(yaw)
          .translate(...port(0, 0, (start + end) / 2).toArray()),
      );
    flange(bronze, 1, 1.105, 0.405, 0.345);
    flange(seal, 1.102, 1.136, 0.341);
    flange(brass, 1.133, 1.184, 0.356);
    ring(gold, port(0, 0, 1.18), 0.342, 0.017, 0, yaw);
    ring(gold, port(0, 0, 1.188), 0.239, 0.021, 0, yaw);
    for (let i = 0; i < 8; i++) {
      const angle = ((i + 0.5) * tau) / 8;
      const bolt = port(0.292 * Math.cos(angle), 0.292 * Math.sin(angle), 1.184);
      add(gold, new T.SphereGeometry(0.022, 8, 6).translate(...bolt.toArray()));
    }
    flange('#174552', 1.182, 1.19, 0.232);
    // Bow the protective grille across the recessed blue glass.
    for (const k of [-0.077, 0.077]) {
      line(brass, 0.016, port(k, -0.22, 1.195), port(k, 0, 1.23), port(k, 0.22, 1.195));
      line(brass, 0.016, port(-0.22, k, 1.195), port(0, k, 1.23), port(0.22, k, 1.195));
    }
  }
  line(bronze, 0.052, v(-0.26, 3.39, 0), v(-0.23, 3.58, 0), v(0.23, 3.58, 0), v(0.26, 3.39, 0));
  for (const [z, r, t, c] of [
    [0.57, 0.9, 0.112, bronze],
    [0.67, 0.897, 0.099, brass],
    [0.737, 0.797, 0.052, seal],
    [0.76, 0.953, 0.031, gold],
    [0.78, 0.828, 0.024, gold],
  ] as const)
    ring(c, v(0, 2.37, z), r, t);
  for (let i = 0; i < 16; i++)
    ball(gold, 0.89 * Math.cos((i * tau) / 16), 2.37 + 0.89 * Math.sin((i * tau) / 16), 0.77, 0.042);
  // The nose sits behind the gasket, even at oblique angles.
  ball(white, 0, 2.34, 0.21, 0.75, 0.69, 0.36);
  for (const s of [-1, 1]) {
    ball(fur, s * 0.32, 2.39, 0.504, 0.192, 0.254, 0.083, s * 0.55);
    ball(black, s * 0.29, 2.405, 0.574, 0.094, 0.106, 0.05);
    ball('#ffffff', s * 0.29 - 0.028, 2.448, 0.62, 0.031);
    ball('#f6a28b', s * 0.42, 2.164, 0.492, 0.083, 0.04, 0.028);
    line(black, 0.014, v(0, 2.18, 0.586), v(s * 0.065, 2.135, 0.579), v(s * 0.128, 2.16, 0.565));
  }
  ball(black, 0, 2.218, 0.578, 0.094, 0.061, 0.046);
  // Curved visor with two reflected bands following its surface.
  const lensDepth = (r: number) => 0.735 + 0.29 * Math.sqrt(1 - (r / 0.77) ** 2);
  for (const [start, end, r, width] of [
    [1.89, 2.59, 0.64, 0.019],
    [2.69, 2.82, 0.64, 0.013],
    [5.44, 5.97, 0.68, 0.009],
  ]) {
    line(
      '#dcffff',
      width,
      ...Array.from({ length: 14 }, (_, i) => {
        const angle = start + ((end - start) * i) / 13;
        return v(r * Math.cos(angle), 2.37 + r * Math.sin(angle), lensDepth(r));
      }),
    );
  }
  // Bamboo handle, knuckles and woven scoop
  const axis = v(0.86, 0.51, 0).normalize();
  const shaft = (t: number) => v(0, 0.94, 0.88).addScaledVector(axis, t);
  line('#a3572d', 0.055, shaft(-0.96), shaft(1.35));
  for (const t of [-0.94, -0.87, 1.18, 1.25, 1.32]) ball(gold, ...shaft(t).toArray(), 0.066);
  for (const s of [-1, 1]) {
    const grip = shaft(s * 0.48);
    const across = v(-axis.y, axis.x, 0);
    // Interpolate one sleeve of oval cross sections from the shoulder through the curled paw.
    const path = new T.CatmullRomCurve3(
      [
        v(s * 0.48, 1.21, -0.115),
        v(s * 0.64, 1.16, 0.105),
        v(s * 0.696, s < 0 ? 0.99 : 1.105, 0.345),
        v(s * 0.66, s < 0 ? 0.805 : 1.08, 0.56),
        v(s * 0.535, grip.y - s * 0.078, 0.766),
        v(s * 0.447, grip.y - s * 0.044, 0.939),
        v(s * 0.415, grip.y - s * 0.014, 1.046),
        v(grip.x, grip.y, 1.083),
      ],
      false,
      'catmullrom',
    );
    // Width, thickness and inward tilt. The last section faces along +Z.
    const profile = new T.CatmullRomCurve3(
      [
        v(0, 0, -0.58),
        v(0.254, 0.245, -0.37),
        v(0.252, 0.248, -0.12),
        v(0.23, 0.225, 0.25),
        v(0.217, 0.201, 0.44),
        v(0.202, 0.176, 0.285),
        v(0.131, 0.105, 0.073),
        v(0, 0, 0),
      ],
      false,
      'catmullrom',
    );
    const arm = new ParametricGeometry(
      (u, t, point) => {
        const { x: width, y: depth, z: tilt } = profile.getPoint(t);
        const offset = axis
          .clone()
          .multiplyScalar(width * Math.cos(tau * u))
          .addScaledVector(across, depth * Math.sin(tau * u));
        offset.applyAxisAngle(v(0, 1, 0), -s * tilt);
        path.getPoint(t, point).add(offset);
        // Indent the paw itself so the fingers stay together around the bamboo.
        const along = (point.x - grip.x) * axis.x + (point.y - grip.y) * axis.y;
        const crease = (Math.abs(along) - 0.064) / 0.023;
        point.z -= 0.015 * Math.exp(-crease * crease) * T.MathUtils.smoothstep(point.z, 0.965, 1.066);
      },
      48,
      42,
    );
    const uv = arm.getAttribute('uv');
    const normals = arm.getAttribute('normal');
    for (let i = 0; i < uv.count; i++) {
      const t = uv.getY(i);
      if (t === 0) normals.setXYZ(i, -s * 0.55, 0, -0.835);
      if (t === 1) normals.setXYZ(i, 0, 0, 1);
      uv.setXY(i, 2 * uv.getX(i), 2 * t);
    }
    add(fur, arm);
  }
  const center = shaft(1.84);
  ring(jade, center, 0.51, 0.038);
  ring(gold, center, 0.475, 0.014);
  function knot(a: number, t: number) {
    const r = 0.5 * (1 - t * t);
    return center.clone().add(v(r * Math.cos(a) + 0.12 * t, r * Math.sin(a) - 0.35 * t, -0.86 * t));
  }
  for (let i = 0; i < 16; i++) {
    const angle = (i * tau) / 16;
    ball(gold, ...knot(angle, 0).toArray(), 0.024);
    for (const s of [-1, 1])
      line('#b5eddb', 0.008, ...Array.from({ length: 10 }, (_, j) => knot(angle + s * j * 0.12, j / 9)));
  }
  for (const [color, shapes] of parts) {
    const metal = [brass, gold, bronze].includes(color);
    const material =
      color === fur || color === white
        ? new T.MeshPhysicalMaterial({
            color,
            map: plush,
            roughness: 1,
            sheen: 1,
            sheenRoughness: 0.85,
            sheenColor: color === fur ? '#66677e' : '#fff6df',
          })
        : new T.MeshStandardMaterial({ color, metalness: metal ? 0.42 : 0, roughness: metal ? 0.32 : 0.8 });
    if (color === seal) material.side = T.DoubleSide;
    const mesh = new T.Mesh(mergeGeometries(shapes), material);
    mesh.castShadow = true;
    bear.add(mesh);
  }
  const glass = new T.SphereGeometry(1, 64, 24, 0, tau, 0, Math.PI / 2)
    .rotateX(Math.PI / 2)
    .scale(0.77, 0.77, 0.29)
    .translate(0, 2.37, 0.735);
  bear.add(
    new T.Mesh(
      glass,
      new T.MeshStandardMaterial({
        color: '#86e7ff',
        transparent: true,
        opacity: 0.19,
        depthWrite: false,
        roughness: 0.14,
      }),
    ),
  );
  return bear;
}
