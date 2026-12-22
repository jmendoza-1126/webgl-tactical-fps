import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Team } from '../types/game';
import { WeaponId } from '../types/weapons';

export interface ViewmodelUpdateParams {
  time: number;
  moveSpeed: number;
  grounded: boolean;
  crouching: boolean;
  recoilKick: number;
  fireAnimProgress: number; // 0 = just fired, 1 = cycle complete / idle
  isFiring: boolean;
  reloadProgress: number; // 0..1 while reloading, 0 when idle
  isReloading: boolean;
  deployProgress: number; // 0..1 while deploying, 1 when ready
  isDeploying: boolean;
  suppressorProgress: number; // 0..1 while attaching/detaching
  isTogglingSuppressor: boolean;
  silenced: boolean;
  scopeStage: 0 | 1 | 2;
  lookDeltaX?: number;
  lookDeltaY?: number;
  meleeHeavy?: boolean;
}

interface LoftRing {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rotZ?: number;
}

interface WeaponRigParts {
  group: THREE.Group;
  muzzleLocal: THREE.Vector3;
  slideOrBolt?: THREE.Object3D;
  slideBasePos?: THREE.Vector3;
  slideBackAxis?: THREE.Vector3;
  boltHandle?: THREE.Object3D;
  magazine?: THREE.Object3D;
  magBasePos?: THREE.Vector3;
  magDropAxis?: THREE.Vector3;
  magForwardAxis?: THREE.Vector3;
  suppressor?: THREE.Object3D;
  suppressorBaseZ?: number;
  leftHandTarget: { x: number; y: number; z: number; rx: number; ry: number; rz: number };
  rightHandTarget: { x: number; y: number; z: number; rx: number; ry: number; rz: number };
  basePos: { x: number; y: number; z: number };
  baseRot: { x: number; y: number; z: number };
  supportsSuppressor?: boolean;
  isSniper?: boolean;
  isPistol?: boolean;
  isKnife?: boolean;
  isGrenade?: boolean;
  isC4?: boolean;
}

const GLB_MAGIC_BYTES = 0x46546c67; // 'glTF' little-endian
const GLB_WEAPON_IDS: readonly WeaponId[] = ['r47', 't16', 'sr338', 'h50', 'p45', 'blade'];

interface LoadedWeaponGlbData {
  scene: THREE.Group;
  anisotropy: number;
}

const loadedWeaponGlbs = new Map<WeaponId, LoadedWeaponGlbData>();
const activeViewmodelRigs = new Set<ViewmodelRig>();
let preloadPromise: Promise<void> | null = null;
let sharedGltfLoader: GLTFLoader | null = null;

function getModelsBaseUrl(): string {
  const envBase = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const normalized = envBase.endsWith('/') ? envBase : `${envBase}/`;
  return `${normalized}models/`;
}

function parseGlbBuffer(
  loader: GLTFLoader,
  buffer: ArrayBuffer,
  resourcePath: string
): Promise<THREE.Group | null> {
  return new Promise((resolve) => {
    try {
      loader.parse(
        buffer,
        resourcePath,
        (gltf) => resolve(gltf.scene),
        () => resolve(null)
      );
    } catch {
      resolve(null);
    }
  });
}

async function fetchAndVerifyGlb(
  id: WeaponId,
  baseUrl: string,
  loader: GLTFLoader
): Promise<THREE.Group | null> {
  const url = `${baseUrl}${id}.glb`;
  try {
    const headRes = await fetch(url, { method: 'HEAD' });
    if (!headRes.ok) return null;
    const contentType = headRes.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) return null;

    const getRes = await fetch(url);
    if (!getRes.ok) return null;
    const buffer = await getRes.arrayBuffer();
    if (buffer.byteLength < 12) return null;

    const magic = new DataView(buffer).getUint32(0, true);
    if (magic !== GLB_MAGIC_BYTES) return null;

    return await parseGlbBuffer(loader, buffer, baseUrl);
  } catch {
    return null;
  }
}

/**
 * Safely probes `${import.meta.env.BASE_URL}models/` for weapon .glb files,
 * verifies GLB magic bytes (0x46546C67) before parsing, and silently falls back
 * to procedural tactical viewmodels if missing.
 */
export function preloadWeaponModels(maxAnisotropy = 4): Promise<void> {
  if (preloadPromise) return preloadPromise;

  const baseUrl = getModelsBaseUrl();
  if (!sharedGltfLoader) {
    sharedGltfLoader = new GLTFLoader();
  }
  const loader = sharedGltfLoader;

  preloadPromise = (async () => {
    let manifestIds: WeaponId[] = [];
    try {
      const manifestRes = await fetch(`${baseUrl}manifest.json`);
      if (manifestRes.ok) {
        const contentType = manifestRes.headers.get('content-type') ?? '';
        if (!contentType.includes('text/html')) {
          const data = (await manifestRes.json()) as { weapons?: string[] };
          if (Array.isArray(data.weapons)) {
            manifestIds = data.weapons.filter((id): id is WeaponId =>
              GLB_WEAPON_IDS.includes(id as WeaponId)
            );
          }
        }
      }
    } catch {
      return;
    }

    if (manifestIds.length === 0) return;

    await Promise.all(
      manifestIds.map(async (id) => {
        if (loadedWeaponGlbs.has(id)) return;
        const scene = await fetchAndVerifyGlb(id, baseUrl, loader);
        if (!scene) return;

        loadedWeaponGlbs.set(id, { scene, anisotropy: maxAnisotropy });
        activeViewmodelRigs.forEach((rig) => {
          rig.applyLoadedGlb(id, scene, maxAnisotropy);
        });
      })
    );
  })();

  return preloadPromise;
}

interface ViewmodelTextureSet {
  gunmetal: THREE.CanvasTexture;
  darkSteel: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  polymer: THREE.CanvasTexture;
  sniperOlive: THREE.CanvasTexture;
  olive: THREE.CanvasTexture;
  chrome: THREE.CanvasTexture;
  brass: THREE.CanvasTexture;
  glove: THREE.CanvasTexture;
  skin: THREE.CanvasTexture;
  sleeve: THREE.CanvasTexture;
  lens: THREE.CanvasTexture;
}

let cachedTextures: ViewmodelTextureSet | null = null;

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function finalizeCanvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function createBrushedGunmetalTexture(
  size: number,
  seed: number,
  baseR: number,
  baseG: number,
  baseB: number,
  withDetails: boolean
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size);
  const rand = createRng(seed);

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, `rgb(${baseR + 12}, ${baseG + 13}, ${baseB + 15})`);
  grad.addColorStop(0.5, `rgb(${baseR}, ${baseG}, ${baseB})`);
  grad.addColorStop(1, `rgb(${Math.max(0, baseR - 10)}, ${Math.max(0, baseG - 10)}, ${Math.max(0, baseB - 9)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine horizontal brushed grain & parkerized stipple
  for (let y = 0; y < size; y++) {
    const streak = (rand() - 0.5) * 14;
    const alpha = 0.08 + rand() * 0.08;
    const v = streak > 0 ? 230 : 12;
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 8}, ${alpha})`;
    ctx.fillRect(0, y, size, 1);
  }

  for (let i = 0; i < size * 4; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 12 + rand() * (size * 0.16);
    const bright = rand() > 0.52;
    ctx.fillStyle = bright ? 'rgba(185, 198, 214, 0.07)' : 'rgba(10, 12, 16, 0.11)';
    ctx.fillRect(x, y, len, 1);
  }

  if (withDetails) {
    // Subtle stamped receiver panel seam lines
    ctx.strokeStyle = 'rgba(12, 14, 18, 0.38)';
    ctx.lineWidth = 2;
    ctx.strokeRect(size * 0.06, size * 0.12, size * 0.88, size * 0.76);
    ctx.strokeStyle = 'rgba(175, 188, 205, 0.14)';
    ctx.lineWidth = 1;
    ctx.strokeRect(size * 0.06 + 2, size * 0.12 + 2, size * 0.88 - 4, size * 0.76 - 4);

    // Receiver rivets & trigger pin heads
    const rivets: [number, number, number][] = [
      [0.14, 0.24, 5],
      [0.14, 0.74, 5],
      [0.38, 0.66, 6],
      [0.52, 0.68, 6],
      [0.82, 0.26, 5],
      [0.82, 0.74, 5],
    ];
    for (let i = 0; i < rivets.length; i++) {
      const [rx, ry, rad] = rivets[i];
      const cx = rx * size;
      const cy = ry * size;
      ctx.fillStyle = 'rgba(14, 16, 20, 0.7)';
      ctx.beginPath();
      ctx.arc(cx, cy, rad + 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(120, 130, 145, 0.55)';
      ctx.beginPath();
      ctx.arc(cx - 0.8, cy - 0.8, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Selector / ejection stamped markings
    ctx.fillStyle = 'rgba(175, 182, 192, 0.22)';
    ctx.fillRect(size * 0.62, size * 0.3, size * 0.12, 2);
    ctx.fillRect(size * 0.64, size * 0.36, size * 0.08, 2);
  }

  return finalizeCanvasTexture(canvas);
}

function createLaminatedWoodTexture(size: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size);
  const rand = createRng(4701);

  // Rich reddish-amber R-47 Rifle base
  ctx.fillStyle = '#8b3e1b';
  ctx.fillRect(0, 0, size, size);

  // Laminated ply bands + organic wavy grain fibers
  const stripeCount = 46;
  for (let i = 0; i < stripeCount; i++) {
    const baseY = (i / stripeCount) * size;
    const thickness = (size / stripeCount) * (0.65 + rand() * 0.8);
    const tone = rand();
    if (tone < 0.28) {
      ctx.fillStyle = 'rgba(84, 30, 12, 0.42)';
    } else if (tone < 0.68) {
      ctx.fillStyle = 'rgba(156, 72, 30, 0.35)';
    } else {
      ctx.fillStyle = 'rgba(186, 98, 44, 0.24)';
    }
    ctx.beginPath();
    ctx.moveTo(0, baseY);
    const freq = 1 + Math.floor(rand() * 3);
    const amp = 4 + rand() * 9;
    const phase = rand() * Math.PI * 2;
    for (let x = 0; x <= size; x += 16) {
      const wave = Math.sin((x / size) * Math.PI * 2 * freq + phase) * amp;
      ctx.lineTo(x, baseY + wave);
    }
    ctx.lineTo(size, baseY + thickness);
    for (let x = size; x >= 0; x -= 16) {
      const wave = Math.sin((x / size) * Math.PI * 2 * freq + phase) * amp;
      ctx.lineTo(x, baseY + thickness + wave);
    }
    ctx.closePath();
    ctx.fill();
  }

  // Fine dark wood pores
  for (let i = 0; i < size * 5; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 8 + rand() * 24;
    ctx.fillStyle = rand() > 0.3 ? 'rgba(55, 18, 8, 0.24)' : 'rgba(220, 140, 78, 0.14)';
    ctx.fillRect(x, y, len, 1);
  }

  // Warm varnish sheen band
  const sheen = ctx.createLinearGradient(0, 0, size, size);
  sheen.addColorStop(0, 'rgba(255, 195, 130, 0.08)');
  sheen.addColorStop(0.5, 'rgba(255, 195, 130, 0.0)');
  sheen.addColorStop(1, 'rgba(40, 12, 4, 0.16)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, size, size);

  return finalizeCanvasTexture(canvas);
}

function createPolymerTexture(
  size: number,
  seed: number,
  r: number,
  g: number,
  b: number,
  withCoolingRibs: boolean
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size);
  const rand = createRng(seed);

  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(0, 0, size, size);

  // Tactile stipple grain
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() - 0.5) * 18;
    data[i] = Math.max(0, Math.min(255, data[i] + n));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);

  if (withCoolingRibs) {
    // Subtle handguard / grip rib lines
    const ribs = 16;
    const step = size / ribs;
    for (let i = 0; i < ribs; i++) {
      const y = i * step;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(0, y, size, 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fillRect(0, y + 2, size, 1.5);
    }
  }

  return finalizeCanvasTexture(canvas);
}

function createBrushedChromeTexture(size: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size);
  const rand = createRng(8812);

  // Metallic diagonal gradient base
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#c8d1da');
  grad.addColorStop(0.28, '#eef3f8');
  grad.addColorStop(0.55, '#aeb8c2');
  grad.addColorStop(0.82, '#e2e9f0');
  grad.addColorStop(1, '#bcc6d0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine longitudinal satin brush lines
  for (let y = 0; y < size; y++) {
    const delta = (rand() - 0.5) * 28;
    ctx.fillStyle = delta > 0 ? 'rgba(255, 255, 255, 0.14)' : 'rgba(65, 78, 92, 0.12)';
    ctx.fillRect(0, y, size, 1);
  }

  // Micro-scratches & bright specular edge streaks
  for (let i = 0; i < size * 3; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 18 + rand() * 80;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(255, 255, 255, 0.18)' : 'rgba(72, 84, 96, 0.12)';
    ctx.fillRect(x, y, w, 1);
  }

  return finalizeCanvasTexture(canvas);
}

function createGloveTexture(size: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size);
  const rand = createRng(3391);

  ctx.fillStyle = '#202329';
  ctx.fillRect(0, 0, size, size);

  // Knitted tactical diagonal cross-hatch weave
  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const checker = ((x / cell + y / cell) & 1) === 0;
      ctx.fillStyle = checker ? 'rgba(54, 59, 68, 0.55)' : 'rgba(18, 20, 24, 0.65)';
      ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      ctx.fillStyle = 'rgba(110, 118, 130, 0.14)';
      ctx.fillRect(x + 1, y + 1, cell - 2, 1.5);
    }
  }

  // Pebbled leather knuckle pad grain
  for (let i = 0; i < size * 6; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(70, 75, 84, 0.16)' : 'rgba(8, 9, 12, 0.24)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Stitched seam band
  ctx.strokeStyle = 'rgba(115, 120, 130, 0.35)';
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, size * 0.22);
  ctx.lineTo(size, size * 0.22);
  ctx.moveTo(0, size * 0.78);
  ctx.lineTo(size, size * 0.78);
  ctx.stroke();

  return finalizeCanvasTexture(canvas);
}

