import * as THREE from 'three';
import { PLAYER_CROUCH_EYE, PLAYER_STAND_EYE, WorldPhysics, WorldRayHit } from '../engine/Physics';
import { BotActionState, BotPerceptionEvent, BotTacticalAssignment } from '../types/ai';
import { CombatantSnapshot, MatchPhase, Team } from '../types/game';
import { BombsiteBounds, ZoneId } from '../types/map';
import { WeaponSlot } from '../types/weapons';
import { NavGraph } from './NavGraph';
import { RotationRecommendation } from './TacticalDirector';

export interface BotAmmoState {
  clip: number;
  reserve: number;
  reloading: boolean;
  hasPrimary: boolean;
}

export interface BotUpdateInput {
  dt: number;
  nowSec: number;
  self: CombatantSnapshot;
  ammo: BotAmmoState;
  combatants: readonly CombatantSnapshot[];
  assignment: BotTacticalAssignment;
  rotation: RotationRecommendation | null;
  perceptions: readonly BotPerceptionEvent[];
  phase: MatchPhase;
  bombPlanted: boolean;
  bombSite: 'A' | 'B' | null;
  bombPosition: THREE.Vector3 | null;
  inBombsite: 'A' | 'B' | null;
  bombsiteA: BombsiteBounds;
  bombsiteB: BombsiteBounds;
}

export interface BotControlOutput {
  wishX: number;
  wishZ: number;
  jump: boolean;
  crouch: boolean;
  yaw: number;
  pitch: number;
  fire: boolean;
  reload: boolean;
  plantOrDefuse: boolean;
  switchSlot: WeaponSlot | null;
  extraSpreadRad: number;
}

// Module-scoped zero-allocation scratch objects
const scratchEyeA = new THREE.Vector3();
const scratchEyeB = new THREE.Vector3();
const scratchFeelerOrigin = new THREE.Vector3();
const scratchFeelerDir = new THREE.Vector3();
const scratchHit: WorldRayHit = {
  hit: false,
  distance: 0,
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  surface: 'sandstone',
  penetrable: false,
};
const FEELER_ANGLE_RAD = (35 * Math.PI) / 180;
const FEELER_COS = Math.cos(FEELER_ANGLE_RAD);
const FEELER_SIN = Math.sin(FEELER_ANGLE_RAD);
const FEELER_DIST = 1.2;

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function stepAngleCapped(
  current: number,
  target: number,
  maxRateRadPerSec: number,
  dt: number,
  responsiveness = 8.0
): number {
  const diff = normalizeAngle(target - current);
  const maxStep = maxRateRadPerSec * dt;
  const smoothStep = diff * Math.min(1, responsiveness * dt);
  const step = Math.abs(smoothStep) > maxStep ? Math.sign(smoothStep) * maxStep : smoothStep;
  return normalizeAngle(current + step);
}

function stepScalarCapped(
  current: number,
  target: number,
  maxRatePerSec: number,
  dt: number,
  responsiveness = 8.0
): number {
  const diff = target - current;
  const maxStep = maxRatePerSec * dt;
  const smoothStep = diff * Math.min(1, responsiveness * dt);
  const step = Math.abs(smoothStep) > maxStep ? Math.sign(smoothStep) * maxStep : smoothStep;
  return current + step;
}

function isSemiAutoWeapon(weaponId: string): boolean {
  return weaponId === 'sr338' || weaponId === 'h50' || weaponId === 'p45' || weaponId === 'p9';
}

function isSniperWeapon(weaponId: string): boolean {
  return weaponId === 'sr338';
}

/**
 * Human-like tactical AI state machine for Sandline Tactical bots.
 * Zero per-frame allocations: mutates and returns a pre-allocated BotControlOutput.
 */
export class BotController {
  public readonly botId: string;
  public simDebug = false;

  private readonly navGraph: NavGraph;
  private readonly physics: WorldPhysics;

  // Personality parameters (seeded per bot for organic variety)
  private readonly reactionDuration: number;
  private readonly aimSkill: number; // 0.72 .. 1.0
  private readonly swayPhase: number;

  // Pre-allocated path & output buffers
  private readonly path: number[] = [];
  private pathCursor = 0;
  private goalNodeId = -1;
  private routeZoneCursor = 0;
  private lastStrategyKey = '';

  private readonly output: BotControlOutput = {
    wishX: 0,
    wishZ: 0,
    jump: false,
    crouch: false,
    yaw: 0,
    pitch: 0,
    fire: false,
    reload: false,
    plantOrDefuse: false,
    switchSlot: null,
    extraSpreadRad: 0.044,
  };

  // Tactical state machine
  private state: BotActionState = 'NAVIGATE';
  private stateTimer = 0;
  private holdTimer = 0;
  private repathTimer = 0;

  // Aim & perception state
  private currentYaw = 0;
  private currentPitch = 0;
  private targetId: string | null = null;
  private lastTargetId: string | null = null;
  private reactionTimer = 0;
  private justAcquiredThisTick = false;
  private lastSeenTargetX = 0;
  private lastSeenTargetZ = 0;
  private lastSeenTime = -100;

  private heardThreatX = 0;
  private heardThreatZ = 0;
  private heardThreatTime = -100;
  private teammateFightX = 0;
  private teammateFightZ = 0;
  private teammateFightTime = -100;
  private lastPosX = 0;
  private lastPosY = 0;
  private lastPosZ = 0;
  private lastHorizSpeed = 0;
  private lastSimTimeSec = 0;
  private simDebugTraceTimer = 0;
  private spawnX = 0;
  private spawnZ = 0;
  private liveElapsedSec = 0;
  private selfTeam: Team = 'CT';
  private routeNodeCursor = 0;

  // Duel movement & burst control
  private strafeDir = 1;
  private smoothedStrafe = 1;
  private strafeSwitchTimer = 0.55;
  private crouchDuelTimer = 0;
  private burstShotsFired = 0;
  private burstShotAccum = 0;
  private burstTargetShots = 4;
  private burstPauseTimer = 0;
  private semiFireCooldown = 0;
  private wasFiringLastTick = false;
  private smoothedWishX = 0;
  private smoothedWishZ = 0;

  // Anti-stuck tracking (0.4s displacement window) + 1.5s stall logger
  private lastCheckX = 0;
  private lastCheckZ = 0;
  private stuckWindowTime = 0;
  private stuckIntendedDist = 0;
  private unstuckTimer = 0;
  private unstuckStrafeDir = 1;
  private stuckJumpQueued = false;
  private lowSpeedStallTimer = 0;
  private readonly recentNodes: [number, number, number] = [-1, -1, -1];
  private pathCommitTimer = 0;

  // Dumb-runner stress test mode (bypasses delaySec/HOLD_ANGLE/strats)
  public dumbRunnerMode = false;
  private dumbRunnerOutbound = true;

  public setDumbRunnerMode(enabled: boolean): void {
    this.dumbRunnerMode = enabled;
    this.dumbRunnerOutbound = true;
  }

  constructor(botId: string, navGraph: NavGraph, physics: WorldPhysics) {
    this.botId = botId;
    this.navGraph = navGraph;
    this.physics = physics;

    // Deterministic hash from botId for varied human personalities
    let hash = 0;
    for (let i = 0; i < botId.length; i++) {
      hash = (hash * 31 + botId.charCodeAt(i)) | 0;
    }
    const norm = (Math.abs(hash) % 1000) / 1000;
    this.reactionDuration = 0.26 + norm * 0.13; // 0.26s - 0.39s
    this.aimSkill = 0.74 + ((Math.abs(hash * 7) % 100) / 100) * 0.24;
    this.swayPhase = norm * Math.PI * 2;
  }

  public getState(): BotActionState {
    return this.state;
  }

  public setSimDebug(enabled: boolean): void {
    this.simDebug = enabled;
  }

