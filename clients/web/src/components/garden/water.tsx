import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as T from 'three';
import { fish, reefModel } from './models';

export const BED = -9.8;
const SEA = '#086083';

function seeded() {
  let seed = 73927;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

// Periodic F2-F1 field. Warp the lookup instead of searching nine cells per fragment per frame.
function causticMap() {
  const random = seeded();
  const points = Array.from({ length: 64 }, () => [random() * 0.8 + 0.1, random() * 0.8 + 0.1]);
  const data = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < 65536; i++) {
    const x = (i % 256) / 32,
      y = Math.floor(i / 256) / 32;
    let first = 9,
      second = 9;
    for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
      for (let k = Math.floor(x) - 1; k <= Math.floor(x) + 1; k++) {
        const [u, v] = points[(j & 7) * 8 + (k & 7)];
        const d = (k + u - x) ** 2 + (j + v - y) ** 2;
        if (d < first) {
          second = first;
          first = d;
        } else second = Math.min(second, d);
      }
    }
    data[i * 4] = 255 * Math.exp(-12 * (Math.sqrt(second) - Math.sqrt(first)));
    data[i * 4 + 1] = 255 * random();
    data[i * 4 + 2] = 255 * Math.sqrt(first);
    data[i * 4 + 3] = 255;
  }
  const map = new T.DataTexture(data, 256, 256);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

