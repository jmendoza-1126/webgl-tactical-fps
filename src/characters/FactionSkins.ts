import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FactionSkinId } from '../types/character';
import { LoftUvRegion } from './LoftMesh';

export interface FactionSkinUvAtlas {
  torso: LoftUvRegion;
  trousers: LoftUvRegion;
  sleeve: LoftUvRegion;
  forearm: LoftUvRegion;
  head: LoftUvRegion;
  neck: LoftUvRegion;
  gear: LoftUvRegion;
  visor: LoftUvRegion;
  boot: LoftUvRegion;
  glove: LoftUvRegion;
  vestPouch: LoftUvRegion;
  vestArmor: LoftUvRegion;
}

export const SKIN_UV_REGIONS: FactionSkinUvAtlas = {
  torso: { uMin: 0.02, uMax: 0.48, vMin: 0.52, vMax: 0.98 },
  trousers: { uMin: 0.52, uMax: 0.98, vMin: 0.52, vMax: 0.98 },
  sleeve: { uMin: 0.02, uMax: 0.48, vMin: 0.27, vMax: 0.48 },
  forearm: { uMin: 0.02, uMax: 0.48, vMin: 0.02, vMax: 0.23 },
  head: { uMin: 0.52, uMax: 0.98, vMin: 0.28, vMax: 0.49 },
  neck: { uMin: 0.52, uMax: 0.98, vMin: 0.28, vMax: 0.305 },
  gear: { uMin: 0.52, uMax: 0.73, vMin: 0.145, vMax: 0.255 },
  visor: { uMin: 0.77, uMax: 0.98, vMin: 0.145, vMax: 0.255 },
  boot: { uMin: 0.52, uMax: 0.73, vMin: 0.015, vMax: 0.125 },
  glove: { uMin: 0.77, uMax: 0.98, vMin: 0.015, vMax: 0.125 },
  // Sub-regions mapped onto the painted vest pouches & armor of torso
  vestPouch: { uMin: 0.06, uMax: 0.21, vMin: 0.715, vMax: 0.79 },
  vestArmor: { uMin: 0.28, uMax: 0.44, vMin: 0.74, vMax: 0.85 },
};

export interface FactionSkinPalette {
  shirt: string;
  shirtShadow: string;
  trousers: string;
  trousersShadow: string;
  vest: string;
  vestAccent: string;
  pouches: string;
  buckle: string;
  skinTone: string;
  skinShadow: string;
  headgear: string;
  headgearAccent: string;
  visorColor: string;
  visorAccent: string;
  visorEmissive: string;
  visorOpacity: number;
  glove: string;
  gloveAccent: string;
  boot: string;
  bootSole: string;
  camoColor?: string;
  camoColor2?: string;
  hasBalaclava: boolean;
  hasSunglasses: boolean;
  hasBandana: boolean;
  hasHelmet: boolean;
  hasFullVisor: boolean;
  hasRolledSleeves: boolean;
}

export interface FactionSkinBundle {
  id: FactionSkinId;
  palette: FactionSkinPalette;
  texture: THREE.CanvasTexture;
  bodyMaterial: THREE.MeshLambertMaterial;
  headgearMaterial: THREE.MeshLambertMaterial;
  visorMaterial: THREE.MeshPhongMaterial;
  bootMaterial: THREE.MeshLambertMaterial;
  gloveMaterial: THREE.MeshLambertMaterial;
}

export interface SharedWeaponMaterials {
  metal: THREE.MeshLambertMaterial;
  darkPolymer: THREE.MeshLambertMaterial;
  wood: THREE.MeshLambertMaterial;
  olivePolymer: THREE.MeshLambertMaterial;
  brass: THREE.MeshLambertMaterial;
}

