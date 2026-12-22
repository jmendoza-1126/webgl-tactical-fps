import * as THREE from 'three';
import { ObjectPools } from '../engine/ObjectPools';
import {
  GRAVITY,
  PLAYER_CROUCH_EYE,
  PLAYER_STAND_EYE,
  WorldPhysics,
  WorldRayHit,
} from '../engine/Physics';
import { CombatantSnapshot, Team } from '../types/game';

export type GrenadeType = 'frag' | 'stun';

export interface GrenadeCallbacks {
  onBounce?: (pos: THREE.Vector3, type: GrenadeType) => void;
  onDetonate?: (pos: THREE.Vector3, type: GrenadeType) => void;
  onHeDamage?: (
    victimId: string,
    damage: number,
    attackerId: string,
    attackerTeam: Team,
    explosionPos: THREE.Vector3
  ) => void;
  onFlashApply?: (
    victimId: string,
    flashAlpha: number,
    flashDuration: number
  ) => void;
}

interface GrenadeSlot {
  active: boolean;
  type: GrenadeType;
  ownerId: string;
  ownerTeam: Team;
  fuseLeft: number;
  bounceCooldown: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  spinX: number;
  spinZ: number;
  root: THREE.Group;
  heMesh: THREE.Mesh;
  flashMesh: THREE.Mesh;
}

interface BlastSlot {
  active: boolean;
  type: GrenadeType;
  life: number;
  maxLife: number;
  maxRadius: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

const BOUNCE_RESTITUTION = 0.48;
const GRENADE_RADIUS = 0.055;
const HE_FUSE_TIME = 1.8;
const FLASH_FUSE_TIME = 1.6;
const HE_MAX_DAMAGE = 98;
const HE_RADIUS = 8.5;
const FLASH_RADIUS = 26.0;

// Module-scoped zero-GC scratch objects
const _rayHit: WorldRayHit = {
  hit: false,
  distance: 0,
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  surface: 'sandstone',
  penetrable: false,
};
const _losHit: WorldRayHit = {
  hit: false,
  distance: 0,
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  surface: 'sandstone',
  penetrable: false,
};
const _stepDir = new THREE.Vector3();
const _losOrigin = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _lookDir = new THREE.Vector3();
const _toFlash = new THREE.Vector3();
const _upNormal = new THREE.Vector3(0, 1, 0);

export class GrenadeManager {
  private readonly physics: WorldPhysics;
  private readonly pools?: ObjectPools;
  private readonly grenades: GrenadeSlot[] = [];
  private readonly blasts: BlastSlot[] = [];

  constructor(scene: THREE.Scene, physics: WorldPhysics, pools?: ObjectPools) {
    this.physics = physics;
    this.pools = pools;

    // Pre-allocate pooled grenade meshes
    const heGeo = new THREE.SphereGeometry(0.055, 8, 6);
    heGeo.scale(0.85, 1.15, 0.85);
    const heMat = new THREE.MeshLambertMaterial({ color: 0x4b5637 });

    const flashGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.125, 8);
    const flashMat = new THREE.MeshLambertMaterial({ color: 0x5c646c });

    for (let i = 0; i < 16; i++) {
      const root = new THREE.Group();
      root.visible = false;

      const heMesh = new THREE.Mesh(heGeo, heMat);
      const flashMesh = new THREE.Mesh(flashGeo, flashMat);
      root.add(heMesh);
      root.add(flashMesh);
      scene.add(root);

      this.grenades.push({
        active: false,
        type: 'frag',
        ownerId: '',
        ownerTeam: 'T',
        fuseLeft: 0,
        bounceCooldown: 0,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        spinX: 0,
        spinZ: 0,
        root,
        heMesh,
        flashMesh,
      });
    }

    // Pre-allocate pooled blast spheres / flash puffs
    const blastGeo = new THREE.IcosahedronGeometry(1, 1);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff8a2b,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(blastGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.blasts.push({
        active: false,
        type: 'frag',
        life: 0,
        maxLife: 0.32,
        maxRadius: 2.8,
        mesh,
        mat,
      });
    }
  }

  public throwGrenade(
    type: GrenadeType,
    origin: THREE.Vector3,
    forwardDir: THREE.Vector3,
    throwerVelocity: THREE.Vector3,
    ownerId: string,
    ownerTeam: Team
  ): void {
    let slot: GrenadeSlot | null = null;
    for (let i = 0; i < this.grenades.length; i++) {
      if (!this.grenades[i].active) {
        slot = this.grenades[i];
        break;
      }
    }
    if (!slot) {
      // Reuse oldest slot if pool saturated
      slot = this.grenades[0];
    }

    slot.active = true;
    slot.type = type;
    slot.ownerId = ownerId;
    slot.ownerTeam = ownerTeam;
    slot.fuseLeft = type === 'stun' ? FLASH_FUSE_TIME : HE_FUSE_TIME;
    slot.bounceCooldown = 0;

    slot.position.copy(origin).addScaledVector(forwardDir, 0.42);
    const throwSpeed = 16.4;
    slot.velocity.set(
      forwardDir.x * throwSpeed + throwerVelocity.x * 0.35,
      forwardDir.y * throwSpeed + 2.5 + Math.max(0, throwerVelocity.y * 0.25),
      forwardDir.z * throwSpeed + throwerVelocity.z * 0.35
    );
    slot.spinX = 8 + Math.random() * 6;
    slot.spinZ = 6 + Math.random() * 6;

    slot.root.position.copy(slot.position);
    slot.root.rotation.set(0, 0, 0);
    slot.heMesh.visible = type === 'frag';
    slot.flashMesh.visible = type === 'stun';
    slot.root.visible = true;
  }

