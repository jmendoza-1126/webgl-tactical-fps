import * as THREE from 'three';
import { BakedPointLight, ColliderBox } from '../types/map';

const RAW_SUN_X = -0.55;
const RAW_SUN_Y = 0.78;
const RAW_SUN_Z = -0.38;
const SUN_LEN = Math.hypot(RAW_SUN_X, RAW_SUN_Y, RAW_SUN_Z);

export const SUN_DIR_X = RAW_SUN_X / SUN_LEN;
export const SUN_DIR_Y = RAW_SUN_Y / SUN_LEN;
export const SUN_DIR_Z = RAW_SUN_Z / SUN_LEN;

// Linear RGB equivalents tuned for classic warm-sun vs. cool-shadow contrast
const SUNLIT_R = 1.10;
const SUNLIT_G = 1.02;
const SUNLIT_B = 0.86;

const SHADE_R = 0.43;
const SHADE_G = 0.45;
const SHADE_B = 0.51;

const TUNNEL_R = 0.12;
const TUNNEL_G = 0.10;
const TUNNEL_B = 0.09;

export interface LightBakeContext {
  occluders: ColliderBox[];
  pointLights: BakedPointLight[];
}

function rayHitsAnyOccluder(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  occluders: ColliderBox[]
): boolean {
  const invX = Math.abs(dx) > 1e-6 ? 1 / dx : 1e9;
  const invY = Math.abs(dy) > 1e-6 ? 1 / dy : 1e9;
  const invZ = Math.abs(dz) > 1e-6 ? 1 / dz : 1e9;

  for (let i = 0; i < occluders.length; i++) {
    const b = occluders[i];
    const tx1 = (b.minX - ox) * invX;
    const tx2 = (b.maxX - ox) * invX;
    let tmin = tx1 < tx2 ? tx1 : tx2;
    let tmax = tx1 > tx2 ? tx1 : tx2;

    const ty1 = (b.minY - oy) * invY;
    const ty2 = (b.maxY - oy) * invY;
    const tyMin = ty1 < ty2 ? ty1 : ty2;
    const tyMax = ty1 > ty2 ? ty1 : ty2;
    if (tyMin > tmin) tmin = tyMin;
    if (tyMax < tmax) tmax = tyMax;
    if (tmax < tmin) continue;

    const tz1 = (b.minZ - oz) * invZ;
    const tz2 = (b.maxZ - oz) * invZ;
    const tzMin = tz1 < tz2 ? tz1 : tz2;
    const tzMax = tz1 > tz2 ? tz1 : tz2;
    if (tzMin > tmin) tmin = tzMin;
    if (tzMax < tmax) tmax = tzMax;

    if (tmax >= Math.max(0.02, tmin) && tmin < maxDist) {
      return true;
    }
  }
  return false;
}

function computeDirectionalNormalRatio(nx: number, ny: number, nz: number): number {
  const rx = nx < 0 ? 0.97 : 0.84;
  const ry = ny >= 0 ? 1.0 : 0.74;
  const rz = nz < 0 ? 0.94 : 0.81;
  return nx * nx * rx + ny * ny * ry + nz * nz * rz;
}

function computeSeamCornerAO(
  vx: number,
  vy: number,
  vz: number,
  nx: number,
  ny: number,
  nz: number,
  occluders: ColliderBox[]
): number {
  let ao = 1.0;
  const probe = 1.05;

  for (let i = 0; i < occluders.length; i++) {
    const b = occluders[i];
    if (
      vx < b.minX - probe ||
      vx > b.maxX + probe ||
      vy < b.minY - probe ||
      vy > b.maxY + probe ||
      vz < b.minZ - probe ||
      vz > b.maxZ + probe
    ) {
      continue;
    }

    const dx = vx < b.minX ? b.minX - vx : vx > b.maxX ? vx - b.maxX : 0;
    const dy = vy < b.minY ? b.minY - vy : vy > b.maxY ? vy - b.maxY : 0;
    const dz = vz < b.minZ ? b.minZ - vz : vz > b.maxZ ? vz - b.maxZ : 0;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > probe) continue;

    // Skip only the coplanar face of this box whose outward normal matches (nx, ny, nz)
    const isSelfFace =
      dist < 0.04 &&
      ((nx > 0.5 && Math.abs(vx - b.maxX) < 0.04) ||
        (nx < -0.5 && Math.abs(vx - b.minX) < 0.04) ||
        (ny > 0.5 && Math.abs(vy - b.maxY) < 0.04) ||
        (ny < -0.5 && Math.abs(vy - b.minY) < 0.04) ||
        (nz > 0.5 && Math.abs(vz - b.maxZ) < 0.04) ||
        (nz < -0.5 && Math.abs(vz - b.minZ) < 0.04));
    if (isSelfFace) {
      continue;
    }

    // Apply floor-wall seam & corner darkening when orthogonal geometry meets
    const bx = Math.max(b.minX, Math.min(b.maxX, vx));
    const by = Math.max(b.minY, Math.min(b.maxY, vy));
    const bz = Math.max(b.minZ, Math.min(b.maxZ, vz));
    const toBoxDot =
      dist > 0.01 ? ((bx - vx) * nx + (by - vy) * ny + (bz - vz) * nz) / dist : 0.45;

    if (toBoxDot > -0.12) {
      const proximity = 1 - dist / probe;
      ao -= Math.pow(proximity, 1.2) * 0.26;
      if (ao < 0.40) {
        return 0.40;
      }
    }
  }
  return ao;
}