const PALETTES: Record<FactionSkinId, FactionSkinPalette> = {
  ATTACKER_02: {
    shirt: '#626e3e',
    shirtShadow: '#46502b',
    trousers: '#bda46e',
    trousersShadow: '#8e784b',
    vest: '#2f3328',
    vestAccent: '#545946',
    pouches: '#8f7d55',
    buckle: '#c4b183',
    skinTone: '#c9936a',
    skinShadow: '#9b6b49',
    headgear: '#586237',
    headgearAccent: '#3d4525',
    visorColor: '#e8961c',
    visorAccent: '#ffd466',
    visorEmissive: '#3b2104',
    visorOpacity: 0.94,
    glove: '#252628',
    gloveAccent: '#3e4044',
    boot: '#3b2e22',
    bootSole: '#161310',
    hasBalaclava: false,
    hasSunglasses: true,
    hasBandana: true,
    hasHelmet: false,
    hasFullVisor: false,
    hasRolledSleeves: true,
  },
  ATTACKER_03: {
    shirt: '#5a683e',
    shirtShadow: '#3f4a2a',
    trousers: '#606d42',
    trousersShadow: '#424c2b',
    vest: '#4a3524',
    vestAccent: '#6e5037',
    pouches: '#5c422c',
    buckle: '#b89a5a',
    skinTone: '#c28d64',
    skinShadow: '#946542',
    headgear: '#b02e26',
    headgearAccent: '#781b15',
    visorColor: '#222222',
    visorAccent: '#555555',
    visorEmissive: '#050505',
    visorOpacity: 0.92,
    glove: '#2c251f',
    gloveAccent: '#4a3e33',
    boot: '#3b2b1e',
    bootSole: '#16120e',
    camoColor: '#363d24',
    camoColor2: '#737d50',
    hasBalaclava: false,
    hasSunglasses: false,
    hasBandana: true,
    hasHelmet: false,
    hasFullVisor: false,
    hasRolledSleeves: true,
  },
  ATTACKER_01: {
    shirt: '#394659',
    shirtShadow: '#26303e',
    trousers: '#64696e',
    trousersShadow: '#45494e',
    vest: '#2b4d7e',
    vestAccent: '#4672b2',
    pouches: '#233d63',
    buckle: '#9cb0c9',
    skinTone: '#be8c66',
    skinShadow: '#906444',
    headgear: '#1e2228',
    headgearAccent: '#121519',
    visorColor: '#1f2326',
    visorAccent: '#4a5258',
    visorEmissive: '#040506',
    visorOpacity: 0.95,
    glove: '#1f2126',
    gloveAccent: '#3a3e47',
    boot: '#1e2024',
    bootSole: '#0f1012',
    hasBalaclava: true,
    hasSunglasses: false,
    hasBandana: false,
    hasHelmet: false,
    hasFullVisor: false,
    hasRolledSleeves: false,
  },
  DEFENDER_02: {
    shirt: '#27497d',
    shirtShadow: '#1a3258',
    trousers: '#264678',
    trousersShadow: '#193054',
    vest: '#1a1e24',
    vestAccent: '#39424f',
    pouches: '#232933',
    buckle: '#a3b1c2',
    skinTone: '#ba8c68',
    skinShadow: '#8d6346',
    headgear: '#213f6e',
    headgearAccent: '#142747',
    visorColor: '#16283d',
    visorAccent: '#6fa8dc',
    visorEmissive: '#060c14',
    visorOpacity: 0.9,
    glove: '#1d2128',
    gloveAccent: '#363c48',
    boot: '#191b20',
    bootSole: '#0d0e10',
    hasBalaclava: true,
    hasSunglasses: false,
    hasBandana: false,
    hasHelmet: true,
    hasFullVisor: true,
    hasRolledSleeves: false,
  },
  DEFENDER_01: {
    shirt: '#2c3846',
    shirtShadow: '#1e2731',
    trousers: '#2b3644',
    trousersShadow: '#1d252f',
    vest: '#1c2026',
    vestAccent: '#3c4552',
    pouches: '#262d36',
    buckle: '#a3b1c2',
    skinTone: '#b88862',
    skinShadow: '#8c6142',
    headgear: '#26313e',
    headgearAccent: '#182028',
    visorColor: '#1a2430',
    visorAccent: '#6fa0c8',
    visorEmissive: '#05080c',
    visorOpacity: 0.9,
    glove: '#1d2126',
    gloveAccent: '#363c46',
    boot: '#191b20',
    bootSole: '#0d0e10',
    hasBalaclava: true,
    hasSunglasses: false,
    hasBandana: false,
    hasHelmet: true,
    hasFullVisor: false,
    hasRolledSleeves: false,
  },
  DEFENDER_03: {
    shirt: '#242930',
    shirtShadow: '#171b20',
    trousers: '#22272e',
    trousersShadow: '#161a1f',
    vest: '#181b20',
    vestAccent: '#353c45',
    pouches: '#20242b',
    buckle: '#9aa4b0',
    skinTone: '#b88862',
    skinShadow: '#8c6142',
    headgear: '#1b1e24',
    headgearAccent: '#101216',
    visorColor: '#142028',
    visorAccent: '#608fa8',
    visorEmissive: '#04080a',
    visorOpacity: 0.92,
    glove: '#181a1e',
    gloveAccent: '#2f333b',
    boot: '#16181c',
    bootSole: '#0a0b0d',
    hasBalaclava: true,
    hasSunglasses: false,
    hasBandana: false,
    hasHelmet: false,
    hasFullVisor: true,
    hasRolledSleeves: false,
  },
  DEFENDER_04: {
    shirt: '#2f3b48',
    shirtShadow: '#202933',
    trousers: '#303942',
    trousersShadow: '#20272e',
    vest: '#1e2228',
    vestAccent: '#3f4754',
    pouches: '#272c34',
    buckle: '#a8b3c0',
    skinTone: '#be8e68',
    skinShadow: '#906646',
    headgear: '#2a343f',
    headgearAccent: '#1a2129',
    visorColor: '#1d2d3d',
    visorAccent: '#82b4dc',
    visorEmissive: '#060c12',
    visorOpacity: 0.88,
    glove: '#1d2025',
    gloveAccent: '#363b44',
    boot: '#191b1f',
    bootSole: '#0c0d10',
    hasBalaclava: true,
    hasSunglasses: false,
    hasBandana: false,
    hasHelmet: true,
    hasFullVisor: true,
    hasRolledSleeves: false,
  },
  ATTACKER_04: {
    shirt: '#cfd4d8',
    shirtShadow: '#9da4aa',
    trousers: '#c4c9cd',
    trousersShadow: '#949aa0',
    vest: '#4a4f54',
    vestAccent: '#6b7278',
    pouches: '#585e64',
    buckle: '#b8bec4',
    skinTone: '#c2906a',
    skinShadow: '#946646',
    headgear: '#d6dade',
    headgearAccent: '#a4aab0',
    visorColor: '#1e2226',
    visorAccent: '#505860',
    visorEmissive: '#040506',
    visorOpacity: 0.94,
    glove: '#282b30',
    gloveAccent: '#42464e',
    boot: '#2c2b29',
    bootSole: '#141312',
    camoColor: '#aeb5bc',
    camoColor2: '#e4e8ec',
    hasBalaclava: true,
    hasSunglasses: false,
    hasBandana: false,
    hasHelmet: false,
    hasFullVisor: false,
    hasRolledSleeves: false,
  },
};

const skinCache = new Map<FactionSkinId, FactionSkinBundle>();
let cachedShadowTexture: THREE.CanvasTexture | null = null;
let cachedWeaponMaterials: SharedWeaponMaterials | null = null;

