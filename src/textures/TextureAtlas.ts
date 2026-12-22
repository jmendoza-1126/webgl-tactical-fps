import * as THREE from 'three';

export type MapMaterialKey =
  | 'sandstone'
  | 'frieze'
  | 'flagstone'
  | 'sand'
  | 'tunnel'
  | 'crate_pine'
  | 'crate_olive'
  | 'metal_door'
  | 'window_shutter'
  | 'rock'
  | 'dome';

export type DecalKey = 'NORTH_CORNER' | 'SANDLINE' | 'STAY_OUT' | 'SITE_A' | 'SITE_B';

export interface SunyardTextureAtlas {
  materials: Record<MapMaterialKey, THREE.MeshLambertMaterial>;
  decals: Record<DecalKey, THREE.MeshBasicMaterial>;
  dispose: () => void;
}

const TEX_SIZE = 512;

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2i(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function tileableNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const n00 = hash2i(ix, iy, freq, seed);
  const n10 = hash2i(ix + 1, iy, freq, seed);
  const n01 = hash2i(ix, iy + 1, freq, seed);
  const n11 = hash2i(ix + 1, iy + 1, freq, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function tileableFbm(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += tileableNoise(u, v, freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function makeCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D context for texture generation');
  }
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeat: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(4, Math.max(1, anisotropy));
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function drawWrappedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  for (let ox = -TEX_SIZE; ox <= TEX_SIZE; ox += TEX_SIZE) {
    for (let oy = -TEX_SIZE; oy <= TEX_SIZE; oy += TEX_SIZE) {
      const rx = x + ox;
      const ry = y + oy;
      if (rx + w >= 0 && rx <= TEX_SIZE && ry + h >= 0 && ry <= TEX_SIZE) {
        ctx.fillRect(rx, ry, w, h);
      }
    }
  }
}

function applySeamlessNoise(
  ctx: CanvasRenderingContext2D,
  seed: number,
  baseFreq: number,
  contrast: number,
  rBias: number,
  gBias: number,
  bBias: number
): void {
  const img = ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE);
  const data = img.data;
  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const n = tileableFbm(u, v, baseFreq, 4, seed) - 0.5;
      const grain = (hash2i(x, y, TEX_SIZE, seed + 503) - 0.5) * 0.12;
      const delta = (n * contrast + grain * 45);
      const idx = (y * TEX_SIZE + x) * 4;
      data[idx] = clampByte(data[idx] + delta + rBias);
      data[idx + 1] = clampByte(data[idx + 1] + delta + gBias);
      data[idx + 2] = clampByte(data[idx + 2] + delta * 0.85 + bBias);
    }
  }
  ctx.putImageData(img, 0, 0);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function generateSandstoneTexture(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;

  // Weathered warm desert stucco/plaster (#cfb384 - #b39262) with organic mottling,
  // vertical rain/dust weathering streaks near top & bottom, and faint rough-hewn stone patches
  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    // Vertical weathering mask stronger near top (v~0) and bottom (v~1)
    const topWash = Math.exp(-v * 6.5);
    const botWash = Math.exp(-(1 - v) * 5.2);

    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;

      const macro = tileableFbm(u, v, 3, 3, 1103);
      const mid = tileableFbm(u, v, 8, 4, 1187);
      const fine = tileableFbm(u, v, 20, 3, 1259);
      const grain = (hash2i(x, y, TEX_SIZE, 1307) - 0.5) * 0.08;

      // Vertical rain/dust runnels (high-freq in U, stretched in V)
      const streak = tileableFbm(u, v * 0.25, 14, 3, 1409);
      const dirtStreak = (topWash * 0.72 + botWash * 0.95) * smoothstep(0.38, 0.78, streak);

      // Occasional faint rough-hewn exposed stone patches (soft feathered, no Lego grid)
      const patchRaw = tileableFbm(u + macro * 0.08, v + mid * 0.06, 5, 3, 1511);
      const stonePatch = smoothstep(0.62, 0.76, patchRaw);
      const patchRough = (tileableFbm(u, v, 28, 2, 1601) - 0.5) * 0.14 * stonePatch;

      // Subtle hairline stucco crazing
      const craze = Math.abs(tileableFbm(u, v, 12, 2, 1709) - 0.5);
      const hairline = craze < 0.012 ? -0.04 * (1 - craze / 0.012) : 0;

      // Base warm stucco tone mapped cleanly across #b39262..#cfb384
      const tone = 0.56 + (macro - 0.5) * 0.22 + (mid - 0.5) * 0.14 + (fine - 0.5) * 0.08 + grain + patchRough + hairline;
      const shade = tone - dirtStreak * 0.17 - stonePatch * 0.05;

      const idx = (y * TEX_SIZE + x) * 4;
      data[idx] = clampByte(184 + (shade - 0.5) * 92 - stonePatch * 6);
      data[idx + 1] = clampByte(153 + (shade - 0.5) * 82 - stonePatch * 8);
      data[idx + 2] = clampByte(106 + (shade - 0.5) * 66 - stonePatch * 9);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle scattered desert plaster pits & sun-bleached flecks
  const rng = createRng(1811);
  for (let i = 0; i < 360; i++) {
    const px = rng() * TEX_SIZE;
    const py = rng() * TEX_SIZE;
    const w = 1 + rng() * 3.0;
    const h = 1 + rng() * 2.2;
    ctx.fillStyle = rng() > 0.42 ? 'rgba(116, 92, 58, 0.14)' : 'rgba(236, 214, 174, 0.13)';
    drawWrappedRect(ctx, px, py, w, h);
  }
  return canvas;
}

