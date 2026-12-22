import * as THREE from 'three';
import { BOMBSITE_A, BOMBSITE_B } from '../map/SunyardMap';
import { RADAR_DOMES, RADAR_RECTS } from '../map/SunyardLayout';

const RADAR_SIZE = 512;

function drawRadarGridAndSites(
  ctx: CanvasRenderingContext2D,
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
): void {
  const spanX = Math.max(0.001, bounds.maxX - bounds.minX);
  const spanZ = Math.max(0.001, bounds.maxZ - bounds.minZ);
  const toPxX = (x: number) => ((x - bounds.minX) / spanX) * RADAR_SIZE;
  const toPxY = (z: number) => ((z - bounds.minZ) / spanZ) * RADAR_SIZE;
  const toPxW = (w: number) => (w / spanX) * RADAR_SIZE;
  const toPxH = (h: number) => (h / spanZ) * RADAR_SIZE;

  // Subtle tactical grid
  ctx.strokeStyle = 'rgba(120, 180, 128, 0.09)';
  ctx.lineWidth = 1;
  for (let i = 64; i < RADAR_SIZE; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, RADAR_SIZE);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(RADAR_SIZE, i);
    ctx.stroke();
  }

  // Bombsite A & B markers
  const drawSite = (
    site: 'A' | 'B',
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number
  ) => {
    const x = toPxX(minX);
    const y = toPxY(minZ);
    const w = toPxW(maxX - minX);
    const h = toPxH(maxZ - minZ);

    ctx.fillStyle = 'rgba(216, 66, 46, 0.22)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(235, 86, 60, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x, y, w, h);

    ctx.font = 'bold 22px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 110, 78, 0.96)';
    ctx.fillText(site, x + w * 0.5, y + h * 0.5);
  };

  drawSite('A', BOMBSITE_A.minX, BOMBSITE_A.maxX, BOMBSITE_A.minZ, BOMBSITE_A.maxZ);
  drawSite('B', BOMBSITE_B.minX, BOMBSITE_B.maxX, BOMBSITE_B.minZ, BOMBSITE_B.maxZ);

  // Subtle radar perimeter border
  ctx.strokeStyle = 'rgba(180, 225, 175, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, RADAR_SIZE - 4, RADAR_SIZE - 4);
}

/**
 * Renders a 1-to-1 orthographic top-down tactical green radar directly from the normalized map scene.
 */
