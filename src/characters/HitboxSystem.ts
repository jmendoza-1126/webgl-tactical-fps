import * as THREE from 'three';
import { HitboxVolume, HitboxZone } from '../types/character';

export interface HitboxRayResult {
  hit: boolean;
  distance: number;
  zone: HitboxZone;
  damageMultiplier: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
}

export const HITBOX_DAMAGE_MULTIPLIERS: Record<HitboxZone, number> = {
  HEAD: 4.0,
  CHEST: 1.0,
  STOMACH: 1.25,
  LIMB: 0.75,
};

export function getHitboxDamageMultiplier(zone: HitboxZone): number {
  return HITBOX_DAMAGE_MULTIPLIERS[zone];
}

export function createHitboxRayResult(): HitboxRayResult {
  return {
    hit: false,
    distance: 0,
    zone: 'CHEST',
    damageMultiplier: 1.0,
    point: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 1, 0),
  };
}

// Module-scoped scratch math objects (zero per-frame GC allocations)
const _invMatrix = new THREE.Matrix4();
const _normDir = new THREE.Vector3();
const _localOrigin = new THREE.Vector3();
const _localDir = new THREE.Vector3();
const _localNormal = new THREE.Vector3();
const _winNormal = new THREE.Vector3();

/**
 * Zero-allocation ray-vs-capsule/sphere hitbox intersection in bone local space.
 */
export function raycastHitboxes(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  hitboxes: readonly HitboxVolume[],
  outResult: HitboxRayResult
): boolean {
  outResult.hit = false;
  outResult.distance = maxDist;

  _normDir.copy(dir);
  const dirLenSq = _normDir.lengthSq();
  if (dirLenSq < 1e-10) {
    return false;
  }
  if (Math.abs(dirLenSq - 1) > 1e-4) {
    _normDir.multiplyScalar(1 / Math.sqrt(dirLenSq));
  }

  let bestT = maxDist;
  let winZone: HitboxZone = 'CHEST';
  let winBone: THREE.Object3D | null = null;

  for (let i = 0; i < hitboxes.length; i++) {
    const hb = hitboxes[i];
    _invMatrix.copy(hb.bone.matrixWorld).invert();

    _localOrigin.copy(origin).applyMatrix4(_invMatrix).sub(hb.localOffset);
    _localDir.copy(_normDir).transformDirection(_invMatrix);

    const ox = _localOrigin.x;
    const oy = _localOrigin.y;
    const oz = _localOrigin.z;
    const dx = _localDir.x;
    const dy = _localDir.y;
    const dz = _localDir.z;

    const r = hb.radius;
    const rSq = r * r;
    const h = hb.halfHeight;

    let hitT = bestT;
    let hitFound = false;

    if (h <= 1e-4) {
      // Pure sphere intersection
      const b = ox * dx + oy * dy + oz * dz;
      const c = ox * ox + oy * oy + oz * oz - rSq;
      if (c <= 0) {
        hitT = 0;
        hitFound = true;
        _localNormal.set(-dx, -dy, -dz);
      } else if (b <= 0) {
        const disc = b * b - c;
        if (disc >= 0) {
          const t = -b - Math.sqrt(disc);
          if (t >= 0 && t < hitT) {
            hitT = t;
            hitFound = true;
            const invR = 1 / r;
            _localNormal.set((ox + t * dx) * invR, (oy + t * dy) * invR, (oz + t * dz) * invR);
          }
        }
      }
    } else {
      // Y-aligned capsule: finite cylinder body [-h, +h] + top/bottom sphere caps
      const invR = 1 / r;
      const cCyl = ox * ox + oz * oz - rSq;

      // Early check: ray origin starts inside capsule
      if (cCyl <= 0 && oy >= -h && oy <= h) {
        hitT = 0;
        hitFound = true;
        _localNormal.set(-dx, -dy, -dz);
      } else {
        // 1. Cylinder side intersection
        const a = dx * dx + dz * dz;
        if (a > 1e-8) {
          const b = ox * dx + oz * dz;
          const disc = b * b - a * cCyl;
          if (disc >= 0) {
            const tCyl = (-b - Math.sqrt(disc)) / a;
            if (tCyl >= 0 && tCyl < hitT) {
              const hy = oy + tCyl * dy;
              if (hy >= -h && hy <= h) {
                hitT = tCyl;
                hitFound = true;
                _localNormal.set((ox + tCyl * dx) * invR, 0, (oz + tCyl * dz) * invR);
              }
            }
          }
        }

        // 2. Top sphere cap at (0, +h, 0)
        const oyTop = oy - h;
        const bTop = ox * dx + oyTop * dy + oz * dz;
        const cTop = ox * ox + oyTop * oyTop + oz * oz - rSq;
        if (cTop <= 0) {
          if (0 < hitT) {
            hitT = 0;
            hitFound = true;
            _localNormal.set(-dx, -dy, -dz);
          }
        } else if (bTop <= 0) {
          const discTop = bTop * bTop - cTop;
          if (discTop >= 0) {
            const tTop = -bTop - Math.sqrt(discTop);
            if (tTop >= 0 && tTop < hitT) {
              hitT = tTop;
              hitFound = true;
              _localNormal.set(
                (ox + tTop * dx) * invR,
                (oyTop + tTop * dy) * invR,
                (oz + tTop * dz) * invR
              );
            }
          }
        }

        // 3. Bottom sphere cap at (0, -h, 0)
        const oyBot = oy + h;
        const bBot = ox * dx + oyBot * dy + oz * dz;
        const cBot = ox * ox + oyBot * oyBot + oz * oz - rSq;
        if (cBot <= 0) {
          if (0 < hitT) {
            hitT = 0;
            hitFound = true;
            _localNormal.set(-dx, -dy, -dz);
          }
        } else if (bBot <= 0) {
          const discBot = bBot * bBot - cBot;
          if (discBot >= 0) {
            const tBot = -bBot - Math.sqrt(discBot);
            if (tBot >= 0 && tBot < hitT) {
              hitT = tBot;
              hitFound = true;
              _localNormal.set(
                (ox + tBot * dx) * invR,
                (oyBot + tBot * dy) * invR,
                (oz + tBot * dz) * invR
              );
            }
          }
        }
      }
    }

    if (hitFound && hitT < bestT) {
      bestT = hitT;
      winZone = hb.zone;
      winBone = hb.bone;
      _winNormal.copy(_localNormal);
    }
  }

  if (!winBone) {
    return false;
  }

  outResult.hit = true;
  outResult.distance = bestT;
  outResult.zone = winZone;
  outResult.damageMultiplier = HITBOX_DAMAGE_MULTIPLIERS[winZone];
  outResult.point.copy(origin).addScaledVector(_normDir, bestT);
  outResult.normal.copy(_winNormal).transformDirection(winBone.matrixWorld).normalize();
  return true;
}