function hash2D(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

interface CanvasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function uvToRect(region: LoftUvRegion, size = 512): CanvasRect {
  return {
    x: region.uMin * size,
    y: (1 - region.vMax) * size,
    w: (region.uMax - region.uMin) * size,
    h: (region.vMax - region.vMin) * size,
  };
}

function addFabricNoise(
  ctx: CanvasRenderingContext2D,
  rect: CanvasRect,
  seed: number,
  alpha = 0.06
): void {
  const step = 4;
  for (let py = rect.y; py < rect.y + rect.h; py += step) {
    for (let px = rect.x; px < rect.x + rect.w; px += step) {
      const h = hash2D(px, py, seed);
      if (h > 0.62) {
        ctx.fillStyle = `rgba(255,255,255,${(alpha * (h - 0.5)).toFixed(3)})`;
        ctx.fillRect(px, py, step, step);
      } else if (h < 0.35) {
        ctx.fillStyle = `rgba(0,0,0,${(alpha * (0.5 - h)).toFixed(3)})`;
        ctx.fillRect(px, py, step, step);
      }
    }
  }
}

function drawCamoBlotches(
  ctx: CanvasRenderingContext2D,
  rect: CanvasRect,
  camoColor: string,
  seed: number,
  camoColor2?: string
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  ctx.fillStyle = camoColor;
  ctx.globalAlpha = 0.65;
  for (let i = 0; i < 16; i++) {
    const cx = rect.x + hash2D(i, 1, seed) * rect.w;
    const cy = rect.y + hash2D(i, 2, seed) * rect.h;
    const rx = 10 + hash2D(i, 3, seed) * 22;
    const ry = 7 + hash2D(i, 4, seed) * 16;
    const rot = hash2D(i, 5, seed) * Math.PI;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
    ctx.fill();
  }
  if (camoColor2) {
    ctx.fillStyle = camoColor2;
    ctx.globalAlpha = 0.45;
    for (let i = 0; i < 10; i++) {
      const cx = rect.x + hash2D(i + 30, 1, seed) * rect.w;
      const cy = rect.y + hash2D(i + 30, 2, seed) * rect.h;
      const rx = 7 + hash2D(i + 30, 3, seed) * 16;
      const ry = 5 + hash2D(i + 30, 4, seed) * 12;
      const rot = hash2D(i + 30, 5, seed) * Math.PI;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawAmmoPouch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  accent: string,
  buckleColor: string
): void {
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fillRect(x + 2, y + 3, w, h);

  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, w, h);

  // Top flap
  ctx.fillStyle = accent;
  ctx.fillRect(x, y, w, h * 0.38);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(x, y + h * 0.38, w, 2);

  // Snap button / bright buckle
  ctx.fillStyle = buckleColor;
  ctx.beginPath();
  ctx.arc(x + w * 0.5, y + h * 0.3, 2.3, 0, Math.PI * 2);
  ctx.fill();
}

function paintTorso(
  ctx: CanvasRenderingContext2D,
  p: FactionSkinPalette,
  seed: number
): void {
  const r = uvToRect(SKIN_UV_REGIONS.torso);
  ctx.fillStyle = p.shirt;
  ctx.fillRect(r.x, r.y, r.w, r.h);

  if (p.camoColor) {
    drawCamoBlotches(ctx, r, p.camoColor, seed + 1, p.camoColor2);
  }

  // Vertical crease & side ambient shading
  const sideGrad = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y);
  sideGrad.addColorStop(0.0, 'rgba(0,0,0,0.22)');
  sideGrad.addColorStop(0.25, 'rgba(255,255,255,0.06)'); // Front (-Z)
  sideGrad.addColorStop(0.5, 'rgba(0,0,0,0.22)');
  sideGrad.addColorStop(0.75, 'rgba(0,0,0,0.06)'); // Back (+Z)
  sideGrad.addColorStop(1.0, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = sideGrad;
  ctx.fillRect(r.x, r.y, r.w, r.h);

  // Tactical Vest / Plate Carrier (covers middle band, leaving collar & shoulders)
  const vestTop = r.y + r.h * 0.16;
  const vestBot = r.y + r.h * 0.86;
  const vestH = vestBot - vestTop;

  ctx.fillStyle = p.vest;
  ctx.fillRect(r.x, vestTop, r.w, vestH);

  // Shoulder straps & bright buckles up to top of torso
  const frontCx = r.x + r.w * 0.25;
  const backCx = r.x + r.w * 0.75;
  ctx.fillStyle = p.vestAccent;
  ctx.fillRect(frontCx - 30, r.y, 16, vestTop - r.y + 10);
  ctx.fillRect(frontCx + 14, r.y, 16, vestTop - r.y + 10);
  ctx.fillRect(backCx - 28, r.y, 16, vestTop - r.y + 10);
  ctx.fillRect(backCx + 12, r.y, 16, vestTop - r.y + 10);

  // Bright quick-release strap buckles on upper chest
  ctx.fillStyle = p.buckle;
  ctx.fillRect(frontCx - 28, vestTop + 2, 12, 8);
  ctx.fillRect(frontCx + 16, vestTop + 2, 12, 8);

  // Collar / Shirt V-opening on front
  ctx.fillStyle = p.shirtShadow;
  ctx.beginPath();
  ctx.moveTo(frontCx - 16, r.y);
  ctx.lineTo(frontCx + 16, r.y);
  ctx.lineTo(frontCx, vestTop + 14);
  ctx.closePath();
  ctx.fill();

  // Horizontal MOLLE webbing lines across vest
  ctx.fillStyle = 'rgba(0,0,0,0.36)';
  for (let row = 0; row < 4; row++) {
    const wy = vestTop + 18 + row * 28;
    ctx.fillRect(r.x + 4, wy, r.w - 8, 3);
  }

  // Front chest pouches & center zipper
  ctx.fillStyle = '#121417';
  ctx.fillRect(frontCx - 2, vestTop + 14, 4, vestH - 18);
  drawAmmoPouch(ctx, frontCx - 42, vestTop + 58, 22, 42, p.pouches, p.vestAccent, p.buckle);
  drawAmmoPouch(ctx, frontCx - 18, vestTop + 58, 15, 42, p.pouches, p.vestAccent, p.buckle);
  drawAmmoPouch(ctx, frontCx + 4, vestTop + 58, 15, 42, p.pouches, p.vestAccent, p.buckle);
  drawAmmoPouch(ctx, frontCx + 22, vestTop + 58, 22, 42, p.pouches, p.vestAccent, p.buckle);

  // Back plate outline & utility pouch
  ctx.strokeStyle = p.vestAccent;
  ctx.lineWidth = 3;
  ctx.strokeRect(backCx - 34, vestTop + 14, 68, vestH * 0.55);
  drawAmmoPouch(ctx, backCx - 26, vestTop + vestH * 0.62, 52, 34, p.pouches, p.vestAccent, p.buckle);

  // Heavy utility belt & metallic buckle along bottom of torso
  const beltY = r.y + r.h * 0.86;
  ctx.fillStyle = '#1a1b1e';
  ctx.fillRect(r.x, beltY, r.w, r.h * 0.14);
  ctx.fillStyle = p.buckle;
  ctx.fillRect(frontCx - 12, beltY + 4, 24, r.h * 0.14 - 8);
  ctx.fillStyle = '#25282c';
  ctx.fillRect(frontCx - 6, beltY + 8, 12, r.h * 0.14 - 16);

  addFabricNoise(ctx, r, seed + 2, 0.06);
}

function paintTrousers(
  ctx: CanvasRenderingContext2D,
  p: FactionSkinPalette,
  seed: number
): void {
  const r = uvToRect(SKIN_UV_REGIONS.trousers);
  ctx.fillStyle = p.trousers;
  ctx.fillRect(r.x, r.y, r.w, r.h);

  if (p.camoColor) {
    drawCamoBlotches(ctx, r, p.camoColor, seed + 11, p.camoColor2);
  }

  // Seam & crease shadows
  ctx.fillStyle = p.trousersShadow;
  ctx.fillRect(r.x + r.w * 0.24, r.y, 4, r.h);
  ctx.fillRect(r.x + r.w * 0.74, r.y, 4, r.h);

  // Cargo pockets on outer thigh sides
  const pocketY = r.y + r.h * 0.26;
  drawAmmoPouch(ctx, r.x + 2, pocketY, 26, 44, p.trousersShadow, p.trousers, p.buckle);
  drawAmmoPouch(ctx, r.x + r.w - 28, pocketY, 26, 44, p.trousersShadow, p.trousers, p.buckle);
  drawAmmoPouch(ctx, r.x + r.w * 0.5 - 18, pocketY, 36, 44, p.trousersShadow, p.trousers, p.buckle);

  // Tactical kneepads + straps (high contrast on armored factions)
  const kneeY = r.y + r.h * 0.54;
  ctx.fillStyle = p.hasHelmet || p.hasBalaclava ? '#16191e' : p.trousersShadow;
  ctx.fillRect(r.x + r.w * 0.15, kneeY, r.w * 0.20, 38);
  ctx.strokeStyle = p.hasHelmet || p.hasBalaclava ? p.vestAccent : 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(r.x + r.w * 0.15, kneeY, r.w * 0.20, 38);
  ctx.fillStyle = '#1b1d20';
  ctx.fillRect(r.x, kneeY + 8, r.w, 4);
  ctx.fillRect(r.x, kneeY + 26, r.w, 4);

  // Leg holster / thigh straps
  ctx.fillStyle = '#191b1e';
  ctx.fillRect(r.x, r.y + r.h * 0.20, r.w, 6);
  ctx.fillRect(r.x, r.y + r.h * 0.34, r.w, 6);
  ctx.fillStyle = p.buckle;
  ctx.fillRect(r.x + r.w * 0.22, r.y + r.h * 0.20, 8, 6);
  ctx.fillRect(r.x + r.w * 0.22, r.y + r.h * 0.34, 8, 6);

  addFabricNoise(ctx, r, seed + 12, 0.055);
}

function paintSleeve(
  ctx: CanvasRenderingContext2D,
  p: FactionSkinPalette,
  seed: number
): void {
  const r = uvToRect(SKIN_UV_REGIONS.sleeve);
  ctx.fillStyle = p.shirt;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  if (p.camoColor) {
    drawCamoBlotches(ctx, r, p.camoColor, seed + 21, p.camoColor2);
  }

  // Shoulder pad or tactical unit patch
  ctx.fillStyle = p.hasHelmet ? p.vest : p.shirtShadow;
  ctx.fillRect(r.x, r.y, r.w, r.h * 0.30);
  if (p.hasHelmet) {
    ctx.fillStyle = p.vestAccent;
    ctx.fillRect(r.x, r.y + r.h * 0.26, r.w, 4);
  }

  if (p.hasRolledSleeves) {
    // Rolled cuff + bare tanned bicep lower edge
    ctx.fillStyle = p.shirtShadow;
    ctx.fillRect(r.x, r.y + r.h * 0.58, r.w, r.h * 0.16);
    ctx.fillStyle = p.skinTone;
    ctx.fillRect(r.x, r.y + r.h * 0.74, r.w, r.h * 0.26);
  } else {
    // Elbow reinforcement pad
    ctx.fillStyle = p.vest;
    ctx.fillRect(r.x + r.w * 0.55, r.y + r.h * 0.70, r.w * 0.35, r.h * 0.26);
  }

  addFabricNoise(ctx, r, seed + 22, 0.055);
}

function paintForearm(
  ctx: CanvasRenderingContext2D,
  p: FactionSkinPalette,
  seed: number
): void {
  const r = uvToRect(SKIN_UV_REGIONS.forearm);
  if (p.hasRolledSleeves) {
    ctx.fillStyle = p.skinTone;
    ctx.fillRect(r.x, r.y, r.w, r.h);

    // Subtle muscle shadow & tactical watchband near wrist
    ctx.fillStyle = p.skinShadow;
    ctx.fillRect(r.x, r.y, r.w, 12);
    ctx.fillStyle = '#1e2024';
    ctx.fillRect(r.x, r.y + r.h * 0.72, r.w, 12);
    ctx.fillStyle = p.buckle;
    ctx.fillRect(r.x + r.w * 0.22, r.y + r.h * 0.73, 14, 10);
  } else {
    ctx.fillStyle = p.shirt;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    if (p.camoColor) {
      drawCamoBlotches(ctx, r, p.camoColor, seed + 31, p.camoColor2);
    }
    ctx.fillStyle = p.shirtShadow;
    ctx.fillRect(r.x, r.y + r.h * 0.78, r.w, r.h * 0.22);
  }

  addFabricNoise(ctx, r, seed + 32, 0.045);
}

function paintHead(
  ctx: CanvasRenderingContext2D,
  p: FactionSkinPalette,
  seed: number
): void {
  const r = uvToRect(SKIN_UV_REGIONS.head);
  const frontCx = r.x + r.w * 0.25;

  // Base face skin or balaclava
  ctx.fillStyle = p.hasBalaclava ? p.headgear : p.skinTone;
  ctx.fillRect(r.x, r.y, r.w, r.h);

  // Subtle jaw / neck shadow at bottom (also mapped cleanly by SKIN_UV_REGIONS.neck)
  ctx.fillStyle = p.hasBalaclava ? p.headgearAccent : p.skinShadow;
  ctx.fillRect(r.x, r.y + r.h * 0.85, r.w, r.h * 0.15);

  if (p.hasBalaclava) {
    // Eye slit showing skin & focused eyes on front (-Z -> uFrac = 0.25)
    const slitY = r.y + r.h * 0.42;
    ctx.fillStyle = p.skinTone;
    ctx.beginPath();
    ctx.ellipse(frontCx, slitY, 27, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Balaclava stitch line down nose/chin
    ctx.strokeStyle = p.headgearAccent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(frontCx, slitY + 12);
    ctx.lineTo(frontCx, r.y + r.h);
    ctx.stroke();
  } else {
    // Hair / bandana top & back
    ctx.fillStyle = p.hasBandana ? p.headgear : '#2b221b';
    ctx.fillRect(r.x, r.y, r.w, r.h * 0.34);

    if (p.hasBandana) {
      ctx.fillStyle = p.headgearAccent;
      ctx.fillRect(r.x, r.y + r.h * 0.27, r.w, 6);
    }

    // Back hair below bandana
    ctx.fillStyle = '#261e18';
    ctx.fillRect(r.x + r.w * 0.56, r.y + r.h * 0.34, r.w * 0.38, r.h * 0.46);

    // Nose shadow & rugged stubble/mouth
    const eyeY = r.y + r.h * 0.48;
    ctx.fillStyle = p.skinShadow;
    ctx.fillRect(frontCx - 3, eyeY + 4, 6, 15);
    ctx.fillStyle = 'rgba(35,24,18,0.5)';
    ctx.fillRect(frontCx - 13, eyeY + 24, 26, 6);
  }

  // Eyes / Brow on front
  const eyeY = r.y + r.h * 0.44;
  ctx.fillStyle = '#181412';
  ctx.fillRect(frontCx - 18, eyeY - 6, 13, 4);
  ctx.fillRect(frontCx + 5, eyeY - 6, 13, 4);

  ctx.fillStyle = '#ebe2d8';
  ctx.fillRect(frontCx - 15, eyeY, 8, 4);
  ctx.fillRect(frontCx + 7, eyeY, 8, 4);
  ctx.fillStyle = '#1a1714';
  ctx.fillRect(frontCx - 12, eyeY, 4, 4);
  ctx.fillRect(frontCx + 10, eyeY, 4, 4);

  addFabricNoise(ctx, r, seed + 42, 0.04);
}

function paintGear(
  ctx: CanvasRenderingContext2D,
  p: FactionSkinPalette,
  seed: number
): void {
  const r = uvToRect(SKIN_UV_REGIONS.gear);
  ctx.fillStyle = p.headgear;
  ctx.fillRect(r.x, r.y, r.w, r.h);

  if (p.hasHelmet) {
    if (p.camoColor) {
      drawCamoBlotches(ctx, r, p.camoColor, seed + 51, p.camoColor2);
    }
    // Helmet strap band + cat-eye reflective tabs at back + dark rim
    ctx.fillStyle = p.headgearAccent;
    ctx.fillRect(r.x, r.y + r.h * 0.72, r.w, r.h * 0.28);
    ctx.fillStyle = '#1a1d22';
    ctx.fillRect(r.x, r.y + r.h * 0.56, r.w, 6);
    // Front NVG mount / rim highlight
    const frontCx = r.x + r.w * 0.25;
    const backCx = r.x + r.w * 0.75;
    ctx.fillStyle = p.buckle;
    ctx.fillRect(frontCx - 5, r.y + r.h * 0.48, 10, 10);
    // Cat-eye tabs on back of helmet band
    ctx.fillStyle = '#bfc8d4';
    ctx.fillRect(backCx - 10, r.y + r.h * 0.56, 6, 5);
    ctx.fillRect(backCx + 4, r.y + r.h * 0.56, 6, 5);
  } else {
    // Bandana / headscarf folds & woven trim
    ctx.fillStyle = p.headgearAccent;
    ctx.fillRect(r.x, r.y + r.h * 0.74, r.w, r.h * 0.26);
    ctx.fillRect(r.x, r.y + r.h * 0.26, r.w, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(r.x, r.y + r.h * 0.48, r.w, 3);
  }

  addFabricNoise(ctx, r, seed + 52, 0.055);
}

function paintVisor(
  ctx: CanvasRenderingContext2D,
  p: FactionSkinPalette
): void {
  const r = uvToRect(SKIN_UV_REGIONS.visor);

  // Dark frame / strap background
  ctx.fillStyle = '#14161a';
  ctx.fillRect(r.x, r.y, r.w, r.h);

  // Tinted lens gradient across the front (-Z -> uFrac = 0.25) and side wrap
  const grad = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
  grad.addColorStop(0.0, p.visorAccent);
  grad.addColorStop(0.42, p.visorColor);
  grad.addColorStop(1.0, '#10141a');
  ctx.fillStyle = grad;
  ctx.fillRect(r.x + 2, r.y + 6, r.w - 4, r.h - 12);

  // Specular highlight streaks for crisp reflective lens look
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x + 2, r.y + 6, r.w - 4, r.h - 12);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.08, r.y + r.h);
  ctx.lineTo(r.x + r.w * 0.24, r.y);
  ctx.lineTo(r.x + r.w * 0.34, r.y);
  ctx.lineTo(r.x + r.w * 0.18, r.y + r.h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255,250,235,0.22)';
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.37, r.y + r.h);
  ctx.lineTo(r.x + r.w * 0.44, r.y);
  ctx.lineTo(r.x + r.w * 0.48, r.y);
  ctx.lineTo(r.x + r.w * 0.41, r.y + r.h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function paintBoot(
  ctx: CanvasRenderingContext2D,
  p: FactionSkinPalette,
  seed: number
): void {
  const r = uvToRect(SKIN_UV_REGIONS.boot);
  const frontCx = r.x + r.w * 0.25;

  // Leather upper
  ctx.fillStyle = p.boot;
  ctx.fillRect(r.x, r.y, r.w, r.h);

  // Padded ankle collar at top
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(r.x, r.y, r.w, r.h * 0.16);

  // Thick treaded rubber outsole at bottom (vMin -> bottom of canvas rect)
  const soleY = r.y + r.h * 0.74;
  ctx.fillStyle = p.bootSole;
  ctx.fillRect(r.x, soleY, r.w, r.h * 0.26);
  // Crisp welt stitch line above sole
  ctx.fillStyle = p.buckle;
  ctx.fillRect(r.x, soleY - 2, r.w, 2);

  // Front lace tongue & criss-cross laces
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(frontCx - 8, r.y + r.h * 0.14, 16, r.h * 0.50);
  ctx.fillStyle = '#9e9788';
  for (let i = 0; i < 4; i++) {
    const ly = r.y + r.h * (0.20 + i * 0.11);
    ctx.fillRect(frontCx - 6, ly, 12, 2);
  }

  addFabricNoise(ctx, r, seed + 62, 0.05);
}

function paintGlove(
  ctx: CanvasRenderingContext2D,
  p: FactionSkinPalette,
  seed: number
): void {
  const r = uvToRect(SKIN_UV_REGIONS.glove);

  // Tactical glove base
  ctx.fillStyle = p.glove;
  ctx.fillRect(r.x, r.y, r.w, r.h);

  // Velcro wrist strap at top
  ctx.fillStyle = p.gloveAccent;
  ctx.fillRect(r.x, r.y, r.w, r.h * 0.22);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(r.x, r.y + r.h * 0.22, r.w, 2);

  // Armored knuckle ridge across middle
  ctx.fillStyle = p.gloveAccent;
  ctx.fillRect(r.x, r.y + r.h * 0.42, r.w, r.h * 0.16);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(r.x, r.y + r.h * 0.42, r.w, 2);

  // Fingers: bare fingertips for rolled-sleeve T models, full tactical leather for others
  const fingerY = r.y + r.h * 0.68;
  if (p.hasRolledSleeves) {
    ctx.fillStyle = p.skinTone;
    ctx.fillRect(r.x, fingerY, r.w, r.h * 0.32);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  for (let i = 1; i <= 5; i++) {
    const fx = r.x + (r.w * i) / 6;
    ctx.fillRect(fx, fingerY, 2, r.h * 0.32);
  }

  addFabricNoise(ctx, r, seed + 72, 0.05);
}

function createFactionTexture(
  skinId: FactionSkinId,
  palette: FactionSkinPalette,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2D context for faction skin texture.');
  }

  // Neutral dark base to avoid mip bleeding between regions
  ctx.fillStyle = '#1c1e22';
  ctx.fillRect(0, 0, 512, 512);

  const seed =
    skinId.charCodeAt(0) * 17 +
    skinId.charCodeAt(skinId.length - 1) * 31 +
    skinId.length * 7;

  paintTorso(ctx, palette, seed);
  paintTrousers(ctx, palette, seed);
  paintSleeve(ctx, palette, seed);
  paintForearm(ctx, palette, seed);
  paintHead(ctx, palette, seed);
  paintGear(ctx, palette, seed);
  paintVisor(ctx, palette);
  paintBoot(ctx, palette, seed);
  paintGlove(ctx, palette, seed);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = Math.min(4, maxAnisotropy);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  return texture;
}

/**
 * Returns a cached 512x512 procedural CanvasTexture and Material bundle for the requested Sandline Tactical faction skin.
 */
export function getFactionSkinBundle(
  skinId: FactionSkinId,
  maxAnisotropy = 4
): FactionSkinBundle {
  const existing = skinCache.get(skinId);
  if (existing) {
    return existing;
  }

  const palette = PALETTES[skinId];
  const texture = createFactionTexture(skinId, palette, maxAnisotropy);

  const bodyMaterial = new THREE.MeshLambertMaterial({
    map: texture,
    emissive: 0x0e0f12,
  });

  const bundle: FactionSkinBundle = {
    id: skinId,
    palette,
    texture,
    bodyMaterial,
    headgearMaterial: bodyMaterial,
    visorMaterial: new THREE.MeshPhongMaterial({
      color: palette.visorColor,
      emissive: palette.visorEmissive,
      specular: 0xffe4b5,
      shininess: 65,
      transparent: palette.visorOpacity < 1,
      opacity: palette.visorOpacity,
    }),
    bootMaterial: bodyMaterial,
    gloveMaterial: bodyMaterial,
  };

  skinCache.set(skinId, bundle);
  return bundle;
}

/**
 * Cached shared materials for third-person weapon visuals.
 */
export function getSharedWeaponMaterials(): SharedWeaponMaterials {
  if (cachedWeaponMaterials) {
    return cachedWeaponMaterials;
  }
  cachedWeaponMaterials = {
    metal: new THREE.MeshLambertMaterial({ color: 0x2e3238 }),
    darkPolymer: new THREE.MeshLambertMaterial({ color: 0x1b1d20 }),
    wood: new THREE.MeshLambertMaterial({ color: 0x734623 }),
    olivePolymer: new THREE.MeshLambertMaterial({ color: 0x455436 }),
    brass: new THREE.MeshLambertMaterial({ color: 0x8f7c46 }),
  };
  return cachedWeaponMaterials;
}

/**
 * Generates and caches a soft radial-gradient ground blob shadow texture (zero runtime shadowMap).
 */
export function getGroundShadowTexture(): THREE.CanvasTexture {
  if (cachedShadowTexture) {
    return cachedShadowTexture;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2D context for ground blob shadow.');
  }

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(16, 12, 8, 0.56)');
  grad.addColorStop(0.45, 'rgba(16, 12, 8, 0.34)');
  grad.addColorStop(0.8, 'rgba(16, 12, 8, 0.10)');
  grad.addColorStop(1.0, 'rgba(16, 12, 8, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  cachedShadowTexture = tex;
  return tex;
}

const ALL_SKIN_IDS: readonly FactionSkinId[] = [
  'DEFENDER_01',
  'DEFENDER_02',
  'DEFENDER_03',
  'DEFENDER_04',
  'ATTACKER_01',
  'ATTACKER_02',
  'ATTACKER_03',
  'ATTACKER_04',
];

const skinToGlbNode = new Map<FactionSkinId, string>();

const TARGET_CHARACTER_HEIGHT = 1.75;
const preloadedModelTemplates = new Map<string, THREE.Group>();
const preloadedArticulatedTemplates = new Map<string, ArticulatedSkinTemplate>();
let preloadPromise: Promise<void> | null = null;

export type ArticulatedPartName =
  | 'torso'
  | 'head'
  | 'upperArmR'
  | 'upperArmL'
  | 'forearmR'
  | 'forearmL'
  | 'thighR'
  | 'thighL'
  | 'shinR'
  | 'shinL';

export interface ArticulatedCharacterRig {
  root: THREE.Group;
  pelvisPivot: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  shoulderRPivot: THREE.Group;
  elbowRPivot: THREE.Group;
  shoulderLPivot: THREE.Group;
  elbowLPivot: THREE.Group;
  hipRPivot: THREE.Group;
  kneeRPivot: THREE.Group;
  hipLPivot: THREE.Group;
  kneeLPivot: THREE.Group;
}

interface PartGeoEntry {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshLambertMaterial;
}

type ArticulatedSkinTemplate = Record<ArticulatedPartName, PartGeoEntry[]>;

const PART_PIVOTS: Record<ArticulatedPartName, readonly [number, number, number]> = {
  torso: [0, 0.78, 0],
  head: [0, 1.43, 0],
  upperArmR: [0.20, 1.38, 0],
  upperArmL: [-0.20, 1.38, 0],
  forearmR: [0.43, 1.37, 0],
  forearmL: [-0.43, 1.37, 0],
  thighR: [0.10, 0.80, 0],
  thighL: [-0.10, 0.80, 0],
  shinR: [0.10, 0.44, 0],
  shinL: [-0.10, 0.44, 0],
};

function classifyTrianglePart(cx: number, cy: number): ArticulatedPartName {
  const absX = Math.abs(cx);

  // Head & neck (including wide helmet rims above y=1.52)
  if ((cy > 1.44 && absX <= 0.18) || (cy > 1.52 && absX <= 0.25)) {
    return 'head';
  }

  // Arms in T-pose (y: 1.05..1.52, or slightly below 1.05 for holsters/hands > 0.90)
  if (cy >= 1.05 && cy <= 1.52) {
    if (absX > 0.44) {
      return cx >= 0 ? 'forearmR' : 'forearmL';
    }
    if (absX > 0.21) {
      return cx >= 0 ? 'upperArmR' : 'upperArmL';
    }
  }

  // Torso (pelvis & chest)
  if (cy >= 0.78 && cy <= 1.44 && absX <= 0.21) {
    return 'torso';
  }

  // Thighs
  if (cy >= 0.44 && cy < 0.78) {
    return cx >= 0 ? 'thighR' : 'thighL';
  }

  // Shins & boots
  if (cy < 0.44) {
    return cx >= 0 ? 'shinR' : 'shinL';
  }

  // Boundary fallbacks so no triangles are ever dropped
  if (cy > 1.44) {
    if (absX > 0.44) return cx >= 0 ? 'forearmR' : 'forearmL';
    if (absX > 0.21) return cx >= 0 ? 'upperArmR' : 'upperArmL';
    return 'head';
  }
  if (cy >= 0.90) {
    if (absX > 0.44) return cx >= 0 ? 'forearmR' : 'forearmL';
    if (absX > 0.21) return cx >= 0 ? 'upperArmR' : 'upperArmL';
  }
  return 'torso';
}

interface PartBucket {
  material: THREE.MeshLambertMaterial;
  positions: number[];
  normals: number[];
  uvs: number[];
}

function buildArticulatedTemplate(modelRoot: THREE.Group): ArticulatedSkinTemplate {
  modelRoot.updateMatrixWorld(true);

  const buckets: Record<ArticulatedPartName, Map<THREE.MeshLambertMaterial, PartBucket>> = {
    torso: new Map(),
    head: new Map(),
    upperArmR: new Map(),
    upperArmL: new Map(),
    forearmR: new Map(),
    forearmL: new Map(),
    thighR: new Map(),
    thighL: new Map(),
    shinR: new Map(),
    shinL: new Map(),
  };

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const n0 = new THREE.Vector3();
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fallbackNormal = new THREE.Vector3();

  const pushTri = (
    part: ArticulatedPartName,
    mat: THREE.MeshLambertMaterial,
    u0: number,
    w0: number,
    u1: number,
    w1: number,
    u2: number,
    w2: number
  ): void => {
    let bucket = buckets[part].get(mat);
    if (!bucket) {
      bucket = { material: mat, positions: [], normals: [], uvs: [] };
      buckets[part].set(mat, bucket);
    }
    const [px, py, pz] = PART_PIVOTS[part];
    bucket.positions.push(
      v0.x - px, v0.y - py, v0.z - pz,
      v1.x - px, v1.y - py, v1.z - pz,
      v2.x - px, v2.y - py, v2.z - pz
    );
    bucket.normals.push(
      n0.x, n0.y, n0.z,
      n1.x, n1.y, n1.z,
      n2.x, n2.y, n2.z
    );
    bucket.uvs.push(u0, w0, u1, w1, u2, w2);
  };

  modelRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) {
      return;
    }
    const geo = mesh.geometry;
    const posAttr = geo.getAttribute('position');
    if (!posAttr) {
      return;
    }
    const normAttr = geo.getAttribute('normal');
    const uvAttr = geo.getAttribute('uv');
    const index = geo.getIndex();
    const totalIndices = index ? index.count : posAttr.count;

    const groups =
      Array.isArray(mesh.material) && geo.groups.length > 0
        ? geo.groups
        : [{ start: 0, count: totalIndices, materialIndex: 0 }];

    const worldMat = mesh.matrixWorld;

    for (let g = 0; g < groups.length; g++) {
      const grp = groups[g];
      const rawMat = Array.isArray(mesh.material)
        ? mesh.material[grp.materialIndex ?? 0] ?? mesh.material[0]
        : mesh.material;
      const mat = rawMat as THREE.MeshLambertMaterial;
      if (!mat) {
        continue;
      }

      const end = Math.min(grp.start + grp.count, totalIndices);
      for (let idx = grp.start; idx + 2 < end; idx += 3) {
        const i0 = index ? index.getX(idx) : idx;
        const i1 = index ? index.getX(idx + 1) : idx + 1;
        const i2 = index ? index.getX(idx + 2) : idx + 2;

        v0.fromBufferAttribute(posAttr, i0).applyMatrix4(worldMat);
        v1.fromBufferAttribute(posAttr, i1).applyMatrix4(worldMat);
        v2.fromBufferAttribute(posAttr, i2).applyMatrix4(worldMat);

        if (normAttr) {
          n0.fromBufferAttribute(normAttr, i0).transformDirection(worldMat);
          n1.fromBufferAttribute(normAttr, i1).transformDirection(worldMat);
          n2.fromBufferAttribute(normAttr, i2).transformDirection(worldMat);
        } else {
          e1.subVectors(v1, v0);
          e2.subVectors(v2, v0);
          fallbackNormal.crossVectors(e1, e2).normalize();
          n0.copy(fallbackNormal);
          n1.copy(fallbackNormal);
          n2.copy(fallbackNormal);
        }

        const u0 = uvAttr ? uvAttr.getX(i0) : 0;
        const w0 = uvAttr ? uvAttr.getY(i0) : 0;
        const u1 = uvAttr ? uvAttr.getX(i1) : 0;
        const w1 = uvAttr ? uvAttr.getY(i1) : 0;
        const u2 = uvAttr ? uvAttr.getX(i2) : 0;
        const w2 = uvAttr ? uvAttr.getY(i2) : 0;

        const cx = (v0.x + v1.x + v2.x) / 3;
        const cy = (v0.y + v1.y + v2.y) / 3;
        const part = classifyTrianglePart(cx, cy);

        pushTri(part, mat, u0, w0, u1, w1, u2, w2);
      }
    }
  });

  const template = {} as ArticulatedSkinTemplate;
  const partNames = Object.keys(PART_PIVOTS) as ArticulatedPartName[];
  for (let i = 0; i < partNames.length; i++) {
    const part = partNames[i];
    const entries: PartGeoEntry[] = [];
    for (const bucket of buckets[part].values()) {
      if (bucket.positions.length === 0) {
        continue;
      }
      const partGeo = new THREE.BufferGeometry();
      partGeo.setAttribute('position', new THREE.Float32BufferAttribute(bucket.positions, 3));
      partGeo.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.normals, 3));
      partGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uvs, 2));
      partGeo.computeBoundingSphere();
      entries.push({ geometry: partGeo, material: bucket.material });
    }
    template[part] = entries;
  }

  return template;
}