function createSkinTexture(size: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size);
  const rand = createRng(7129);

  // High-value neutral flesh detail map so team skinMat.color tints cleanly for T/CT
  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0, '#e3d6ce');
  grad.addColorStop(0.35, '#fbf2ec');
  grad.addColorStop(0.65, '#f4e6de');
  grad.addColorStop(1, '#decbc0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle forearm muscle contour & natural pore variation
  for (let i = 0; i < size * 10; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 245, 238, 0.12)' : 'rgba(155, 115, 95, 0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Faint longitudinal forearm hair / tendon streaks
  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 5 + rand() * 10;
    ctx.strokeStyle = 'rgba(110, 78, 58, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 3, y + len);
    ctx.stroke();
  }

  return finalizeCanvasTexture(canvas);
}

function createSleeveTexture(size: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size);
  const rand = createRng(5521);

  // High-value ripstop cloth weave so team sleeveMat.color tints cleanly for T/CT
  ctx.fillStyle = '#e4e4e4';
  ctx.fillRect(0, 0, size, size);

  const grid = 12;
  ctx.strokeStyle = 'rgba(180, 180, 180, 0.42)';
  ctx.lineWidth = 1;
  for (let p = 0; p < size; p += grid) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Subtle rolled cuff fabric crease shadows
  for (let y = 0; y < size; y += 32) {
    const fold = ctx.createLinearGradient(0, y, 0, y + 18);
    fold.addColorStop(0, 'rgba(0, 0, 0, 0.14)');
    fold.addColorStop(0.5, 'rgba(255, 255, 255, 0.08)');
    fold.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = fold;
    ctx.fillRect(0, y, size, 18);
  }

  for (let i = 0; i < size * 4; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.08)';
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }

  return finalizeCanvasTexture(canvas);
}

function createScopeLensTexture(size: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rad = ctx.createRadialGradient(cx * 0.72, cy * 0.68, size * 0.04, cx, cy, size * 0.52);
  rad.addColorStop(0, '#9ee2ff');
  rad.addColorStop(0.28, '#2d7db8');
  rad.addColorStop(0.7, '#143d61');
  rad.addColorStop(1, '#081a2c');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);
  return finalizeCanvasTexture(canvas);
}

function getViewmodelTextures(): ViewmodelTextureSet {
  if (cachedTextures) return cachedTextures;
  cachedTextures = {
    gunmetal: createBrushedGunmetalTexture(512, 1024, 62, 68, 76, true),
    darkSteel: createBrushedGunmetalTexture(256, 2048, 34, 38, 44, false),
    wood: createLaminatedWoodTexture(512),
    polymer: createPolymerTexture(256, 3072, 36, 39, 44, true),
    sniperOlive: createPolymerTexture(256, 4096, 78, 92, 56, false),
    olive: createPolymerTexture(256, 5120, 72, 82, 52, true),
    chrome: createBrushedChromeTexture(512),
    brass: createBrushedGunmetalTexture(128, 6144, 182, 150, 74, false),
    glove: createGloveTexture(256),
    skin: createSkinTexture(256),
    sleeve: createSleeveTexture(256),
    lens: createScopeLensTexture(128),
  };
  return cachedTextures;
}

function scaleGeometryUVs(geo: THREE.BufferGeometry, scaleU: number, scaleV: number): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv');
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * scaleU, uv.getY(i) * scaleV);
    }
    uv.needsUpdate = true;
  }
  return geo;
}

/**
 * Builds a smooth multi-ring lofted anatomical limb/glove mesh with welded seam
 * and smooth vertex normals (zero blocky cubes or plain cylinders).
 */
