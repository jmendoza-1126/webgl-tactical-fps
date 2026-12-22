import * as THREE from 'three';

const FACE_SIZE = 512;

// Matches LightBaker sun direction [-0.55, 0.78, -0.38] normalized
const SUN_LEN = Math.hypot(-0.55, 0.78, -0.38);
const SUN_X = -0.55 / SUN_LEN;
const SUN_Y = 0.78 / SUN_LEN;
const SUN_Z = -0.38 / SUN_LEN;

function hash3(ix: number, iy: number, iz: number): number {
  let h = (ix * 374761393 + iy * 668265263 + iz * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const sz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * sx;
  const nx10 = n010 + (n110 - n010) * sx;
  const nx01 = n001 + (n101 - n001) * sx;
  const nx11 = n011 + (n111 - n011) * sx;

  const nxy0 = nx00 + (nx10 - nx00) * sy;
  const nxy1 = nx01 + (nx11 - nx01) * sy;

  return nxy0 + (nxy1 - nxy0) * sz;
}

function fbm3(x: number, y: number, z: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = x;
  let py = y;
  let pz = z;
  for (let i = 0; i < octaves; i++) {
    sum += noise3(px, py, pz) * amp;
    norm += amp;
    amp *= 0.5;
    px *= 2.03;
    py *= 2.03;
    pz *= 2.03;
  }
  return sum / norm;
}

function ridgedAzimuth(dx: number, dz: number, freq: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = freq;
  for (let i = 0; i < octaves; i++) {
    const n = noise3(dx * f + 13.7, 4.2 + i * 7.1, dz * f - 9.3);
    const ridge = 1 - Math.abs(n * 2 - 1);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.1;
  }
  return sum / norm;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function sampleSkyColor(dx: number, dy: number, dz: number): [number, number, number] {
  // Base azure sky gradient
  const elev = Math.max(0, dy);
  const horizonBlend = Math.pow(1 - elev, 2.6);

  // Deep azure zenith -> cerulean -> dusty warm horizon
  let r = mix(34, 96, Math.pow(1 - elev, 1.35));
  let g = mix(102, 168, Math.pow(1 - elev, 1.35));
  let b = mix(196, 232, Math.pow(1 - elev, 1.35));

  r = mix(r, 224, horizonBlend * 0.85);
  g = mix(g, 206, horizonBlend * 0.85);
  b = mix(b, 178, horizonBlend * 0.85);

  // Sun disc and warm atmospheric scattering
  const sunDot = Math.max(0, dx * SUN_X + dy * SUN_Y + dz * SUN_Z);
  const sunHalo = Math.pow(sunDot, 12) * 0.42 + Math.pow(sunDot, 96) * 0.65;
  const sunDisc = smoothstep(0.9985, 0.9996, sunDot);
  r = Math.min(255, r + sunHalo * 120 + sunDisc * 90);
  g = Math.min(255, g + sunHalo * 96 + sunDisc * 85);
  b = Math.min(255, b + sunHalo * 52 + sunDisc * 60);

  // High-altitude wispy cirrus clouds (projected onto upper dome)
  if (dy > 0.02) {
    const projScale = 1.8 / (dy + 0.22);
    const cx = dx * projScale;
    const cz = dz * projScale;
    const warp = fbm3(cx * 0.45, 2.1, cz * 0.45, 3);
    const wisp = fbm3(cx * 1.15 + warp * 1.6, 5.4, cz * 0.55 - warp * 1.1, 4);
    const cloudAlpha = smoothstep(0.54, 0.78, wisp) * smoothstep(0.02, 0.22, dy) * 0.68;
    const cloudR = mix(246, 255, sunDot * 0.5);
    const cloudG = mix(240, 246, sunDot * 0.5);
    const cloudB = mix(232, 230, sunDot * 0.5);
    r = mix(r, cloudR, cloudAlpha);
    g = mix(g, cloudG, cloudAlpha);
    b = mix(b, cloudB, cloudAlpha);
  }

  // Ground hemisphere fog below horizon (matches EngineRenderer FogExp2 0xc7b99e)
  if (dy < 0.02) {
    const groundT = smoothstep(0.02, -0.14, dy);
    r = mix(r, 199, groundT);
    g = mix(g, 185, groundT);
    b = mix(b, 158, groundT);
  }

  // Distant sunlit rugged desert mountain range with snow-tipped peaks
  const horizLen = Math.hypot(dx, dz) || 1;
  const hdx = dx / horizLen;
  const hdz = dz / horizLen;

  const farRidge = ridgedAzimuth(hdx, hdz, 2.4, 4);
  const nearRidge = ridgedAzimuth(hdx + 0.7, hdz - 0.4, 4.1, 4);
  const farHeight = 0.11 + farRidge * 0.31;
  const nearHeight = 0.04 + nearRidge * 0.21;

  // Far ridge (with snow caps on highest peaks)
  if (dy < farHeight && dy > -0.18) {
    const slope = ridgedAzimuth(hdx + 0.04, hdz - 0.03, 2.4, 3) - farRidge;
    const sunFacing = Math.max(0, Math.min(1, 0.5 + (hdx * SUN_X + hdz * SUN_Z) * 0.38 + slope * 3.8));
    const snowMask = smoothstep(0.24, 0.32, dy) * smoothstep(0.32, 0.68, sunFacing + 0.25);

    let mr = mix(92, 182, sunFacing);
    let mg = mix(76, 146, sunFacing);
    let mb = mix(72, 114, sunFacing);

    mr = mix(mr, 242, snowMask);
    mg = mix(mg, 240, snowMask);
    mb = mix(mb, 238, snowMask);

    // Atmospheric distance haze
    const haze = 0.22;
    mr = mix(mr, 214, haze);
    mg = mix(mg, 200, haze);
    mb = mix(mb, 178, haze);

    const edge = smoothstep(farHeight, farHeight - 0.004, dy);
    r = mix(r, mr, edge);
    g = mix(g, mg, edge);
    b = mix(b, mb, edge);
  }

  // Closer warm ochre foothills
  if (dy < nearHeight && dy > -0.22) {
    const slope = ridgedAzimuth(hdx + 0.74, hdz - 0.43, 4.1, 3) - nearRidge;
    const sunFacing = Math.max(0, Math.min(1, 0.48 + (hdx * SUN_X + hdz * SUN_Z) * 0.42 + slope * 4.2));
    const tex = fbm3(hdx * 12, dy * 28, hdz * 12, 3) - 0.5;

    let mr = mix(92, 178, sunFacing) + tex * 26;
    let mg = mix(70, 134, sunFacing) + tex * 20;
    let mb = mix(56, 94, sunFacing) + tex * 14;

    const lowerFade = smoothstep(-0.02, -0.15, dy);
    mr = mix(mr, 199, lowerFade);
    mg = mix(mg, 185, lowerFade);
    mb = mix(mb, 158, lowerFade);

    const edge = smoothstep(nearHeight, nearHeight - 0.003, dy);
    r = mix(r, mr, edge);
    g = mix(g, mg, edge);
    b = mix(b, mb, edge);
  }

  return [clampByte(r), clampByte(g), clampByte(b)];
}

function renderFace(faceIndex: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = FACE_SIZE;
  canvas.height = FACE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D context for skybox');
  }

  const img = ctx.createImageData(FACE_SIZE, FACE_SIZE);
  const data = img.data;

  for (let y = 0; y < FACE_SIZE; y++) {
    const v = (2 * (y + 0.5)) / FACE_SIZE - 1;
    for (let x = 0; x < FACE_SIZE; x++) {
      const u = (2 * (x + 0.5)) / FACE_SIZE - 1;

      let rx = 0;
      let ry = 0;
      let rz = 0;
      switch (faceIndex) {
        case 0: // +X
          rx = 1;
          ry = -v;
          rz = -u;
          break;
        case 1: // -X
          rx = -1;
          ry = -v;
          rz = u;
          break;
        case 2: // +Y
          rx = u;
          ry = 1;
          rz = v;
          break;
        case 3: // -Y
          rx = u;
          ry = -1;
          rz = -v;
          break;
        case 4: // +Z
          rx = u;
          ry = -v;
          rz = 1;
          break;
        default: // -Z
          rx = -u;
          ry = -v;
          rz = -1;
          break;
      }

      const len = Math.hypot(rx, ry, rz) || 1;
      const [r, g, b] = sampleSkyColor(rx / len, ry / len, rz / len);
      const idx = (y * FACE_SIZE + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function createDesertSkybox(): THREE.CubeTexture {
  const faces = [
    renderFace(0),
    renderFace(1),
    renderFace(2),
    renderFace(3),
    renderFace(4),
    renderFace(5),
  ];

  const cubeTex = new THREE.CubeTexture(faces);
  cubeTex.colorSpace = THREE.SRGBColorSpace;
  cubeTex.minFilter = THREE.LinearFilter;
  cubeTex.magFilter = THREE.LinearFilter;
  cubeTex.needsUpdate = true;
  return cubeTex;
}