  public update(
    dt: number,
    combatants: readonly CombatantSnapshot[],
    callbacks?: GrenadeCallbacks
  ): void {
    // 1. Update pooled blast / flash spheres
    for (let i = 0; i < this.blasts.length; i++) {
      const b = this.blasts[i];
      if (!b.active) continue;
      b.life += dt;
      const frac = b.life / b.maxLife;
      if (frac >= 1) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }
      const expand = b.type === 'frag' ? 0.25 + Math.sqrt(frac) * 0.75 : 0.4 + frac * 0.6;
      b.mesh.scale.setScalar(b.maxRadius * expand);
      b.mat.opacity = (b.type === 'frag' ? 0.72 : 0.9) * (1 - frac);
    }

    // 2. Step active thrown grenades
    for (let i = 0; i < this.grenades.length; i++) {
      const g = this.grenades[i];
      if (!g.active) continue;

      g.fuseLeft -= dt;
      if (g.bounceCooldown > 0) {
        g.bounceCooldown = Math.max(0, g.bounceCooldown - dt);
      }

      this.stepGrenadePhysics(g, dt, callbacks);

      g.root.position.copy(g.position);
      const speedSq = g.velocity.lengthSq();
      if (speedSq > 0.15) {
        g.root.rotation.x += g.spinX * dt;
        g.root.rotation.z += g.spinZ * dt;
      }

      if (g.fuseLeft <= 0) {
        this.detonateGrenade(g, combatants, callbacks);
      }
    }
  }

  public reset(): void {
    for (let i = 0; i < this.grenades.length; i++) {
      this.grenades[i].active = false;
      this.grenades[i].root.visible = false;
    }
    for (let i = 0; i < this.blasts.length; i++) {
      this.blasts[i].active = false;
      this.blasts[i].mesh.visible = false;
    }
  }

  private stepGrenadePhysics(
    g: GrenadeSlot,
    dt: number,
    callbacks?: GrenadeCallbacks
  ): void {
    g.velocity.y -= GRAVITY * dt;

    const dx = g.velocity.x * dt;
    const dy = g.velocity.y * dt;
    const dz = g.velocity.z * dt;
    const totalDist = Math.hypot(dx, dy, dz);

    if (totalDist > 1e-5) {
      const subSteps = totalDist > 0.14 ? Math.min(6, Math.ceil(totalDist / 0.14)) : 1;
      const stepDist = totalDist / subSteps;
      _stepDir.set(dx / totalDist, dy / totalDist, dz / totalDist);

      for (let s = 0; s < subSteps; s++) {
        const hit = this.physics.raycastWorld(
          g.position,
          _stepDir,
          stepDist + GRENADE_RADIUS,
          _rayHit
        );

        if (hit) {
          const advance = Math.max(0, _rayHit.distance - GRENADE_RADIUS);
          g.position.addScaledVector(_stepDir, advance);
          g.position.addScaledVector(_rayHit.normal, 0.004);

          const vn = g.velocity.dot(_rayHit.normal);
          if (vn < 0) {
            const impactSpeed = -vn;
            g.velocity.addScaledVector(_rayHit.normal, -(1 + BOUNCE_RESTITUTION) * vn);

            // Tangential rolling friction on floor/ramp bounces
            if (_rayHit.normal.y > 0.55) {
              g.velocity.x *= 0.8;
              g.velocity.z *= 0.8;
              if (Math.abs(g.velocity.y) < 0.72) {
                g.velocity.y = 0;
              }
            } else {
              g.velocity.multiplyScalar(0.88);
            }

            if (impactSpeed > 1.5 && g.bounceCooldown <= 0) {
              g.bounceCooldown = 0.09;
              callbacks?.onBounce?.(g.position, g.type);
            }
          }

          // Recompute remaining step direction after bounce
          const remLen = g.velocity.length();
          if (remLen < 0.05) break;
          _stepDir.copy(g.velocity).divideScalar(remLen);
        } else {
          g.position.addScaledVector(_stepDir, stepDist);
        }
      }
    }

    // Clamp to sampled ground height so resting grenades stay cleanly on ramps/floors
    const ground = this.physics.sampleGroundHeight(
      g.position.x,
      g.position.z,
      g.position.y + 0.25
    );
    if (g.position.y < ground.y + GRENADE_RADIUS) {
      g.position.y = ground.y + GRENADE_RADIUS;
      if (g.velocity.y < 0) {
        if (-g.velocity.y > 1.2) {
          g.velocity.y = -g.velocity.y * BOUNCE_RESTITUTION;
          g.velocity.x *= 0.8;
          g.velocity.z *= 0.8;
          if (g.bounceCooldown <= 0) {
            g.bounceCooldown = 0.09;
            callbacks?.onBounce?.(g.position, g.type);
          }
        } else {
          g.velocity.y = 0;
          g.velocity.x *= 0.84;
          g.velocity.z *= 0.84;
        }
      }
    }
  }

  private detonateGrenade(
    g: GrenadeSlot,
    combatants: readonly CombatantSnapshot[],
    callbacks?: GrenadeCallbacks
  ): void {
    g.active = false;
    g.root.visible = false;

    this.spawnBlastSphere(g.position, g.type);
    if (this.pools) {
      if (g.type === 'frag') {
        for (let p = 0; p < 6; p++) {
          this.pools.spawnPuff(g.position, _upNormal, 0x5c5347, 2.1, 0.55);
        }
      } else {
        this.pools.spawnPuff(g.position, _upNormal, 0xffffff, 1.8, 0.22);
      }
    }

    callbacks?.onDetonate?.(g.position, g.type);

    // Offset LOS check slightly upward so ground surface doesn't self-occlude
    _losOrigin.copy(g.position);
    _losOrigin.y += 0.14;

    if (g.type === 'frag') {
      for (let i = 0; i < combatants.length; i++) {
        const c = combatants[i];
        if (!c.alive) continue;

        _targetPos.set(
          c.position.x,
          c.position.y + (c.crouching ? 0.62 : 0.96),
          c.position.z
        );
        const dist = _losOrigin.distanceTo(_targetPos);
        if (dist >= HE_RADIUS) continue;

        let occlusion = 1.0;
        if (!this.physics.hasLineOfSight(_losOrigin, _targetPos, _losHit)) {
          occlusion = _losHit.penetrable ? 0.35 : 0.0;
        }
        if (occlusion <= 0) continue;

        const falloff = Math.pow(Math.max(0, 1 - dist / HE_RADIUS), 1.35);
        const rawDamage = Math.round(HE_MAX_DAMAGE * falloff * occlusion);
        if (rawDamage > 0) {
          callbacks?.onHeDamage?.(
            c.id,
            rawDamage,
            g.ownerId,
            g.ownerTeam,
            g.position
          );
        }
      }
    } else {
      // Stun Charge: LOS + view-angle scaled whiteout
      for (let i = 0; i < combatants.length; i++) {
        const c = combatants[i];
        if (!c.alive) continue;

        const eyeH = c.crouching ? PLAYER_CROUCH_EYE : PLAYER_STAND_EYE;
        _targetPos.set(c.position.x, c.position.y + eyeH, c.position.z);

        const dist = _losOrigin.distanceTo(_targetPos);
        if (dist >= FLASH_RADIUS) continue;

        if (!this.physics.hasLineOfSight(_losOrigin, _targetPos, _losHit)) {
          continue;
        }

        _toFlash.subVectors(_losOrigin, _targetPos).divideScalar(Math.max(0.01, dist));
        const cosPitch = Math.cos(c.pitch);
        _lookDir.set(
          -Math.sin(c.yaw) * cosPitch,
          Math.sin(c.pitch),
          -Math.cos(c.yaw) * cosPitch
        );

        const dot = _lookDir.dot(_toFlash);
        let angleWeight: number;
        if (dot >= 0.45) {
          angleWeight = 1.0;
        } else if (dot >= -0.15) {
          angleWeight = 0.45 + ((dot + 0.15) / 0.6) * 0.55;
        } else {
          angleWeight = Math.max(0.12, 0.45 + (dot + 0.15) * 0.38);
        }

        const distFactor =
          dist <= 5.5 ? 1.0 : Math.max(0, 1 - (dist - 5.5) / (FLASH_RADIUS - 5.5));
        const alpha = Math.min(1.0, angleWeight * (0.35 + 0.75 * distFactor));
        const duration = 1.15 + 3.4 * alpha;

        if (alpha > 0.05) {
          callbacks?.onFlashApply?.(c.id, alpha, duration);
        }
      }
    }
  }

  private spawnBlastSphere(pos: THREE.Vector3, type: GrenadeType): void {
    let slot: BlastSlot | null = null;
    for (let i = 0; i < this.blasts.length; i++) {
      if (!this.blasts[i].active) {
        slot = this.blasts[i];
        break;
      }
    }
    if (!slot) {
      slot = this.blasts[0];
    }

    slot.active = true;
    slot.type = type;
    slot.life = 0;
    if (type === 'frag') {
      slot.maxLife = 0.32;
      slot.maxRadius = 3.1;
      slot.mat.color.setHex(0xff8424);
      slot.mat.opacity = 0.75;
    } else {
      slot.maxLife = 0.2;
      slot.maxRadius = 2.2;
      slot.mat.color.setHex(0xffffff);
      slot.mat.opacity = 0.92;
    }

    slot.mesh.position.copy(pos);
    slot.mesh.scale.setScalar(0.3);
    slot.mesh.visible = true;
  }
}