function createLoftedLimbGeometry(rings: LoftRing[], radialSegments = 14): THREE.BufferGeometry {
  const ringCount = rings.length;
  const stride = radialSegments + 1;
  const vertCount = ringCount * stride + 2; // +2 for end caps
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  for (let r = 0; r < ringCount; r++) {
    const ring = rings[r];
    const cosR = Math.cos(ring.rotZ ?? 0);
    const sinR = Math.sin(ring.rotZ ?? 0);
    const vCoord = r / Math.max(1, ringCount - 1);

    for (let s = 0; s <= radialSegments; s++) {
      const angle = (s % radialSegments) * ((Math.PI * 2) / radialSegments);
      const lx = Math.cos(angle) * ring.rx;
      const ly = Math.sin(angle) * ring.ry;

      const wx = ring.x + lx * cosR - ly * sinR;
      const wy = ring.y + lx * sinR + ly * cosR;
      const wz = ring.z;

      const idx = r * stride + s;
      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;
      uvs[idx * 2] = s / radialSegments;
      uvs[idx * 2 + 1] = vCoord;
    }
  }

  const startCapIdx = ringCount * stride;
  const endCapIdx = startCapIdx + 1;
  const first = rings[0];
  const last = rings[ringCount - 1];
  positions[startCapIdx * 3] = first.x;
  positions[startCapIdx * 3 + 1] = first.y;
  positions[startCapIdx * 3 + 2] = first.z;
  uvs[startCapIdx * 2] = 0.5;
  uvs[startCapIdx * 2 + 1] = 0;

  positions[endCapIdx * 3] = last.x;
  positions[endCapIdx * 3 + 1] = last.y;
  positions[endCapIdx * 3 + 2] = last.z;
  uvs[endCapIdx * 2] = 0.5;
  uvs[endCapIdx * 2 + 1] = 1;

  const indices: number[] = [];
  for (let r = 0; r < ringCount - 1; r++) {
    for (let s = 0; s < radialSegments; s++) {
      const a = r * stride + s;
      const b = r * stride + s + 1;
      const c = (r + 1) * stride + s;
      const d = (r + 1) * stride + s + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  for (let s = 0; s < radialSegments; s++) {
    indices.push(startCapIdx, s, s + 1);
  }
  const lastBase = (ringCount - 1) * stride;
  for (let s = 0; s < radialSegments; s++) {
    indices.push(endCapIdx, lastBase + s + 1, lastBase + s);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates an anatomical lofted forearm + tactical fingerless glove assembly.
 * Origin sits at the palm center so wrist/forearm extend backward toward +Z.
 */
function buildTacticalArm(
  side: 'right' | 'left',
  sleeveMat: THREE.Material,
  skinMat: THREE.Material,
  gloveMat: THREE.Material
): {
  group: THREE.Group;
  sleeveMesh: THREE.Mesh;
  forearmMesh: THREE.Mesh;
} {
  const group = new THREE.Group();
  const sign = side === 'right' ? 1 : -1;

  const forearmGeo = createLoftedLimbGeometry(
    [
      { x: 0, y: -0.004, z: 0.045, rx: 0.029, ry: 0.023, rotZ: sign * 0.08 },
      { x: sign * 0.004, y: -0.006, z: 0.11, rx: 0.034, ry: 0.028, rotZ: sign * 0.06 },
      { x: sign * 0.01, y: -0.012, z: 0.21, rx: 0.041, ry: 0.035, rotZ: sign * 0.03 },
      { x: sign * 0.018, y: -0.02, z: 0.31, rx: 0.046, ry: 0.041, rotZ: 0 },
      { x: sign * 0.026, y: -0.03, z: 0.42, rx: 0.049, ry: 0.044, rotZ: 0 },
    ],
    14
  );
  const forearmMesh = new THREE.Mesh(forearmGeo, skinMat);
  group.add(forearmMesh);

  const sleeveGeo = createLoftedLimbGeometry(
    [
      { x: sign * 0.01, y: -0.012, z: 0.205, rx: 0.045, ry: 0.039 },
      { x: sign * 0.012, y: -0.014, z: 0.23, rx: 0.048, ry: 0.042 },
      { x: sign * 0.018, y: -0.02, z: 0.31, rx: 0.051, ry: 0.046 },
      { x: sign * 0.028, y: -0.032, z: 0.43, rx: 0.054, ry: 0.049 },
    ],
    14
  );
  const sleeveMesh = new THREE.Mesh(sleeveGeo, sleeveMat);
  group.add(sleeveMesh);

  const palmGeo = createLoftedLimbGeometry(
    [
      { x: 0, y: -0.004, z: 0.058, rx: 0.032, ry: 0.025, rotZ: sign * 0.08 },
      { x: -sign * 0.002, y: -0.002, z: 0.024, rx: 0.035, ry: 0.024, rotZ: sign * 0.1 },
      { x: -sign * 0.004, y: 0.002, z: -0.016, rx: 0.038, ry: 0.022, rotZ: sign * 0.12 },
      { x: -sign * 0.005, y: 0.003, z: -0.048, rx: 0.034, ry: 0.018, rotZ: sign * 0.1 },
    ],
    14
  );
  const palmMesh = new THREE.Mesh(palmGeo, gloveMat);
  group.add(palmMesh);

  const knuckleGeo = createLoftedLimbGeometry(
    [
      { x: -sign * 0.025, y: 0.014, z: -0.034, rx: 0.008, ry: 0.009 },
      { x: 0, y: 0.019, z: -0.036, rx: 0.011, ry: 0.01 },
      { x: sign * 0.024, y: 0.013, z: -0.034, rx: 0.008, ry: 0.009 },
    ],
    10
  );
  const knucklePad = new THREE.Mesh(knuckleGeo, gloveMat);
  knucklePad.scale.set(1.15, 0.7, 0.9);
  knucklePad.position.set(-sign * 0.004, 0.004, 0);
  group.add(knucklePad);

  for (let f = 0; f < 4; f++) {
    const fOffset = (f - 1.5) * 0.0155;
    const fingerGroup = new THREE.Group();
    fingerGroup.position.set(sign * -0.006 + fOffset * sign * 0.22, 0.002 - Math.abs(f - 1.5) * 0.002, -0.045);

    const proxGeo = createLoftedLimbGeometry(
      [
        { x: 0, y: 0, z: 0, rx: 0.0082, ry: 0.0078 },
        { x: 0, y: -0.006, z: -0.018, rx: 0.0074, ry: 0.007 },
        { x: -sign * 0.006, y: -0.018, z: -0.026, rx: 0.0068, ry: 0.0064 },
      ],
      8
    );
    fingerGroup.add(new THREE.Mesh(proxGeo, gloveMat));

    const tipGeo = createLoftedLimbGeometry(
      [
        { x: -sign * 0.006, y: -0.018, z: -0.026, rx: 0.0064, ry: 0.006 },
        { x: -sign * 0.015, y: -0.025, z: -0.021, rx: 0.0056, ry: 0.0052 },
        { x: -sign * 0.021, y: -0.026, z: -0.012, rx: 0.0042, ry: 0.004 },
      ],
      8
    );
    fingerGroup.add(new THREE.Mesh(tipGeo, skinMat));

    fingerGroup.position.x = -sign * 0.012;
    fingerGroup.position.y = 0.002 - f * 0.013;
    fingerGroup.position.z = -0.042 + f * 0.004;
    fingerGroup.rotation.z = sign * 0.35;
    group.add(fingerGroup);
  }

  const thumbGeo = createLoftedLimbGeometry(
    [
      { x: -sign * 0.024, y: 0.006, z: 0.006, rx: 0.01, ry: 0.009 },
      { x: -sign * 0.034, y: 0.012, z: -0.018, rx: 0.0085, ry: 0.008 },
      { x: -sign * 0.032, y: 0.015, z: -0.038, rx: 0.0072, ry: 0.0068 },
    ],
    8
  );
  group.add(new THREE.Mesh(thumbGeo, gloveMat));

  const thumbTipGeo = createLoftedLimbGeometry(
    [
      { x: -sign * 0.032, y: 0.015, z: -0.038, rx: 0.0068, ry: 0.0064 },
      { x: -sign * 0.024, y: 0.016, z: -0.052, rx: 0.0055, ry: 0.005 },
    ],
    8
  );
  group.add(new THREE.Mesh(thumbTipGeo, skinMat));

  return { group, sleeveMesh, forearmMesh };
}

export class ViewmodelRig {
  public readonly root: THREE.Group;
  public readonly muzzleFlash: THREE.Mesh;

  private readonly rigPivot: THREE.Group;
  private readonly weaponContainer: THREE.Group;
  private readonly rightArm: {
    group: THREE.Group;
    sleeveMesh: THREE.Mesh;
    forearmMesh: THREE.Mesh;
  };
  private readonly leftArm: {
    group: THREE.Group;
    sleeveMesh: THREE.Mesh;
    forearmMesh: THREE.Mesh;
  };

  // Shared textured materials (created once)
  private readonly sleeveMat: THREE.MeshPhongMaterial;
  private readonly skinMat: THREE.MeshPhongMaterial;
  private readonly gloveMat: THREE.MeshPhongMaterial;
  private readonly gunmetalMat: THREE.MeshPhongMaterial;
  private readonly darkSteelMat: THREE.MeshPhongMaterial;
  private readonly chromeMat: THREE.MeshPhongMaterial;
  private readonly woodMat: THREE.MeshPhongMaterial;
  private readonly polymerMat: THREE.MeshPhongMaterial;
  private readonly sniperOliveMat: THREE.MeshPhongMaterial;
  private readonly oliveMat: THREE.MeshPhongMaterial;
  private readonly brassMat: THREE.MeshPhongMaterial;
  private readonly yellowMat: THREE.MeshPhongMaterial;
  private readonly blueMat: THREE.MeshPhongMaterial;
  private readonly redMat: THREE.MeshPhongMaterial;
  private readonly lensMat: THREE.MeshPhongMaterial;
  private readonly whiteSightMat: THREE.MeshBasicMaterial;
  private readonly flashMat: THREE.MeshBasicMaterial;

  private readonly weapons: Record<WeaponId, WeaponRigParts>;
  private activeId: WeaponId = 'r47';
  private activeTeam: Team = 'T';
  private silenced = false;

  // Animation state
  private swayX = 0;
  private swayY = 0;
  private bobPhase = 0;
  private bobAmplitude = 0;
  private crouchBlend = 0;
  private wasGrounded = true;
  private landDip = 0;
  private manualShotTimer = 0;
  private manualShotHeavy = false;
  private c4LedTimer = 0;
  private c4LedMesh!: THREE.Mesh;
  private c4LedMat!: THREE.MeshBasicMaterial;

  constructor() {
    this.root = new THREE.Group();
    this.rigPivot = new THREE.Group();
    this.weaponContainer = new THREE.Group();
    this.root.add(this.rigPivot);
    this.rigPivot.add(this.weaponContainer);

    const tex = getViewmodelTextures();

    // Textured tactical material palette with crisp MeshPhongMaterial specular highlights
    this.sleeveMat = new THREE.MeshPhongMaterial({
      color: 0x3b4436,
      map: tex.sleeve,
      specular: 0x161616,
      shininess: 8,
    });
    this.skinMat = new THREE.MeshPhongMaterial({
      color: 0xc99672,
      map: tex.skin,
      specular: 0x2b1d15,
      shininess: 14,
    });
    this.gloveMat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      map: tex.glove,
      specular: 0x242830,
      shininess: 16,
    });
    this.gunmetalMat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      map: tex.gunmetal,
      specular: 0x6f7b8b,
      shininess: 48,
    });
    this.darkSteelMat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      map: tex.darkSteel,
      specular: 0x56606d,
      shininess: 40,
    });
    this.chromeMat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      map: tex.chrome,
      specular: 0xe6eff8,
      shininess: 65,
    });
    this.woodMat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      map: tex.wood,
      specular: 0x5a361e,
      shininess: 36,
    });
    this.polymerMat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      map: tex.polymer,
      specular: 0x282c34,
      shininess: 22,
    });
    this.sniperOliveMat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      map: tex.sniperOlive,
      specular: 0x38422b,
      shininess: 26,
    });
    this.oliveMat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      map: tex.olive,
      specular: 0x303826,
      shininess: 22,
    });
    this.brassMat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      map: tex.brass,
      specular: 0xffe49e,
      shininess: 58,
    });
    this.yellowMat = new THREE.MeshPhongMaterial({ color: 0xd4b233, specular: 0x443a18, shininess: 24 });
    this.blueMat = new THREE.MeshPhongMaterial({ color: 0x2f5f9e, specular: 0x203550, shininess: 24 });
    this.redMat = new THREE.MeshPhongMaterial({ color: 0xa82a24, specular: 0x441816, shininess: 24 });
    this.lensMat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      map: tex.lens,
      specular: 0xa8e2ff,
      shininess: 65,
      emissive: 0x0a2036,
    });
    this.whiteSightMat = new THREE.MeshBasicMaterial({ color: 0xf4f4ea });

    // Muzzle flash star (crossed bright planes inside a single mesh geometry)
    const flashGeo = this.createMuzzleFlashGeometry();
    this.flashMat = new THREE.MeshBasicMaterial({
      color: 0xffcc55,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.muzzleFlash = new THREE.Mesh(flashGeo, this.flashMat);
    this.muzzleFlash.visible = false;
    this.weaponContainer.add(this.muzzleFlash);

    // Anatomical right & left arms
    this.rightArm = buildTacticalArm('right', this.sleeveMat, this.skinMat, this.gloveMat);
    this.leftArm = buildTacticalArm('left', this.sleeveMat, this.skinMat, this.gloveMat);
    this.weaponContainer.add(this.rightArm.group);
    this.weaponContainer.add(this.leftArm.group);

    // Build all 10 weapon rigs once
    this.weapons = {
      r47: this.buildR47(),
      t16: this.buildT16(),
      sr338: this.buildSR338(),
      p45: this.buildP45(),
      p9: this.buildP9(),
      h50: this.buildH50(),
      blade: this.buildBlade(),
      frag: this.buildFragGrenade(),
      stun: this.buildStunCharge(),
      breach: this.buildBreachCharge(),
    };

    const ids = Object.keys(this.weapons) as WeaponId[];
    for (let i = 0; i < ids.length; i++) {
      const part = this.weapons[ids[i]];
      part.group.visible = false;
      this.weaponContainer.add(part.group);
    }

    // Prevent near-plane frustum culling on foreground viewmodel limbs
    this.root.traverse((obj) => {
      obj.frustumCulled = false;
    });

    activeViewmodelRigs.add(this);

    // Apply any already-preloaded GLBs immediately
    loadedWeaponGlbs.forEach((data, id) => {
      this.applyLoadedGlb(id, data.scene, data.anisotropy);
    });

    // Trigger non-blocking preload if not already started
    void preloadWeaponModels(4);

    this.setWeapon('r47', false, 'T');
  }

  private getTargetGlbLength(id: WeaponId): number {
    switch (id) {
      case 'r47':
        return 0.86;
      case 't16':
        return 0.84;
      case 'sr338':
        return 1.04;
      case 'h50':
        return 0.26;
      case 'p45':
        return 0.22;
      case 'blade':
        return 0.30;
      default:
        return 0.5;
    }
  }

  private snapToCardinalAxis(v: THREE.Vector3): THREE.Vector3 {
    const ax = Math.abs(v.x);
    const ay = Math.abs(v.y);
    const az = Math.abs(v.z);
    if (ax >= ay && ax >= az) {
      return new THREE.Vector3(v.x >= 0 ? 1 : -1, 0, 0);
    }
    if (ay >= ax && ay >= az) {
      return new THREE.Vector3(0, v.y >= 0 ? 1 : -1, 0);
    }
    return new THREE.Vector3(0, 0, v.z >= 0 ? 1 : -1);
  }

  private findGlbPart(root: THREE.Object3D, names: readonly string[]): THREE.Object3D | null {
    for (let i = 0; i < names.length; i++) {
      const exact = root.getObjectByName(names[i]);
      if (exact) return exact;
    }
    let found: THREE.Object3D | null = null;
    root.traverse((child) => {
      if (found || !child.name) return;
      const lower = child.name.toLowerCase();
      for (let i = 0; i < names.length; i++) {
        if (lower.includes(names[i])) {
          found = child;
          return;
        }
      }
    });
    return found;
  }

  private convertGlbMaterialsToLambert(root: THREE.Object3D, maxAnisotropy: number): void {
    const toLambert = (mat: THREE.Material): THREE.MeshLambertMaterial => {
      const std = mat as THREE.MeshStandardMaterial;
      const map = std.map ?? null;
      if (map) {
        map.minFilter = THREE.LinearMipmapLinearFilter;
        map.magFilter = THREE.LinearFilter;
        map.anisotropy = maxAnisotropy;
        map.needsUpdate = true;
      }
      return new THREE.MeshLambertMaterial({
        color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
        map,
        emissive: std.emissive ? std.emissive.clone() : new THREE.Color(0x000000),
        emissiveIntensity: std.emissiveIntensity ?? 1,
        transparent: Boolean(std.transparent),
        opacity: std.opacity ?? 1,
        side: std.side ?? THREE.FrontSide,
      });
    };

    root.traverse((obj) => {
      obj.frustumCulled = false;
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(toLambert);
      } else {
        mesh.material = toLambert(mesh.material);
      }
    });
  }

  /**
   * Normalizes a loaded weapon .glb (recentering off-center Box3, orienting barrel
   * along -Z, uniform-scaling to tactical viewmodel dimensions, converting materials
   * to mipmapped/anisotropic MeshLambertMaterial, and extracting separable
   * magazine / upper_body nodes + handle / forearm hand grip targets).
   */
  private buildNormalizedGlbRig(
    id: WeaponId,
    sourceScene: THREE.Group,
    maxAnisotropy: number,
    fallback: WeaponRigParts
  ): WeaponRigParts {
    const cloned = sourceScene.clone(true);
    this.convertGlbMaterialsToLambert(cloned, maxAnisotropy);

    const g = new THREE.Group();
    const modelPivot = new THREE.Group();
    g.add(modelPivot);
    modelPivot.add(cloned);

    cloned.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(cloned);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    const rawCenter = rawBox.getCenter(new THREE.Vector3());

    // Center raw model at origin before orientation
    cloned.position.sub(rawCenter);
    cloned.updateMatrixWorld(true);

    // Determine forward (barrel -> -Z) and up (+Y) axes from named parts or Box3 dimensions
    const barrelNode = this.findGlbPart(cloned, ['barrel', 'muzzle']);
    const rearNode = this.findGlbPart(cloned, ['wood', 'stock', 'lower_body', 'handle']);
    const topNode = this.findGlbPart(cloned, ['upper_body', 'reticle', 'sight', 'scope', 'slide']);
    const bottomNode = this.findGlbPart(cloned, ['magazine', 'handle', 'lower_body']);

    const tmpBox = new THREE.Box3();
    let forwardAxis: THREE.Vector3;
    if (barrelNode && rearNode) {
      const barrelCenter = tmpBox.setFromObject(barrelNode).getCenter(new THREE.Vector3());
      const rearCenter = tmpBox.setFromObject(rearNode).getCenter(new THREE.Vector3());
      forwardAxis = this.snapToCardinalAxis(barrelCenter.sub(rearCenter));
    } else {
      // Fallback: longest Box3 axis
      if (rawSize.z >= rawSize.x && rawSize.z >= rawSize.y) {
        forwardAxis = new THREE.Vector3(0, 0, -1);
      } else if (rawSize.y >= rawSize.x && rawSize.y >= rawSize.z) {
        forwardAxis = new THREE.Vector3(0, -1, 0);
      } else {
        forwardAxis = new THREE.Vector3(-1, 0, 0);
      }
    }

    let upAxis: THREE.Vector3;
    if (topNode && bottomNode) {
      const topCenter = tmpBox.setFromObject(topNode).getCenter(new THREE.Vector3());
      const botCenter = tmpBox.setFromObject(bottomNode).getCenter(new THREE.Vector3());
      const diff = topCenter.sub(botCenter);
      // Project out forwardAxis component
      diff.addScaledVector(forwardAxis, -diff.dot(forwardAxis));
      upAxis = diff.lengthSq() > 1e-6 ? this.snapToCardinalAxis(diff) : new THREE.Vector3(0, 1, 0);
    } else {
      upAxis = Math.abs(forwardAxis.y) > 0.5 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    }

    // Ensure upAxis is perpendicular to forwardAxis
    if (Math.abs(upAxis.dot(forwardAxis)) > 0.5) {
      upAxis = Math.abs(forwardAxis.y) > 0.5 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    }

    const backAxis = forwardAxis.clone().negate();
    const rightAxis = new THREE.Vector3().crossVectors(upAxis, backAxis).normalize();
    const basisMat = new THREE.Matrix4().makeBasis(rightAxis, upAxis, backAxis);
    modelPivot.quaternion.setFromRotationMatrix(basisMat).invert();
    modelPivot.updateMatrixWorld(true);

    // Uniform scale to tactical first-person viewmodel length along Z
    const orientedBox = new THREE.Box3().setFromObject(modelPivot);
    const orientedSize = orientedBox.getSize(new THREE.Vector3());
    const targetLen = this.getTargetGlbLength(id);
    const uniformScale = targetLen / Math.max(0.001, orientedSize.z);
    modelPivot.scale.setScalar(uniformScale);
    modelPivot.updateMatrixWorld(true);

    // Recenter normalized model cleanly at origin
    const scaledBox = new THREE.Box3().setFromObject(modelPivot);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    modelPivot.position.sub(scaledCenter);
    modelPivot.updateMatrixWorld(true);

    const finalBox = new THREE.Box3().setFromObject(modelPivot);

    // Muzzle position at front of barrel (-Z)
    let muzzleY = 0.015;
    if (barrelNode) {
      const bCenter = tmpBox.setFromObject(barrelNode).getCenter(new THREE.Vector3());
      muzzleY = bCenter.y;
    }
    const muzzleLocal = new THREE.Vector3(0, muzzleY, finalBox.min.z);

    // Compute local-space animation axes for separable GLB nodes
    const invQuat = modelPivot.quaternion.clone().invert();
    const invScale = 1 / uniformScale;

    const magNode = this.findGlbPart(cloned, ['magazine']);
    let magBasePos: THREE.Vector3 | undefined;
    let magDropAxis: THREE.Vector3 | undefined;
    let magForwardAxis: THREE.Vector3 | undefined;
    if (magNode) {
      magBasePos = magNode.position.clone();
      magDropAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(invQuat).multiplyScalar(invScale);
      magForwardAxis = new THREE.Vector3(0, 0, 1).applyQuaternion(invQuat).multiplyScalar(invScale);
    }

    const boltNode = this.findGlbPart(cloned, ['upper_body', 'bolt', 'slide']);
    let slideBasePos: THREE.Vector3 | undefined;
    let slideBackAxis: THREE.Vector3 | undefined;
    if (boltNode) {
      slideBasePos = boltNode.position.clone();
      slideBackAxis = new THREE.Vector3(0, 0, 1).applyQuaternion(invQuat).multiplyScalar(invScale);
    }

    // Compute hand grip targets from handle & forearm Box3 centers
    const handleNode = this.findGlbPart(cloned, ['handle']);
    const forearmNode = this.findGlbPart(cloned, ['forearm']);
    const rightHandTarget = { ...fallback.rightHandTarget };
    const leftHandTarget = { ...fallback.leftHandTarget };

    if (handleNode) {
      const hCenter = tmpBox.setFromObject(handleNode).getCenter(new THREE.Vector3());
      rightHandTarget.x = hCenter.x + 0.005;
      rightHandTarget.y = hCenter.y - 0.015;
      rightHandTarget.z = hCenter.z + 0.015;
    }
    if (forearmNode) {
      const fCenter = tmpBox.setFromObject(forearmNode).getCenter(new THREE.Vector3());
      leftHandTarget.x = fCenter.x - 0.016;
      leftHandTarget.y = fCenter.y - 0.028;
      leftHandTarget.z = fCenter.z;
    }

    // Attach procedural suppressor for T-16 / P-45 if GLB doesn't provide one
    let suppressor: THREE.Object3D | undefined;
    let suppressorBaseZ: number | undefined;
    if (fallback.supportsSuppressor) {
      const supGroup = new THREE.Group();
      const isPistol = Boolean(fallback.isPistol);
      suppressorBaseZ = muzzleLocal.z - (isPistol ? 0.06 : 0.065);
      supGroup.position.set(0, muzzleLocal.y, suppressorBaseZ);
      this.addSuppressorBody(supGroup, isPistol ? 0.016 : 0.019, isPistol ? 0.145 : 0.165);
      g.add(supGroup);
      suppressor = supGroup;
    }

    return {
      group: g,
      muzzleLocal,
      slideOrBolt: boltNode ?? undefined,
      slideBasePos,
      slideBackAxis,
      magazine: magNode ?? undefined,
      magBasePos,
      magDropAxis,
      magForwardAxis,
      suppressor,
      suppressorBaseZ,
      supportsSuppressor: fallback.supportsSuppressor,
      isSniper: fallback.isSniper,
      isPistol: fallback.isPistol,
      isKnife: fallback.isKnife,
      basePos: { ...fallback.basePos },
      baseRot: { ...fallback.baseRot },
      rightHandTarget,
      leftHandTarget,
    };
  }

  public applyLoadedGlb(id: WeaponId, sourceScene: THREE.Group, maxAnisotropy = 4): void {
    const prevParts = this.weapons[id];
    if (!prevParts) return;

    const wasVisible = prevParts.group.visible;
    const newParts = this.buildNormalizedGlbRig(id, sourceScene, maxAnisotropy, prevParts);
    newParts.group.visible = wasVisible;

    this.weaponContainer.remove(prevParts.group);
    this.weaponContainer.add(newParts.group);
    this.weapons[id] = newParts;

    if (this.activeId === id) {
      this.setWeapon(id, this.silenced, this.activeTeam);
    }
  }

  private createMuzzleFlashGeometry(): THREE.BufferGeometry {
    const pts: number[] = [];
    const uvs: number[] = [];
    const r = 0.085;
    const len = 0.14;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r;
      pts.push(0, 0, 0, ca, sa, -len * 0.45, -ca, -sa, -len * 0.45);
      uvs.push(0.5, 0, 1, 0.5, 0, 0.5);
      pts.push(ca, sa, -len * 0.45, 0, 0, -len, -ca, -sa, -len * 0.45);
      uvs.push(1, 0.5, 0.5, 1, 0, 0.5);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    return geo;
  }

  private addBox(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material
  ): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  private addBevelBox(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    bevel = 0.0022
  ): THREE.Mesh {
    const b = Math.min(bevel, w * 0.25, h * 0.25, d * 0.25);
    const hw = w * 0.5 - b;
    const hh = h * 0.5 - b;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, -hh);
    shape.lineTo(hw, -hh);
    shape.lineTo(hw, hh);
    shape.lineTo(-hw, hh);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.001, d - b * 2),
      bevelEnabled: true,
      bevelThickness: b,
      bevelSize: b,
      bevelSegments: 2,
    });
    geo.center();
    scaleGeometryUVs(geo, 8, 8);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  private addCyl(
    parent: THREE.Object3D,
    rt: number,
    rb: number,
    len: number,
    seg: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    rotX = Math.PI / 2
  ): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, seg), mat);
    m.rotation.x = rotX;
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  /**
   * Builds a detailed suppressor assembly with knurled rear collar, weld seams,
   * and recessed baffle end-cap.
   */
  private addSuppressorBody(
    parent: THREE.Group,
    radius: number,
    length: number
  ): void {
    // Main matte dark steel tube
    this.addCyl(parent, radius, radius, length, 16, 0, 0, 0, this.darkSteelMat);
    // Rear locking collar / knurled mounting ring
    this.addCyl(parent, radius * 1.09, radius * 1.09, length * 0.14, 16, 0, 0, length * 0.41, this.gunmetalMat);
    // Seam weld bands along tube
    this.addCyl(parent, radius * 1.03, radius * 1.03, 0.005, 16, 0, 0, length * 0.16, this.gunmetalMat);
    this.addCyl(parent, radius * 1.03, radius * 1.03, 0.005, 16, 0, 0, -length * 0.18, this.gunmetalMat);
    // Front end-cap rim + recessed baffle ring + bore
    this.addCyl(parent, radius * 1.04, radius * 1.04, 0.011, 16, 0, 0, -length * 0.48, this.gunmetalMat);
    this.addCyl(parent, radius * 0.62, radius * 0.62, 0.006, 14, 0, 0, -length * 0.5, this.chromeMat);
    this.addCyl(parent, radius * 0.36, radius * 0.36, 0.008, 12, 0, 0, -length * 0.503, this.darkSteelMat);
  }

  /**
   * Adds crisp cocking serration grooves onto both sides of a pistol slide.
   */
  private addSlideSerrations(
    slide: THREE.Group,
    slideWidth: number,
    serrationHeight: number,
    startZ: number,
    count: number,
    spacing: number,
    tilt = 0
  ): void {
    const xPos = slideWidth * 0.5 + 0.0004;
    for (let i = 0; i < count; i++) {
      const z = startZ + i * spacing;
      const gL = this.addBox(slide, 0.0014, serrationHeight, spacing * 0.46, -xPos, 0, z, this.darkSteelMat);
      const gR = this.addBox(slide, 0.0014, serrationHeight, spacing * 0.46, xPos, 0, z, this.darkSteelMat);
      if (tilt !== 0) {
        gL.rotation.x = tilt;
        gR.rotation.x = tilt;
      }
    }
  }

  private buildR47(): WeaponRigParts {
    const g = new THREE.Group();

    // Beveled stamped gunmetal receiver + front trunnion + selector lever
    this.addBevelBox(g, 0.044, 0.056, 0.25, 0, 0, 0, this.gunmetalMat, 0.0025);
    this.addBox(g, 0.046, 0.022, 0.048, 0, 0.014, -0.095, this.darkSteelMat);
    const selector = this.addBox(g, 0.004, 0.011, 0.09, 0.024, 0.006, 0.025, this.darkSteelMat);
    selector.rotation.x = -0.08;
    // Trigger guard & curved trigger
    this.addBox(g, 0.014, 0.004, 0.045, 0, -0.044, 0.036, this.darkSteelMat);
    this.addBox(g, 0.014, 0.018, 0.005, 0, -0.036, 0.014, this.darkSteelMat);
    const trigger = this.addBox(g, 0.005, 0.018, 0.006, 0, -0.036, 0.034, this.darkSteelMat);
    trigger.rotation.x = 0.28;

    // Ribbed stamped top dust cover
    const dust = this.addCyl(g, 0.021, 0.022, 0.218, 12, 0, 0.025, -0.005, this.darkSteelMat);
    dust.scale.set(1.0, 1.0, 0.72);
    for (let i = 0; i < 4; i++) {
      const ribZ = 0.055 - i * 0.036;
      const rib = this.addCyl(g, 0.0224, 0.0224, 0.008, 12, 0, 0.0255, ribZ, this.gunmetalMat);
      rib.scale.set(1.0, 1.0, 0.72);
    }
    this.addBox(g, 0.012, 0.012, 0.014, 0, 0.026, 0.108, this.gunmetalMat);

    // Laminated wood buttstock + steel buttplate + sling loop
    const stock = this.addBevelBox(g, 0.036, 0.072, 0.24, 0, -0.018, 0.23, this.woodMat, 0.003);
    stock.rotation.x = 0.09;
    this.addBox(g, 0.038, 0.082, 0.015, 0, -0.028, 0.35, this.darkSteelMat);
    this.addBox(g, 0.04, 0.026, 0.018, 0, 0.006, 0.125, this.darkSteelMat);

    // Contoured wood pistol grip + ferrule
    const grip = this.addBevelBox(g, 0.03, 0.096, 0.042, 0, -0.068, 0.085, this.woodMat, 0.0035);
    grip.rotation.x = -0.34;
    const gripCap = this.addBox(g, 0.032, 0.012, 0.044, 0, -0.03, 0.07, this.darkSteelMat);
    gripCap.rotation.x = -0.34;

    // Laminated wood handguards with carved finger grooves & retainer cap
    this.addBevelBox(g, 0.042, 0.036, 0.168, 0, -0.006, -0.21, this.woodMat, 0.003);
    this.addCyl(g, 0.018, 0.018, 0.16, 12, 0, 0.022, -0.205, this.woodMat);
    for (let i = 0; i < 5; i++) {
      const gz = -0.155 - i * 0.026;
      this.addBox(g, 0.0435, 0.005, 0.007, 0, -0.005, gz, this.darkSteelMat);
    }
    this.addBox(g, 0.043, 0.042, 0.014, 0, 0.006, -0.295, this.darkSteelMat);

    // Gas tube, gas block, steel barrel, full-length cleaning rod
    this.addCyl(g, 0.01, 0.01, 0.26, 10, 0, 0.024, -0.27, this.darkSteelMat);
    this.addBox(g, 0.022, 0.034, 0.026, 0, 0.014, -0.355, this.darkSteelMat);
    this.addCyl(g, 0.011, 0.012, 0.36, 12, 0, 0.004, -0.31, this.darkSteelMat);
    this.addCyl(g, 0.0035, 0.0035, 0.27, 8, 0, -0.011, -0.37, this.gunmetalMat);
    this.addCyl(g, 0.005, 0.005, 0.012, 8, 0, -0.011, -0.495, this.chromeMat);

    // Slanted AKM muzzle brake
    const brake = this.addCyl(g, 0.0135, 0.013, 0.038, 12, 0, 0.004, -0.506, this.gunmetalMat);
    brake.rotation.z = 0.22;
    const slantCut = this.addCyl(g, 0.0138, 0.0138, 0.012, 12, 0, 0.004, -0.525, this.darkSteelMat);
    slantCut.rotation.x = Math.PI / 2 - 0.48;

    // Hooded front sight + protective side ears + post
    this.addBox(g, 0.018, 0.032, 0.022, 0, 0.022, -0.455, this.darkSteelMat);
    this.addBox(g, 0.003, 0.022, 0.018, -0.0085, 0.044, -0.455, this.darkSteelMat);
    this.addBox(g, 0.003, 0.022, 0.018, 0.0085, 0.044, -0.455, this.darkSteelMat);
    const hood = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0022, 6, 12, Math.PI), this.darkSteelMat);
    hood.position.set(0, 0.052, -0.455);
    g.add(hood);
    this.addBox(g, 0.003, 0.016, 0.005, 0, 0.044, -0.455, this.gunmetalMat);

    // Rear tangent sight leaf
    this.addBox(g, 0.02, 0.014, 0.048, 0, 0.037, -0.105, this.darkSteelMat);
    this.addBox(g, 0.014, 0.008, 0.012, 0, 0.044, -0.1, this.gunmetalMat);

    // Chrome bolt carrier + hooked charging handle
    const boltGroup = new THREE.Group();
    boltGroup.position.set(0.021, 0.012, -0.03);
    this.addBevelBox(boltGroup, 0.012, 0.018, 0.09, 0, 0, 0, this.chromeMat, 0.0015);
    const handle = this.addBox(boltGroup, 0.024, 0.009, 0.011, 0.012, 0.001, 0.02, this.chromeMat);
    handle.rotation.z = 0.16;
    g.add(boltGroup);

    // Curved steel banana magazine with stamped reinforcing ribs
    const magGroup = new THREE.Group();
    magGroup.position.set(0, -0.03, -0.065);
    const magUpper = this.addBevelBox(magGroup, 0.027, 0.086, 0.062, 0, -0.04, 0, this.gunmetalMat, 0.002);
    magUpper.rotation.x = 0.16;
    const magLower = this.addBevelBox(magGroup, 0.026, 0.09, 0.058, 0, -0.115, -0.022, this.darkSteelMat, 0.002);
    magLower.rotation.x = 0.42;
    for (let r = 0; r < 4; r++) {
      const rib = this.addBox(magGroup, 0.029, 0.007, 0.052, 0, -0.055 - r * 0.026, -0.003 - r * 0.006, this.gunmetalMat);
      rib.rotation.x = 0.18 + r * 0.07;
    }
    const floorplate = this.addBox(magGroup, 0.028, 0.009, 0.064, 0, -0.157, -0.04, this.gunmetalMat);
    floorplate.rotation.x = 0.42;
    g.add(magGroup);

    return {
      group: g,
      muzzleLocal: new THREE.Vector3(0, 0.005, -0.53),
      slideOrBolt: boltGroup,
      magazine: magGroup,
      basePos: { x: 0.165, y: -0.132, z: -0.32 },
      baseRot: { x: 0.04, y: 0.135, z: -0.03 },
      rightHandTarget: { x: 0.004, y: -0.062, z: 0.095, rx: 0.35, ry: 0.08, rz: -0.1 },
      leftHandTarget: { x: -0.016, y: -0.032, z: -0.195, rx: 0.15, ry: -0.48, rz: 0.65 },
    };
  }

  private buildT16(): WeaponRigParts {
    const g = new THREE.Group();

    // Forged upper & lower receiver with beveled contour
    this.addBevelBox(g, 0.044, 0.056, 0.22, 0, 0, 0.01, this.gunmetalMat, 0.0025);
    // Magwell flare + trigger guard + curved trigger
    this.addBox(g, 0.038, 0.03, 0.074, 0, -0.034, -0.058, this.gunmetalMat);
    this.addBox(g, 0.013, 0.004, 0.044, 0, -0.046, 0.032, this.darkSteelMat);
    const trigger = this.addBox(g, 0.005, 0.018, 0.006, 0, -0.036, 0.03, this.darkSteelMat);
    trigger.rotation.x = 0.26;
    // Selector + receiver pins + T-charging handle latch at rear
    this.addCyl(g, 0.004, 0.004, 0.048, 8, 0, -0.012, 0.02, this.darkSteelMat, 0);
    this.addBox(g, 0.034, 0.009, 0.018, 0, 0.024, 0.122, this.darkSteelMat);

    // Beveled hollow carry handle with arched aperture & sight drums
    this.addBox(g, 0.026, 0.014, 0.168, 0, 0.056, 0.005, this.gunmetalMat); // top bridge
    this.addBox(g, 0.025, 0.024, 0.034, 0, 0.038, -0.062, this.gunmetalMat); // front pillar
    this.addBox(g, 0.026, 0.026, 0.038, 0, 0.04, 0.072, this.gunmetalMat); // rear sight tower
    this.addBox(g, 0.022, 0.014, 0.014, 0, 0.058, 0.076, this.darkSteelMat); // rear aperture hood
    this.addCyl(g, 0.007, 0.007, 0.012, 10, 0.015, 0.054, 0.076, this.darkSteelMat, 0); // windage drum

    // Forward assist + shell deflector + ejection port cover
    this.addCyl(g, 0.008, 0.008, 0.038, 10, 0.025, 0.012, 0.062, this.gunmetalMat);
    this.addBox(g, 0.014, 0.02, 0.022, 0.024, 0.012, 0.032, this.gunmetalMat);
    const dustCover = this.addBox(g, 0.004, 0.016, 0.068, 0.024, -0.002, -0.02, this.darkSteelMat);
    dustCover.rotation.z = -0.35;

    // Upper Picatinny rail notches ahead of receiver
    this.addBox(g, 0.022, 0.008, 0.168, 0, 0.032, -0.19, this.darkSteelMat);
    for (let i = 0; i < 11; i++) {
      this.addBox(g, 0.024, 0.004, 0.007, 0, 0.036, -0.115 - i * 0.0145, this.gunmetalMat);
    }

    // Telescoping LE buttstock + buffer tube
    this.addCyl(g, 0.015, 0.015, 0.22, 12, 0, 0.004, 0.22, this.darkSteelMat);
    this.addBevelBox(g, 0.034, 0.092, 0.15, 0, -0.018, 0.28, this.polymerMat, 0.003);
    this.addBox(g, 0.036, 0.096, 0.014, 0, -0.02, 0.355, this.darkSteelMat);

    // Ergonomic polymer pistol grip
    const grip = this.addBevelBox(g, 0.029, 0.096, 0.042, 0, -0.066, 0.085, this.polymerMat, 0.003);
    grip.rotation.x = -0.32;

    // Ribbed cylindrical polymer handguard + cooling rib rings + delta ring
    this.addCyl(g, 0.0255, 0.0255, 0.18, 14, 0, 0.008, -0.19, this.polymerMat);
    this.addCyl(g, 0.0285, 0.0285, 0.022, 14, 0, 0.008, -0.098, this.darkSteelMat);
    for (let r = 0; r < 9; r++) {
      this.addCyl(g, 0.0276, 0.0276, 0.007, 14, 0, 0.008, -0.12 - r * 0.0175, this.darkSteelMat);
    }
    this.addCyl(g, 0.027, 0.027, 0.012, 14, 0, 0.008, -0.282, this.gunmetalMat);

    // Stepped barrel + A-frame front sight post + slotted flash hider
    this.addCyl(g, 0.0105, 0.0115, 0.24, 12, 0, 0.008, -0.35, this.darkSteelMat);
    // True triangular A-frame front sight
    this.addBox(g, 0.015, 0.018, 0.038, 0, 0.01, -0.33, this.darkSteelMat); // barrel collar
    const frontLeg = this.addBox(g, 0.009, 0.036, 0.009, 0, 0.034, -0.34, this.darkSteelMat);
    frontLeg.rotation.x = -0.24;
    const rearLeg = this.addBox(g, 0.009, 0.036, 0.009, 0, 0.034, -0.318, this.darkSteelMat);
    rearLeg.rotation.x = 0.12;
    this.addBox(g, 0.012, 0.008, 0.024, 0, 0.05, -0.328, this.darkSteelMat); // top sight base
    this.addBox(g, 0.003, 0.014, 0.014, -0.0055, 0.056, -0.328, this.darkSteelMat); // left ear
    this.addBox(g, 0.003, 0.014, 0.014, 0.0055, 0.056, -0.328, this.darkSteelMat); // right ear
    this.addBox(g, 0.0025, 0.012, 0.004, 0, 0.056, -0.328, this.gunmetalMat); // center post
    // Birdcage flash hider
    this.addCyl(g, 0.0125, 0.0115, 0.042, 12, 0, 0.008, -0.47, this.gunmetalMat);
    this.addCyl(g, 0.013, 0.013, 0.008, 12, 0, 0.008, -0.453, this.darkSteelMat);

    // Detailed removable suppressor with baffle end-cap
    const suppressor = new THREE.Group();
    suppressor.position.set(0, 0.008, -0.545);
    this.addSuppressorBody(suppressor, 0.019, 0.165);
    g.add(suppressor);

    // Chrome bolt carrier visible inside ejection port
    const bolt = this.addBox(g, 0.01, 0.016, 0.065, 0.02, 0.012, -0.02, this.chromeMat);

    // Ribbed STANAG Magazine
    const magGroup = new THREE.Group();
    magGroup.position.set(0, -0.028, -0.06);
    const mag = this.addBevelBox(magGroup, 0.024, 0.135, 0.058, 0, -0.068, 0, this.gunmetalMat, 0.0018);
    mag.rotation.x = 0.1;
    const magRib1 = this.addBox(magGroup, 0.026, 0.095, 0.008, 0, -0.064, -0.014, this.darkSteelMat);
    magRib1.rotation.x = 0.1;
    const magRib2 = this.addBox(magGroup, 0.026, 0.095, 0.008, 0, -0.066, 0.012, this.darkSteelMat);
    magRib2.rotation.x = 0.1;
    const magPlate = this.addBox(magGroup, 0.026, 0.008, 0.062, 0, -0.136, -0.007, this.darkSteelMat);
    magPlate.rotation.x = 0.1;
    g.add(magGroup);

    return {
      group: g,
      muzzleLocal: new THREE.Vector3(0, 0.008, -0.5),
      slideOrBolt: bolt,
      magazine: magGroup,
      suppressor,
      supportsSuppressor: true,
      basePos: { x: 0.168, y: -0.134, z: -0.315 },
      baseRot: { x: 0.04, y: 0.135, z: -0.03 },
      rightHandTarget: { x: 0.004, y: -0.06, z: 0.095, rx: 0.34, ry: 0.08, rz: -0.1 },
      leftHandTarget: { x: -0.018, y: -0.026, z: -0.19, rx: 0.14, ry: -0.45, rz: 0.65 },
    };
  }

  private buildSR338(): WeaponRigParts {
    const g = new THREE.Group();

    // Olive Accuracy International thumbhole chassis (forend + receiver cradle + true open thumbhole rear)
    this.addBevelBox(g, 0.048, 0.056, 0.36, 0, -0.012, -0.07, this.sniperOliveMat, 0.003);
    // Forend tactical side rail & bipod spigot
    this.addBox(g, 0.052, 0.012, 0.14, 0, -0.008, -0.16, this.darkSteelMat);
    this.addCyl(g, 0.007, 0.007, 0.035, 8, 0, -0.022, -0.26, this.darkSteelMat);

    // Thumbhole stock frame: top bridge, bottom strut, rear buttstock, cheek riser, rubber pad
    this.addBox(g, 0.038, 0.022, 0.11, 0, 0.006, 0.14, this.sniperOliveMat); // top bridge
    this.addBox(g, 0.032, 0.018, 0.12, 0, -0.064, 0.155, this.sniperOliveMat); // lower thumbhole strut
    this.addBevelBox(g, 0.044, 0.078, 0.16, 0, -0.024, 0.275, this.sniperOliveMat, 0.003); // rear buttstock
    this.addBevelBox(g, 0.042, 0.022, 0.12, 0, 0.024, 0.24, this.polymerMat, 0.003); // cheek piece
    this.addBox(g, 0.046, 0.088, 0.022, 0, -0.026, 0.365, this.polymerMat); // recoil pad

    // Contoured thumbhole pistol grip + trigger guard
    const grip = this.addBevelBox(g, 0.032, 0.088, 0.044, 0, -0.058, 0.095, this.sniperOliveMat, 0.003);
    grip.rotation.x = -0.28;
    this.addBox(g, 0.014, 0.004, 0.046, 0, -0.052, 0.045, this.darkSteelMat);
    this.addBox(g, 0.005, 0.018, 0.006, 0, -0.042, 0.042, this.chromeMat);

    // Steel receiver & heavy fluted free-floating barrel
    this.addBevelBox(g, 0.042, 0.036, 0.22, 0, 0.022, -0.02, this.darkSteelMat, 0.002);
    this.addCyl(g, 0.0145, 0.0165, 0.46, 14, 0, 0.022, -0.35, this.gunmetalMat);
    // Longitudinal barrel fluting grooves (6 radial flutes along barrel)
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const fx = Math.cos(a) * 0.0148;
      const fy = 0.022 + Math.sin(a) * 0.0148;
      this.addCyl(g, 0.0024, 0.0026, 0.34, 6, fx, fy, -0.39, this.darkSteelMat);
    }

    // Dual-baffle tactical box muzzle brake
    this.addBevelBox(g, 0.034, 0.028, 0.056, 0, 0.022, -0.59, this.darkSteelMat, 0.0018);
    this.addBox(g, 0.036, 0.012, 0.012, 0, 0.022, -0.578, this.gunmetalMat);
    this.addBox(g, 0.036, 0.012, 0.012, 0, 0.022, -0.602, this.gunmetalMat);

    // Scope mount rings + telescopic scope + turrets + coated lenses
    this.addBox(g, 0.028, 0.022, 0.024, 0, 0.05, 0.02, this.darkSteelMat);
    this.addBox(g, 0.028, 0.022, 0.024, 0, 0.05, -0.09, this.darkSteelMat);
    this.addCyl(g, 0.018, 0.018, 0.22, 16, 0, 0.072, -0.04, this.darkSteelMat);
    this.addCyl(g, 0.0255, 0.019, 0.065, 16, 0, 0.072, -0.17, this.darkSteelMat); // objective bell
    this.addCyl(g, 0.0225, 0.018, 0.055, 16, 0, 0.072, 0.085, this.darkSteelMat); // ocular bell
    this.addCyl(g, 0.024, 0.024, 0.012, 16, 0, 0.072, 0.062, this.gunmetalMat); // magnification throw ring
    // Elevation turret (top) & windage turret (right)
    this.addCyl(g, 0.0095, 0.0105, 0.018, 12, 0, 0.095, -0.035, this.gunmetalMat, 0);
    const windageCap = this.addCyl(g, 0.009, 0.01, 0.016, 12, 0.022, 0.072, -0.035, this.gunmetalMat, 0);
    windageCap.rotation.z = -Math.PI / 2;
    // Front & rear optical lenses with anti-reflective glint
    this.addCyl(g, 0.0195, 0.0195, 0.006, 16, 0, 0.072, 0.112, this.lensMat);
    this.addCyl(g, 0.022, 0.022, 0.006, 16, 0, 0.072, -0.201, this.lensMat);

    // Animated bolt body, stem & tactical teardrop knob
    const boltHandle = new THREE.Group();
    boltHandle.position.set(0.018, 0.026, 0.045);
    this.addCyl(boltHandle, 0.009, 0.009, 0.07, 12, -0.018, 0, -0.01, this.chromeMat);
    const stem = this.addBox(boltHandle, 0.034, 0.008, 0.008, 0.015, -0.005, 0.005, this.chromeMat);
    stem.rotation.z = -0.35;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 12, 10), this.darkSteelMat);
    knob.scale.set(1.2, 0.95, 0.95);
    knob.position.set(0.032, -0.012, 0.005);
    boltHandle.add(knob);
    g.add(boltHandle);

    // Ribbed detachable steel box magazine
    const magGroup = new THREE.Group();
    magGroup.position.set(0, -0.038, -0.05);
    this.addBevelBox(magGroup, 0.028, 0.072, 0.076, 0, -0.032, 0, this.darkSteelMat, 0.0018);
    this.addBox(magGroup, 0.031, 0.009, 0.08, 0, -0.068, 0, this.gunmetalMat);
    g.add(magGroup);

    return {
      group: g,
      muzzleLocal: new THREE.Vector3(0, 0.022, -0.62),
      boltHandle,
      magazine: magGroup,
      isSniper: true,
      basePos: { x: 0.172, y: -0.138, z: -0.33 },
      baseRot: { x: 0.04, y: 0.135, z: -0.03 },
      rightHandTarget: { x: 0.006, y: -0.056, z: 0.1, rx: 0.34, ry: 0.08, rz: -0.1 },
      leftHandTarget: { x: -0.018, y: -0.034, z: -0.21, rx: 0.14, ry: -0.46, rz: 0.65 },
    };
  }

  private buildP45(): WeaponRigParts {
    const g = new THREE.Group();

    // Contoured polymer lower frame + Picatinny dustcover rail + trigger guard + exposed hammer
    this.addBevelBox(g, 0.028, 0.026, 0.176, 0, -0.006, -0.055, this.polymerMat, 0.002);
    this.addBox(g, 0.022, 0.006, 0.05, 0, -0.02, -0.11, this.darkSteelMat);
    const grip = this.addBevelBox(g, 0.027, 0.096, 0.044, 0, -0.058, 0.018, this.polymerMat, 0.0025);
    grip.rotation.x = -0.24;
    this.addBox(g, 0.012, 0.004, 0.038, 0, -0.036, -0.028, this.polymerMat);
    this.addBox(g, 0.012, 0.02, 0.005, 0, -0.026, -0.047, this.polymerMat);
    const trig = this.addBox(g, 0.004, 0.016, 0.005, 0, -0.025, -0.026, this.darkSteelMat);
    trig.rotation.x = 0.25;
    // Slide stop & exposed hammer
    this.addBox(g, 0.004, 0.007, 0.03, -0.0155, 0.003, -0.018, this.darkSteelMat);
    this.addBox(g, 0.006, 0.01, 0.012, 0, 0.012, 0.034, this.darkSteelMat);

    // Beveled reciprocating gunmetal slide with rear serrations, ejection port & 3-dot white sights
    const slide = new THREE.Group();
    slide.position.set(0, 0.016, -0.06);
    this.addBevelBox(slide, 0.029, 0.028, 0.18, 0, 0, 0, this.gunmetalMat, 0.002);
    // Chrome barrel hood visible in ejection port
    this.addBox(slide, 0.016, 0.008, 0.034, 0.006, 0.011, -0.018, this.chromeMat);
    // Rear cocking serration grooves
    this.addSlideSerrations(slide, 0.029, 0.018, 0.042, 6, 0.006);
    // White 3-dot combat sights
    this.addBox(slide, 0.005, 0.007, 0.008, 0, 0.017, -0.08, this.darkSteelMat);
    this.addBox(slide, 0.003, 0.004, 0.003, 0, 0.0185, -0.077, this.whiteSightMat);
    this.addBox(slide, 0.019, 0.007, 0.008, 0, 0.017, 0.08, this.darkSteelMat);
    this.addBox(slide, 0.0035, 0.004, 0.003, -0.0055, 0.0185, 0.083, this.whiteSightMat);
    this.addBox(slide, 0.0035, 0.004, 0.003, 0.0055, 0.0185, 0.083, this.whiteSightMat);
    g.add(slide);

    // Detailed removable tactical suppressor
    const suppressor = new THREE.Group();
    suppressor.position.set(0, 0.012, -0.23);
    this.addSuppressorBody(suppressor, 0.016, 0.145);
    g.add(suppressor);

    // Extended magazine baseplate
    const mag = new THREE.Group();
    mag.position.set(0, -0.098, 0.026);
    this.addBevelBox(mag, 0.022, 0.02, 0.044, 0, 0, 0, this.darkSteelMat, 0.0015);
    g.add(mag);

    return {
      group: g,
      muzzleLocal: new THREE.Vector3(0, 0.014, -0.17),
      slideOrBolt: slide,
      magazine: mag,
      suppressor,
      supportsSuppressor: true,
      isPistol: true,
      basePos: { x: 0.142, y: -0.125, z: -0.295 },
      baseRot: { x: 0.045, y: 0.115, z: -0.03 },
      rightHandTarget: { x: 0.004, y: -0.056, z: 0.032, rx: 0.3, ry: 0.06, rz: -0.08 },
      leftHandTarget: { x: -0.026, y: -0.072, z: 0.028, rx: 0.36, ry: -0.35, rz: 0.45 },
    };
  }

  private buildP9(): WeaponRigParts {
    const g = new THREE.Group();

    // Polymer frame + accessory rail + squared trigger guard
    this.addBevelBox(g, 0.027, 0.022, 0.168, 0, -0.005, -0.052, this.polymerMat, 0.0018);
    const grip = this.addBevelBox(g, 0.026, 0.094, 0.042, 0, -0.056, 0.018, this.polymerMat, 0.0025);
    grip.rotation.x = -0.26;
    this.addBox(g, 0.011, 0.004, 0.036, 0, -0.034, -0.026, this.polymerMat);
    this.addBox(g, 0.011, 0.018, 0.005, 0, -0.023, -0.044, this.polymerMat);
    const trig = this.addBox(g, 0.004, 0.015, 0.005, 0, -0.023, -0.024, this.darkSteelMat);
    trig.rotation.x = 0.25;

    // Beveled matte steel slide + rear serrations + chrome hood + 3-dot white sights
    const slide = new THREE.Group();
    slide.position.set(0, 0.015, -0.055);
    this.addBevelBox(slide, 0.028, 0.027, 0.174, 0, 0, 0, this.darkSteelMat, 0.0022);
    this.addBox(slide, 0.015, 0.007, 0.032, 0.005, 0.011, -0.016, this.chromeMat);
    this.addSlideSerrations(slide, 0.028, 0.018, 0.044, 6, 0.0058);
    // 3-dot white sights
    this.addBox(slide, 0.005, 0.007, 0.007, 0, 0.016, -0.078, this.whiteSightMat);
    this.addBox(slide, 0.005, 0.007, 0.007, -0.0065, 0.016, 0.078, this.whiteSightMat);
    this.addBox(slide, 0.005, 0.007, 0.007, 0.0065, 0.016, 0.078, this.whiteSightMat);
    g.add(slide);

    const mag = new THREE.Group();
    mag.position.set(0, -0.095, 0.026);
    this.addBevelBox(mag, 0.022, 0.018, 0.042, 0, 0, 0, this.polymerMat, 0.0015);
    g.add(mag);

    return {
      group: g,
      muzzleLocal: new THREE.Vector3(0, 0.014, -0.16),
      slideOrBolt: slide,
      magazine: mag,
      isPistol: true,
      basePos: { x: 0.142, y: -0.125, z: -0.295 },
      baseRot: { x: 0.045, y: 0.115, z: -0.03 },
      rightHandTarget: { x: 0.004, y: -0.054, z: 0.03, rx: 0.3, ry: 0.06, rz: -0.08 },
      leftHandTarget: { x: -0.026, y: -0.07, z: 0.028, rx: 0.36, ry: -0.35, rz: 0.45 },
    };
  }

  private buildH50(): WeaponRigParts {
    const g = new THREE.Group();

    // Heavy brushed chrome barrel shroud (iconic angled triangular profile + Picatinny top ribs + full underlug)
    this.addBevelBox(g, 0.032, 0.038, 0.135, 0, 0.012, -0.105, this.chromeMat, 0.0028);
    this.addBox(g, 0.02, 0.006, 0.11, 0, 0.032, -0.105, this.darkSteelMat);
    for (let i = 0; i < 6; i++) {
      this.addBox(g, 0.022, 0.004, 0.007, 0, 0.035, -0.06 - i * 0.017, this.chromeMat);
    }
    this.addBevelBox(g, 0.031, 0.022, 0.19, 0, -0.008, -0.055, this.chromeMat, 0.002);
    // Rubberized black ergonomic grip + trigger guard + curved trigger + hammer
    const grip = this.addBevelBox(g, 0.03, 0.104, 0.048, 0, -0.062, 0.022, this.polymerMat, 0.003);
    grip.rotation.x = -0.25;
    this.addBox(g, 0.013, 0.005, 0.042, 0, -0.038, -0.028, this.chromeMat);
    this.addBox(g, 0.013, 0.022, 0.006, 0, -0.026, -0.049, this.chromeMat);
    const trig = this.addBox(g, 0.005, 0.017, 0.006, 0, -0.025, -0.026, this.darkSteelMat);
    trig.rotation.x = 0.25;
    this.addBox(g, 0.007, 0.012, 0.014, 0, 0.014, 0.062, this.darkSteelMat);

    // Reciprocating chrome rear slide with angled cocking grooves + rear 2-dot sight
    const slide = new THREE.Group();
    slide.position.set(0, 0.018, 0.005);
    this.addBevelBox(slide, 0.033, 0.032, 0.105, 0, 0, 0, this.chromeMat, 0.0025);
    this.addSlideSerrations(slide, 0.033, 0.02, 0.016, 5, 0.0065, -0.18);
    this.addBox(slide, 0.018, 0.008, 0.01, 0, 0.019, 0.042, this.darkSteelMat);
    this.addBox(slide, 0.0035, 0.004, 0.003, -0.005, 0.02, 0.046, this.whiteSightMat);
    this.addBox(slide, 0.0035, 0.004, 0.003, 0.005, 0.02, 0.046, this.whiteSightMat);
    g.add(slide);
    // Front ramp blade sight + white dot
    this.addBox(g, 0.006, 0.01, 0.014, 0, 0.035, -0.16, this.darkSteelMat);
    this.addBox(g, 0.003, 0.004, 0.003, 0, 0.037, -0.154, this.whiteSightMat);

    const mag = new THREE.Group();
    mag.position.set(0, -0.105, 0.032);
    this.addBevelBox(mag, 0.024, 0.02, 0.046, 0, 0, 0, this.chromeMat, 0.0018);
    g.add(mag);

    return {
      group: g,
      muzzleLocal: new THREE.Vector3(0, 0.016, -0.19),
      slideOrBolt: slide,
      magazine: mag,
      isPistol: true,
      basePos: { x: 0.145, y: -0.122, z: -0.295 },
      baseRot: { x: 0.045, y: 0.115, z: -0.03 },
      rightHandTarget: { x: 0.004, y: -0.058, z: 0.034, rx: 0.3, ry: 0.06, rz: -0.08 },
      leftHandTarget: { x: -0.028, y: -0.075, z: 0.03, rx: 0.36, ry: -0.35, rz: 0.45 },
    };
  }

  private buildBlade(): WeaponRigParts {
    const g = new THREE.Group();

    // Contoured ribbed polymer handle via lofted ergonomic grip + brass guard + steel pommel
    const handleGeo = createLoftedLimbGeometry(
      [
        { x: 0, y: 0, z: -0.02, rx: 0.011, ry: 0.015 },
        { x: 0, y: 0.001, z: 0.01, rx: 0.013, ry: 0.017 },
        { x: 0, y: 0, z: 0.045, rx: 0.014, ry: 0.018 },
        { x: 0, y: -0.001, z: 0.082, rx: 0.013, ry: 0.0165 },
        { x: 0, y: -0.002, z: 0.104, rx: 0.0115, ry: 0.015 },
      ],
      14
    );
    g.add(new THREE.Mesh(handleGeo, this.polymerMat));
    // Tactile grip rings & pommel cap
    for (let i = 0; i < 4; i++) {
      this.addCyl(g, 0.0148, 0.0148, 0.006, 12, 0, 0, 0.004 + i * 0.022, this.darkSteelMat);
    }
    this.addCyl(g, 0.0135, 0.012, 0.012, 12, 0, -0.002, 0.108, this.brassMat);

    // Sculpted brass double crossguard
    this.addBevelBox(g, 0.018, 0.052, 0.011, 0, 0.003, -0.024, this.brassMat, 0.0018);

    // True clip-point Bowie steel blade via beveled ExtrudeGeometry
    // Profile in (Z_forward, Y_up) plane, extruded along X thickness then rotated into local space
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, -0.014); // heel bottom
    bladeShape.lineTo(0.118, -0.014); // straight cutting edge
    bladeShape.quadraticCurveTo(0.158, -0.01, 0.186, 0.004); // swept belly up to point
    bladeShape.quadraticCurveTo(0.152, 0.01, 0.128, 0.016); // concave clip-point swedge
    bladeShape.lineTo(0, 0.016); // upper spine back to guard
    bladeShape.closePath();

    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.0032,
      bevelEnabled: true,
      bevelThickness: 0.0014,
      bevelSize: 0.0012,
      bevelSegments: 2,
    });
    bladeGeo.translate(0, 0, -0.0016);
    bladeGeo.rotateY(Math.PI / 2); // +X -> -Z (blade extends toward -Z)
    scaleGeometryUVs(bladeGeo, 7, 7);
    const bladeMesh = new THREE.Mesh(bladeGeo, this.chromeMat);
    bladeMesh.position.set(0, 0.004, -0.028);
    g.add(bladeMesh);

    // Deep fuller blood-groove along both blade faces
    this.addBox(g, 0.0062, 0.0045, 0.102, 0, 0.0105, -0.088, this.gunmetalMat);

    // Spine sawback serrations along top spine near guard
    for (let s = 0; s < 5; s++) {
      const tooth = this.addBox(g, 0.0036, 0.0045, 0.0045, 0, 0.021, -0.044 - s * 0.009, this.darkSteelMat);
      tooth.rotation.x = 0.65;
    }

    return {
      group: g,
      muzzleLocal: new THREE.Vector3(0, 0, -0.2),
      isKnife: true,
      basePos: { x: 0.165, y: -0.135, z: -0.29 },
      baseRot: { x: 0.28, y: 0.42, z: 0.32 },
      rightHandTarget: { x: 0.004, y: -0.004, z: 0.045, rx: 0.12, ry: 0.05, rz: -0.15 },
      leftHandTarget: { x: -0.28, y: -0.18, z: 0.15, rx: 0.2, ry: -0.3, rz: 0.4 },
    };
  }

  private buildFragGrenade(): WeaponRigParts {
    const g = new THREE.Group();

    const bodyGeo = createLoftedLimbGeometry(
      [
        { x: 0, y: 0, z: -0.042, rx: 0.014, ry: 0.014 },
        { x: 0, y: 0, z: -0.028, rx: 0.032, ry: 0.032 },
        { x: 0, y: 0, z: -0.012, rx: 0.038, ry: 0.038 },
        { x: 0, y: 0, z: 0.008, rx: 0.039, ry: 0.039 },
        { x: 0, y: 0, z: 0.026, rx: 0.033, ry: 0.033 },
        { x: 0, y: 0, z: 0.042, rx: 0.018, ry: 0.018 },
      ],
      14
    );
    const body = new THREE.Mesh(bodyGeo, this.oliveMat);
    body.rotation.x = Math.PI / 2;
    g.add(body);

    // Fragmentation rib bands + Yellow HE band + fuse + spoon + pull ring
    this.addCyl(g, 0.037, 0.037, 0.004, 14, 0, -0.016, 0, this.darkSteelMat, 0);
    this.addCyl(g, 0.037, 0.037, 0.004, 14, 0, 0.02, 0, this.darkSteelMat, 0);
    this.addCyl(g, 0.04, 0.04, 0.012, 14, 0, 0.004, 0, this.yellowMat, 0);
    this.addCyl(g, 0.012, 0.014, 0.022, 12, 0, 0.048, 0, this.gunmetalMat, 0);
    this.addBox(g, 0.01, 0.052, 0.008, 0, 0.028, 0.038, this.chromeMat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0022, 6, 14), this.chromeMat);
    ring.position.set(-0.016, 0.052, 0.01);
    g.add(ring);

    return {
      group: g,
      muzzleLocal: new THREE.Vector3(0, 0, -0.08),
      isGrenade: true,
      basePos: { x: 0.155, y: -0.13, z: -0.29 },
      baseRot: { x: 0.06, y: 0.14, z: -0.05 },
      rightHandTarget: { x: 0.005, y: -0.012, z: 0.01, rx: 0.25, ry: 0.1, rz: -0.1 },
      leftHandTarget: { x: -0.26, y: -0.16, z: 0.12, rx: 0.18, ry: -0.3, rz: 0.45 },
    };
  }

  private buildStunCharge(): WeaponRigParts {
    const g = new THREE.Group();

    this.addCyl(g, 0.027, 0.027, 0.098, 14, 0, 0, 0, this.gunmetalMat, 0);
    this.addCyl(g, 0.0285, 0.0285, 0.026, 14, 0, 0, 0, this.polymerMat, 0);
    this.addCyl(g, 0.028, 0.028, 0.011, 14, 0, 0.028, 0, this.blueMat, 0);
    this.addCyl(g, 0.011, 0.013, 0.02, 12, 0, 0.056, 0, this.chromeMat, 0);
    this.addBox(g, 0.009, 0.058, 0.007, 0, 0.03, 0.03, this.chromeMat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0022, 6, 14), this.chromeMat);
    ring.position.set(-0.015, 0.058, 0.008);
    g.add(ring);

    return {
      group: g,
      muzzleLocal: new THREE.Vector3(0, 0, -0.08),
      isGrenade: true,
      basePos: { x: 0.155, y: -0.13, z: -0.29 },
      baseRot: { x: 0.06, y: 0.14, z: -0.05 },
      rightHandTarget: { x: 0.005, y: -0.012, z: 0.01, rx: 0.25, ry: 0.1, rz: -0.1 },
      leftHandTarget: { x: -0.26, y: -0.16, z: 0.12, rx: 0.18, ry: -0.3, rz: 0.45 },
    };
  }

  private buildBreachCharge(): WeaponRigParts {
    const g = new THREE.Group();

    this.addBevelBox(g, 0.125, 0.046, 0.092, 0, 0, 0, this.oliveMat, 0.0025);
    this.addBox(g, 0.018, 0.05, 0.096, -0.036, 0, 0, this.polymerMat);
    this.addBox(g, 0.018, 0.05, 0.096, 0.036, 0, 0, this.polymerMat);

    this.addBevelBox(g, 0.064, 0.012, 0.072, 0, 0.026, 0.002, this.darkSteelMat, 0.0015);
    this.addBox(g, 0.044, 0.004, 0.018, 0, 0.032, -0.02, this.sniperOliveMat);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        this.addBox(
          g,
          0.009,
          0.004,
          0.009,
          (c - 1) * 0.014,
          0.033,
          0.004 + r * 0.012,
          this.chromeMat
        );
      }
    }
    this.c4LedMat = new THREE.MeshBasicMaterial({ color: 0xff2222 });
    this.c4LedMesh = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.005, 0.007), this.c4LedMat);
    this.c4LedMesh.position.set(0.022, 0.033, -0.02);
    g.add(this.c4LedMesh);

    this.addBox(g, 0.04, 0.006, 0.006, 0.028, 0.026, -0.038, this.redMat);
    this.addBox(g, 0.04, 0.006, 0.006, -0.025, 0.026, -0.038, this.yellowMat);

    return {
      group: g,
      muzzleLocal: new THREE.Vector3(0, 0, -0.08),
      isC4: true,
      basePos: { x: 0.03, y: -0.145, z: -0.29 },
      baseRot: { x: 0.42, y: -0.08, z: 0.05 },
      rightHandTarget: { x: 0.055, y: -0.012, z: 0.012, rx: 0.15, ry: 0.25, rz: 0.1 },
      leftHandTarget: { x: -0.058, y: -0.012, z: 0.012, rx: 0.15, ry: -0.25, rz: -0.1 },
    };
  }

  public setWeapon(id: WeaponId, silenced: boolean, team: Team): void {
    const prevParts = this.weapons[this.activeId];
    prevParts.group.visible = false;

    this.activeId = id;
    this.silenced = silenced;
    this.activeTeam = team;

    const parts = this.weapons[id];
    parts.group.visible = true;

    // Team-authentic arms: T = rolled tan/olive cuff + bare tanned forearm; CT = navy tactical sleeve
    if (this.activeTeam === 'T') {
      this.sleeveMat.color.setHex(0x63583f);
      this.skinMat.color.setHex(0xc48b63);
    } else {
      this.sleeveMat.color.setHex(0x283546);
      this.skinMat.color.setHex(0xd4a282);
    }

    this.rightArm.group.position.set(
      parts.rightHandTarget.x,
      parts.rightHandTarget.y,
      parts.rightHandTarget.z
    );
    this.rightArm.group.rotation.set(
      parts.rightHandTarget.rx,
      parts.rightHandTarget.ry,
      parts.rightHandTarget.rz
    );

    this.leftArm.group.position.set(
      parts.leftHandTarget.x,
      parts.leftHandTarget.y,
      parts.leftHandTarget.z
    );
    this.leftArm.group.rotation.set(
      parts.leftHandTarget.rx,
      parts.leftHandTarget.ry,
      parts.leftHandTarget.rz
    );
    this.leftArm.group.visible = !parts.isKnife && !parts.isGrenade;

    if (parts.suppressor) {
      parts.suppressor.visible = silenced;
    }

    this.muzzleFlash.visible = false;
  }

  public triggerShot(heavy = false): void {
    this.manualShotTimer = 0.05;
    this.manualShotHeavy = heavy;
  }

  public update(dt: number, params: ViewmodelUpdateParams): void {
    const parts = this.weapons[this.activeId];

    // Hide 3D viewmodel when zoomed into sniper scope overlay
    this.root.visible = !(parts.isSniper && params.scopeStage > 0);
    if (!this.root.visible) {
      this.muzzleFlash.visible = false;
      return;
    }

    this.silenced = params.silenced;

    // 1. Classic figure-8 walk bob + smooth crouch drop + landing dip + strafe/look sway
    const horizSpeed = params.grounded ? Math.min(params.moveSpeed, 7.0) : 0;
    const speedRatio = horizSpeed / 6.35;
    const isSlowWalk = horizSpeed > 0.1 && horizSpeed < 4.2;
    const targetBobAmp =
      params.grounded && horizSpeed > 0.12
        ? speedRatio * (params.crouching ? 0.52 : isSlowWalk ? 0.44 : 1.0)
        : 0;
    this.bobAmplitude += (targetBobAmp - this.bobAmplitude) * Math.min(1, dt * 11);
    if (this.bobAmplitude > 0.002) {
      this.bobPhase += dt * (4.9 + speedRatio * 5.6);
    }

    const bobX = Math.sin(this.bobPhase) * 0.011 * this.bobAmplitude;
    const bobY =
      (-Math.abs(Math.cos(this.bobPhase)) * 0.012 + Math.sin(this.bobPhase * 2) * 0.0026) *
      this.bobAmplitude;
    const bobRoll = Math.sin(this.bobPhase) * 0.018 * this.bobAmplitude;

    this.crouchBlend += ((params.crouching ? 1 : 0) - this.crouchBlend) * Math.min(1, dt * 14);
    const crouchY = -0.019 * this.crouchBlend;
    const crouchX = -0.012 * this.crouchBlend;
    const crouchRoll = 0.032 * this.crouchBlend;

    if (!this.wasGrounded && params.grounded) {
      this.landDip = 1;
    }
    this.wasGrounded = params.grounded;
    if (this.landDip > 0.001) {
      this.landDip *= Math.exp(-dt * 14);
    } else {
      this.landDip = 0;
    }
    const landY = -0.022 * Math.sin(this.landDip * Math.PI);

    const targetSwayX = Math.max(-0.026, Math.min(0.026, -(params.lookDeltaX ?? 0) * 0.48));
    const targetSwayY = Math.max(-0.026, Math.min(0.026, (params.lookDeltaY ?? 0) * 0.48));
    const swayLerp = Math.min(1, dt * 15);
    this.swayX += (targetSwayX - this.swayX) * swayLerp;
    this.swayY += (targetSwayY - this.swayY) * swayLerp;
    const strafeTiltRoll = this.swayX * 1.35;

    // 2. Classic Weapon-Specific Draw/Deploy Choreography & Blade Draw Flip
    let deployX = 0;
    let deployY = 0;
    let deployZ = 0;
    let deployPitch = 0;
    let deployYaw = 0;
    let deployRoll = 0;
    let deployBoltZ = 0;
    let deploySniperLift = 0;
    let deploySniperPull = 0;
    if (params.isDeploying && params.deployProgress < 1) {
      const dp = Math.max(0, Math.min(1, params.deployProgress));
      const rem = 1 - dp;
      const ease = rem * rem;

      if (parts.isKnife) {
        // Authentic blade wrist flip / spin-out into combat slash grip
        if (dp < 0.64) {
          const t = dp / 0.64;
          const invT = 1 - t;
          const s = 1 - invT * invT * invT;
          const arc = Math.sin(t * Math.PI);
          deployX = 0.065 * (1 - s) - 0.022 * arc;
          deployY = -0.175 * (1 - s) + 0.02 * arc;
          deployZ = -0.038 * arc;
          deployRoll = -Math.PI * 1.35 * (1 - s) + arc * 0.35;
          deployPitch = -0.72 * (1 - s) + arc * 0.36;
          deployYaw = 0.46 * arc;
        } else {
          const st = (dp - 0.64) / 0.36;
          const settle = Math.sin(st * Math.PI) * (1 - st);
          deployX = -0.014 * settle;
          deployY = -0.012 * settle;
          deployPitch = 0.085 * settle;
          deployRoll = -0.11 * settle;
        }
      } else if (this.activeId === 'r47') {
        // R-47: subtle side-tilt + charging-handle bolt check & settle
        deployY = -0.21 * ease;
        deployPitch = -0.38 * ease;
        deployRoll = 0.22 * ease;
        deployYaw = -0.12 * ease;
        if (dp > 0.30 && dp < 0.84) {
          const bp = (dp - 0.30) / 0.54;
          const rack = Math.sin(bp * Math.PI);
          deployBoltZ = rack * 0.052;
          deployRoll += rack * 0.16;
          deployYaw -= rack * 0.08;
          if (bp > 0.72) {
            const snap = Math.sin(((bp - 0.72) / 0.28) * Math.PI);
            deployPitch += snap * 0.045;
            deployZ += snap * 0.012;
          }
        }
      } else if (this.activeId === 't16') {
        // T-16: tactical raise + charging-handle pull + forward-assist settle
        deployY = -0.19 * ease;
        deployPitch = -0.34 * ease;
        deployRoll = 0.12 * ease;
        if (dp > 0.28 && dp < 0.74) {
          const bp = (dp - 0.28) / 0.46;
          const rack = Math.sin(bp * Math.PI);
          deployBoltZ = rack * 0.044;
          deployRoll += rack * 0.11;
        } else if (dp >= 0.74 && dp < 0.94) {
          const tp = (dp - 0.74) / 0.20;
          const tap = Math.sin(tp * Math.PI);
          deployY -= tap * 0.012;
          deployZ += tap * 0.014;
          deployRoll -= tap * 0.06;
          deployPitch += tap * 0.03;
        }
      } else if (this.activeId === 'sr338') {
        // SR-338: heavy lift & crisp bolt-handle snap/settle
        deployY = -0.26 * ease;
        deployX = 0.03 * ease;
        deployPitch = -0.48 * ease;
        deployRoll = 0.18 * ease;
        if (dp > 0.36 && dp < 0.88) {
          const bp = (dp - 0.36) / 0.52;
          const snap = Math.sin(bp * Math.PI);
          deploySniperLift = snap * 0.72;
          deploySniperPull =
            bp > 0.25 && bp < 0.75 ? Math.sin(((bp - 0.25) / 0.5) * Math.PI) * 0.45 : 0;
          deployRoll += snap * 0.14;
          deployPitch += snap * 0.055;
        }
      } else if (this.activeId === 'h50') {
        // H-50 Sidearm: quick wrist spin-up / raise & heavy settle
        deployY = -0.21 * ease;
        deployX = 0.042 * ease;
        const spinArc = Math.sin(dp * Math.PI);
        deployPitch = -0.56 * ease + spinArc * 0.34;
        deployRoll = spinArc * 0.92 + 0.12 * ease;
        if (dp > 0.65) {
          const st = (dp - 0.65) / 0.35;
          const settle = Math.sin(st * Math.PI) * (1 - st);
          deployY -= settle * 0.015;
          deployPitch += settle * 0.065;
        }
      } else if (parts.isPistol) {
        // P-45 / P-9: clean tactical raise & settle
        deployY = -0.175 * ease;
        deployPitch = -0.32 * ease;
        deployRoll = 0.09 * ease;
        if (dp > 0.68) {
          const st = (dp - 0.68) / 0.32;
          const settle = Math.sin(st * Math.PI) * (1 - st);
          deployPitch += settle * 0.035;
          deployY -= settle * 0.008;
        }
      } else {
        // Grenades / Breach Charge
        deployY = -0.19 * ease;
        deployPitch = -0.36 * ease;
        deployRoll = 0.11 * ease;
      }
    }

    // 3. Reload multi-stage animation (drop mag -> slap mag in -> bolt/slide rack)
    let reloadPosY = 0;
    let reloadPosZ = 0;
    let reloadRotX = 0;
    let reloadRotY = 0;
    let reloadRotZ = 0;
    let magOffsetY = 0;
    let magOffsetZ = 0;
    let reloadBoltZ = 0;
    let reloadSniperLift = 0;
    let reloadSniperPull = 0;

    if (params.isReloading) {
      const p = Math.max(0, Math.min(1, params.reloadProgress));
      const tiltEnv =
        p < 0.12
          ? Math.sin((p / 0.12) * (Math.PI * 0.5))
          : p > 0.88
          ? Math.sin(((1 - p) / 0.12) * (Math.PI * 0.5))
          : 1;
      reloadRotX = -0.22 * tiltEnv;
      reloadRotY = 0.28 * tiltEnv;
      reloadRotZ = 0.34 * tiltEnv;
      reloadPosY = -0.045 * tiltEnv;
      reloadPosZ = 0.018 * tiltEnv;

      if (p < 0.38) {
        const t = Math.max(0, (p - 0.06) / 0.32);
        magOffsetY = -0.25 * t * t;
        magOffsetZ = 0.034 * t;
        if (p > 0.06 && p < 0.13) {
          const releasePop = Math.sin(((p - 0.06) / 0.07) * Math.PI);
          reloadPosY += releasePop * 0.008;
        }
      } else if (p < 0.72) {
        const t = 1 - (p - 0.38) / 0.34;
        magOffsetY = -0.25 * t * t;
        magOffsetZ = 0.034 * t;
        // Crisp upward slap-in impulse right as mag seats
        if (p > 0.65) {
          const slap = Math.sin(((p - 0.65) / 0.07) * Math.PI);
          reloadPosY += slap * 0.018;
          reloadPosZ -= slap * 0.01;
          reloadRotX += slap * 0.06;
        }
      } else if (p < 0.94) {
        const t = (p - 0.72) / 0.22;
        const rack = Math.sin(t * Math.PI);
        reloadBoltZ = rack * (parts.isPistol ? 0.042 : 0.052);
        reloadRotZ += rack * 0.10;
        reloadPosZ += rack * 0.012;
        if (parts.isSniper) {
          reloadSniperLift = rack * 0.85;
          reloadSniperPull = rack * 0.85;
        }
      }
    }

    // 4. Suppressor attach/detach twist animation
    let suppTiltZ = 0;
    let suppTiltY = 0;
    if (parts.suppressor) {
      const baseSupZ = parts.suppressorBaseZ ?? (parts.isPistol ? -0.23 : -0.545);
      if (params.isTogglingSuppressor) {
        const p = Math.max(0, Math.min(1, params.suppressorProgress));
        const env = Math.sin(p * Math.PI);
        suppTiltZ = 0.25 * env;
        suppTiltY = 0.22 * env;
        parts.suppressor.visible = true;
        const slideFrac = params.silenced ? p : 1 - p;
        parts.suppressor.position.z = baseSupZ - (1 - slideFrac) * 0.13;
        parts.suppressor.rotation.z = slideFrac * Math.PI * 3;
      } else {
        parts.suppressor.visible = params.silenced;
        parts.suppressor.position.z = baseSupZ;
        parts.suppressor.rotation.z = 0;
      }
    }

    // 5. Firing recoil kick, slide/bolt blowback, SR-338 bolt cycle, blade swing
    const kick = Math.min(1.5, params.recoilKick);
    let fireKickZ = kick * 0.052;
    let fireKickY = kick * 0.011;
    let firePitch = kick * 0.105;
    let fireRoll = Math.sin(params.time * 43) * 0.022 * kick;
    let blowbackZ = 0;
    let knifePosX = 0;
    let knifePosY = 0;
    let knifePosZ = 0;
    let knifeRotX = 0;
    let knifeRotY = 0;
    let knifeRotZ = 0;

    const fp = Math.max(0, Math.min(1, params.fireAnimProgress));
    if (fp < 0.98) {
      if (parts.isKnife) {
        const heavy = Boolean(params.meleeHeavy || this.manualShotHeavy);
        if (heavy) {
          // Right-Click Heavy Stab Lunge: crisp wind-up -> explosive forward thrust -> recover
          if (fp < 0.18) {
            const w = Math.sin((fp / 0.18) * (Math.PI * 0.5));
            knifePosZ = 0.048 * w;
            knifePosY = 0.015 * w;
            knifeRotX = 0.26 * w;
            knifeRotZ = -0.24 * w;
          } else if (fp < 0.44) {
            const l = (fp - 0.18) / 0.26;
            const thrust = Math.sin(l * Math.PI * 0.5);
            knifePosZ = 0.048 * (1 - thrust) - 0.26 * thrust;
            knifePosX = -0.075 * thrust;
            knifePosY = 0.015 * (1 - thrust) - 0.028 * thrust;
            knifeRotX = 0.26 * (1 - thrust) - 0.68 * thrust;
            knifeRotY = 0.34 * thrust;
            knifeRotZ = -0.24 * (1 - thrust) + 0.44 * thrust;
          } else {
            const r = (fp - 0.44) / 0.54;
            const ease = (1 - r) * (1 - r);
            knifePosZ = -0.26 * ease;
            knifePosX = -0.075 * ease;
            knifePosY = -0.028 * ease;
            knifeRotX = -0.68 * ease;
            knifeRotY = 0.34 * ease;
            knifeRotZ = 0.44 * ease;
          }
        } else {
          // Left-Click Slash Arc: fast diagonal right-to-left whip -> smooth follow-through
          const slashEnv =
            fp < 0.28
              ? Math.sin((fp / 0.28) * (Math.PI * 0.5))
              : Math.pow(1 - (fp - 0.28) / 0.70, 1.45);
          const windup = fp < 0.12 ? Math.sin((fp / 0.12) * Math.PI) * 0.045 : 0;
          knifePosZ = -0.125 * slashEnv;
          knifePosX = windup - 0.21 * slashEnv;
          knifePosY = -0.045 * slashEnv;
          knifeRotX = -0.22 * slashEnv;
          knifeRotY = 1.12 * slashEnv;
          knifeRotZ = -0.92 * slashEnv;
        }
      } else {
        const snap = fp < 0.22 ? 1 - fp / 0.22 : 0;
        const pulse = snap * snap;
        blowbackZ = pulse * (parts.isPistol ? 0.038 : 0.048);
        fireKickZ += pulse * 0.026;
        firePitch += pulse * (parts.isPistol ? 0.045 : 0.032);
      }
    } else {
      this.manualShotHeavy = false;
    }

    // SR-338 Bolt-Pull Cycle (firing bolt-cycle + deploy/reload bolt-rack)
    if (parts.isSniper && parts.boltHandle) {
      let lift = Math.max(deploySniperLift, reloadSniperLift);
      let pull = Math.max(deploySniperPull, reloadSniperPull);
      if (fp > 0.14 && fp < 0.88) {
        const bp = (fp - 0.14) / 0.74;
        let fireLift = 0;
        let firePull = 0;
        if (bp < 0.22) {
          fireLift = bp / 0.22;
        } else if (bp < 0.52) {
          fireLift = 1;
          firePull = (bp - 0.22) / 0.3;
        } else if (bp < 0.8) {
          fireLift = 1;
          firePull = 1 - (bp - 0.52) / 0.28;
        } else {
          fireLift = 1 - (bp - 0.8) / 0.2;
        }
        lift = Math.max(lift, fireLift);
        pull = Math.max(pull, firePull);
        reloadRotZ += Math.sin(bp * Math.PI) * 0.16;
      }
      parts.boltHandle.rotation.z = lift * 0.95;
      parts.boltHandle.position.z = 0.045 + pull * 0.055;
    }

    const totalBoltZ = blowbackZ + reloadBoltZ + deployBoltZ;
    if (parts.slideOrBolt) {
      if (parts.slideBasePos && parts.slideBackAxis) {
        parts.slideOrBolt.position
          .copy(parts.slideBasePos)
          .addScaledVector(parts.slideBackAxis, totalBoltZ);
      } else {
        const baseSlideZ =
          this.activeId === 'r47'
            ? -0.03
            : this.activeId === 't16'
            ? -0.02
            : this.activeId === 'p45'
            ? -0.06
            : this.activeId === 'p9'
            ? -0.055
            : 0.005;
        parts.slideOrBolt.position.z = baseSlideZ + totalBoltZ;
      }
    }

    if (parts.magazine) {
      if (parts.magBasePos && parts.magDropAxis && parts.magForwardAxis) {
        parts.magazine.position
          .copy(parts.magBasePos)
          .addScaledVector(parts.magDropAxis, magOffsetY)
          .addScaledVector(parts.magForwardAxis, magOffsetZ);
      } else {
        const baseMagY =
          this.activeId === 'r47'
            ? -0.03
            : this.activeId === 't16'
            ? -0.028
            : this.activeId === 'sr338'
            ? -0.038
            : this.activeId === 'p45'
            ? -0.098
            : this.activeId === 'p9'
            ? -0.095
            : -0.105;
        const baseMagZ =
          this.activeId === 'r47'
            ? -0.065
            : this.activeId === 't16'
            ? -0.06
            : this.activeId === 'sr338'
            ? -0.05
            : this.activeId === 'p45' || this.activeId === 'p9'
            ? 0.026
            : 0.032;
        parts.magazine.position.y = baseMagY + magOffsetY;
        parts.magazine.position.z = baseMagZ + magOffsetZ;
      }
    }

    // 6. Breach Charge LED blink
    if (parts.isC4) {
      this.c4LedTimer += dt;
      const blink = Math.sin(this.c4LedTimer * 9.0) > 0;
      this.c4LedMat.color.setHex(blink ? 0xff2a22 : 0x450808);
    }

    // 7. Apply combined rig transform
    this.weaponContainer.position.set(
      parts.basePos.x + bobX + crouchX + this.swayX + deployX + knifePosX,
      parts.basePos.y + bobY + crouchY + landY + this.swayY + deployY + reloadPosY + fireKickY + knifePosY,
      parts.basePos.z + deployZ + reloadPosZ + fireKickZ + knifePosZ
    );
    this.weaponContainer.rotation.set(
      parts.baseRot.x + firePitch + deployPitch + reloadRotX + knifeRotX,
      parts.baseRot.y + deployYaw + reloadRotY + suppTiltY + knifeRotY,
      parts.baseRot.z + bobRoll + crouchRoll + strafeTiltRoll + fireRoll + deployRoll + reloadRotZ + suppTiltZ + knifeRotZ
    );

    // Sync arms cleanly around active weapon origin (0,0,0 inside weaponContainer)
    this.rightArm.group.position.set(
      parts.rightHandTarget.x,
      parts.rightHandTarget.y,
      parts.rightHandTarget.z
    );
    this.rightArm.group.rotation.set(
      parts.rightHandTarget.rx,
      parts.rightHandTarget.ry,
      parts.rightHandTarget.rz
    );

    if (params.isReloading && (parts.isPistol || parts.magazine)) {
      this.leftArm.group.position.set(
        parts.leftHandTarget.x + 0.015,
        parts.leftHandTarget.y + magOffsetY * 0.75,
        parts.leftHandTarget.z + 0.09 + magOffsetZ * 0.75
      );
    } else {
      this.leftArm.group.position.set(
        parts.leftHandTarget.x,
        parts.leftHandTarget.y,
        parts.leftHandTarget.z
      );
    }
    this.leftArm.group.rotation.set(
      parts.leftHandTarget.rx,
      parts.leftHandTarget.ry,
      parts.leftHandTarget.rz
    );

    // 8. Muzzle flash update
    if (this.manualShotTimer > 0) {
      this.manualShotTimer = Math.max(0, this.manualShotTimer - dt);
    }
    const showFlash =
      !parts.isKnife &&
      !parts.isGrenade &&
      !parts.isC4 &&
      !this.silenced &&
      (this.manualShotTimer > 0 || (params.isFiring && fp < 0.32));

    if (showFlash) {
      this.muzzleFlash.visible = true;
      this.muzzleFlash.position.copy(parts.muzzleLocal);
      this.muzzleFlash.rotation.z = (params.time * 97.3) % (Math.PI * 2);
      const flashScale = parts.isSniper ? 1.45 : parts.isPistol ? 0.72 : 1.05;
      this.muzzleFlash.scale.setScalar(flashScale);
    } else {
      this.muzzleFlash.visible = false;
    }
  }
}
