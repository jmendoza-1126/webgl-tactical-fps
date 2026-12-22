import * as THREE from 'three';
import { Team } from '../types/game';
import { WeaponId, WeaponInstance, WeaponSlot, WeaponSpec } from '../types/weapons';
import { ViewmodelUpdateParams } from './ViewmodelBuilder';
import { WEAPON_SPECS } from './WeaponSpecs';

export interface WeaponFireEvent {
  fired: boolean;
  weaponId: WeaponId;
  silenced: boolean;
  isMelee: boolean;
  isHeavyMelee: boolean;
  isGrenade: boolean;
  spreadRad: number;
  recoilPitch: number;
  recoilYaw: number;
  damage: number;
  armorRatio: number;
  rangeModifier: number;
  penetrationPower: number;
  killReward: number;
}

const _worldUp = new THREE.Vector3(0, 1, 0);
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();

const FOV_NORMAL = 78;
const FOV_ZOOM_1 = 40;
const FOV_ZOOM_2 = 15;

export class WeaponController {
  private primary: WeaponInstance | null = null;
  private secondary: WeaponInstance | null = null;
  private blade: WeaponInstance = {
    id: 'blade',
    clip: 0,
    reserve: 0,
    silenced: false,
    burstMode: false,
  };
  private grenades: WeaponInstance[] = [];
  private activeGrenadeIdx = 0;
  private breach: WeaponInstance | null = null;

  private activeSlot: WeaponSlot = 2;
  private prevSlot: WeaponSlot = 3;

  // Timers & state
  private fireCooldown = 0;
  private fireAnimTimer = 0;
  private fireAnimDuration = 0.2;
  private deployTimer = 0;
  private deployDuration = 0.7;

  private isReloading = false;
  private reloadTimer = 0;
  private reloadDuration = 0;

  private isTogglingSuppressor = false;
  private suppressorTimer = 0;
  private readonly suppressorDuration = 1.1;

  public scopeStage: 0 | 1 | 2 = 0;
  private sniperRescopeStage: 0 | 1 | 2 = 0;
  private sniperBoltTimer = 0;

  // P-9 3-round burst queue
  private burstRemaining = 0;
  private burstTimer = 0;

  // Recoil & spread dynamics
  private shotIndex = 0;
  private timeSinceLastShot = 10;
  private dynamicSpread = 0;
  private recoilKick = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private lastMeleeHeavy = false;

  // Pre-allocated zero-GC output structures
  private readonly fireEvent: WeaponFireEvent = {
    fired: false,
    weaponId: 'blade',
    silenced: false,
    isMelee: false,
    isHeavyMelee: false,
    isGrenade: false,
    spreadRad: 0,
    recoilPitch: 0,
    recoilYaw: 0,
    damage: 0,
    armorRatio: 1,
    rangeModifier: 1,
    penetrationPower: 0,
    killReward: 300,
  };

  private readonly vmParams: ViewmodelUpdateParams = {
    time: 0,
    moveSpeed: 0,
    grounded: true,
    crouching: false,
    recoilKick: 0,
    fireAnimProgress: 1,
    isFiring: false,
    reloadProgress: 0,
    isReloading: false,
    deployProgress: 1,
    isDeploying: false,
    suppressorProgress: 0,
    isTogglingSuppressor: false,
    silenced: false,
    scopeStage: 0,
    lookDeltaX: 0,
    lookDeltaY: 0,
    meleeHeavy: false,
  };

  constructor(team: Team = 'CT', hasC4 = false) {
    this.giveDefaultLoadout(team, hasC4);
  }

  public giveDefaultLoadout(team: Team, hasC4 = false): void {
    this.primary = null;
    const pistolId: WeaponId = team === 'T' ? 'p9' : 'p45';
    const spec = WEAPON_SPECS[pistolId];
    this.secondary = {
      id: pistolId,
      clip: spec.clipSize,
      reserve: pistolId === 'p9' ? 40 : 24,
      silenced: pistolId === 'p45',
      burstMode: false,
    };
    this.grenades.length = 0;
    this.activeGrenadeIdx = 0;
    this.breach = hasC4 && team === 'T'
      ? { id: 'breach', clip: 1, reserve: 0, silenced: false, burstMode: false }
      : null;

    this.activeSlot = 2;
    this.prevSlot = 3;
    this.clearTransientStates();
    this.startDeploy(spec.deployTime);
  }