export function createLightBakeContext(
  allColliders: ColliderBox[],
  pointLights: BakedPointLight[]
): LightBakeContext {
  const occluders: ColliderBox[] = [];
  for (let i = 0; i < allColliders.length; i++) {
    if (allColliders[i].occludesLight) {
      occluders.push(allColliders[i]);
    }
  }
  return { occluders, pointLights };
}

export function bakeGeometryVertexColors(
  geo: THREE.BufferGeometry,
  ctx: LightBakeContext,
  options?: { isEnclosedTunnel?: boolean; materialAmbientBoost?: number }
): void {
  const posAttr = geo.getAttribute('position');
  if (!posAttr) return;

  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  const normAttr = geo.getAttribute('normal');
  const count = posAttr.count;

  let colorAttr = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!colorAttr || colorAttr.count !== count) {
    colorAttr = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    geo.setAttribute('color', colorAttr);
  }

  const occluders = ctx.occluders;
  const lights = ctx.pointLights;
  const ambientBoost = options?.materialAmbientBoost ?? 0;

  for (let i = 0; i < count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);

    const ox = vx + nx * 0.08 + SUN_DIR_X * 0.04;
    const oy = vy + ny * 0.08 + SUN_DIR_Y * 0.04;
    const oz = vz + nz * 0.08 + SUN_DIR_Z * 0.04;

    const ndotl = nx * SUN_DIR_X + ny * SUN_DIR_Y + nz * SUN_DIR_Z;
    let sunVisible = false;
    if (ndotl > 0.01 && !options?.isEnclosedTunnel) {
      sunVisible = !rayHitsAnyOccluder(ox, oy, oz, SUN_DIR_X, SUN_DIR_Y, SUN_DIR_Z, 140, occluders);
    }

    // Check if vertex sits under an enclosed roof/ceiling (e.g., B Tunnels)
    const underRoof =
      options?.isEnclosedTunnel ||
      rayHitsAnyOccluder(
        vx + nx * 0.08,
        vy + ny * 0.08 + 0.06,
        vz + nz * 0.08,
        0,
        1,
        0,
        7.5,
        occluders
      );

    let r: number;
    let g: number;
    let b: number;
    const radRatio = computeDirectionalNormalRatio(nx, ny, nz);

    if (sunVisible) {
      const litStrength = 0.42 + 0.58 * Math.min(1, ndotl * 1.18);
      const sunFactor = 0.90 + 0.12 * radRatio;
      r = (SHADE_R + (SUNLIT_R - SHADE_R) * litStrength) * sunFactor;
      g = (SHADE_G + (SUNLIT_G - SHADE_G) * litStrength) * sunFactor;
      b = (SHADE_B + (SUNLIT_B - SHADE_B) * litStrength) * sunFactor;
    } else if (underRoof) {
      const skyBounce = (ny < 0 ? 0.82 : 1.0) * (0.85 + 0.15 * radRatio);
      r = TUNNEL_R * skyBounce;
      g = TUNNEL_G * skyBounce;
      b = TUNNEL_B * skyBounce;
    } else {
      // Open-sky cool shadow with N/S/E/W normal contrast
      r = SHADE_R * radRatio;
      g = SHADE_G * radRatio;
      b = SHADE_B * radRatio;
    }

    // Floor-wall seam & corner ambient occlusion
    const ao = computeSeamCornerAO(vx, vy, vz, nx, ny, nz, occluders);
    r *= ao;
    g *= ao;
    b *= ao;

    // Warm amber radial pools from sconce point lights
    for (let li = 0; li < lights.length; li++) {
      const light = lights[li];
      const lx = light.x - vx;
      const ly = light.y - vy;
      const lz = light.z - vz;
      const distSq = lx * lx + ly * ly + lz * lz;
      const radSq = light.radius * light.radius;
      if (distSq >= radSq) continue;

      const dist = Math.sqrt(distSq);
      const t = 1 - dist / light.radius;
      const att = t * t;
      const invD = dist > 0.01 ? 1 / dist : 1;
      const dot = (lx * nx + ly * ny + lz * nz) * invD;
      const dirWeight = 0.35 + 0.65 * Math.max(0, dot);
      const contrib = light.intensity * att * dirWeight;

      r += light.color[0] * contrib;
      g += light.color[1] * contrib;
      b += light.color[2] * contrib;
    }

    if (ambientBoost > 0) {
      r += ambientBoost;
      g += ambientBoost;
      b += ambientBoost;
    }

    colorAttr.setXYZ(
      i,
      Math.max(0.04, Math.min(1.14, r)),
      Math.max(0.04, Math.min(1.08, g)),
      Math.max(0.04, Math.min(1.02, b))
    );
  }

  colorAttr.needsUpdate = true;
}
