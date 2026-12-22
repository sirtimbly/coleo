import * as T from 'three';

// A seamless swatch of brushed fabric. Short overlapping strokes vary the
// surface tone without changing the outline or adding any geometry.
export function makePlushMap(): T.DataTexture {
  const size = 256;
  const grain = new Float32Array(size * size);
  let seed = 71;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const wrap = (n: number) => (n + size) % size;

  for (let i = 0; i < size * size; i++) {
    const x = random() * size;
    const y = random() * size;
    const length = 3 + random() * 6;
    const slope = 0.28 * Math.sin((Math.PI * 8 * y) / size) + 0.6 * (random() - 0.5);
    const contrast = (random() - 0.5) * 24;
    for (let step = 0; step < length; step++) {
      const u = x + slope * step;
      const left = Math.floor(u);
      const row = wrap(Math.floor(y) + step) * size;
      const value = contrast * Math.sin((Math.PI * step) / length);
      grain[row + wrap(left)] += value * (1 - (u - left));
      grain[row + wrap(left + 1)] += value * (u - left);
    }
  }

  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < grain.length; i++) {
    const tone = Math.round(T.MathUtils.clamp(231 + grain[i], 178, 255));
    pixels.set([tone, tone, tone, 255], i * 4);
  }
  const texture = new T.DataTexture(pixels, size, size);
  texture.name = 'Brushed plush';
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