  public resetForNewRound(team: Team, keepLoadout: boolean, hasC4: boolean): void {
    if (!keepLoadout) {
      this.giveDefaultLoadout(team, hasC4);
      return;
    }

    // Refill clips & sync breach charge ownership while keeping surviving primary/secondary/grenades
    if (this.primary) {
      const sp = WEAPON_SPECS[this.primary.id];
      this.primary.clip = sp.clipSize;
      this.primary.reserve = sp.maxReserve;
    }
    if (this.secondary) {
      const sp = WEAPON_SPECS[this.secondary.id];
      this.secondary.clip = sp.clipSize;
      this.secondary.reserve = sp.maxReserve;
    } else {
      const pistolId: WeaponId = team === 'T' ? 'p9' : 'p45';
      const sp = WEAPON_SPECS[pistolId];
      this.secondary = {
        id: pistolId,
        clip: sp.clipSize,
        reserve: sp.maxReserve,
        silenced: pistolId === 'p45',
        burstMode: false,
      };
    }

    this.breach = hasC4 && team === 'T'
      ? { id: 'breach', clip: 1, reserve: 0, silenced: false, burstMode: false }
      : null;

    if (!this.getWeaponInSlot(this.activeSlot)) {
      this.activeSlot = this.primary ? 1 : 2;
    }
    this.clearTransientStates();
    this.startDeploy(this.getActiveSpec().deployTime);
  }

  public giveWeapon(id: WeaponId): boolean {
    const spec = WEAPON_SPECS[id];
    if (spec.slot === 1) {
      this.primary = {
        id,
        clip: spec.clipSize,
        reserve: spec.maxReserve,
        silenced: id === 't16',
        burstMode: false,
      };
      this.equipSlot(1);
      return true;
    }
    if (spec.slot === 2) {
      this.secondary = {
        id,
        clip: spec.clipSize,
        reserve: spec.maxReserve,
        silenced: id === 'p45',
        burstMode: false,
      };
      if (!this.primary) {
        this.equipSlot(2);
      } else {
        this.equipSlot(2);
      }
      return true;
    }
    if (spec.slot === 4) {
      // Max 1 Frag grenade, max 2 Stun charges
      const existing = this.findGrenade(id);
      if (id === 'frag') {
        if (existing) return false;
        this.grenades.push({
          id: 'frag',
          clip: 1,
          reserve: 0,
          silenced: false,
          burstMode: false,
        });
        return true;
      }
      if (id === 'stun') {
        if (existing) {
          if (existing.clip + existing.reserve >= 2) return false;
          existing.reserve += 1;
          return true;
        }
        this.grenades.push({
          id: 'stun',
          clip: 1,
          reserve: 0,
          silenced: false,
          burstMode: false,
        });
        return true;
      }
    }
    if (spec.slot === 5) {
      this.breach = { id: 'breach', clip: 1, reserve: 0, silenced: false, burstMode: false };
      return true;
    }
    return false;
  }

  public refillAmmo(): void {
    if (this.primary) {
      this.primary.reserve = WEAPON_SPECS[this.primary.id].maxReserve;
    }
    if (this.secondary) {
      this.secondary.reserve = WEAPON_SPECS[this.secondary.id].maxReserve;
    }
  }

  public hasWeapon(id: WeaponId): boolean {
    if (this.primary?.id === id) return true;
    if (this.secondary?.id === id) return true;
    if (id === 'blade') return true;
    if (id === 'breach') return this.breach !== null;
    return this.findGrenade(id) !== null;
  }

  public getWeaponCount(id: WeaponId): number {
    if (id === 'frag' || id === 'stun') {
      const g = this.findGrenade(id);
      return g ? g.clip + g.reserve : 0;
    }
    return this.hasWeapon(id) ? 1 : 0;
  }

  public giveC4(): void {
    this.breach = { id: 'breach', clip: 1, reserve: 0, silenced: false, burstMode: false };
  }