function upgradeCharacterMaterial(
  srcMat: THREE.Material,
  matCache: Map<THREE.Material, THREE.MeshLambertMaterial>,
  maxAnisotropy: number
): THREE.MeshLambertMaterial {
  const existing = matCache.get(srcMat);
  if (existing) {
    return existing;
  }

  const std = srcMat as THREE.MeshStandardMaterial;
  const map = std.map ?? null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.anisotropy = Math.min(4, maxAnisotropy);
    map.needsUpdate = true;
  }

  const lambert = new THREE.MeshLambertMaterial({
    map,
    color: map ? 0xffffff : (std.color ? std.color.clone() : 0xcccccc),
    emissive: 0x0e0f12,
    side: std.side ?? THREE.FrontSide,
    transparent: std.transparent ?? false,
    opacity: std.opacity ?? 1,
    alphaTest: std.alphaTest ?? 0,
  });

  matCache.set(srcMat, lambert);
  return lambert;
}

function normalizeCharacterSubtree(
  srcNode: THREE.Object3D,
  matCache: Map<THREE.Material, THREE.MeshLambertMaterial>,
  maxAnisotropy: number
): THREE.Group {
  const extracted = srcNode.clone(true);
  // Remove Sketchfab lineup world X/Z translation so model sits at origin
  extracted.position.set(0, 0, 0);

  extracted.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) {
      return;
    }
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) =>
        upgradeCharacterMaterial(m, matCache, maxAnisotropy)
      );
    } else if (mesh.material) {
      mesh.material = upgradeCharacterMaterial(mesh.material, matCache, maxAnisotropy);
    }
  });

  const offsetGroup = new THREE.Group();
  offsetGroup.add(extracted);
  offsetGroup.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(offsetGroup);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const scale = size.y > 0.001 ? TARGET_CHARACTER_HEIGHT / size.y : 1;
  offsetGroup.scale.setScalar(scale);
  offsetGroup.position.set(
    -center.x * scale,
    -box.min.y * scale,
    -center.z * scale
  );

  // All 8 character models face +Z; rotate 180 deg around Y so front faces -Z
  const modelRoot = new THREE.Group();
  modelRoot.rotation.y = Math.PI;
  modelRoot.add(offsetGroup);
  modelRoot.updateMatrixWorld(true);

  return modelRoot;
}