function generateFriezeTexture(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();
  ctx.fillStyle = '#c8aa7b';
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Upper cornice shadow & highlight
  ctx.fillStyle = '#e5cca0';
  ctx.fillRect(0, 0, TEX_SIZE, 34);
  ctx.fillStyle = '#7b6243';
  ctx.fillRect(0, 34, TEX_SIZE, 14);

  // Dentil blocks band
  ctx.fillStyle = '#a8895f';
  ctx.fillRect(0, 48, TEX_SIZE, 64);
  const dentilW = 32;
  for (let x = 0; x < TEX_SIZE; x += dentilW * 2) {
    ctx.fillStyle = '#dfc396';
    ctx.fillRect(x + 2, 54, dentilW - 4, 48);
    ctx.fillStyle = '#6f583a';
    ctx.fillRect(x + 2, 96, dentilW - 4, 8);
  }

  // Deep shadow groove
  ctx.fillStyle = '#665035';
  ctx.fillRect(0, 112, TEX_SIZE, 16);

  // Classical geometric relief meander band
  ctx.fillStyle = '#b49468';
  ctx.fillRect(0, 128, TEX_SIZE, 256);

  const cell = 128;
  for (let x = 0; x < TEX_SIZE; x += cell) {
    // Raised frame
    ctx.fillStyle = '#dfc293';
    ctx.fillRect(x + 10, 144, cell - 20, 224);
    ctx.fillStyle = '#7b6243';
    ctx.fillRect(x + 22, 156, cell - 44, 200);
    ctx.fillStyle = '#caa979';
    ctx.fillRect(x + 30, 164, cell - 60, 184);

    // Carved inner diamond / arabesque motif
    ctx.fillStyle = '#e7cc9f';
    ctx.beginPath();
    ctx.moveTo(x + cell * 0.5, 180);
    ctx.lineTo(x + cell - 38, 256);
    ctx.lineTo(x + cell * 0.5, 332);
    ctx.lineTo(x + 38, 256);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#8b6f4a';
    ctx.beginPath();
    ctx.moveTo(x + cell * 0.5, 206);
    ctx.lineTo(x + cell - 50, 256);
    ctx.lineTo(x + cell * 0.5, 306);
    ctx.lineTo(x + 50, 256);
    ctx.closePath();
    ctx.fill();
  }

  // Lower trim bands
  ctx.fillStyle = '#695338';
  ctx.fillRect(0, 384, TEX_SIZE, 18);
  ctx.fillStyle = '#ddc092';
  ctx.fillRect(0, 402, TEX_SIZE, 44);
  ctx.fillStyle = '#9b7e56';
  ctx.fillRect(0, 446, TEX_SIZE, 66);

  applySeamlessNoise(ctx, 2207, 10, 32, 0, 0, 0);
  return canvas;
}