  public dropC4(): boolean {
    if (!this.breach) return false;
    this.breach = null;
    if (this.activeSlot === 5) {
      this.equipBestAvailableSlot();
    }
    return true;
  }

  public selectSlot(slot: WeaponSlot): boolean {
    if (slot === 4) {
      if (this.grenades.length === 0) return false;
      if (this.activeSlot === 4) {
        if (this.grenades.length > 1) {
          this.activeGrenadeIdx = (this.activeGrenadeIdx + 1) % this.grenades.length;
          this.clearTransientStates();
          this.startDeploy(this.getActiveSpec().deployTime);
          return true;
        }
        return false;
      }
      if (this.activeGrenadeIdx >= this.grenades.length) {
        this.activeGrenadeIdx = 0;
      }
      return this.equipSlot(4);
    }
    return this.equipSlot(slot);
  }

  public quickSwitch(): boolean {
    if (this.prevSlot !== this.activeSlot && this.getWeaponInSlot(this.prevSlot)) {
      return this.equipSlot(this.prevSlot);
    }
    // Fallback cycle through valid slots
    const order: WeaponSlot[] = [1, 2, 3, 4, 5];
    for (let i = 0; i < order.length; i++) {
      const s = order[i];
      if (s !== this.activeSlot && this.getWeaponInSlot(s)) {
        return this.equipSlot(s);
      }
    }
    return false;
  }

  public getActiveSlot(): WeaponSlot {
    return this.activeSlot;
  }

  public getActiveWeapon(): WeaponInstance {
    return this.getWeaponInSlot(this.activeSlot) ?? this.blade;
  }

  public getActiveSpec(): WeaponSpec {
    return WEAPON_SPECS[this.getActiveWeapon().id];
  }

  public getWeaponInSlot(slot: WeaponSlot): WeaponInstance | null {
    switch (slot) {
      case 1:
        return this.primary;
      case 2:
        return this.secondary;
      case 3:
        return this.blade;
      case 4:
        return this.grenades.length > 0
          ? this.grenades[Math.min(this.activeGrenadeIdx, this.grenades.length - 1)]
          : null;
      case 5:
        return this.breach;
    }
  }

  public getTargetFov(): number {
    if (this.scopeStage === 1) return FOV_ZOOM_1;
    if (this.scopeStage === 2) return FOV_ZOOM_2;
    return FOV_NORMAL;
  }

  public getEffectiveMoveSpeed(): number {
    const spec = this.getActiveSpec();
    if (this.scopeStage > 0 && spec.hasScope) {
      return spec.moveSpeed * 0.71; // ~150 u/s scoped SR-338
    }
    return spec.moveSpeed;
  }

  public getRecoilPitch(): number {
    return this.recoilPitch;
  }

  public getRecoilYaw(): number {
    return this.recoilYaw;
  }

  public getIsReloading(): boolean {
    return this.isReloading;
  }

  public getIsDeploying(): boolean {
    return this.deployTimer > 0;
  }

  public startReload(): boolean {
    const w = this.getActiveWeapon();
    const spec = WEAPON_SPECS[w.id];
    if (spec.clipSize <= 0 || spec.reloadTime <= 0) return false;
    if (this.isReloading || this.isTogglingSuppressor) return false;
    if (w.clip >= spec.clipSize || w.reserve <= 0) return false;

    this.scopeStage = 0;
    this.sniperRescopeStage = 0;
    this.burstRemaining = 0;
    this.isReloading = true;
    this.reloadTimer = spec.reloadTime;
    this.reloadDuration = spec.reloadTime;
    return true;
  }

  /**
   * Advances weapon timers, burst queue, recoil recovery, and reload completion.
   * Returns a WeaponFireEvent if a queued P-9 burst shot fires this frame, otherwise null.
   */
  public update(
    dt: number,
    moveSpeed: number,
    grounded: boolean,
    crouching: boolean
  ): WeaponFireEvent | null {
    if (this.deployTimer > 0) {
      this.deployTimer = Math.max(0, this.deployTimer - dt);
    }
    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    }
    if (this.fireAnimTimer > 0) {
      this.fireAnimTimer = Math.max(0, this.fireAnimTimer - dt);
    }