/**
 * Preloads all 8 Sandline Tactical character models using public/models/manifest.json,
 * normalizing scale (~1.75m), centering X/Z at (0,0) with feet at y=0,
 * rotating each model to face strictly -Z, and sharing BufferGeometry & Materials.
 */
export async function preloadCharacterModels(maxAnisotropy = 4): Promise<void> {
  if (preloadPromise) {
    return preloadPromise;
  }

  preloadPromise = (async () => {
    const loader = new GLTFLoader();
    const baseUrl =
      (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
    let charactersFile = 'characters.glb';
    let characterNodes: Partial<Record<FactionSkinId, string>> = {};
    try {
      const res = await fetch(`${baseUrl}models/manifest.json`);
      if (res.ok) {
        const data = (await res.json()) as {
          characters?: string;
          characterNodes?: Partial<Record<FactionSkinId, string>>;
        };
        if (typeof data.characters === 'string' && data.characters.length > 0) {
          charactersFile = data.characters;
        }
        if (data.characterNodes) {
          characterNodes = data.characterNodes;
        }
      }
    } catch {
      // Fallback to default characters.glb and lowercase skin IDs
    }

    for (const skinId of ALL_SKIN_IDS) {
      const nodeName = characterNodes[skinId] ?? skinId.toLowerCase();
      skinToGlbNode.set(skinId, nodeName);
    }

    const url = `${baseUrl}models/${charactersFile}`;
    const gltf = await loader.loadAsync(url);
    gltf.scene.updateMatrixWorld(true);

    const matCache = new Map<THREE.Material, THREE.MeshLambertMaterial>();
    const uniqueNodeNames = new Set<string>(skinToGlbNode.values());

    for (const nodeName of uniqueNodeNames) {
      const sanitizedName = THREE.PropertyBinding.sanitizeNodeName(nodeName);
      const srcNode =
        gltf.scene.getObjectByName(nodeName) ??
        gltf.scene.getObjectByName(sanitizedName);
      if (!srcNode) {
        console.warn(`[FactionSkins] Missing character subtree "${nodeName}" (${sanitizedName}) in ${url}`);
        continue;
      }
      const normalized = normalizeCharacterSubtree(srcNode, matCache, maxAnisotropy);
      preloadedModelTemplates.set(nodeName, normalized);
      preloadedArticulatedTemplates.set(nodeName, buildArticulatedTemplate(normalized));
    }
  })();

  return preloadPromise;
}

/**
 * Returns a lightweight clone of the preloaded, normalized character model for the given skin,
 * sharing BufferGeometry and Material instances across all bots.
 */
export function cloneNormalizedCharacterModel(skinId: FactionSkinId): THREE.Group | null {
  const nodeName = skinToGlbNode.get(skinId) ?? skinId.toLowerCase();
  const template = preloadedModelTemplates.get(nodeName);
  if (!template) {
    return null;
  }
  return template.clone(true);
}

function attachPartMeshes(pivot: THREE.Group, entries: PartGeoEntry[]): void {
  for (let i = 0; i < entries.length; i++) {
    const mesh = new THREE.Mesh(entries[i].geometry, entries[i].material);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    pivot.add(mesh);
  }
}

/**
 * Builds an articulated, hierarchically jointed character rig for the given skin,
 * sharing the partitioned BufferGeometry and MeshLambertMaterial instances across all bots.
 */
export function buildArticulatedCharacterRig(
  skinId: FactionSkinId
): ArticulatedCharacterRig | null {
  const nodeName = skinToGlbNode.get(skinId) ?? skinId.toLowerCase();
  const template = preloadedArticulatedTemplates.get(nodeName);
  if (!template) {
    return null;
  }

  const root = new THREE.Group();

  const pelvisPivot = new THREE.Group();
  pelvisPivot.position.set(0, 0.78, 0);
  root.add(pelvisPivot);

  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0, 0);
  pelvisPivot.add(torsoPivot);
  attachPartMeshes(torsoPivot, template.torso);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.65, 0); // (0, 1.43, 0) - (0, 0.78, 0)
  torsoPivot.add(headPivot);
  attachPartMeshes(headPivot, template.head);

  const shoulderRPivot = new THREE.Group();
  shoulderRPivot.position.set(0.20, 0.60, 0); // (0.20, 1.38, 0) - (0, 0.78, 0)
  torsoPivot.add(shoulderRPivot);
  attachPartMeshes(shoulderRPivot, template.upperArmR);

  const elbowRPivot = new THREE.Group();
  elbowRPivot.position.set(0.23, -0.01, 0); // (0.43, 1.37, 0) - (0.20, 1.38, 0)
  shoulderRPivot.add(elbowRPivot);
  attachPartMeshes(elbowRPivot, template.forearmR);

  const shoulderLPivot = new THREE.Group();
  shoulderLPivot.position.set(-0.20, 0.60, 0); // (-0.20, 1.38, 0) - (0, 0.78, 0)
  torsoPivot.add(shoulderLPivot);
  attachPartMeshes(shoulderLPivot, template.upperArmL);

  const elbowLPivot = new THREE.Group();
  elbowLPivot.position.set(-0.23, -0.01, 0); // (-0.43, 1.37, 0) - (-0.20, 1.38, 0)
  shoulderLPivot.add(elbowLPivot);
  attachPartMeshes(elbowLPivot, template.forearmL);

  const hipRPivot = new THREE.Group();
  hipRPivot.position.set(0.10, 0.02, 0); // (0.10, 0.80, 0) - (0, 0.78, 0)
  pelvisPivot.add(hipRPivot);
  attachPartMeshes(hipRPivot, template.thighR);

  const kneeRPivot = new THREE.Group();
  kneeRPivot.position.set(0, -0.36, 0); // (0.10, 0.44, 0) - (0.10, 0.80, 0)
  hipRPivot.add(kneeRPivot);
  attachPartMeshes(kneeRPivot, template.shinR);

  const hipLPivot = new THREE.Group();
  hipLPivot.position.set(-0.10, 0.02, 0); // (-0.10, 0.80, 0) - (0, 0.78, 0)
  pelvisPivot.add(hipLPivot);
  attachPartMeshes(hipLPivot, template.thighL);

  const kneeLPivot = new THREE.Group();
  kneeLPivot.position.set(0, -0.36, 0); // (-0.10, 0.44, 0) - (-0.10, 0.80, 0)
  hipLPivot.add(kneeLPivot);
  attachPartMeshes(kneeLPivot, template.shinL);

  return {
    root,
    pelvisPivot,
    torsoPivot,
    headPivot,
    shoulderRPivot,
    elbowRPivot,
    shoulderLPivot,
    elbowLPivot,
    hipRPivot,
    kneeRPivot,
    hipLPivot,
    kneeLPivot,
  };
}

export function cloneArticulatedCharacterModel(
  skinId: FactionSkinId
): ArticulatedCharacterRig | null {
  return buildArticulatedCharacterRig(skinId);
}