function generateFlagstoneTexture(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;

  // Toroidal irregular multi-size cobblestones in dusty sand-filled mortar
  const gridN = 7;
  const seedX = new Float32Array(gridN * gridN);
  const seedY = new Float32Array(gridN * gridN);
  const seedWeight = new Float32Array(gridN * gridN);
  const seedTone = new Float32Array(gridN * gridN);
  const seedWarm = new Float32Array(gridN * gridN);

  for (let gy = 0; gy < gridN; gy++) {
    for (let gx = 0; gx < gridN; gx++) {
      const idx = gy * gridN + gx;
      const jx = hash2i(gx, gy, gridN, 3109);
      const jy = hash2i(gx, gy, gridN, 3191);
      // Stagger odd rows slightly + strong jitter for varied slab widths & organic shapes
      const stagger = (gy % 2) * 0.35;
      seedX[idx] = (gx + stagger + 0.16 + jx * 0.68) / gridN;
      seedY[idx] = (gy + 0.16 + jy * 0.68) / gridN;
      // Weight bias varies individual cobble sizes (multi-size slabs)
      seedWeight[idx] = (hash2i(gx, gy, gridN, 3251) - 0.5) * 0.022;
      seedTone[idx] = hash2i(gx, gy, gridN, 3313);
      seedWarm[idx] = hash2i(gx, gy, gridN, 3389);
    }
  }

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;

      // Subtle organic edge warp so cobbles have weathered, non-polygonal soft outlines
      const warpU = (tileableFbm(u, v, 8, 3, 3407) - 0.5) * 0.022;
      const warpV = (tileableFbm(u, v, 8, 3, 3463) - 0.5) * 0.022;
      const wu = ((u + warpU) % 1 + 1) % 1;
      const wv = ((v + warpV) % 1 + 1) % 1;

      const baseGx = Math.floor(wu * gridN);
      const baseGy = Math.floor(wv * gridN);

      let d1 = 999;
      let d2 = 999;
      let bestIdx = 0;
      let bestDy = 0;

      for (let oy = -1; oy <= 1; oy++) {
        const cy = ((baseGy + oy) % gridN + gridN) % gridN;
        for (let ox = -1; ox <= 1; ox++) {
          const cx = ((baseGx + ox) % gridN + gridN) % gridN;
          const sIdx = cy * gridN + cx;

          let dx = wu - seedX[sIdx];
          let dy = wv - seedY[sIdx];
          if (dx > 0.5) dx -= 1;
          if (dx < -0.5) dx += 1;
          if (dy > 0.5) dy -= 1;
          if (dy < -0.5) dy += 1;

          // Slightly wider stones horizontally on average + weighted distance for varied sizes
          const dist = Math.hypot(dx * 0.88, dy * 1.08) - seedWeight[sIdx];
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
            bestIdx = sIdx;
            bestDy = dy;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      const edgeDist = d2 - d1;
      // Soft rounded cobble edge transition into dusty sand-filled mortar (no harsh dark grid)
      const stoneMask = smoothstep(0.015, 0.044, edgeDist);
      const bevelShade = smoothstep(0.015, 0.065, edgeDist);

      const surfaceNoise = tileableFbm(u, v, 10, 4, 3517);
      const microGrain = (hash2i(x, y, TEX_SIZE, 3557) - 0.5) * 0.09;

      // Dusty sand-filled mortar color (~#9e8f77)
      const mortarBase = 0.54 + (surfaceNoise - 0.5) * 0.14 + microGrain * 0.6;
      const mortarR = mortarBase * 184;
      const mortarG = mortarBase * 165;
      const mortarB = mortarBase * 134;

      // Weathered warm grey-tan cobble stone color
      const t = seedTone[bestIdx];
      const w = seedWarm[bestIdx];
      const topHighlight = Math.max(-0.04, Math.min(0.05, -bestDy * 0.45)) * bevelShade;
      const cobbleVal = 0.56 + t * 0.14 + (surfaceNoise - 0.5) * 0.15 + microGrain + topHighlight + bevelShade * 0.05;
      const cobbleR = cobbleVal * (186 + w * 18);
      const cobbleG = cobbleVal * (174 + w * 12);
      const cobbleB = cobbleVal * (152 - w * 6);

      // Dust drifted lightly over stone edges
      const r = mortarR + (cobbleR - mortarR) * stoneMask;
      const g = mortarG + (cobbleG - mortarG) * stoneMask;
      const b = mortarB + (cobbleB - mortarB) * stoneMask;

      const pIdx = (y * TEX_SIZE + x) * 4;
      data[pIdx] = clampByte(r);
      data[pIdx + 1] = clampByte(g);
      data[pIdx + 2] = clampByte(b);
      data[pIdx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function generateSandTexture(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;

  // Dusty packed desert earth with organic wheel/foot traffic ruts, wind ripples & grit
  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const macro = tileableFbm(u, v, 4, 3, 401);
      const fbm = tileableFbm(u, v, 9, 4, 404);
      const ripple = Math.sin((u * 5 + v * 9 + fbm * 1.45) * Math.PI * 2) * 0.5 + 0.5;

      // Winding compacted wheel/foot traffic ruts (tileable across U and V)
      const rutWave = u + Math.sin(v * Math.PI * 2) * 0.06 + (macro - 0.5) * 0.08;
      const rutA = Math.exp(-Math.pow(((((rutWave - 0.34) % 1 + 1.5) % 1) - 0.5) / 0.055, 2));
      const rutB = Math.exp(-Math.pow(((((rutWave - 0.62) % 1 + 1.5) % 1) - 0.5) / 0.065, 2));
      const rutCompaction = (rutA * 0.75 + rutB * 0.65);

      const grit = tileableFbm(u, v, 24, 2, 415);
      const grain = (hash2i(x, y, TEX_SIZE, 409) - 0.5) * 0.12;
      const val =
        0.58 +
        (macro - 0.5) * 0.14 +
        (fbm - 0.5) * 0.18 +
        (ripple - 0.5) * 0.06 * (1 - rutCompaction * 0.65) +
        (grit - 0.5) * 0.08 -
        rutCompaction * 0.085 +
        grain;

      const idx = (y * TEX_SIZE + x) * 4;
      data[idx] = clampByte(val * 266);
      data[idx + 1] = clampByte(val * 227);
      data[idx + 2] = clampByte(val * 166);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Natural grit & pebbles scatter
  const rng = createRng(419);
  for (let i = 0; i < 320; i++) {
    const px = rng() * TEX_SIZE;
    const py = rng() * TEX_SIZE;
    const s = 1 + rng() * 2.6;
    ctx.fillStyle = rng() > 0.45 ? 'rgba(122, 95, 62, 0.24)' : 'rgba(244, 222, 180, 0.20)';
    drawWrappedRect(ctx, px, py, s, s);
  }
  return canvas;
}

function generateTunnelTexture(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();
  const rng = createRng(509);

  // Charcoal-brown mortar
  ctx.fillStyle = '#383029';
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const rows = 8;
  const rowH = TEX_SIZE / rows;
  const mortar = 4;

  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const cols = 4;
    let curX = (r % 2) * 64;
    for (let c = 0; c < cols; c++) {
      const w = c === cols - 1 ? TEX_SIZE - (curX - (r % 2) * 64) : Math.floor(110 + rng() * 36);
      const base = 78 + Math.floor(rng() * 26);
      ctx.fillStyle = `rgb(${clampByte(base + 14)},${clampByte(base + 4)},${clampByte(base - 8)})`;
      drawWrappedRect(ctx, curX + mortar * 0.5, y + mortar * 0.5, w - mortar, rowH - mortar);

      ctx.fillStyle = 'rgba(180, 160, 138, 0.14)';
      drawWrappedRect(ctx, curX + mortar * 0.5, y + mortar * 0.5, w - mortar, 3);
      ctx.fillStyle = 'rgba(20, 16, 12, 0.35)';
      drawWrappedRect(ctx, curX + mortar * 0.5, y + rowH - mortar * 0.5 - 4, w - mortar, 4);

      curX += w;
    }
  }

  applySeamlessNoise(ctx, 5113, 10, 34, 0, 0, 0);
  return canvas;
}

function generateCratePineTexture(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();
  const rng = createRng(601);

  // Pine wood plank base
  ctx.fillStyle = '#b98d51';
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Horizontal planks
  const planks = 6;
  const plankH = TEX_SIZE / planks;
  for (let i = 0; i < planks; i++) {
    const shade = Math.floor((rng() - 0.5) * 18);
    ctx.fillStyle = `rgb(${clampByte(184 + shade)},${clampByte(140 + shade)},${clampByte(80 + shade)})`;
    ctx.fillRect(0, i * plankH + 2, TEX_SIZE, plankH - 4);
    ctx.fillStyle = 'rgba(65, 42, 18, 0.5)';
    ctx.fillRect(0, i * plankH, TEX_SIZE, 2);
  }

  // Wood grain streaks
  for (let i = 0; i < 180; i++) {
    const y = rng() * TEX_SIZE;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(92, 60, 26, 0.14)' : 'rgba(232, 198, 134, 0.12)';
    ctx.fillRect(0, y, TEX_SIZE, 1 + rng() * 2);
  }

  // Diagonal X-brace slats
  const drawBrace = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#5a3d1c';
    ctx.lineWidth = 54;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = '#cfa062';
    ctx.lineWidth = 44;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  };

  drawBrace(36, 36, TEX_SIZE - 36, TEX_SIZE - 36);
  drawBrace(TEX_SIZE - 36, 36, 36, TEX_SIZE - 36);

  // Outer beveled wooden frame
  ctx.fillStyle = '#c89b5d';
  ctx.fillRect(0, 0, TEX_SIZE, 44);
  ctx.fillRect(0, TEX_SIZE - 44, TEX_SIZE, 44);
  ctx.fillRect(0, 0, 44, TEX_SIZE);
  ctx.fillRect(TEX_SIZE - 44, 0, 44, TEX_SIZE);

  ctx.strokeStyle = '#4e3518';
  ctx.lineWidth = 5;
  ctx.strokeRect(44, 44, TEX_SIZE - 88, TEX_SIZE - 88);
  ctx.strokeRect(3, 3, TEX_SIZE - 6, TEX_SIZE - 6);

  // Corner iron brackets + rivets
  const bracket = 58;
  const corners: [number, number][] = [
    [0, 0],
    [TEX_SIZE - bracket, 0],
    [0, TEX_SIZE - bracket],
    [TEX_SIZE - bracket, TEX_SIZE - bracket],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillStyle = '#3d3f42';
    ctx.fillRect(cx, cy, bracket, bracket);
    ctx.strokeStyle = '#1f2124';
    ctx.lineWidth = 3;
    ctx.strokeRect(cx + 2, cy + 2, bracket - 4, bracket - 4);
    ctx.fillStyle = '#8b9096';
    ctx.fillRect(cx + 12, cy + 12, 8, 8);
    ctx.fillRect(cx + bracket - 20, cy + 12, 8, 8);
    ctx.fillRect(cx + 12, cy + bracket - 20, 8, 8);
  }

  return canvas;
}

function generateCrateOliveTexture(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();
  const rng = createRng(701);

  // Olive-drab painted metal/wood base
  ctx.fillStyle = '#58623d';
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Recessed panel
  ctx.fillStyle = '#4b5533';
  ctx.fillRect(42, 42, TEX_SIZE - 84, TEX_SIZE - 84);

  // Horizontal reinforcement ribs
  ctx.fillStyle = '#687349';
  ctx.fillRect(36, 138, TEX_SIZE - 72, 22);
  ctx.fillRect(36, 352, TEX_SIZE - 72, 22);
  ctx.fillStyle = '#333a22';
  ctx.fillRect(36, 160, TEX_SIZE - 72, 6);
  ctx.fillRect(36, 374, TEX_SIZE - 72, 6);

  // Outer heavy frame
  ctx.strokeStyle = '#363d24';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, TEX_SIZE - 8, TEX_SIZE - 8);
  ctx.strokeRect(42, 42, TEX_SIZE - 84, TEX_SIZE - 84);

  // Military stencil lettering
  ctx.save();
  ctx.fillStyle = 'rgba(225, 214, 152, 0.78)';
  ctx.font = 'bold 42px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('7.62MM', TEX_SIZE * 0.5, 240);
  ctx.font = 'bold 30px monospace';
  ctx.fillText('LOT 16-D2  EXP', TEX_SIZE * 0.5, 294);
  ctx.font = 'bold 26px monospace';
  ctx.fillText('HANDLE WITH CARE', TEX_SIZE * 0.5, 330);
  ctx.restore();

  // Scratches & wear
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(32, 36, 22, 0.25)' : 'rgba(130, 140, 96, 0.2)';
    ctx.fillRect(rng() * TEX_SIZE, rng() * TEX_SIZE, 2 + rng() * 16, 2);
  }

  applySeamlessNoise(ctx, 7103, 12, 22, 0, 0, 0);
  return canvas;
}