const vertex = `
varying vec3 world;
varying vec2 coord;
void main(){
  coord=uv;
  world=(modelMatrix*vec4(position,1.)).xyz;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;
const sand = `
uniform sampler2D field;
uniform vec2 tide;
uniform vec3 sea;
varying vec3 world;
void main(){
  vec2 p=world.xz;
  float t=tide.x;
  float lightLevel=tide.y;
  vec2 swell=p*.022+vec2(.014,.009)*t;
  swell+=.013*sin(p.yx*.43+t*.84)+.006*cos(p*.71-t*.62);
  vec2 crossFlow=mat2(.8,.6,-.6,.8)*p*.031+vec2(-.019,.013)*t;
  crossFlow+=.011*cos(p.yx*.54-t*1.07)+.005*sin(p*.93+t*.74);
  float a=texture2D(field,swell).r;
  float b=texture2D(field,crossFlow).r;
  float ripple=sin(p.y*3.+sin(p.x*.6+p.y*.4)*1.6+sin(p.x*.18)*3.);
  float grain=texture2D(field,p*.19).g;
  float pool=exp(-dot(p,p)*.00082);
  vec3 base=mix(vec3(.018,.22,.29),vec3(.63,.69,.46),pool);
  base*=.83+.09*ripple+.18*grain+.1*sin(p.x*.38+p.y*.32);
  base+=vec3(.59,.94,1.)*(.28*a+.22*b+.85*a*b);
  base*=1.-.45*exp(-dot(p-vec2(2.,1.),p-vec2(2.,1.))*.037);
  gl_FragColor=vec4(mix(base*lightLevel,sea,smoothstep(27.,112.,distance(cameraPosition,world))),1.);
  #include <colorspace_fragment>
}`;
const sky = `
uniform vec3 sea;
varying vec3 world;
void main(){
  vec3 d=normalize(world-cameraPosition);
  vec3 c=mix(sea,vec3(.018,.56,.68),smoothstep(-.11,.48,d.y));
  c+=vec3(.32,.64,.54)*pow(max(0.,dot(d,normalize(vec3(-.46,.51,-1.)))),9.);
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;
const shaftVertex = `
uniform vec2 tide;
varying vec2 coord;
varying vec3 world;
void main(){
  coord=uv;
  vec3 p=position;
  float phase=dot(modelMatrix[3].xz,vec2(.13,.27));
  float t=tide.x*.35;
  // Drift the entire shaft and change its angle as waves refract the sunlight.
  p.x+=2.9*sin(.51*t+phase)+.8*cos(.93*t-phase);
  p.x+=position.y*.032*sin(.38*t+phase);
  world=(modelMatrix*vec4(p,1.)).xyz;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;
const shaft = `
uniform vec2 tide;
varying vec2 coord;
varying vec3 world;
void main(){
  float time=tide.x*.35;
  float lightLevel=tide.y;
  float x=coord.x+.025*sin(time*.73+world.x*.2);
  // Feather in unwarped coordinates so moving streaks never expose the mesh edges.
  float fade=pow(max(0.,sin(3.14159*coord.x)),3.);
  fade*=smoothstep(0.,.2,coord.y)*(1.-smoothstep(.72,1.,coord.y));
  float depth=distance(world,cameraPosition);
  fade*=smoothstep(4.,32.,depth)*(1.-smoothstep(130.,220.,depth));
  float streaks=.6+.22*sin(37.*x+time*.87)+.16*sin(89.*x-time*1.16);
  gl_FragColor=vec4(.44,.96,1.,fade*streaks*.18*lightLevel);
}`;

function scatter() {
  const rand = seeded();
  const dummy = new T.Object3D();
  const groups = new Map<string, { matrix: T.Matrix4; color: T.Color }[]>();
  function put(kind: string, x: number, z: number, s: number, color = '#ffffff', height = 1) {
    dummy.position.set(x, BED, z);
    dummy.rotation.y = rand() * Math.PI * 2;
    dummy.scale.set(s, s * height, s);
    dummy.updateMatrix();
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind)!.push({ matrix: dummy.matrix.clone(), color: new T.Color(color) });
  }
  for (let i = 0; i < 104; i++) {
    const a = i * 2.4,
      r = 17 + rand() * 68;
    const x = Math.sin(a) * r,
      z = Math.cos(a) * r;
    const s = 0.56 + rand() * 1.1;
    put('rock', x, z, s * 2.6, '#396780', 0.5 + rand());
    for (let j = 0; j < 6; j++) {
      const b = j * 1.047;
      put('rock', x + Math.cos(b) * s * 2, z + Math.sin(b) * s * 2, s * (0.7 + rand()), j % 2 ? '#568390' : '#385c76');
      put(
        ['kelp', 'coral', 'kelp', 'sponge', 'kelp', 'coral'][j],
        x + Math.cos(b) * s * 3,
        z + Math.sin(b) * s * 3,
        s * (0.5 + rand() * 0.76),
      );
    }
  }
  for (let i = 0; i < 530; i++) {
    const a = rand() * 6.283,
      r = 4 + rand() * 52;
    const x = Math.cos(a) * r,
      z = Math.sin(a) * r;
    if (i % 4 === 0) put(i % 8 ? 'star' : 'shell', x, z, 0.58 + rand() * 0.68);
    put('rock', x + 1, z, 0.13 + rand() * 0.39, i % 2 ? '#f8d7b1' : '#80a8a0', 0.48);
  }
  for (let i = 0; i < 57; i++)
    put('rock', 92 * Math.cos(i * 0.11), 92 * Math.sin(i * 0.11), 7 + rand() * 9, '#184565', 0.55 + rand() * 1.27);
  const reef = Array.from(groups, ([kind, items]) => {
    const mesh = new T.InstancedMesh(
      reefModel(kind),
      new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
      items.length,
    );
    items.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color);
    });
    return mesh;
  });
  // Soft contact under the reef without shadow maps or another lighting pass.
  const shadows = new T.InstancedMesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 p;
      void main(){p=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 p;
      void main(){gl_FragColor=vec4(.01,.11,.17,.33*(1.-smoothstep(.04,1.,dot(p,p))));}`,
    }),
    Array.from(groups.values()).reduce((sum, items) => sum + items.length, 0),
  );
  let index = 0;
  for (const items of groups.values())
    for (const { matrix } of items) {
      matrix.decompose(dummy.position, dummy.quaternion, dummy.scale);
      if (dummy.scale.x > 6) continue;
      dummy.position.y += 0.022;
      dummy.position.x += dummy.scale.x * 0.18;
      dummy.scale.setScalar(dummy.scale.x * 1.6);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      shadows.setMatrixAt(index++, dummy.matrix);
    }
  shadows.count = index;
  return [...reef, shadows];
}