    // SR-338 bolt cycle completion -> restore zoom if player was scoped
    if (this.sniperBoltTimer > 0) {
      this.sniperBoltTimer = Math.max(0, this.sniperBoltTimer - dt);
      if (this.sniperBoltTimer === 0 && this.sniperRescopeStage > 0) {
        const spec = this.getActiveSpec();
        if (spec.hasScope && !this.isReloading) {
          this.scopeStage = this.sniperRescopeStage;
        }
        this.sniperRescopeStage = 0;
      }
    }

    // Suppressor attach/detach completion
    if (this.isTogglingSuppressor) {
      this.suppressorTimer -= dt;
      if (this.suppressorTimer <= 0) {
        this.isTogglingSuppressor = false;
        this.suppressorTimer = 0;
        const w = this.getActiveWeapon();
        if (WEAPON_SPECS[w.id].hasSuppressor) {
          w.silenced = !w.silenced;
        }
      }
    }

    // Reload completion
    if (this.isReloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.isReloading = false;
        this.reloadTimer = 0;
        const w = this.getActiveWeapon();
        const spec = WEAPON_SPECS[w.id];
        const needed = spec.clipSize - w.clip;
        const load = Math.min(needed, w.reserve);
        w.clip += load;
        w.reserve -= load;
      }
    }

    // Recoil & dynamic spread recovery
    this.timeSinceLastShot += dt;
    const spec = this.getActiveSpec();
    const decayRate = Math.max(0.08, spec.recoilDecay);
    const recoverFactor = Math.exp(-dt * (6.5 + decayRate * 22));
    const kickRecover = Math.exp(-dt * (8.5 + decayRate * 24));
    this.recoilKick *= kickRecover;
    if (this.recoilKick < 0.0005) this.recoilKick = 0;
    this.dynamicSpread *= recoverFactor;

    if (this.timeSinceLastShot > Math.max(0.11, spec.fireInterval * 1.15)) {
      const rec = Math.exp(-dt * (5.5 + decayRate * 24));
      this.recoilPitch *= rec;
      this.recoilYaw *= rec;
      if (Math.abs(this.recoilPitch) < 0.0002) this.recoilPitch = 0;
      if (Math.abs(this.recoilYaw) < 0.0002) this.recoilYaw = 0;
      if (this.timeSinceLastShot > 0.38) {
        this.shotIndex = 0;
      }
    }

    // Counter-strafe crisp reset: when grounded & horizontal speed drops below threshold,
    // settle dynamic movement bloom rapidly
    if (grounded && moveSpeed < 0.85) {
      this.dynamicSpread *= Math.exp(-dt * 12);
    }

    // Queued P-9 3-round burst shots
    if (this.burstRemaining > 0) {
      this.burstTimer -= dt;
      if (this.burstTimer <= 0) {
        this.burstRemaining -= 1;
        this.burstTimer = 0.055;
        const w = this.getActiveWeapon();
        if (w.id === 'p9' && w.clip > 0 && !this.isReloading && this.deployTimer <= 0) {
          return this.executeBulletShot(w, spec, moveSpeed, grounded, crouching);
        }
        this.burstRemaining = 0;
      }
    }

    return null;
  }

  /**
   * Attempts primary attack (LMB).
   * @param triggerHeld true if button is held, false if only checking tap
   * @param justPressed true on initial press frame
   */
  public tryPrimaryFire(
    triggerHeld: boolean,
    justPressed: boolean,
    moveSpeed: number,
    grounded: boolean,
    crouching: boolean
  ): WeaponFireEvent | null {
    const w = this.getActiveWeapon();
    const spec = WEAPON_SPECS[w.id];

    if (this.deployTimer > 0 || this.isReloading || this.isTogglingSuppressor) {
      return null;
    }
    if (this.fireCooldown > 0) return null;

    if (!spec.automatic && !justPressed) {
      return null;
    }
    if (spec.automatic && !triggerHeld && !justPressed) {
      return null;
    }

    // Combat Blade slash (LMB)
    if (spec.category === 'melee') {
      this.fireCooldown = spec.fireInterval;
      this.fireAnimDuration = spec.fireInterval;
      this.fireAnimTimer = spec.fireInterval;
      this.lastMeleeHeavy = false;
      return this.populateFireEvent(w, spec, 0, 0, 0, true, false, false, 20);
    }

    // Grenade throw (LMB)
    if (spec.category === 'grenade') {
      if (w.clip <= 0) return null;
      this.fireCooldown = spec.fireInterval;
      this.fireAnimDuration = 0.35;
      this.fireAnimTimer = 0.35;
      this.consumeGrenade(w);
      return this.populateFireEvent(w, spec, 0, 0, 0, false, false, true, spec.damage);
    }

    // Breach Charge is planted via Plant/Hold E or dedicated match controller hook, not shot as a projectile
    if (spec.category === 'c4') {
      return null;
    }

    // Firearms
    if (w.clip <= 0) {
      if (w.reserve > 0) {
        this.startReload();
      }
      return null;
    }

    // P-9 3-round burst
    if (spec.hasBurst && w.burstMode) {
      const fired = this.executeBulletShot(w, spec, moveSpeed, grounded, crouching);
      if (w.clip > 0) {
        this.burstRemaining = Math.min(2, w.clip);
        this.burstTimer = 0.055;
        this.fireCooldown = 0.42;
      }
      return fired;
    }

    return this.executeBulletShot(w, spec, moveSpeed, grounded, crouching);
  }

  /**
   * Attempts secondary action (RMB):
   * - SR-338: cycles scope 0 -> 1 -> 2 -> 0
   * - T-16 / P-45: toggles suppressor attach/detach
   * - P-9: toggles 3-round burst mode
   * - Combat Blade: heavy stab (65 dmg / 195 backstab)
   */
  public trySecondaryAction(): WeaponFireEvent | null {
    const w = this.getActiveWeapon();
    const spec = WEAPON_SPECS[w.id];

    if (this.deployTimer > 0 || this.isReloading || this.isTogglingSuppressor) {
      return null;
    }

    if (spec.category === 'melee') {
      if (this.fireCooldown > 0) return null;
      const heavyInterval = 0.9;
      this.fireCooldown = heavyInterval;
      this.fireAnimDuration = heavyInterval;
      this.fireAnimTimer = heavyInterval;
      this.lastMeleeHeavy = true;
      return this.populateFireEvent(w, spec, 0, 0, 0, true, true, false, 65);
    }

    if (spec.hasScope) {
      if (this.sniperBoltTimer > 0) return null;
      this.scopeStage = this.scopeStage === 0 ? 1 : this.scopeStage === 1 ? 2 : 0;
      return null;
    }

    if (spec.hasSuppressor) {
      this.isTogglingSuppressor = true;
      this.suppressorTimer = this.suppressorDuration;
      return null;
    }

    if (spec.hasBurst) {
      w.burstMode = !w.burstMode;
      return null;
    }

    return null;
  }

  /**
   * Computes authentic tactical movement-scaled + counter-strafe + crouch + air spread in radians.
   */
  public getCurrentSpread(moveSpeed: number, grounded: boolean, crouching: boolean): number {
    const w = this.getActiveWeapon();
    const spec = WEAPON_SPECS[w.id];

    if (spec.category === 'melee' || spec.category === 'grenade' || spec.category === 'c4') {
      return 0;
    }

    let spread = spec.baseSpread;

    // SR-338 hip-fire vs scoped accuracy
    if (spec.hasScope && this.scopeStage === 0) {
      spread += 0.036;
    }

    // Suppressor slightly tightens T-16/P-45 spread
    if (spec.hasSuppressor && w.silenced) {
      spread *= 0.84;
    }

    // Counter-strafe crisp reset: near-zero movement penalty below 0.85 m/s
    const counterStrafeThreshold = 0.85;
    if (moveSpeed > counterStrafeThreshold) {
      const norm = Math.min(
        1.25,
        (moveSpeed - counterStrafeThreshold) / Math.max(0.5, spec.moveSpeed - counterStrafeThreshold)
      );
      spread += Math.pow(norm, 1.35) * spec.moveSpreadFactor;
    }

    if (crouching) {
      spread *= spec.crouchSpreadMultiplier;
    }

    if (!grounded) {
      spread += spec.airSpreadPenalty;
    }

    spread += this.dynamicSpread;
    return spread;
  }

  /**
   * Computes spread-perturbed world-space bullet direction into `outDir` with zero allocations.
   */
  public computeShotDirection(
    forward: THREE.Vector3,
    spreadRad: number,
    outDir: THREE.Vector3
  ): void {
    outDir.copy(forward).normalize();
    if (spreadRad <= 1e-6) return;

    // Orthonormal basis around forward
    _right.crossVectors(outDir, _worldUp);
    if (_right.lengthSq() < 1e-5) {
      _right.set(1, 0, 0);
    } else {
      _right.normalize();
    }
    _up.crossVectors(_right, outDir).normalize();

    // Box-Muller / Gaussian-biased radial spread (clusters center shots realistically)
    const u1 = Math.max(1e-6, Math.random());
    const u2 = Math.random();
    const r = Math.min(2.2, Math.sqrt(-0.55 * Math.log(u1))) * spreadRad;
    const theta = u2 * Math.PI * 2;

    outDir.addScaledVector(_right, Math.cos(theta) * r);
    outDir.addScaledVector(_up, Math.sin(theta) * r);
    outDir.normalize();
  }

  /**
   * Populates and returns a pre-allocated ViewmodelUpdateParams object (zero GC).
   */
  public getViewmodelParams(
    time: number,
    moveSpeed: number,
    grounded: boolean,
    crouching: boolean,
    lookDeltaX = 0,
    lookDeltaY = 0
  ): ViewmodelUpdateParams {
    const w = this.getActiveWeapon();
    const p = this.vmParams;

    p.time = time;
    p.moveSpeed = moveSpeed;
    p.grounded = grounded;
    p.crouching = crouching;
    p.recoilKick = this.recoilKick;
    p.isFiring = this.fireAnimTimer > 0;
    p.fireAnimProgress =
      this.fireAnimDuration > 0 ? 1 - this.fireAnimTimer / this.fireAnimDuration : 1;
    p.isReloading = this.isReloading;
    p.reloadProgress =
      this.isReloading && this.reloadDuration > 0
        ? 1 - this.reloadTimer / this.reloadDuration
        : 0;
    p.isDeploying = this.deployTimer > 0;
    p.deployProgress =
      this.deployDuration > 0 ? 1 - this.deployTimer / this.deployDuration : 1;
    p.isTogglingSuppressor = this.isTogglingSuppressor;
    p.suppressorProgress = this.isTogglingSuppressor
      ? 1 - this.suppressorTimer / this.suppressorDuration
      : 0;
    p.silenced = w.silenced;
    p.scopeStage = this.scopeStage;
    p.lookDeltaX = lookDeltaX;
    p.lookDeltaY = lookDeltaY;
    p.meleeHeavy = this.lastMeleeHeavy;

    return p;
  }

  private executeBulletShot(
    w: WeaponInstance,
    spec: WeaponSpec,
    moveSpeed: number,
    grounded: boolean,
    crouching: boolean
  ): WeaponFireEvent {
    const spreadRad = this.getCurrentSpread(moveSpeed, grounded, crouching);

    w.clip -= 1;
    this.fireCooldown = spec.fireInterval;
    this.fireAnimDuration = Math.max(0.14, spec.fireInterval);
    this.fireAnimTimer = this.fireAnimDuration;
    this.timeSinceLastShot = 0;

    // SR-338 bolt cycle unscopes during bolt pull and rescales back after 1.45s
    if (spec.hasScope) {
      this.sniperRescopeStage = this.scopeStage;
      this.scopeStage = 0;
      this.sniperBoltTimer = spec.fireInterval;
    }

    // Learnable spray pattern delta
    const pat = spec.sprayPattern;
    const idx = Math.min(this.shotIndex, pat.length - 1);
    const prevIdx = Math.max(0, idx - 1);
    const targetPitch = pat[idx][0];
    const targetYaw = pat[idx][1];
    const deltaPitch =
      this.shotIndex === 0 ? targetPitch : targetPitch - pat[prevIdx][0] + spec.recoilClimb * 0.28;
    const deltaYaw = this.shotIndex === 0 ? targetYaw : targetYaw - pat[prevIdx][1];

    const suppScale = spec.hasSuppressor && w.silenced ? 0.85 : 1.0;
    this.recoilPitch = Math.min(0.16, this.recoilPitch + deltaPitch * suppScale);
    this.recoilYaw = Math.max(-0.08, Math.min(0.08, this.recoilYaw + deltaYaw * suppScale));
    const kickImpulse =
      spec.id === 'sr338'
        ? 1.15
        : spec.id === 'h50'
        ? 0.95
        : spec.id === 'r47'
        ? 0.58
        : spec.id === 't16'
        ? 0.42 * suppScale
        : 0.4;
    this.recoilKick = Math.min(1.45, this.recoilKick + kickImpulse);
    this.dynamicSpread = Math.min(0.065, this.dynamicSpread + spec.recoilClimb * 0.45 * suppScale);
    this.shotIndex += 1;

    return this.populateFireEvent(
      w,
      spec,
      spreadRad,
      deltaPitch * suppScale,
      deltaYaw * suppScale,
      false,
      false,
      false,
      spec.damage
    );
  }

  private populateFireEvent(
    w: WeaponInstance,
    spec: WeaponSpec,
    spreadRad: number,
    recoilPitch: number,
    recoilYaw: number,
    isMelee: boolean,
    isHeavyMelee: boolean,
    isGrenade: boolean,
    damage: number
  ): WeaponFireEvent {
    const ev = this.fireEvent;
    ev.fired = true;
    ev.weaponId = w.id;
    ev.silenced = w.silenced;
    ev.isMelee = isMelee;
    ev.isHeavyMelee = isHeavyMelee;
    ev.isGrenade = isGrenade;
    ev.spreadRad = spreadRad;
    ev.recoilPitch = recoilPitch;
    ev.recoilYaw = recoilYaw;
    ev.damage = damage;
    ev.armorRatio = spec.armorRatio;
    ev.rangeModifier = spec.rangeModifier;
    ev.penetrationPower = spec.penetrationPower;
    ev.killReward = spec.killReward;
    return ev;
  }

  private consumeGrenade(w: WeaponInstance): void {
    if (w.reserve > 0) {
      w.reserve -= 1;
    } else {
      w.clip = 0;
      const idx = this.grenades.indexOf(w);
      if (idx !== -1) {
        this.grenades.splice(idx, 1);
      }
      if (this.activeGrenadeIdx >= this.grenades.length) {
        this.activeGrenadeIdx = 0;
      }
      this.equipBestAvailableSlot();
    }
  }

  private equipSlot(slot: WeaponSlot): boolean {
    const next = this.getWeaponInSlot(slot);
    if (!next) return false;
    if (slot === this.activeSlot) return false;

    this.prevSlot = this.activeSlot;
    this.activeSlot = slot;
    this.clearTransientStates();
    this.startDeploy(WEAPON_SPECS[next.id].deployTime);
    return true;
  }

  private equipBestAvailableSlot(): void {
    if (this.primary) {
      this.equipSlot(1);
    } else if (this.secondary) {
      this.equipSlot(2);
    } else {
      this.equipSlot(3);
    }
  }

  private startDeploy(duration: number): void {
    this.deployDuration = duration;
    this.deployTimer = duration;
    this.fireCooldown = Math.max(this.fireCooldown, duration * 0.72);
  }

  private clearTransientStates(): void {
    this.isReloading = false;
    this.reloadTimer = 0;
    this.isTogglingSuppressor = false;
    this.suppressorTimer = 0;
    this.scopeStage = 0;
    this.sniperRescopeStage = 0;
    this.sniperBoltTimer = 0;
    this.burstRemaining = 0;
    this.burstTimer = 0;
    this.recoilKick = 0;
    this.shotIndex = 0;
    this.fireAnimTimer = 0;
    this.lastMeleeHeavy = false;
  }

  private findGrenade(id: WeaponId): WeaponInstance | null {
    for (let i = 0; i < this.grenades.length; i++) {
      if (this.grenades[i].id === id) return this.grenades[i];
    }
    return null;
  }
}