function generateMetalDoorTexture(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();

  // Dark weathered timber planks
  ctx.fillStyle = '#5d4734';
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const planks = 6;
  const pw = TEX_SIZE / planks;
  for (let i = 0; i < planks; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#68503b' : '#574230';
    ctx.fillRect(i * pw + 2, 0, pw - 4, TEX_SIZE);
    ctx.fillStyle = '#2e2218';
    ctx.fillRect(i * pw, 0, 3, TEX_SIZE);
  }

  // Heavy riveted iron perimeter & cross straps
  const drawIronBar = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = '#3b3e42';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#1e2022';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);
  };

  drawIronBar(0, 0, 36, TEX_SIZE);
  drawIronBar(TEX_SIZE - 36, 0, 36, TEX_SIZE);
  drawIronBar(0, 0, TEX_SIZE, 36);
  drawIronBar(0, TEX_SIZE - 36, TEX_SIZE, 36);
  drawIronBar(0, 110, TEX_SIZE, 34);
  drawIronBar(0, 246, TEX_SIZE, 34);
  drawIronBar(0, 382, TEX_SIZE, 34);

  // Rivets along horizontal iron straps
  for (const ry of [123, 259, 395]) {
    for (let rx = 56; rx < TEX_SIZE - 40; rx += 56) {
      ctx.fillStyle = '#737880';
      ctx.beginPath();
      ctx.arc(rx, ry, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1f2226';
      ctx.beginPath();
      ctx.arc(rx + 1, ry + 1, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Door latch plate
  drawIronBar(TEX_SIZE - 88, 224, 52, 76);
  ctx.fillStyle = '#7c828a';
  ctx.fillRect(TEX_SIZE - 70, 248, 18, 28);

  applySeamlessNoise(ctx, 8111, 10, 24, 0, 0, 0);
  return canvas;
}

function generateWindowShutterTexture(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();

  // Deep interior shadow void
  ctx.fillStyle = '#1a1511';
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Dark wooden outer frame
  ctx.fillStyle = '#473423';
  ctx.fillRect(0, 0, TEX_SIZE, 32);
  ctx.fillRect(0, TEX_SIZE - 32, TEX_SIZE, 32);
  ctx.fillRect(0, 0, 32, TEX_SIZE);
  ctx.fillRect(TEX_SIZE - 32, 0, 32, TEX_SIZE);
  ctx.fillRect(TEX_SIZE * 0.5 - 12, 0, 24, TEX_SIZE);

  // Louvered wooden shutter slats (left & right wings)
  for (const wingX of [36, TEX_SIZE * 0.5 + 16]) {
    const wingW = TEX_SIZE * 0.5 - 52;
    ctx.fillStyle = '#533c29';
    ctx.fillRect(wingX, 36, wingW, TEX_SIZE - 72);

    for (let y = 52; y < TEX_SIZE - 52; y += 22) {
      ctx.fillStyle = '#6c5037';
      ctx.fillRect(wingX + 10, y, wingW - 20, 10);
      ctx.fillStyle = '#241910';
      ctx.fillRect(wingX + 10, y + 10, wingW - 20, 7);
    }

    // Center crossbar
    ctx.fillStyle = '#3f2d1e';
    ctx.fillRect(wingX, TEX_SIZE * 0.5 - 16, wingW, 32);
  }

  applySeamlessNoise(ctx, 9001, 12, 18, 0, 0, 0);
  return canvas;
}

function generateRockTexture(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const strata = Math.sin((v * 14 + tileableFbm(u, v, 4, 3, 1001) * 1.8) * Math.PI * 2);
      const detail = tileableFbm(u, v, 10, 4, 1009);
      const crack = Math.abs(tileableNoise(u, v, 16, 1013) - 0.5);
      const shade = 0.45 + detail * 0.35 + strata * 0.1 + (crack < 0.04 ? -0.18 : 0);

      const idx = (y * TEX_SIZE + x) * 4;
      data[idx] = clampByte(shade * 198);
      data[idx + 1] = clampByte(shade * 136);
      data[idx + 2] = clampByte(shade * 102);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function generateDomeTexture(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();
  ctx.fillStyle = '#d3b88d';
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Subtle horizontal plaster rings
  for (let y = 0; y < TEX_SIZE; y += 64) {
    ctx.fillStyle = 'rgba(130, 104, 70, 0.18)';
    ctx.fillRect(0, y, TEX_SIZE, 4);
    ctx.fillStyle = 'rgba(248, 232, 200, 0.16)';
    ctx.fillRect(0, y + 4, TEX_SIZE, 4);
  }

  applySeamlessNoise(ctx, 12007, 8, 30, 0, 0, 0);
  return canvas;
}

function generateDecalCanvas(key: DecalKey): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas();
  ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
  const rng = createRng(key.charCodeAt(0) * 131 + key.length * 17);

  const spraySpeckles = (cx: number, cy: number, rx: number, ry: number, color: string) => {
    ctx.fillStyle = color;
    for (let i = 0; i < 480; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.pow(rng(), 0.7);
      const px = cx + Math.cos(a) * rx * d;
      const py = cy + Math.sin(a) * ry * d;
      ctx.fillRect(px, py, 1.5 + rng() * 2.5, 1.5 + rng() * 2.5);
    }
  };

  if (key === 'NORTH_CORNER') {
    spraySpeckles(256, 260, 210, 145, 'rgba(30, 18, 12, 0.12)');
    ctx.font = '900 88px Impact, Arial Black, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(182, 32, 24, 0.92)';
    ctx.fillText('NORTH', 256, 218);
    ctx.fillText('CORNER', 256, 314);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(25, 18, 14, 0.85)';
    ctx.strokeText('NORTH', 256, 218);
    ctx.strokeText('CORNER', 256, 314);
  } else if (key === 'SANDLINE') {
    spraySpeckles(256, 256, 220, 110, 'rgba(24, 24, 24, 0.14)');
    ctx.font = '900 76px Impact, Arial Black, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(178, 42, 24, 0.9)';
    ctx.fillText('SANDLINE', 256, 272);
  } else if (key === 'STAY_OUT') {
    spraySpeckles(256, 256, 200, 120, 'rgba(120, 24, 18, 0.12)');
    ctx.strokeStyle = 'rgba(155, 28, 22, 0.86)';
    ctx.lineWidth = 14;
    ctx.strokeRect(48, 110, 416, 292);
    ctx.font = 'bold 76px Impact, Arial Black, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(155, 28, 22, 0.88)';
    ctx.fillText('STAY', 256, 234);
    ctx.fillText('OUT', 256, 336);
  } else {
    const label = key === 'SITE_A' ? 'A' : 'B';
    spraySpeckles(256, 256, 190, 190, 'rgba(150, 26, 20, 0.13)');
    ctx.font = '900 220px Impact, Arial Black, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(172, 28, 22, 0.9)';
    ctx.fillText(label, 256, 282);
    // Directional arrow underneath
    ctx.beginPath();
    ctx.moveTo(116, 372);
    ctx.lineTo(316, 372);
    ctx.lineTo(316, 338);
    ctx.lineTo(412, 394);
    ctx.lineTo(316, 450);
    ctx.lineTo(316, 416);
    ctx.lineTo(116, 416);
    ctx.closePath();
    ctx.fill();
  }

  return canvas;
}

export function createSunyardTextureAtlas(maxAnisotropy: number): SunyardTextureAtlas {
  const textures: THREE.Texture[] = [];

  const makeMat = (canvas: HTMLCanvasElement): THREE.MeshLambertMaterial => {
    const tex = configureTexture(canvas, maxAnisotropy, true);
    textures.push(tex);
    return new THREE.MeshLambertMaterial({
      map: tex,
      vertexColors: true,
    });
  };

  const makeDecalMat = (key: DecalKey): THREE.MeshBasicMaterial => {
    const tex = configureTexture(generateDecalCanvas(key), maxAnisotropy, false);
    textures.push(tex);
    return new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  };

  const materials: Record<MapMaterialKey, THREE.MeshLambertMaterial> = {
    sandstone: makeMat(generateSandstoneTexture()),
    frieze: makeMat(generateFriezeTexture()),
    flagstone: makeMat(generateFlagstoneTexture()),
    sand: makeMat(generateSandTexture()),
    tunnel: makeMat(generateTunnelTexture()),
    crate_pine: makeMat(generateCratePineTexture()),
    crate_olive: makeMat(generateCrateOliveTexture()),
    metal_door: makeMat(generateMetalDoorTexture()),
    window_shutter: makeMat(generateWindowShutterTexture()),
    rock: makeMat(generateRockTexture()),
    dome: makeMat(generateDomeTexture()),
  };

  const decals: Record<DecalKey, THREE.MeshBasicMaterial> = {
    NORTH_CORNER: makeDecalMat('NORTH_CORNER'),
    SANDLINE: makeDecalMat('SANDLINE'),
    STAY_OUT: makeDecalMat('STAY_OUT'),
    SITE_A: makeDecalMat('SITE_A'),
    SITE_B: makeDecalMat('SITE_B'),
  };

  return {
    materials,
    decals,
    dispose: () => {
      for (const tex of textures) tex.dispose();
      for (const mat of Object.values(materials)) mat.dispose();
      for (const mat of Object.values(decals)) mat.dispose();
    },
  };
}