export function createSunyardRadarCanvasFromScene(
  mapGroup: THREE.Object3D,
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  renderer: THREE.WebGLRenderer
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = RADAR_SIZE;
  canvas.height = RADAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D context for radar renderer');
  }

  const centerX = (bounds.minX + bounds.maxX) * 0.5;
  const centerZ = (bounds.minZ + bounds.maxZ) * 0.5;
  const halfW = (bounds.maxX - bounds.minX) * 0.5;
  const halfH = (bounds.maxZ - bounds.minZ) * 0.5;

  const orthoCam = new THREE.OrthographicCamera(
    -halfW,
    halfW,
    halfH,
    -halfH,
    0.5,
    180
  );
  orthoCam.position.set(centerX, 90, centerZ);
  orthoCam.up.set(0, 0, -1);
  orthoCam.lookAt(centerX, 0, centerZ);
  orthoCam.updateMatrixWorld(true);

  const renderTarget = new THREE.WebGLRenderTarget(RADAR_SIZE, RADAR_SIZE, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    depthBuffer: true,
  });

  const tempScene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xffffff, 0x606860, 1.35);
  const dir = new THREE.DirectionalLight(0xffffff, 0.85);
  dir.position.set(18, 60, -12);
  tempScene.add(hemi);
  tempScene.add(dir);

  const prevParent = mapGroup.parent;
  const prevTarget = renderer.getRenderTarget();
  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);
  const prevClearAlpha = renderer.getClearAlpha();

  const pixels = new Uint8Array(RADAR_SIZE * RADAR_SIZE * 4);

  try {
    tempScene.add(mapGroup);
    renderer.setRenderTarget(renderTarget);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(tempScene, orthoCam);
    renderer.readRenderTargetPixels(renderTarget, 0, 0, RADAR_SIZE, RADAR_SIZE, pixels);
  } finally {
    if (prevParent) {
      prevParent.add(mapGroup);
    } else {
      tempScene.remove(mapGroup);
    }
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderTarget.dispose();
  }

  // Tint captured orthographic projection into tactical green radar
  const imgData = ctx.createImageData(RADAR_SIZE, RADAR_SIZE);
  const out = imgData.data;

  for (let py = 0; py < RADAR_SIZE; py++) {
    const srcRow = RADAR_SIZE - 1 - py;
    for (let px = 0; px < RADAR_SIZE; px++) {
      const srcIdx = (srcRow * RADAR_SIZE + px) * 4;
      const dstIdx = (py * RADAR_SIZE + px) * 4;
      const a = pixels[srcIdx + 3];

      if (a < 10) {
        // #0a3812 translucent radar background
        out[dstIdx] = 10;
        out[dstIdx + 1] = 56;
        out[dstIdx + 2] = 18;
        out[dstIdx + 3] = 195;
      } else {
        const lum = (0.299 * pixels[srcIdx] + 0.587 * pixels[srcIdx + 1] + 0.114 * pixels[srcIdx + 2]) / 255;
        const boost = Math.min(1.0, Math.max(0.18, lum * 1.15));
        // Tint toward #4ca85a -> #94df9e
        out[dstIdx] = Math.round(28 + boost * 82);
        out[dstIdx + 1] = Math.round(88 + boost * 138);
        out[dstIdx + 2] = Math.round(42 + boost * 86);
        out[dstIdx + 3] = 225;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  drawRadarGridAndSites(ctx, bounds);
  return canvas;
}

export function createSunyardRadarCanvas(bounds: {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = RADAR_SIZE;
  canvas.height = RADAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D context for radar renderer');
  }

  const spanX = Math.max(0.001, bounds.maxX - bounds.minX);
  const spanZ = Math.max(0.001, bounds.maxZ - bounds.minZ);
  const toPxX = (x: number) => ((x - bounds.minX) / spanX) * RADAR_SIZE;
  const toPxY = (z: number) => ((z - bounds.minZ) / spanZ) * RADAR_SIZE;
  const toPxW = (w: number) => (w / spanX) * RADAR_SIZE;
  const toPxH = (h: number) => (h / spanZ) * RADAR_SIZE;

  ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);
  ctx.fillStyle = 'rgba(10, 56, 18, 0.78)';
  ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);

  for (const r of RADAR_RECTS) {
    if (r.kind !== 'open' && r.kind !== 'elevated' && r.kind !== 'pit') continue;
    const x = toPxX(r.minX);
    const y = toPxY(r.minZ);
    const w = toPxW(r.maxX - r.minX);
    const h = toPxH(r.maxZ - r.minZ);

    ctx.fillStyle =
      r.kind === 'elevated'
        ? 'rgba(128, 214, 142, 0.65)'
        : r.kind === 'pit'
          ? 'rgba(54, 128, 68, 0.55)'
          : 'rgba(76, 168, 90, 0.56)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(180, 232, 188, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
  }

  for (const r of RADAR_RECTS) {
    if (r.kind !== 'tunnel') continue;
    const x = toPxX(r.minX);
    const y = toPxY(r.minZ);
    const w = toPxW(r.maxX - r.minX);
    const h = toPxH(r.maxZ - r.minZ);

    ctx.fillStyle = 'rgba(62, 134, 74, 0.44)';
    ctx.fillRect(x, y, w, h);

    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(196, 238, 198, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  for (const dome of RADAR_DOMES) {
    const cx = toPxX(dome.x);
    const cy = toPxY(dome.z);
    const rad = toPxW(dome.radius);
    ctx.fillStyle = 'rgba(76, 168, 90, 0.25)';
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  drawRadarGridAndSites(ctx, bounds);
  return canvas;
}