  /**
   * Receives broadcast sound events (footsteps within 18m, gunshots/grenades within 45m).
   * Applies ±2.5m-4.0m deterministic positional jitter so bots know the zone/direction,
   * not exact pixel coordinates behind walls.
   */
  public onSoundHeard(
    x: number,
    y: number,
    z: number,
    radius: number,
    isEnemySound: boolean,
    nowSec: number,
    isTeammateCombat?: boolean
  ): void;
  public onSoundHeard(
    x: number,
    y: number,
    z: number,
    radius: number,
    nowSec: number,
    sourceTeam: Team | null,
    selfTeam?: Team
  ): void;
  public onSoundHeard(
    x: number,
    y: number,
    z: number,
    radius: number,
    arg5: boolean | number,
    arg6: number | Team | null,
    arg7?: boolean | Team
  ): void {
    let isEnemySound: boolean;
    let nowSec: number;
    let isTeammateCombat = false;

    if (typeof arg5 === 'boolean') {
      isEnemySound = arg5;
      nowSec = typeof arg6 === 'number' ? arg6 : 0;
      isTeammateCombat = typeof arg7 === 'boolean' ? arg7 : false;
    } else {
      nowSec = arg5;
      const sourceTeam = typeof arg6 === 'string' || arg6 === null ? arg6 : null;
      const teamRef = typeof arg7 === 'string' ? arg7 : this.selfTeam;
      isEnemySound = sourceTeam === null ? true : sourceTeam !== teamRef;
    }

    const dist = Math.hypot(x - this.lastPosX, z - this.lastPosZ);
    if (dist > radius) return;
    void y;

    if (isEnemySound) {
      if (nowSec >= this.heardThreatTime) {
        const j = this.computeSoundJitter(x, z, nowSec);
        this.heardThreatX = x + j.dx;
        this.heardThreatZ = z + j.dz;
        this.heardThreatTime = nowSec;
      }
    } else if (isTeammateCombat && dist <= 32 && dist >= 3.5) {
      if (nowSec >= this.teammateFightTime) {
        this.teammateFightX = x;
        this.teammateFightZ = z;
        this.teammateFightTime = nowSec;
      }
    }
  }

  private computeSoundJitter(x: number, z: number, nowSec: number): { dx: number; dz: number } {
    const seed =
      Math.sin(x * 12.9898 + z * 78.233 + Math.floor(nowSec * 2) * 37.719 + this.swayPhase) *
      43758.5453;
    const fracA = seed - Math.floor(seed);
    const seedB = Math.cos(x * 41.123 - z * 19.456 + this.swayPhase * 2.3) * 19283.741;
    const fracB = seedB - Math.floor(seedB);
    const angle = fracA * Math.PI * 2;
    const mag = 2.5 + fracB * 1.5; // 2.5m - 4.0m positional jitter
    return {
      dx: Math.cos(angle) * mag,
      dz: Math.sin(angle) * mag,
    };
  }

  public resetForRound(initialYaw = 0, spawnX = 0, spawnZ = 0): void {
    this.state = 'NAVIGATE';
    this.stateTimer = 0;
    this.holdTimer = 0;
    this.repathTimer = 0;
    this.path.length = 0;
    this.pathCursor = 0;
    this.goalNodeId = -1;
    this.routeZoneCursor = 0;
    this.routeNodeCursor = 0;
    this.lastStrategyKey = '';

    this.currentYaw = normalizeAngle(initialYaw);
    this.currentPitch = 0;
    this.targetId = null;
    this.lastTargetId = null;
    this.reactionTimer = this.reactionDuration;
    this.justAcquiredThisTick = false;
    this.lastSeenTime = -100;
    this.heardThreatTime = -100;
    this.teammateFightTime = -100;
    this.lastPosX = spawnX;
    this.lastPosY = 0;
    this.lastPosZ = spawnZ;
    this.lastHorizSpeed = 0;
    this.simDebugTraceTimer = 0;
    this.spawnX = spawnX;
    this.spawnZ = spawnZ;
    this.liveElapsedSec = 0;

    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.smoothedStrafe = this.strafeDir;
    this.strafeSwitchTimer = 0.5;
    this.crouchDuelTimer = 0;
    this.burstShotsFired = 0;
    this.burstShotAccum = 0;
    this.burstTargetShots = 3 + Math.floor(Math.random() * 2);
    this.burstPauseTimer = 0;
    this.semiFireCooldown = 0;
    this.wasFiringLastTick = false;
    this.smoothedWishX = 0;
    this.smoothedWishZ = 0;

    this.lastCheckX = spawnX;
    this.lastCheckZ = spawnZ;
    this.stuckWindowTime = 0;
    this.stuckIntendedDist = 0;
    this.unstuckTimer = 0;
    this.stuckJumpQueued = false;
    this.lowSpeedStallTimer = 0;
    this.recentNodes[0] = -1;
    this.recentNodes[1] = -1;
    this.recentNodes[2] = -1;
    this.pathCommitTimer = 0;
    this.dumbRunnerOutbound = true;
  }