function Reef() {
  const meshes = useMemo(() => scatter(), []);
  useEffect(
    () => () =>
      meshes.forEach((m) => {
        m.dispose();
        m.geometry.dispose();
        m.material.dispose();
      }),
    [meshes],
  );
  return meshes.map((mesh) => <primitive key={mesh.uuid} object={mesh} />);
}

function Shoals({ motion }: { motion: number }) {
  const ref = useRef<T.InstancedMesh>(null);
  const model = useMemo(() => fish(), []);
  useEffect(() => () => model.dispose(), [model]);
  const obj = useMemo(() => new T.Object3D(), []);
  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    for (let i = 0; i < 42; i++) {
      const school = Math.floor(i / 14),
        n = i % 14;
      const t = clock.elapsedTime * motion + school * 7 - n * 0.063;
      const a = school * 2.18 + t * 0.16 + 0.11 * Math.sin(t * 1.3);
      const r = 19 + school * 8 + Math.sin(i * 47) * 3;
      obj.position.set(
        r * Math.sin(a),
        -4 + school * 4 + Math.sin(i * 22.1) * 1.8 + Math.sin(t * 1.35) * 0.72,
        -r * Math.cos(a),
      );
      obj.rotation.set(0, -a + 0.24 * Math.sin(t * 10 + i), 0.18 * Math.cos(t * 1.35));
      obj.scale.setScalar(0.51 + 0.22 * Math.sin(i * 34));
      obj.updateMatrix();
      mesh.setMatrixAt(i, obj.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[model, undefined, 42]} frustumCulled={false}>
      <meshLambertMaterial vertexColors />
    </instancedMesh>
  );
}

export function Water({ motion, brightness }: { motion: number; brightness: number }) {
  const uniforms = useMemo(
    () => ({
      field: { value: causticMap() },
      // Fiber copies uniform wrappers; mutate the shared vector used by the floor and rays.
      tide: { value: new T.Vector2(0, 1) },
      sea: { value: new T.Color(SEA) },
    }),
    [],
  );
  useEffect(() => () => uniforms.field.value.dispose(), [uniforms]);
  const dome = useRef<T.Mesh>(null);
  useFrame(({ camera }, delta) => {
    uniforms.tide.value.x += Math.min(delta, 0.1) * motion;
    uniforms.tide.value.y = brightness * 0.8;
    dome.current?.position.copy(camera.position);
  });
  return (
    <>
      <fog attach="fog" args={[SEA, 32, 134]} />
      <hemisphereLight args={['#e3fdff', '#c2abc7', 1.48 * brightness]} />
      <directionalLight position={[-20, 38, 15]} intensity={1.78 * brightness} color="#fff3d5" />
      <directionalLight position={[3, 8, -18]} intensity={1.65 * brightness} color="#71eeff" />
      <mesh ref={dome} renderOrder={-1}>
        <sphereGeometry args={[235, 32, 16]} />
        <shaderMaterial
          side={T.BackSide}
          depthWrite={false}
          uniforms={uniforms}
          vertexShader={vertex}
          fragmentShader={sky}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, BED, 0]}>
        <planeGeometry args={[520, 520]} />
        <shaderMaterial uniforms={uniforms} vertexShader={vertex} fragmentShader={sand} />
      </mesh>
      {Array.from({ length: 13 }, (_, i) => (
        <mesh
          key={i}
          position={[Math.cos(i * 2.4) * 36, 64, Math.sin(i * 2.4) * 36]}
          frustumCulled={false}
          rotation={[0, -i * 2.4 + Math.PI / 2, 0.34]}
        >
          <planeGeometry args={[7 + (i % 4) * 5, 164]} />
          <shaderMaterial
            uniforms={uniforms}
            vertexShader={shaftVertex}
            fragmentShader={shaft}
            transparent
            depthWrite={false}
            side={T.DoubleSide}
            forceSinglePass
            blending={T.AdditiveBlending}
          />
        </mesh>
      ))}
      <Reef />
      <Shoals motion={motion} />
    </>
  );
}