  public update(input: BotUpdateInput): BotControlOutput {
    const out = this.output;
    out.wishX = 0;
    out.wishZ = 0;
    out.jump = false;
    out.crouch = false;
    out.fire = false;
    out.reload = false;
    out.plantOrDefuse = false;
    out.switchSlot = null;
    out.extraSpreadRad = 0.044;

    const { self, ammo, dt, nowSec, phase, assignment } = input;
    if (!self.alive) {
      this.smoothedWishX = 0;
      this.smoothedWishZ = 0;
      this.smoothedStrafe = 0;
      out.yaw = this.currentYaw;
      out.pitch = this.currentPitch;
      return out;
    }

    // Keep internal angles synced on round start / freeze
    this.selfTeam = self.team;
    if (phase === 'FREEZE' || phase === 'ROUND_END') {
      this.currentYaw = normalizeAngle(self.yaw);
      this.currentPitch = 0;
      this.smoothedWishX = 0;
      this.smoothedWishZ = 0;
      this.smoothedStrafe = this.strafeDir;
      out.yaw = this.currentYaw;
      out.pitch = 0;
      this.lastCheckX = self.position.x;
      this.lastCheckZ = self.position.z;
      this.stuckWindowTime = 0;
      this.stuckIntendedDist = 0;
      this.liveElapsedSec = 0;
      return out;
    }

    // Track latest position and live round elapsed time
    this.lastPosX = self.position.x;
    this.lastPosY = self.position.y;
    this.lastPosZ = self.position.z;
    this.lastHorizSpeed = Math.hypot(self.velocity.x, self.velocity.z);
    this.lastSimTimeSec = nowSec;
    this.liveElapsedSec += dt;

    // Track assignment route resets when strategy/targetZone shifts
    const strategyKey = `${assignment.strategy}:${assignment.targetZone}:${assignment.holdNodeId}`;
    if (strategyKey !== this.lastStrategyKey) {
      this.lastStrategyKey = strategyKey;
      this.routeZoneCursor = 0;
      this.routeNodeCursor = 0;
      this.repathTimer = 0;
    }

    // Cooldowns
    this.stateTimer += dt;
    if (this.holdTimer > 0) this.holdTimer -= dt;
    if (this.repathTimer > 0) this.repathTimer -= dt;
    if (this.pathCommitTimer > 0) this.pathCommitTimer -= dt;
    if (this.burstPauseTimer > 0) this.burstPauseTimer -= dt;
    if (this.semiFireCooldown > 0) this.semiFireCooldown -= dt;
    if (this.crouchDuelTimer > 0) this.crouchDuelTimer -= dt;
    if (this.unstuckTimer > 0) this.unstuckTimer -= dt;

    // 1. Scan for visible enemies via WorldPhysics.hasLineOfSight (zero allocations)
    const visibleEnemy = this.scanVisibleEnemy(self, input.combatants, nowSec);
    if (visibleEnemy && !this.justAcquiredThisTick && this.reactionTimer > 0) {
      this.reactionTimer = Math.max(0, this.reactionTimer - dt);
    }

    // 2. Listen for nearby gunfire if no direct visual target
    if (!visibleEnemy) {
      this.scanHeardGunfire(self, input.perceptions, nowSec);
    }

    // 3. Weapon & ammo management
    const activeId = self.activeWeaponId;
    if (ammo.clip === 0 && ammo.reserve === 0 && ammo.hasPrimary && activeId !== 'p45' && activeId !== 'p9' && activeId !== 'h50') {
      out.switchSlot = 2;
    } else if (activeId === 'blade') {
      out.switchSlot = ammo.hasPrimary ? 1 : 2;
    }

    const needsReload = ammo.clip === 0 && ammo.reserve > 0 && !ammo.reloading;
    const tacticalReload =
      !visibleEnemy &&
      ammo.clip <= 4 &&
      ammo.reserve > 0 &&
      !ammo.reloading &&
      activeId !== 'breach' &&
      activeId !== 'blade';

    if (needsReload || tacticalReload) {
      out.reload = true;
    }

    if (this.dumbRunnerMode) {
      this.enterState('NAVIGATE');
      const targetZone: ZoneId =
        self.team === 'T'
          ? this.dumbRunnerOutbound
            ? 'SITE_A'
            : 'T_SPAWN'
          : this.dumbRunnerOutbound
            ? 'SITE_B'
            : 'CT_SPAWN';
      const zoneNodes = this.navGraph.getNodesInZone(targetZone);
      const goalNode = zoneNodes.length > 0 ? zoneNodes[0] : null;
      if (goalNode) {
        if (this.isNearNode(self, goalNode.id, 1.5)) {
          this.dumbRunnerOutbound = !this.dumbRunnerOutbound;
          this.repathTimer = 0;
        }
        if (this.goalNodeId !== goalNode.id || this.pathCursor >= this.path.length || this.repathTimer <= 0) {
          this.setPathGoal(self, goalNode.id);
          this.repathTimer = 1.1;
        }
      }
      this.followCurrentPath(self, dt, nowSec, out, true);
    } else {
      // 4. Select high-level tactical state + Spawn-Exit Watchdog
      this.selectState(input, visibleEnemy, needsReload);
      const watchdogActive = this.runSpawnExitWatchdog(input, visibleEnemy);

      // 5. Execute active state behavior
      if (this.state === 'ENGAGE' && visibleEnemy) {
        this.executeEngage(input, visibleEnemy, out);
      } else if (this.state === 'RETREAT_COVER') {
        this.executeRetreatCover(input, visibleEnemy, out);
      } else if (this.state === 'PLANT_BOMB') {
        this.executePlantBomb(input, out);
      } else if (this.state === 'DEFUSE_BOMB') {
        this.executeDefuseBomb(input, out);
      } else if (this.state === 'HOLD_ANGLE') {
        this.executeHoldAngle(input, out);
      } else if (this.state === 'PEEK') {
        this.executePeek(input, out);
      } else {
        // NAVIGATE or ROTATE
        this.executeNavigate(input, out);
      }

      // 5b. Strat timing delay (capped <= 4.5s, after clearing spawn, never blocking combat/sound/bomb) & silent-walk speed cap
      const effectiveDelay = assignment.delaySec !== undefined ? Math.min(assignment.delaySec, 4.5) : 0;
      if (
        !watchdogActive &&
        !visibleEnemy &&
        !input.bombPlanted &&
        effectiveDelay > 0 &&
        this.liveElapsedSec < effectiveDelay &&
        this.liveElapsedSec > 3.0 &&
        Math.hypot(self.position.x - this.spawnX, self.position.z - this.spawnZ) >= 6.0 &&
        nowSec - this.heardThreatTime > 3.0 &&
        nowSec - this.teammateFightTime > 3.0 &&
        this.state !== 'PLANT_BOMB' &&
        this.state !== 'DEFUSE_BOMB'
      ) {
        out.wishX = 0;
        out.wishZ = 0;
      } else if (
        !watchdogActive &&
        !visibleEnemy &&
        assignment.silentWalk &&
        this.state !== 'ENGAGE' &&
        this.state !== 'RETREAT_COVER'
      ) {
        const mag = Math.hypot(out.wishX, out.wishZ);
        if (mag > 0.42) {
          out.wishX = (out.wishX / mag) * 0.42;
          out.wishZ = (out.wishZ / mag) * 0.42;
        }
      }
    }

    // 6. Smooth human movement acceleration / counter-strafe blending (no abrupt jerky flips)
    const desiredWishMag = Math.hypot(out.wishX, out.wishZ);
    const wishRate = desiredWishMag < 0.05 ? 15.0 : 9.5;
    const wishAlpha = 1 - Math.exp(-wishRate * dt);
    this.smoothedWishX += (out.wishX - this.smoothedWishX) * wishAlpha;
    this.smoothedWishZ += (out.wishZ - this.smoothedWishZ) * wishAlpha;
    const smoothedMag = Math.hypot(this.smoothedWishX, this.smoothedWishZ);
    if (desiredWishMag < 0.05 && smoothedMag < 0.025) {
      this.smoothedWishX = 0;
      this.smoothedWishZ = 0;
    } else if (smoothedMag > 1.0) {
      this.smoothedWishX /= smoothedMag;
      this.smoothedWishZ /= smoothedMag;
    }
    out.wishX = this.smoothedWishX;
    out.wishZ = this.smoothedWishZ;

    // 7. Ensure weapon switched off Breach Charge if no longer planting
    if (this.state !== 'PLANT_BOMB' && self.activeWeaponId === 'breach') {
      out.switchSlot = ammo.hasPrimary ? 1 : 2;
    }

    // 8. Teammate soft-separation (r = 1.1m) + 3-feeler wall-avoidance + anti-stuck recovery
    if (
      this.state !== 'PLANT_BOMB' &&
      this.state !== 'DEFUSE_BOMB' &&
      this.state !== 'HOLD_ANGLE'
    ) {
      this.applyTeammateSeparation(self, input.combatants, out);
      this.applyWallAvoidanceFeelers(self, out);
    }
    this.updateAntiStuck(self, dt, out);

    // 9. Stun grenade blindness override (inaccurate panic spray or cover crouch)
    if (self.flashAlpha > 0.42) {
      out.fire =
        visibleEnemy !== null &&
        this.reactionTimer <= 0 &&
        ammo.clip > 0 &&
        !ammo.reloading &&
        Math.random() < 0.25;
      out.crouch = true;
      this.currentYaw = normalizeAngle(this.currentYaw + Math.sin(nowSec * 9.0 + this.swayPhase) * 1.4 * dt);
    }

    // 10. Realistic standing / moving bot dispersion
    const horizSpeed = Math.hypot(self.velocity.x, self.velocity.z);
    const finalWishMag = Math.hypot(out.wishX, out.wishZ);
    if (self.flashAlpha > 0.42) {
      out.extraSpreadRad = 0.14;
    } else if (finalWishMag > 0.2 || horizSpeed > 1.25) {
      out.extraSpreadRad = 0.072; // moving (~4.1 deg)
    } else if (out.crouch || self.crouching) {
      out.extraSpreadRad = 0.034; // crouched still (~1.95 deg)
    } else {
      out.extraSpreadRad = 0.044; // standing still (~2.5 deg)
    }

    out.yaw = this.currentYaw;
    out.pitch = this.currentPitch;
    this.wasFiringLastTick = out.fire;

    if (this.simDebug) {
      this.simDebugTraceTimer += dt;
      if (this.simDebugTraceTimer >= 1.0) {
        this.simDebugTraceTimer = 0;
        this.logSimTrace(this.state);
      }
    }

    return out;
  }

  private scanVisibleEnemy(
    self: CombatantSnapshot,
    combatants: readonly CombatantSnapshot[],
    nowSec: number
  ): CombatantSnapshot | null {
    this.justAcquiredThisTick = false;

    if (self.flashAlpha > 0.55) {
      this.targetId = null;
      if (nowSec - this.lastSeenTime > 0.35) {
        this.lastTargetId = null;
        this.reactionTimer = this.reactionDuration;
      }
      return null;
    }

    const eyeY = self.position.y + (self.crouching ? PLAYER_CROUCH_EYE : PLAYER_STAND_EYE);
    scratchEyeA.set(self.position.x, eyeY, self.position.z);

    const fwdX = -Math.sin(this.currentYaw);
    const fwdZ = -Math.cos(this.currentYaw);

    let bestEnemy: CombatantSnapshot | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < combatants.length; i++) {
      const other = combatants[i];
      if (!other.alive || other.team === self.team) continue;

      const dx = other.position.x - self.position.x;
      const dz = other.position.z - self.position.z;
      const horizDist = Math.hypot(dx, dz);
      if (horizDist > 88) continue;

      // Strict forward FOV check (~110 deg normally, ~150 deg if < 6m close-quarters)
      if (horizDist > 0.5) {
        const dot = (dx * fwdX + dz * fwdZ) / horizDist;
        const minDot = horizDist < 6.0 ? 0.25 : 0.5736; // cos(55 deg) = 0.5736 -> 110 deg FOV
        if (dot < minDot && !(other.id === this.targetId && dot > 0.0)) continue;
      }

      const targetTorsoY = other.position.y + (other.crouching ? 0.68 : 1.06);
      scratchEyeB.set(other.position.x, targetTorsoY, other.position.z);

      if (!this.physics.hasLineOfSight(scratchEyeA, scratchEyeB, scratchHit)) {
        continue;
      }

      // Multi-point torso visibility check (±0.16m perpendicular) to block pixel-sniping through tiny cracks
      let torsoClear = true;
      if (horizDist > 0.5) {
        const inv = 1 / horizDist;
        const perpX = -dz * inv;
        const perpZ = dx * inv;
        const offset = 0.16;

        scratchEyeB.set(
          other.position.x + perpX * offset,
          targetTorsoY,
          other.position.z + perpZ * offset
        );
        const rightClear = this.physics.hasLineOfSight(scratchEyeA, scratchEyeB, scratchHit);

        scratchEyeB.set(
          other.position.x - perpX * offset,
          targetTorsoY,
          other.position.z - perpZ * offset
        );
        const leftClear = this.physics.hasLineOfSight(scratchEyeA, scratchEyeB, scratchHit);

        torsoClear = horizDist > 8.0 ? rightClear && leftClear : rightClear || leftClear;
      }

      if (torsoClear) {
        // Prefer current target slightly to avoid jittery target-switching
        const stickyBonus = other.id === this.targetId ? -6.0 : 0;
        const score = horizDist + stickyBonus;
        if (score < bestScore) {
          bestScore = score;
          bestEnemy = other;
        }
      }
    }

    if (bestEnemy) {
      const lostTooLong = nowSec - this.lastSeenTime > 0.35;
      if (this.lastTargetId !== bestEnemy.id || lostTooLong) {
        this.reactionTimer = this.reactionDuration;
        this.justAcquiredThisTick = true;
        this.burstShotsFired = 0;
        this.burstShotAccum = 0;
        this.burstTargetShots = 3 + Math.floor(Math.random() * 2); // 3-4 rounds
      }
      this.targetId = bestEnemy.id;
      this.lastTargetId = bestEnemy.id;
      this.lastSeenTargetX = bestEnemy.position.x;
      this.lastSeenTargetZ = bestEnemy.position.z;
      this.lastSeenTime = nowSec;
    } else {
      this.targetId = null;
      if (nowSec - this.lastSeenTime > 0.35) {
        this.lastTargetId = null;
        this.reactionTimer = this.reactionDuration;
      }
    }

    return bestEnemy;
  }

  private scanHeardGunfire(
    self: CombatantSnapshot,
    perceptions: readonly BotPerceptionEvent[],
    nowSec: number
  ): void {
    let newestTime = this.heardThreatTime;
    for (let i = 0; i < perceptions.length; i++) {
      const ev = perceptions[i];
      if (ev.team === self.team) continue;
      if (ev.type !== 'GUNFIRE' && ev.type !== 'ENEMY_SPOTTED') continue;
      if (nowSec - ev.timestamp > 2.6) continue;
      if (ev.timestamp <= newestTime) continue;

      const dist = Math.hypot(ev.position.x - self.position.x, ev.position.z - self.position.z);
      if (dist <= 45) {
        newestTime = ev.timestamp;
        this.heardThreatTime = ev.timestamp;
        if (ev.type === 'GUNFIRE') {
          const j = this.computeSoundJitter(ev.position.x, ev.position.z, ev.timestamp);
          this.heardThreatX = ev.position.x + j.dx;
          this.heardThreatZ = ev.position.z + j.dz;
        } else {
          this.heardThreatX = ev.position.x;
          this.heardThreatZ = ev.position.z;
        }
      }
    }
  }

  private selectState(
    input: BotUpdateInput,
    visibleEnemy: CombatantSnapshot | null,
    needsReload: boolean
  ): void {
    const { self, ammo, nowSec, bombPlanted, bombPosition, inBombsite, rotation } = input;
    const recentEnemyContact = nowSec - this.lastSeenTime < 2.8;

    // 1. Retreat to cover if critically wounded (< 35 HP) or reloading under threat
    if (
      (self.hp < 35 && (visibleEnemy !== null || recentEnemyContact)) ||
      ((ammo.reloading || needsReload) && (visibleEnemy !== null || recentEnemyContact))
    ) {
      if (this.state !== 'RETREAT_COVER') {
        this.enterState('RETREAT_COVER');
        const threatX = visibleEnemy ? visibleEnemy.position.x : this.lastSeenTargetX;
        const threatZ = visibleEnemy ? visibleEnemy.position.z : this.lastSeenTargetZ;
        const coverId = this.navGraph.findCoverNodeNear(
          self.position.x,
          self.position.y,
          self.position.z,
          threatX,
          threatZ
        );
        this.setPathGoal(self, coverId);
      }
      return;
    }

    // 2. Direct engagement overrides navigation/objective unless sticking critical defuse
    if (visibleEnemy) {
      if (this.state !== 'ENGAGE') {
        this.enterState('ENGAGE');
      }
      return;
    }

    // 3. CT Defuse logic when bomb is planted
    if (self.team === 'CT' && bombPlanted && bombPosition) {
      const distToBomb = Math.hypot(
        bombPosition.x - self.position.x,
        bombPosition.z - self.position.z
      );
      if (distToBomb <= 2.2 && Math.abs(bombPosition.y - self.position.y) < 1.8) {
        if (this.state !== 'DEFUSE_BOMB') {
          this.enterState('DEFUSE_BOMB');
        }
        return;
      }
      if (this.state !== 'ROTATE') {
        this.enterState('ROTATE');
        const bombNode = this.navGraph.findNearestNode(
          bombPosition.x,
          bombPosition.y,
          bombPosition.z
        );
        this.setPathGoal(self, bombNode);
      }
      return;
    }

    // 4. Attacker plant logic when carrying Breach Charge inside target zone (or push to site if holding outside)
    if (self.team === 'T' && self.hasC4 && !bombPlanted) {
      if (inBombsite !== null) {
        const safeToPlant = nowSec - this.lastSeenTime > 1.8;
        if (safeToPlant) {
          if (this.state !== 'PLANT_BOMB') {
            this.enterState('PLANT_BOMB');
          }
          return;
        }
      } else if (
        this.state === 'HOLD_ANGLE' ||
        this.state === 'PEEK' ||
        (input.assignment.targetZone !== 'SITE_A' && input.assignment.targetZone !== 'SITE_B')
      ) {
        if (this.state !== 'NAVIGATE' && this.state !== 'ROTATE') {
          this.enterState('ROTATE');
          const siteZone: ZoneId =
            input.assignment.targetZone === 'SITE_B' ||
            input.assignment.strategy === 'T_RUSH_B' ||
            input.assignment.strategy === 'T_B_SPLIT' ||
            input.assignment.strategy === 'T_LOWER_B_WRAP' ||
            input.assignment.strategy === 'T_CONTACT_B' ||
            input.assignment.strategy === 'T_B_TUNNELS_REHIT' ||
            input.assignment.strategy === 'T_FAKE_LONG_A_RUSH_B' ||
            input.assignment.strategy === 'T_DOUBLE_FAKE_MID_TO_B' ||
            input.assignment.strategy === 'T_MID_DOORS_CT_RUSH'
              ? 'SITE_B'
              : 'SITE_A';
          const siteNodes = this.navGraph.getNodesInZone(siteZone);
          if (siteNodes.length > 0) {
            this.setPathGoal(self, siteNodes[0].id);
          }
        }
        return;
      }
    }

    // 4b. Rotate toward nearby teammate gunfight to trade kills
    if (
      nowSec - this.teammateFightTime < 2.2 &&
      !self.hasC4 &&
      (self.team === 'T' || !bombPlanted)
    ) {
      const fightDist = Math.hypot(
        this.teammateFightX - self.position.x,
        this.teammateFightZ - self.position.z
      );
      if (fightDist > 5.0 && fightDist < 26.0 && this.state !== 'ROTATE') {
        this.enterState('ROTATE');
        const fightNode = this.navGraph.findNearestNode(
          this.teammateFightX,
          self.position.y,
          this.teammateFightZ
        );
        this.setPathGoal(self, fightNode);
        return;
      }
    }

    // 5. CT Rotation on TacticalDirector recommendation
    if (
      self.team === 'CT' &&
      rotation &&
      rotation.urgency >= 0.45 &&
      input.assignment.targetZone === rotation.targetZone
    ) {
      const nearGoal = this.isNearNode(self, input.assignment.holdNodeId, 2.5);
      if (!nearGoal && this.state !== 'ROTATE') {
        this.enterState('ROTATE');
        this.setPathGoal(self, input.assignment.holdNodeId);
        return;
      }
    }

    // 6. Holding / Peeking once arrived at a meaningful forward holdNodeId
    const holdNodeId = input.assignment.holdNodeId;
    const holdNode = this.navGraph.getNode(holdNodeId);
    const isSpawnNode =
      holdNode !== undefined && (holdNode.zone === 'T_SPAWN' || holdNode.zone === 'CT_SPAWN');

    if ((!isSpawnNode || this.liveElapsedSec <= 4.0) && this.isNearNode(self, holdNodeId, 2.2)) {
      const maxPassiveHold = 4.5 + (this.swayPhase % 1.5); // 4.5s - 6.0s cap
      const teammateEngaging = nowSec - this.teammateFightTime < 3.0;

      if (this.state === 'HOLD_ANGLE') {
        if (this.stateTimer >= maxPassiveHold || (teammateEngaging && self.team === 'T' && !bombPlanted)) {
          // Never freeze indefinitely in HOLD_ANGLE: advance on T-side or peek/probe
          if (self.team === 'T' && !bombPlanted && holdNode && holdNode.zone !== 'SITE_A' && holdNode.zone !== 'SITE_B') {
            const siteZone: ZoneId = input.assignment.targetZone === 'SITE_B' ? 'SITE_B' : 'SITE_A';
            const siteNodes = this.navGraph.getNodesInZone(siteZone);
            if (siteNodes.length > 0) {
              this.enterState('ROTATE');
              this.setPathGoal(self, siteNodes[0].id);
              return;
            }
          }
          this.enterState('PEEK');
          this.holdTimer = 0.85 + Math.random() * 0.55;
        } else if (this.holdTimer <= 0 && holdNode?.isPeek) {
          this.enterState('PEEK');
          this.holdTimer = 0.8 + Math.random() * 0.6;
        }
      } else if (this.state === 'PEEK' && this.holdTimer <= 0) {
        this.enterState('HOLD_ANGLE');
        this.holdTimer = 1.6 + Math.random() * 1.4;
      } else if (this.state !== 'PEEK') {
        this.enterState('HOLD_ANGLE');
        this.holdTimer = 1.8 + Math.random() * 1.4;
      }
      return;
    }

    // 7. Default: navigate along tactical route
    if (this.state !== 'NAVIGATE' && this.state !== 'ROTATE') {
      this.enterState('NAVIGATE');
      this.repathTimer = 0;
    }
  }

  private enterState(next: BotActionState): void {
    const prev = this.state;
    this.state = next;
    this.stateTimer = 0;
    if (this.simDebug && prev !== next) {
      this.logSimTrace(`${prev}->${next}`);
    }
  }

  private logSimTrace(stateLabel: string): void {
    const currNode = this.pathCursor < this.path.length ? this.path[this.pathCursor] : -1;
    console.log(
      `[SIM] t=${this.lastSimTimeSec.toFixed(2)} | ${this.botId} | pos=(${this.lastPosX.toFixed(1)},${this.lastPosY.toFixed(1)},${this.lastPosZ.toFixed(1)}) | state=${stateLabel} | node=${currNode}->${this.goalNodeId} | pathLen=${this.path.length} | speed=${this.lastHorizSpeed.toFixed(2)}`
    );
  }

  private executeEngage(
    input: BotUpdateInput,
    enemy: CombatantSnapshot,
    out: BotControlOutput
  ): void {
    const { self, ammo, dt, nowSec } = input;
    const eyeY = self.position.y + (self.crouching ? PLAYER_CROUCH_EYE : PLAYER_STAND_EYE);

    // Center-of-mass (chest/sternum) aim point across ALL shots — never aim at head height
    const aimHeightOffset = enemy.crouching ? 0.68 : 1.06;

    const dx = enemy.position.x - self.position.x;
    const dy = enemy.position.y + aimHeightOffset - eyeY;
    const dz = enemy.position.z - self.position.z;
    const horizDist = Math.hypot(dx, dz);

    // Realistic sinusoidal human tracking lag & overshoot (~0.065 - 0.095 rad)
    const skillNorm = Math.max(0, Math.min(1, (this.aimSkill - 0.74) / 0.24));
    const errorScale = 0.088 - skillNorm * 0.023 + Math.min(0.012, horizDist * 0.0003);
    const swayYaw =
      Math.sin(nowSec * 3.1 + this.swayPhase) * errorScale +
      Math.sin(nowSec * 1.45 + this.swayPhase * 1.7) * (errorScale * 0.32);
    const swayPitch = Math.cos(nowSec * 2.5 + this.swayPhase * 1.3) * errorScale * 0.55;

    const desiredYaw = normalizeAngle(Math.atan2(-dx, -dz) + swayYaw);
    const desiredPitch = Math.max(-1.3, Math.min(1.3, Math.atan2(dy, Math.max(0.1, horizDist)) + swayPitch));

    // Capped human angular velocity tracking (2.6 - 3.8 rad/s in combat)
    const combatTurnRate = 2.6 + skillNorm * 1.2;
    this.currentYaw = stepAngleCapped(this.currentYaw, desiredYaw, combatTurnRate, dt, 7.5);
    this.currentPitch = stepScalarCapped(this.currentPitch, desiredPitch, combatTurnRate * 0.85, dt, 7.5);

    // Smooth ADAD counter-strafing + crouch-peeking
    this.strafeSwitchTimer -= dt;
    if (this.strafeSwitchTimer <= 0) {
      this.strafeDir = -this.strafeDir;
      this.strafeSwitchTimer = 0.45 + Math.random() * 0.45;
    }
    this.smoothedStrafe += (this.strafeDir - this.smoothedStrafe) * (1 - Math.exp(-8.0 * dt));

    const rightX = Math.cos(this.currentYaw);
    const rightZ = -Math.sin(this.currentYaw);

    const isSemi = isSemiAutoWeapon(self.activeWeaponId);
    const isSniper = isSniperWeapon(self.activeWeaponId);

    // Firing & burst logic
    const aimErrYaw = Math.abs(normalizeAngle(desiredYaw - this.currentYaw));
    const aimErrPitch = Math.abs(desiredPitch - this.currentPitch);
    const maxFireCone = horizDist < 8 ? 0.15 : horizDist < 20 ? 0.095 : 0.07;

    const canFire =
      this.reactionTimer <= 0 &&
      !ammo.reloading &&
      ammo.clip > 0 &&
      aimErrYaw < maxFireCone &&
      aimErrPitch < maxFireCone * 1.25;

    if (isSniper) {
      // Stop moving to shoot SR-338 accurately, strafe during bolt-cycle cooldown
      if (this.semiFireCooldown > 0.22) {
        out.wishX = rightX * this.smoothedStrafe;
        out.wishZ = rightZ * this.smoothedStrafe;
      } else {
        out.wishX = 0;
        out.wishZ = 0;
      }

      if (canFire && this.semiFireCooldown <= 0 && !this.wasFiringLastTick) {
        out.fire = true;
        this.semiFireCooldown = 1.45;
      }
      return;
    }

    if (isSemi) {
      // Pistol tap cadence with smooth ADAD strafe
      out.wishX = rightX * this.smoothedStrafe;
      out.wishZ = rightZ * this.smoothedStrafe;
      if (canFire && this.semiFireCooldown <= 0 && !this.wasFiringLastTick) {
        out.fire = true;
        this.semiFireCooldown = self.activeWeaponId === 'h50' ? 0.38 : 0.24;
      }
      return;
    }

    // Automatic rifles (R47 / T16): controlled 3-4 round bursts with 0.30-0.45s burst pauses
    const burstLimit = this.burstTargetShots;

    if (this.burstPauseTimer > 0) {
      // Counter-strafe smoothly between bursts
      out.wishX = rightX * this.smoothedStrafe;
      out.wishZ = rightZ * this.smoothedStrafe;
    } else if (canFire) {
      // Stop / counter-strafe cleanly during burst; occasional crouch-peek
      if (horizDist > 5.5) {
        out.wishX = 0;
        out.wishZ = 0;
        if (this.crouchDuelTimer <= 0 && this.burstShotsFired === 1 && Math.random() < 0.34) {
          this.crouchDuelTimer = 0.48;
        }
      } else {
        out.wishX = rightX * this.smoothedStrafe * 0.45;
        out.wishZ = rightZ * this.smoothedStrafe * 0.45;
      }

      out.fire = true;
      if (!this.wasFiringLastTick) {
        this.burstShotsFired++;
        this.burstShotAccum = 0;
      } else {
        this.burstShotAccum += dt;
        while (this.burstShotAccum >= 0.10) {
          this.burstShotAccum -= 0.10;
          this.burstShotsFired++;
        }
      }

      if (this.burstShotsFired >= burstLimit) {
        this.burstShotsFired = 0;
        this.burstShotAccum = 0;
        this.burstTargetShots = 3 + Math.floor(Math.random() * 2); // 3-4 rounds
        this.burstPauseTimer = 0.30 + Math.random() * 0.15; // 0.30-0.45s pause
      }
    } else {
      // Acquiring aim: strafe smoothly
      out.wishX = rightX * this.smoothedStrafe;
      out.wishZ = rightZ * this.smoothedStrafe;
    }

    if (this.crouchDuelTimer > 0) {
      out.crouch = true;
    }
  }

  private executeRetreatCover(
    input: BotUpdateInput,
    visibleEnemy: CombatantSnapshot | null,
    out: BotControlOutput
  ): void {
    this.followCurrentPath(input.self, input.dt, input.nowSec, out, false);

    // If an enemy is still in sight while retreating and we have bullets, fire controlled suppressive burst
    if (visibleEnemy && input.ammo.clip > 0 && !input.ammo.reloading) {
      const eyeY = input.self.position.y + (input.self.crouching ? PLAYER_CROUCH_EYE : PLAYER_STAND_EYE);
      const aimHeightOffset = visibleEnemy.crouching ? 0.68 : 1.06;
      const dx = visibleEnemy.position.x - input.self.position.x;
      const dy = visibleEnemy.position.y + aimHeightOffset - eyeY;
      const dz = visibleEnemy.position.z - input.self.position.z;
      const horizDist = Math.hypot(dx, dz);

      const targetYaw = Math.atan2(-dx, -dz);
      const targetPitch = Math.max(-1.3, Math.min(1.3, Math.atan2(dy, Math.max(0.1, horizDist))));
      this.currentYaw = stepAngleCapped(this.currentYaw, targetYaw, 3.4, input.dt, 7.5);
      this.currentPitch = stepScalarCapped(this.currentPitch, targetPitch, 2.9, input.dt, 7.5);

      if (
        this.burstPauseTimer <= 0 &&
        Math.abs(normalizeAngle(targetYaw - this.currentYaw)) < 0.14 &&
        this.reactionTimer <= 0
      ) {
        const semi = isSemiAutoWeapon(input.self.activeWeaponId);
        if (!semi || !this.wasFiringLastTick) {
          out.fire = true;
          if (!this.wasFiringLastTick) {
            this.burstShotsFired++;
            this.burstShotAccum = 0;
          } else {
            this.burstShotAccum += input.dt;
            while (this.burstShotAccum >= 0.10) {
              this.burstShotAccum -= 0.10;
              this.burstShotsFired++;
            }
          }
          if (this.burstShotsFired >= this.burstTargetShots) {
            this.burstShotsFired = 0;
            this.burstShotAccum = 0;
            this.burstTargetShots = 3 + Math.floor(Math.random() * 2);
            this.burstPauseTimer = 0.30 + Math.random() * 0.15;
          }
        }
      }
    }
  }

  private executePlantBomb(input: BotUpdateInput, out: BotControlOutput): void {
    const { self, dt } = input;
    out.wishX = 0;
    out.wishZ = 0;
    out.crouch = true;

    if (self.activeWeaponId !== 'breach') {
      out.switchSlot = 5;
    }
    out.plantOrDefuse = true;

    // Look down slightly toward target zone ground while planting
    this.currentPitch = stepScalarCapped(this.currentPitch, -0.42, 3.0, dt, 5.0);
  }

  private executeDefuseBomb(input: BotUpdateInput, out: BotControlOutput): void {
    const { self, bombPosition, dt } = input;
    out.wishX = 0;
    out.wishZ = 0;
    out.crouch = true;
    out.plantOrDefuse = true;

    if (bombPosition) {
      const dx = bombPosition.x - self.position.x;
      const dy = bombPosition.y - (self.position.y + PLAYER_CROUCH_EYE);
      const dz = bombPosition.z - self.position.z;
      const dist = Math.hypot(dx, dz);
      const targetYaw = Math.atan2(-dx, -dz);
      const targetPitch = Math.max(-1.1, Math.min(0.4, Math.atan2(dy, Math.max(0.1, dist))));
      this.currentYaw = stepAngleCapped(this.currentYaw, targetYaw, 3.6, dt, 7.0);
      this.currentPitch = stepScalarCapped(this.currentPitch, targetPitch, 3.2, dt, 7.0);
    }
  }

  private executeHoldAngle(input: BotUpdateInput, out: BotControlOutput): void {
    const { self, assignment, dt, nowSec } = input;
    out.wishX = 0;
    out.wishZ = 0;

    // Look toward decaying lastKnownPos (5.0s), jittered heard threat, or tactical yaw
    let targetYaw = this.currentYaw;
    if (nowSec - this.lastSeenTime < 5.0) {
      const dx = this.lastSeenTargetX - self.position.x;
      const dz = this.lastSeenTargetZ - self.position.z;
      targetYaw = Math.atan2(-dx, -dz);
    } else if (nowSec - this.heardThreatTime < 3.5) {
      const dx = this.heardThreatX - self.position.x;
      const dz = this.heardThreatZ - self.position.z;
      targetYaw = Math.atan2(-dx, -dz);
    } else if (nowSec - this.teammateFightTime < 2.2) {
      const dx = this.teammateFightX - self.position.x;
      const dz = this.teammateFightZ - self.position.z;
      targetYaw = Math.atan2(-dx, -dz);
    } else {
      const node = this.navGraph.getNode(assignment.holdNodeId);
      if (node && node.watchYaw !== undefined) {
        targetYaw = node.watchYaw + Math.sin(nowSec * 0.9 + this.swayPhase) * 0.16;
      } else {
        targetYaw = this.currentYaw + Math.sin(nowSec * 0.8 + this.swayPhase) * 0.25;
      }
    }

    this.currentYaw = stepAngleCapped(this.currentYaw, targetYaw, 3.4, dt, 6.0);
    this.currentPitch = stepScalarCapped(this.currentPitch, 0, 3.0, dt, 6.0);
  }

  private executePeek(input: BotUpdateInput, out: BotControlOutput): void {
    const { assignment, dt, nowSec } = input;
    const node = this.navGraph.getNode(assignment.holdNodeId);
    const watchYaw = node?.watchYaw ?? this.currentYaw;

    this.currentYaw = stepAngleCapped(this.currentYaw, watchYaw, 3.6, dt, 6.5);
    this.currentPitch = stepScalarCapped(this.currentPitch, 0, 3.0, dt, 6.5);

    // Smooth sinusoidal jiggle-peek around cover
    const rightX = Math.cos(this.currentYaw);
    const rightZ = -Math.sin(this.currentYaw);
    const strafe = Math.sin(nowSec * 2.4 + this.swayPhase) * 0.72;
    out.wishX = rightX * strafe;
    out.wishZ = rightZ * strafe;
  }

  private executeNavigate(input: BotUpdateInput, out: BotControlOutput): void {
    const { self, assignment, dt, nowSec } = input;

    // Ensure we have an active path toward current route zone or final holdNodeId
    if (this.repathTimer <= 0 || this.pathCursor >= this.path.length) {
      let desiredGoal = assignment.holdNodeId;

      if (this.state === 'ROTATE' && input.bombPlanted && input.bombPosition) {
        desiredGoal = this.navGraph.findNearestNode(
          input.bombPosition.x,
          input.bombPosition.y,
          input.bombPosition.z
        );
      } else if (
        assignment.routeNodeIds &&
        this.routeNodeCursor < assignment.routeNodeIds.length
      ) {
        while (this.routeNodeCursor < assignment.routeNodeIds.length) {
          const nodeId = assignment.routeNodeIds[this.routeNodeCursor];
          if (this.isNearNode(self, nodeId, 2.8)) {
            this.routeNodeCursor++;
            continue;
          }
          desiredGoal = nodeId;
          break;
        }
      } else {
        const nearestId = this.navGraph.findNearestNode(
          self.position.x,
          self.position.y,
          self.position.z
        );
        const nearestNode = this.navGraph.getNode(nearestId);

        while (this.routeZoneCursor < assignment.routeZones.length) {
          const zone = assignment.routeZones[this.routeZoneCursor];
          const zoneNodes = this.navGraph.getNodesInZone(zone);
          if (zoneNodes.length === 0) {
            this.routeZoneCursor++;
            continue;
          }
          const midNode = zoneNodes[Math.floor(zoneNodes.length / 2)];
          if (
            nearestNode?.zone === zone ||
            this.isNearNode(self, midNode.id, 3.6)
          ) {
            this.routeZoneCursor++;
            continue;
          }
          desiredGoal = midNode.id;
          break;
        }
      }

      if (
        this.routeZoneCursor >= assignment.routeZones.length &&
        (!assignment.routeNodeIds || this.routeNodeCursor >= assignment.routeNodeIds.length) &&
        this.state !== 'ROTATE'
      ) {
        desiredGoal = assignment.holdNodeId;
      }

      if (desiredGoal !== this.goalNodeId || this.pathCursor >= this.path.length || this.repathTimer <= 0) {
        this.setPathGoal(self, desiredGoal);
      }
      this.repathTimer = 1.1;
    }

    this.followCurrentPath(self, dt, nowSec, out, true);

    // Never output wishX=0, wishZ=0 while stuck in NAVIGATE/ROTATE
    if (Math.hypot(out.wishX, out.wishZ) < 0.05) {
      if (assignment.routeNodeIds && this.routeNodeCursor < assignment.routeNodeIds.length) {
        this.routeNodeCursor++;
      } else if (this.routeZoneCursor < assignment.routeZones.length) {
        this.routeZoneCursor++;
      }
      const nearestId = this.navGraph.findNearestNode(
        self.position.x,
        self.position.y,
        self.position.z
      );
      const fallbackTarget = this.goalNodeId >= 0 ? this.goalNodeId : assignment.holdNodeId;
      const nbId = this.pickBestNeighborToward(nearestId, fallbackTarget);
      const targetNode = this.navGraph.getNode(nbId !== -1 ? nbId : fallbackTarget);
      if (targetNode) {
        const dx = targetNode.x - self.position.x;
        const dz = targetNode.z - self.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.05) {
          out.wishX = dx / d;
          out.wishZ = dz / d;
        } else {
          out.wishX = -Math.sin(this.currentYaw);
          out.wishZ = -Math.cos(this.currentYaw);
        }
      }
    }

    // Final approach directly to planted bomb if path ended slightly outside defuse radius
    if (
      this.state === 'ROTATE' &&
      input.bombPlanted &&
      input.bombPosition &&
      this.pathCursor >= this.path.length - 1
    ) {
      const bx = input.bombPosition.x - self.position.x;
      const bz = input.bombPosition.z - self.position.z;
      const bDist = Math.hypot(bx, bz);
      if (bDist > 1.5 && bDist < 8.0 && Math.hypot(out.wishX, out.wishZ) < 0.1) {
        out.wishX = bx / bDist;
        out.wishZ = bz / bDist;
        const targetYaw = Math.atan2(-out.wishX, -out.wishZ);
        this.currentYaw = stepAngleCapped(this.currentYaw, targetYaw, 3.4, dt, 6.2);
      }
    }
  }

  private recordVisitedNode(nodeId: number): void {
    if (nodeId < 0 || this.recentNodes[0] === nodeId) return;
    this.recentNodes[2] = this.recentNodes[1];
    this.recentNodes[1] = this.recentNodes[0];
    this.recentNodes[0] = nodeId;
  }

  private wasRecentlyVisited(nodeId: number): boolean {
    return (
      this.recentNodes[0] === nodeId ||
      this.recentNodes[1] === nodeId ||
      this.recentNodes[2] === nodeId
    );
  }

  private pickBestNeighborToward(fromNodeId: number, targetNodeId: number): number {
    const fromNode = this.navGraph.getNode(fromNodeId);
    if (!fromNode || fromNode.edges.length === 0) return -1;
    const targetNode = this.navGraph.getNode(targetNodeId);

    let bestId = -1;
    let bestScore = Infinity;
    for (let i = 0; i < fromNode.edges.length; i++) {
      const nbId = fromNode.edges[i].to;
      if (nbId === fromNodeId) continue;
      const nb = this.navGraph.getNode(nbId);
      if (!nb) continue;
      const baseDist =
        !targetNode || targetNodeId === fromNodeId
          ? 1.0
          : Math.hypot(targetNode.x - nb.x, targetNode.y - nb.y, targetNode.z - nb.z);
      // Strongly penalize last 3 visited nodes to prevent tunnel ping-pong loops
      const score = this.wasRecentlyVisited(nbId) ? baseDist + 500 : baseDist;
      if (score < bestScore) {
        bestScore = score;
        bestId = nbId;
      }
    }
    return bestId;
  }

  private setPathGoal(self: CombatantSnapshot, targetNodeId: number): void {
    const startNodeId = this.navGraph.findNearestNode(
      self.position.x,
      self.position.y,
      self.position.z
    );
    this.goalNodeId = targetNodeId;
    this.pathCommitTimer = 2.5;
    const len = this.navGraph.findPathInto(startNodeId, targetNodeId, this.path);
    if (len === 0 || (len === 1 && !this.isNearNode(self, targetNodeId, 2.0))) {
      const nb = this.pickBestNeighborToward(startNodeId, targetNodeId);
      if (nb !== -1) {
        this.path.length = 0;
        this.path.push(startNodeId, nb);
        this.pathCursor = 1;
        return;
      }
    }
    this.pathCursor = this.path.length > 1 ? 1 : 0;
  }

  private followCurrentPath(
    self: CombatantSnapshot,
    dt: number,
    nowSec: number,
    out: BotControlOutput,
    lookAhead: boolean
  ): void {
    if (this.path.length === 0 || this.pathCursor >= this.path.length) {
      const nearestId = this.navGraph.findNearestNode(
        self.position.x,
        self.position.y,
        self.position.z
      );
      if (this.goalNodeId >= 0 && !this.isNearNode(self, this.goalNodeId, 2.0)) {
        const nb = this.pickBestNeighborToward(nearestId, this.goalNodeId);
        if (nb !== -1) {
          this.path.length = 0;
          this.path.push(nearestId, nb);
          this.pathCursor = 1;
        }
      }
      if (this.pathCursor >= this.path.length) return;
    }

    let wpNode = this.navGraph.getNode(this.path[this.pathCursor]);
    if (!wpNode) return;

    let dx = wpNode.x - self.position.x;
    let dz = wpNode.z - self.position.z;
    let horizDist = Math.hypot(dx, dz);
    let vertDist = Math.abs(wpNode.y - self.position.y);

    // Advance waypoint when reached (flat XZ 1.25m radius to smoothly round arches/tunnels)
    if (horizDist < 1.25 && vertDist < 2.1) {
      this.recordVisitedNode(wpNode.id);
      if (this.pathCursor < this.path.length - 1) {
        this.pathCursor++;
        wpNode = this.navGraph.getNode(this.path[this.pathCursor]);
        if (!wpNode) return;
        dx = wpNode.x - self.position.x;
        dz = wpNode.z - self.position.z;
        horizDist = Math.hypot(dx, dz);
        vertDist = Math.abs(wpNode.y - self.position.y);
      } else if (this.goalNodeId >= 0 && wpNode.id !== this.goalNodeId) {
        const nb = this.pickBestNeighborToward(wpNode.id, this.goalNodeId);
        if (nb !== -1) {
          this.path.push(nb);
          this.pathCursor++;
          wpNode = this.navGraph.getNode(nb);
          if (!wpNode) return;
          dx = wpNode.x - self.position.x;
          dz = wpNode.z - self.position.z;
          horizDist = Math.hypot(dx, dz);
        }
      }
    }

    if (horizDist > 0.05) {
      out.wishX = dx / horizDist;
      out.wishZ = dz / horizDist;
    }

    // Check if incoming edge requires a jump (e.g., Mid -> Mid Crate -> Catwalk)
    if (this.pathCursor > 0) {
      const prevNode = this.navGraph.getNode(this.path[this.pathCursor - 1]);
      if (prevNode) {
        for (let i = 0; i < prevNode.edges.length; i++) {
          const edge = prevNode.edges[i];
          if (edge.to === wpNode.id && edge.requiresJump && horizDist < 2.2) {
            out.jump = true;
            break;
          }
          if (edge.to === wpNode.id && edge.crouch) {
            out.crouch = true;
            break;
          }
        }
      }
    }

    // Smooth look along movement or recent heard threat (capped <= 4.2 rad/s, 3.2 rad/s navigating)
    if (lookAhead && horizDist > 0.2) {
      let targetYaw = Math.atan2(-out.wishX, -out.wishZ);
      if (nowSec - this.heardThreatTime < 2.0) {
        // Keep angle slightly biased toward nearby gunfire threat while moving
        const hx = this.heardThreatX - self.position.x;
        const hz = this.heardThreatZ - self.position.z;
        if (Math.hypot(hx, hz) < 25) {
          targetYaw = Math.atan2(-hx, -hz);
        }
      }
      this.currentYaw = stepAngleCapped(this.currentYaw, targetYaw, 3.2, dt, 6.2);
      this.currentPitch = stepScalarCapped(this.currentPitch, 0, 2.8, dt, 6.0);
    }
  }

  private applyWallAvoidanceFeelers(self: CombatantSnapshot, out: BotControlOutput): void {
    const wishMag = Math.hypot(out.wishX, out.wishZ);
    if (wishMag < 0.15) return;

    const dirX = out.wishX / wishMag;
    const dirZ = out.wishZ / wishMag;
    const waistY = self.position.y + 0.95;
    scratchFeelerOrigin.set(self.position.x, waistY, self.position.z);

    // Center feeler
    scratchFeelerDir.set(dirX, 0, dirZ);
    const hitCenter = this.physics.raycastWorld(
      scratchFeelerOrigin,
      scratchFeelerDir,
      FEELER_DIST,
      scratchHit
    );
    const centerDist = hitCenter ? scratchHit.distance : FEELER_DIST;
    const hitNx = hitCenter ? scratchHit.normal.x : 0;
    const hitNz = hitCenter ? scratchHit.normal.z : 0;

    // Left feeler (+32 deg)
    const leftDirX = dirX * FEELER_COS - dirZ * FEELER_SIN;
    const leftDirZ = dirX * FEELER_SIN + dirZ * FEELER_COS;
    scratchFeelerDir.set(leftDirX, 0, leftDirZ);
    const hitLeft = this.physics.raycastWorld(
      scratchFeelerOrigin,
      scratchFeelerDir,
      FEELER_DIST,
      scratchHit
    );
    const leftDist = hitLeft ? scratchHit.distance : FEELER_DIST;

    // Right feeler (-32 deg)
    const rightDirX = dirX * FEELER_COS + dirZ * FEELER_SIN;
    const rightDirZ = -dirX * FEELER_SIN + dirZ * FEELER_COS;
    scratchFeelerDir.set(rightDirX, 0, rightDirZ);
    const hitRight = this.physics.raycastWorld(
      scratchFeelerOrigin,
      scratchFeelerDir,
      FEELER_DIST,
      scratchHit
    );
    const rightDist = hitRight ? scratchHit.distance : FEELER_DIST;

    if (!hitCenter && !hitLeft && !hitRight) return;

    // Perpendicular lateral vector (left of wish dir = (-dirZ, dirX), right = (dirZ, -dirX))
    let steerSign = 0;
    let urgency = 0;

    if (hitCenter && centerDist < FEELER_DIST) {
      steerSign = leftDist >= rightDist ? 1 : -1;
      urgency = 1.0 - centerDist / FEELER_DIST;
      this.unstuckStrafeDir = steerSign;
    } else if (hitLeft && (!hitRight || leftDist < rightDist) && leftDist < 1.05) {
      steerSign = -1; // steer right away from left wall
      urgency = (1.05 - leftDist) / 1.05 * 0.75;
    } else if (hitRight && rightDist < 1.05) {
      steerSign = 1; // steer left away from right wall
      urgency = (1.05 - rightDist) / 1.05 * 0.75;
    }

    if (steerSign !== 0 && urgency > 0.01) {
      // Project wish velocity along wall tangent when center feeler hits a wall/crate normal
      if (hitCenter && Math.hypot(hitNx, hitNz) > 0.1) {
        const nLen = Math.hypot(hitNx, hitNz);
        const nx = hitNx / nLen;
        const nz = hitNz / nLen;
        const dot = dirX * nx + dirZ * nz;
        let tx = dirX - dot * nx;
        let tz = dirZ - dot * nz;
        const tLen = Math.hypot(tx, tz);
        if (tLen < 0.2) {
          // Head-on hit: pick tangent side matching leftDist vs rightDist
          tx = -nz * steerSign;
          tz = nx * steerSign;
        } else {
          tx /= tLen;
          tz /= tLen;
        }
        const slideX = tx + nx * 0.15;
        const slideZ = tz + nz * 0.15;
        const sMag = Math.hypot(slideX, slideZ) || 1;
        out.wishX = (slideX / sMag) * wishMag;
        out.wishZ = (slideZ / sMag) * wishMag;
        return;
      }

      const latX = -dirZ * steerSign;
      const latZ = dirX * steerSign;
      const fwdScale = hitCenter ? Math.max(0.15, centerDist / FEELER_DIST) : 1.0;
      const latWeight = 0.85 * urgency + (hitCenter ? 0.55 : 0.25);
      const nx = dirX * fwdScale + latX * latWeight;
      const nz = dirZ * fwdScale + latZ * latWeight;
      const nMag = Math.hypot(nx, nz) || 1;
      out.wishX = (nx / nMag) * wishMag;
      out.wishZ = (nz / nMag) * wishMag;
    }
  }

  private updateAntiStuck(self: CombatantSnapshot, dt: number, out: BotControlOutput): void {
    const wishMag = Math.hypot(out.wishX, out.wishZ);
    const tryingToMove = wishMag > 0.2;

    if (!tryingToMove) {
      this.stuckWindowTime = 0;
      this.stuckIntendedDist = 0;
      this.lowSpeedStallTimer = 0;
      this.lastCheckX = self.position.x;
      this.lastCheckZ = self.position.z;
      return;
    }

    const horizSpeed = Math.hypot(self.velocity.x, self.velocity.z);
    if (horizSpeed < 0.5) {
      this.lowSpeedStallTimer += dt;
      if (this.lowSpeedStallTimer > 1.5) {
        const currNode = this.path[this.pathCursor] ?? -1;
        console.warn(
          `[BOT-STALL] ${this.botId} pos=(${self.position.x.toFixed(2)}, ${self.position.y.toFixed(2)}, ${self.position.z.toFixed(2)}) node=${currNode}->${this.goalNodeId} speed=${horizSpeed.toFixed(2)}`
        );
        this.lowSpeedStallTimer = 0;
      }
    } else {
      this.lowSpeedStallTimer = 0;
    }

    if (this.unstuckTimer > 0) {
      // Apply lateral strafe + jump recovery around obstacle
      const rightX = Math.cos(this.currentYaw);
      const rightZ = -Math.sin(this.currentYaw);
      out.wishX = out.wishX * 0.25 + rightX * this.unstuckStrafeDir * 0.95;
      out.wishZ = out.wishZ * 0.25 + rightZ * this.unstuckStrafeDir * 0.95;
      if (this.stuckJumpQueued) {
        out.jump = true;
        this.stuckJumpQueued = false;
      }
      this.lastCheckX = self.position.x;
      this.lastCheckZ = self.position.z;
      this.stuckWindowTime = 0;
      this.stuckIntendedDist = 0;
      return;
    }

    this.stuckWindowTime += dt;
    this.stuckIntendedDist += wishMag * 5.2 * dt;

    if (this.stuckWindowTime >= 0.4) {
      const actualDisplacement = Math.hypot(
        self.position.x - this.lastCheckX,
        self.position.z - this.lastCheckZ
      );
      const intendedDist = this.stuckIntendedDist;
      this.lastCheckX = self.position.x;
      this.lastCheckZ = self.position.z;
      this.stuckWindowTime = 0;
      this.stuckIntendedDist = 0;

      if (actualDisplacement < intendedDist * 0.25) {
        this.unstuckTimer = 0.55;
        this.unstuckStrafeDir = -this.unstuckStrafeDir;
        // Pure horizontal recovery around walls/archways (never blind-jump into wall trim)
        this.repathTimer = 0;
        const targetId =
          this.goalNodeId >= 0
            ? this.goalNodeId
            : this.navGraph.findNearestNode(self.position.x, self.position.y, self.position.z);
        this.setPathGoal(self, targetId);
      }
    }
  }

  /**
   * Spawn-Exit Watchdog: ensures no alive bot sits within 5m of spawn after 3s
   * post-Freeze Time unless actively fighting an enemy in sight.
   */
  private runSpawnExitWatchdog(
    input: BotUpdateInput,
    visibleEnemy: CombatantSnapshot | null
  ): boolean {
    if (visibleEnemy || this.liveElapsedSec <= 3.0) return false;
    const { self, assignment } = input;
    const distFromSpawn = Math.hypot(self.position.x - this.spawnX, self.position.z - this.spawnZ);
    if (distFromSpawn >= 5.0) return false;

    if (this.state !== 'NAVIGATE' && this.state !== 'ROTATE') {
      this.enterState('NAVIGATE');
    }

    // Skip past spawn zone in routeZones if still stuck at index 0
    while (
      this.routeZoneCursor < assignment.routeZones.length &&
      (assignment.routeZones[this.routeZoneCursor] === 'T_SPAWN' ||
        assignment.routeZones[this.routeZoneCursor] === 'CT_SPAWN')
    ) {
      this.routeZoneCursor++;
    }

    if (this.repathTimer <= 0 || this.pathCursor >= this.path.length) {
      const fallbackExitNodes: readonly number[] =
        self.team === 'T' ? [4, 34, 51] : [11, 69, 50];
      const idx = Math.abs(Math.floor(this.swayPhase * 10 + this.liveElapsedSec)) % fallbackExitNodes.length;
      const goalId = assignment.holdNodeId > 0 ? assignment.holdNodeId : fallbackExitNodes[idx];
      this.setPathGoal(self, goalId);
      if (this.path.length <= 1) {
        this.setPathGoal(self, fallbackExitNodes[idx]);
      }
      this.repathTimer = 0.5;
    }

    return true;
  }

  /**
   * Teammate soft-separation (r = 1.1m) so bots do not body-block each other in doorways or spawns.
   */
  private applyTeammateSeparation(
    self: CombatantSnapshot,
    combatants: readonly CombatantSnapshot[],
    out: BotControlOutput
  ): void {
    const wishMag = Math.hypot(out.wishX, out.wishZ);
    if (wishMag < 0.08) return;

    let sepX = 0;
    let sepZ = 0;
    const minSep = 1.1;

    for (let i = 0; i < combatants.length; i++) {
      const other = combatants[i];
      if (!other.alive || other.team !== self.team || other.id === self.id) continue;
      if (Math.abs(other.position.y - self.position.y) > 1.6) continue;

      const dx = self.position.x - other.position.x;
      const dz = self.position.z - other.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < minSep && dist > 0.01) {
        const strength = ((minSep - dist) / minSep) * 0.85;
        sepX += (dx / dist) * strength;
        sepZ += (dz / dist) * strength;
      }
    }

    if (sepX !== 0 || sepZ !== 0) {
      const nx = out.wishX + sepX;
      const nz = out.wishZ + sepZ;
      const nMag = Math.hypot(nx, nz) || 1;
      out.wishX = (nx / nMag) * wishMag;
      out.wishZ = (nz / nMag) * wishMag;
    }
  }

  private isNearNode(self: CombatantSnapshot, nodeId: number, radius: number): boolean {
    const node = this.navGraph.getNode(nodeId);
    if (!node) return false;
    const dx = node.x - self.position.x;
    const dz = node.z - self.position.z;
    const dy = Math.abs(node.y - self.position.y);
    return dx * dx + dz * dz <= radius * radius && dy <= 2.2;
  }
}
