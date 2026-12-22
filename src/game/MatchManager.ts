import * as THREE from 'three';
import { BotControlOutput, BotController, BotUpdateInput } from '../ai/BotController';
import { NavGraph } from '../ai/NavGraph';
import { RadioCommandId, RadioComms, RadioMessage } from '../ai/RadioComms';
import { TacticalDirector } from '../ai/TacticalDirector';
import { SoundEngine } from '../audio/SoundEngine';
import { CharacterRig } from '../characters/CharacterRig';
import {
  createHitboxRayResult,
  getHitboxDamageMultiplier,
  raycastHitboxes,
} from '../characters/HitboxSystem';
import { InputManager } from '../engine/InputManager';
import { ObjectPools } from '../engine/ObjectPools';
import {
  PLAYER_CROUCH_EYE,
  PLAYER_STAND_EYE,
  WorldPhysics,
  WorldRayHit,
} from '../engine/Physics';
import { EngineRenderer } from '../engine/Renderer';
import { BuyItemId, TeamChoice } from '../hud/BuyMenu';
import { getZoneAt } from '../map/SunyardMap';
import { BotPerceptionEvent, PlayerRadioOrder } from '../types/ai';
import { CharacterAnimationState, FactionSkinId } from '../types/character';
import {
  CombatantSnapshot,
  KillFeedEntry,
  MatchHudState,
  MatchPhase,
  RadarBlip,
  RoundEndReason,
  ScoreRow,
  SpectatorMode,
  Team,
} from '../types/game';
import { MapBuildResult, SurfaceMaterialType } from '../types/map';
import { WeaponId, WeaponSlot } from '../types/weapons';
import { GrenadeManager } from '../weapons/GrenadeManager';
import { ViewmodelRig } from '../weapons/ViewmodelBuilder';
import { WeaponController, WeaponFireEvent } from '../weapons/WeaponController';

interface Combatant {
  id: string;
  name: string;
  team: Team;
  isPlayer: boolean;
  skin: FactionSkinId;
  alive: boolean;
  hp: number;
  armor: number;
  hasHelmet: boolean;
  hasDefuseKit: boolean;
  hasC4: boolean;
  money: number;
  kills: number;
  deaths: number;
  ping: number;

  position: THREE.Vector3;
  velocity: THREE.Vector3;
  grounded: boolean;
  crouching: boolean;
  surface: SurfaceMaterialType;
  yaw: number;
  pitch: number;

  weapons: WeaponController;
  rig: CharacterRig;
  bot: BotController | null;

  stepTimer: number;
  recoilVisualKick: number;
  deathTime: number;
  deathDirX: number;
  deathDirZ: number;
  flashAlpha: number;
  flashDuration: number;
  flashElapsed: number;
  lastBotSpread: number;
}

const T_NAMES = ['Nova', 'Cipher', 'Pulse', 'Drift', 'Flint'];
const CT_NAMES = ['Viper', 'Rook', 'Echo', 'Atlas', 'Kestrel'];
const T_SKINS: readonly FactionSkinId[] = ['ATTACKER_01', 'ATTACKER_02', 'ATTACKER_03', 'ATTACKER_04'];
const CT_SKINS: readonly FactionSkinId[] = ['DEFENDER_01', 'DEFENDER_02', 'DEFENDER_03', 'DEFENDER_04'];

// Module-scoped zero-GC scratch math
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _shotDir = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _muzzlePos = new THREE.Vector3();
const _desiredCam = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _groundNormal = { nx: 0, ny: 1, nz: 0 };
const _wallHit: WorldRayHit = {
  hit: false,
  distance: 0,
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  surface: 'sandstone',
  penetrable: false,
};
const _penHit: WorldRayHit = {
  hit: false,
  distance: 0,
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  surface: 'sandstone',
  penetrable: false,
};
const _hitboxRes = createHitboxRayResult();
const _animState: CharacterAnimationState = {
  moveSpeed: 0,
  strafeSpeed: 0,
  grounded: true,
  crouching: false,
  aimPitch: 0,
  recoilKick: 0,
  alive: true,
  deathTime: 0,
  deathDirX: 0,
  deathDirZ: -1,
  weaponCategory: 'pistol',
};

const FREEZE_BOT_OUTPUT: BotControlOutput = {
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
  extraSpreadRad: 0,
};

export class MatchManager {
  private readonly renderer: EngineRenderer;
  private readonly input: InputManager;
  private readonly pools: ObjectPools;
  private readonly map: MapBuildResult;
  private readonly physics: WorldPhysics;
  private readonly navGraph: NavGraph;
  private readonly director: TacticalDirector;
  private readonly radioComms: RadioComms;
  private readonly sound: SoundEngine;
  private readonly grenades: GrenadeManager;
  private readonly viewmodel: ViewmodelRig;

  private readonly combatants: Combatant[] = [];
  private readonly snapshots: CombatantSnapshot[] = [];
  private readonly perceptions: BotPerceptionEvent[] = [];
  private readonly killFeed: KillFeedEntry[] = [];
  private readonly scores: ScoreRow[] = [];
  private readonly radarBlips: RadarBlip[] = [];

  private player!: Combatant;
  private playerTeam: Team = 'CT';
  private phase: MatchPhase = 'LIVE';
  private roundNumber = 1;
  private tScore = 0;
  private ctScore = 0;
  private roundTimeLeft = 115;
  private freezeTimeLeft = 0;
  private roundEndTimer = 0;
  private elapsedSec = 0;

  private bombPlanted = false;
  private bombSite: 'A' | 'B' | null = null;
  private bombTimerLeft = 35;
  private bombBeepAccum = 0;
  private bombPosition = new THREE.Vector3();
  private bombMesh: THREE.Group;
  private bombLedMesh: THREE.Mesh;

  private plantProgress = 0;
  private defuseProgress = 0;
  private activePlanterId: string | null = null;
  private activeDefuserId: string | null = null;

  private buyMenuOpen = false;
  private teamMenuOpen = false;
  private scoreboardOpen = false;
  private radioMenuMode: 'Z' | 'X' | 'C' | null = null;
  private lastSoundCalloutSec = -10;
  private lastEnemyCalloutSec = -10;
  private lastAnnouncedRotation: 'A' | 'B' | null = null;
  private nextKillId = 1;
  private damageFlashAlpha = 0;
  private bannerText = '';
  private bannerSubtext = '';
  private bannerTimer = 0;

  private currentVmWeaponId: WeaponId = 'p45';
  private currentVmSilenced = true;

  private playerDeathTimer = 0;
  private spectatorActive = false;
  private spectatorTargetId: string | null = null;
  private spectatorMode: SpectatorMode = 'THIRD_PERSON';
  private specOrbitYaw = 0;
  private specOrbitPitch = -0.22;
  private readonly freeCamPos = new THREE.Vector3(0, 5.5, -26);
  private freeCamYaw = Math.PI;
  private freeCamPitch = -0.18;

  private readonly lookDelta = { dx: 0, dy: 0 };
  private navDebugGroup: THREE.Group | null = null;
  private navDebugVisible = false;
  private pendingDebugToast: string | null = null;
  private readonly botAmmo = { clip: 0, reserve: 0, reloading: false, hasPrimary: false };
  private readonly botInput: BotUpdateInput;

  public readonly hudState: MatchHudState;

  constructor(
    renderer: EngineRenderer,
    input: InputManager,
    pools: ObjectPools,
    map: MapBuildResult,
    physics: WorldPhysics,
    navGraph: NavGraph,
    sound: SoundEngine
  ) {
    this.renderer = renderer;
    this.input = input;
    this.pools = pools;
    this.map = map;
    this.physics = physics;
    this.navGraph = navGraph;
    this.director = new TacticalDirector(navGraph);
    this.radioComms = new RadioComms();
    this.sound = sound;
    this.grenades = new GrenadeManager(renderer.worldScene, physics, pools);
    this.viewmodel = new ViewmodelRig();
    renderer.viewmodelScene.add(this.viewmodel.root);

    // Planted Breach Charge visual mesh on map
    this.bombMesh = new THREE.Group();
    const c4Body = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.1, 0.2),
      new THREE.MeshLambertMaterial({ color: 0x3f4739 })
    );
    c4Body.position.y = 0.05;
    this.bombMesh.add(c4Body);
    this.bombLedMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0xff2222 })
    );
    this.bombLedMesh.position.set(0.06, 0.11, 0);
    this.bombMesh.add(this.bombLedMesh);
    this.bombMesh.visible = false;
    renderer.worldScene.add(this.bombMesh);

    this.createRoster();

    this.botInput = {
      dt: 0,
      nowSec: 0,
      self: this.snapshots[0],
      ammo: this.botAmmo,
      combatants: this.snapshots,
      assignment: {
        strategy: 'CT_DEFAULT_212',
        role: 'ANCHOR',
        targetZone: 'SITE_A',
        holdNodeId: 0,
        routeZones: ['SITE_A'],
      },
      rotation: null,
      perceptions: this.perceptions,
      phase: 'LIVE',
      bombPlanted: false,
      bombSite: null,
      bombPosition: null,
      inBombsite: null,
      bombsiteA: map.bombsiteA,
      bombsiteB: map.bombsiteB,
    };

    this.hudState = {
      phase: 'LIVE',
      playerTeam: this.playerTeam,
      hp: 100,
      armor: 100,
      hasHelmet: true,
      hasDefuseKit: false,
      hasC4: false,
      money: 4000,
      roundTimeLeft: 115,
      freezeTimeLeft: 6,
      tScore: 0,
      ctScore: 0,
      roundNumber: 1,
      bombPlanted: false,
      bombSite: null,
      bombTimerLeft: 35,
      plantProgress: 0,
      defuseProgress: 0,
      inBuyZone: true,
      inBombsite: null,
      activeWeaponName: 'P-45 Suppressed',
      activeSlot: 2,
      clip: 12,
      reserve: 24,
      silenced: true,
      burstMode: false,
      scopeStage: 0,
      spreadRad: 0,
      fps: 60,
      drawCalls: map.drawCallCount,
      bannerText: '',
      bannerSubtext: '',
      targetIdText: '',
      targetIdFriendly: false,
      flashAlpha: 0,
      damageFlashAlpha: 0,
      pointerLocked: false,
      buyMenuOpen: false,
      teamMenuOpen: false,
      scoreboardOpen: false,
      spectatorActive: false,
      spectatorName: '',
      spectatorTeam: 'CT',
      spectatorHp: 100,
      spectatorWeapon: '',
      spectatorMode: 'THIRD_PERSON',
      killFeed: this.killFeed,
      scores: this.scores,
      radarBlips: this.radarBlips,
      bombPosition: null,
    };

    this.startRound(false);
  }

  private createRoster(): void {
    // Player + 4 CT bots + 5 T bots = 10 total combatants
    for (let i = 0; i < 10; i++) {
      const team: Team = i < 5 ? 'CT' : 'T';
      const idxInTeam = i % 5;
      const isPlayer = i === 0;
      const name = isPlayer ? 'Player' : team === 'CT' ? CT_NAMES[idxInTeam] : T_NAMES[idxInTeam];
      const skin =
        team === 'CT'
          ? CT_SKINS[idxInTeam % CT_SKINS.length]
          : T_SKINS[idxInTeam % T_SKINS.length];

      const rig = new CharacterRig(skin);
      rig.root.visible = !isPlayer;
      this.renderer.worldScene.add(rig.root);

      const id = isPlayer ? 'player' : `bot_${team}_${idxInTeam}`;
      const weapons = new WeaponController(team, false);
      const bot = isPlayer ? null : new BotController(id, this.navGraph, this.physics);

      const combatant: Combatant = {
        id,
        name,
        team,
        isPlayer,
        skin,
        alive: true,
        hp: 100,
        armor: 0,
        hasHelmet: false,
        hasDefuseKit: false,
        hasC4: false,
        money: 4000,
        kills: 0,
        deaths: 0,
        ping: isPlayer ? 12 : 24 + ((i * 11) % 38),
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        grounded: true,
        crouching: false,
        surface: 'sand',
        yaw: 0,
        pitch: 0,
        weapons,
        rig,
        bot,
        stepTimer: 0,
        recoilVisualKick: 0,
        deathTime: 0,
        deathDirX: 0,
        deathDirZ: -1,
        flashAlpha: 0,
        flashDuration: 1,
        flashElapsed: 1,
        lastBotSpread: 0.044,
      };

      this.combatants.push(combatant);
      if (isPlayer) this.player = combatant;

      this.snapshots.push({
        id,
        name,
        team,
        isPlayer,
        alive: true,
        hp: 100,
        armor: 0,
        hasHelmet: false,
        hasDefuseKit: false,
        hasC4: false,
        position: combatant.position,
        velocity: combatant.velocity,
        yaw: 0,
        pitch: 0,
        crouching: false,
        activeWeaponId: weapons.getActiveWeapon().id,
        flashAlpha: 0,
      });

      this.scores.push({
        id,
        name,
        team,
        isPlayer,
        alive: true,
        kills: 0,
        deaths: 0,
        ping: combatant.ping,
        money: combatant.money,
      });
    }
  }

  private startRound(instantLive = false): void {
    this.phase = instantLive ? 'LIVE' : 'FREEZE';
    this.freezeTimeLeft = instantLive ? 0 : 6.0;
    this.roundTimeLeft = 115;
    this.playerDeathTimer = 0;
    this.spectatorActive = false;
    this.spectatorTargetId = null;
    this.bombPlanted = false;
    this.bombSite = null;
    this.bombTimerLeft = 35;
    this.bombBeepAccum = 0;
    this.bombMesh.visible = false;
    this.plantProgress = 0;
    this.defuseProgress = 0;
    this.activePlanterId = null;
    this.activeDefuserId = null;
    this.perceptions.length = 0;
    this.grenades.reset();
    this.radioComms.clear();
    this.radioMenuMode = null;
    this.lastSoundCalloutSec = -10;
    this.lastEnemyCalloutSec = -10;
    this.lastAnnouncedRotation = null;

    // Pick C4 carrier among T side
    const tList: Combatant[] = [];
    const ctList: Combatant[] = [];
    for (let i = 0; i < this.combatants.length; i++) {
      if (this.combatants[i].team === 'T') tList.push(this.combatants[i]);
      else ctList.push(this.combatants[i]);
    }
    const c4Index = (this.roundNumber - 1) % Math.max(1, tList.length);

    for (let i = 0; i < tList.length; i++) {
      const c = tList[i];
      const sp = this.map.tSpawns[i % this.map.tSpawns.length];
      const hasC4 = i === c4Index;
      const keep = this.roundNumber > 1 && c.alive;
      c.alive = true;
      c.hp = 100;
      c.hasC4 = hasC4;
      c.hasDefuseKit = false;
      c.position.copy(sp.position);
      c.velocity.set(0, 0, 0);
      c.grounded = true;
      c.crouching = false;
      c.yaw = sp.yaw;
      c.pitch = 0;
      c.deathTime = 0;
      c.flashAlpha = 0;
      c.weapons.resetForNewRound('T', keep, hasC4);
      if (c.isPlayer && this.roundNumber === 1) {
        c.armor = 100;
        c.hasHelmet = true;
      }
      c.rig.root.visible = !c.isPlayer;
      c.rig.setWeaponVisual(c.weapons.getActiveWeapon().id);
      if (c.bot) {
        c.bot.resetForRound(sp.yaw, sp.position.x, sp.position.z);
        this.performBotBuy(c);
      }
    }

    for (let i = 0; i < ctList.length; i++) {
      const c = ctList[i];
      const sp = this.map.ctSpawns[i % this.map.ctSpawns.length];
      const keep = this.roundNumber > 1 && c.alive;
      c.alive = true;
      c.hp = 100;
      c.hasC4 = false;
      c.position.copy(sp.position);
      c.velocity.set(0, 0, 0);
      c.grounded = true;
      c.crouching = false;
      c.yaw = sp.yaw;
      c.pitch = 0;
      c.deathTime = 0;
      c.flashAlpha = 0;
      c.weapons.resetForNewRound('CT', keep, false);
      if (c.isPlayer && this.roundNumber === 1) {
        c.armor = 100;
        c.hasHelmet = true;
      }
      c.rig.root.visible = !c.isPlayer;
      c.rig.setWeaponVisual(c.weapons.getActiveWeapon().id);
      if (c.bot) {
        c.bot.resetForRound(sp.yaw, sp.position.x, sp.position.z);
        this.performBotBuy(c);
      }
    }

    // Inform TacticalDirector
    const tBotIds = tList.filter((c) => !c.isPlayer).map((c) => c.id);
    const ctBotIds = ctList.filter((c) => !c.isPlayer).map((c) => c.id);
    this.director.startRound(this.roundNumber, tBotIds, ctBotIds, this.elapsedSec);

    // Post team strategy callout + 1-2 short bot acknowledgments to RadioComms
    const playerTeamBots = (this.playerTeam === 'T' ? tList : ctList).filter((c) => !c.isPlayer);
    const leadBot = playerTeamBots[0];
    const leadAssignment = leadBot ? this.director.getAssignment(leadBot.id) : undefined;
    const stratCallout =
      (
        this.director as TacticalDirector & {
          getStrategyCallout?: (team: Team) => string;
        }
      ).getStrategyCallout?.(this.playerTeam) ??
      leadAssignment?.stratCallout ??
      this.director.getStrategy(this.playerTeam).replace(/_/g, ' ');
    this.radioComms.calloutRoundStrat(
      leadBot ? leadBot.name : 'Commander',
      this.playerTeam,
      stratCallout,
      this.elapsedSec
    );
    if (playerTeamBots.length >= 2) {
      this.radioComms.calloutAck(
        playerTeamBots[1].name,
        this.playerTeam,
        this.elapsedSec,
        'affirmative'
      );
    }
    if (playerTeamBots.length >= 3) {
      this.radioComms.calloutAck(
        playerTeamBots[2].name,
        this.playerTeam,
        this.elapsedSec,
        'roger'
      );
    }
    if (this.sound.isUnlocked()) {
      this.sound.play('radio_chirp', 0.35);
    }

    // Sync viewmodel immediately for player
    const activeW = this.player.weapons.getActiveWeapon();
    this.currentVmWeaponId = activeW.id;
    this.currentVmSilenced = activeW.silenced;
    this.viewmodel.setWeapon(activeW.id, activeW.silenced, this.player.team);

    if (instantLive) {
      this.setBanner(`ROUND ${this.roundNumber}`, 'SUNYARD — Eliminate the enemy or play the objective', 2.6);
    } else {
      this.setBanner(`ROUND ${this.roundNumber} — FREEZE TIME`, 'Press [B] to Buy Weapons & Armor (6s Safe Spawn)', 5.6);
      if (this.sound.isUnlocked()) this.sound.play('round_start', 0.45);
    }
  }

  private performBotBuy(bot: Combatant): void {
    const hasPrimary = bot.weapons.getWeaponInSlot(1) !== null;
    if (!hasPrimary) {
      if (bot.money >= 4850 && Math.random() < 0.22) {
        bot.weapons.giveWeapon('sr338');
        bot.money -= 4750;
      } else if (bot.team === 'T' && bot.money >= 2500) {
        bot.weapons.giveWeapon('r47');
        bot.money -= 2500;
      } else if (bot.team === 'CT' && bot.money >= 3100) {
        bot.weapons.giveWeapon('t16');
        bot.money -= 3100;
      } else if (bot.money >= 650) {
        bot.weapons.giveWeapon('h50');
        bot.money -= 650;
      }
    }
    if (bot.armor < 60 && bot.money >= 1000) {
      bot.armor = 100;
      bot.hasHelmet = true;
      bot.money -= 1000;
    } else if (bot.armor < 50 && bot.money >= 650) {
      bot.armor = 100;
      bot.money -= 650;
    }
    if (bot.team === 'CT' && !bot.hasDefuseKit && bot.money >= 200 && Math.random() < 0.6) {
      bot.hasDefuseKit = true;
      bot.money -= 200;
    }
    if (bot.weapons.getWeaponInSlot(1)) {
      bot.weapons.selectSlot(1);
    }
    bot.rig.setWeaponVisual(bot.weapons.getActiveWeapon().id);
  }

  public handleBuyItem(item: BuyItemId): boolean {
    if (!this.player.alive) return false;
    if (!this.isInBuyZone(this.player) && this.roundTimeLeft < 95) {
      this.setBanner('OUTSIDE BUY ZONE', 'Return to Spawn to buy equipment', 1.6);
      return false;
    }

    const prices: Record<BuyItemId, number> = {
      p45: 500,
      p9: 400,
      h50: 650,
      r47: 2500,
      t16: 3100,
      sr338: 4750,
      armor: 650,
      armor_helmet: 1000,
      frag: 300,
      stun: 200,
      defuse_kit: 200,
    };

    const price = prices[item];
    if (this.player.money < price) {
      this.sound.play('empty', 0.45);
      return false;
    }

    if (item === 'r47' && this.player.team !== 'T') return false;
    if (item === 't16' && this.player.team !== 'CT') return false;
    if (item === 'defuse_kit' && (this.player.team !== 'CT' || this.player.hasDefuseKit)) return false;

    if (item === 'armor') {
      if (this.player.armor >= 100) return false;
      this.player.armor = 100;
      this.player.money -= price;
      this.sound.play('buy', 0.55);
      return true;
    }
    if (item === 'armor_helmet') {
      if (this.player.armor >= 100 && this.player.hasHelmet) return false;
      this.player.armor = 100;
      this.player.hasHelmet = true;
      this.player.money -= price;
      this.sound.play('buy', 0.55);
      return true;
    }
    if (item === 'defuse_kit') {
      this.player.hasDefuseKit = true;
      this.player.money -= price;
      this.sound.play('buy', 0.55);
      return true;
    }

    const given = this.player.weapons.giveWeapon(item);
    if (!given) return false;
    this.player.money -= price;
    this.sound.play('buy', 0.55);
    this.syncPlayerViewmodel();
    return true;
  }

  public handleSelectTeam(choice: TeamChoice): void {
    let targetTeam: Team = this.playerTeam;
    if (choice === 'T') targetTeam = 'T';
    else if (choice === 'CT') targetTeam = 'CT';
    else targetTeam = this.playerTeam === 'CT' ? 'T' : 'CT';

    this.closeMenus();
    if (targetTeam === this.playerTeam) return;

    // Swap player's team with one bot from target team to preserve 5v5
    const partnerBot = this.combatants.find((c) => !c.isPlayer && c.team === targetTeam);
    if (partnerBot) {
      partnerBot.team = this.playerTeam;
      partnerBot.name =
        partnerBot.team === 'CT'
          ? CT_NAMES[Math.floor(Math.random() * CT_NAMES.length)]
          : T_NAMES[Math.floor(Math.random() * T_NAMES.length)];
    }

    this.playerTeam = targetTeam;
    this.player.team = targetTeam;
    this.player.money = Math.max(this.player.money, 4000);
    this.roundNumber += 1;
    this.startRound(false);
    this.setBanner(
      targetTeam === 'CT' ? 'JOINED DEFENDERS (BLUE TEAM)' : 'JOINED ATTACKERS (RED TEAM)',
      'Freeze Time — Press [B] to Buy Gear',
      3.5
    );
  }

  public closeMenus(): void {
    this.buyMenuOpen = false;
    this.teamMenuOpen = false;
    this.input.setLockSuspended(false);
    this.input.requestPointerLock();
  }

  public update(dt: number, fps: number, drawCalls: number): void {
    const clampedDt = Math.min(dt, 0.05);
    this.elapsedSec += clampedDt;

    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - clampedDt);
      if (this.bannerTimer === 0) {
        this.bannerText = '';
        this.bannerSubtext = '';
      }
    }
    if (this.damageFlashAlpha > 0) {
      this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - clampedDt * 2.1);
    }

    this.handleMenuToggles();
    this.updatePhaseTimers(clampedDt);
    this.updateSnapshots();
    this.director.update(this.elapsedSec, this.phase, this.bombSite, this.snapshots);

    this.updatePlayer(clampedDt);
    this.updateBots(clampedDt);
    this.updateBombInteraction(clampedDt);

    this.grenades.update(clampedDt, this.snapshots, {
      onBounce: (pos) => {
        const dist = pos.distanceTo(this.player.position);
        const pan = this.computePan(pos);
        if (this.sound.isUnlocked()) this.sound.playAt('grenade_bounce', pos, this.player.position, this.player.yaw, 0.45);
        this.broadcastSound(pos, 18, null, false);
        void dist;
        void pan;
      },
      onDetonate: (pos, type) => {
        if (this.sound.isUnlocked()) {
          this.sound.playAt(
            type === 'frag' ? 'frag_explode' : 'stun_burst',
            pos,
            this.player.position,
            this.player.yaw,
            0.85
          );
        }
        this.broadcastSound(pos, 35, null, false);
      },
      onHeDamage: (victimId, damage, attackerId, attackerTeam) => {
        const victim = this.combatants.find((c) => c.id === victimId);
        const attacker = this.combatants.find((c) => c.id === attackerId);
        if (!victim || !victim.alive) return;
        this.applyDamage(victim, attacker ?? null, attackerTeam, damage, false, 'frag');
      },
      onFlashApply: (victimId, alpha, duration) => {
        const victim = this.combatants.find((c) => c.id === victimId);
        if (!victim || !victim.alive) return;
        if (alpha > victim.flashAlpha) {
          victim.flashAlpha = alpha;
          victim.flashDuration = duration;
          victim.flashElapsed = 0;
        }
      },
    });

    this.pools.update(clampedDt, (x, z, y) => this.physics.sampleGroundHeight(x, z, y).y);

    this.updateCameraAndViewmodel(clampedDt);
    this.syncHudState(fps, drawCalls);
  }

  private handleMenuToggles(): void {
    if (this.input.wasPressed('KeyB')) {
      if (this.teamMenuOpen) this.teamMenuOpen = false;
      this.buyMenuOpen = !this.buyMenuOpen;
      this.input.setLockSuspended(this.buyMenuOpen);
      if (!this.buyMenuOpen) this.input.requestPointerLock();
    }
    if (this.input.wasPressed('KeyM')) {
      if (this.buyMenuOpen) this.buyMenuOpen = false;
      this.teamMenuOpen = !this.teamMenuOpen;
      this.input.setLockSuspended(this.teamMenuOpen);
      if (!this.teamMenuOpen) this.input.requestPointerLock();
    }
    if (this.input.wasPressed('Escape') && (this.buyMenuOpen || this.teamMenuOpen)) {
      this.closeMenus();
    }
    if (!this.buyMenuOpen && !this.teamMenuOpen && this.player.alive) {
      if (this.input.wasPressed('KeyZ')) {
        this.radioMenuMode = this.radioMenuMode === 'Z' ? null : 'Z';
      } else if (this.input.wasPressed('KeyX')) {
        this.radioMenuMode = this.radioMenuMode === 'X' ? null : 'X';
      } else if (this.input.wasPressed('KeyC')) {
        this.radioMenuMode = this.radioMenuMode === 'C' ? null : 'C';
      } else if (this.input.wasPressed('Escape') && this.radioMenuMode !== null) {
        this.radioMenuMode = null;
      }
    } else if (this.radioMenuMode !== null) {
      this.radioMenuMode = null;
    }
    if (import.meta.env.DEV) {
      if (this.input.wasPressed('KeyN')) {
        this.toggleNavDebug();
      }
      if (this.input.wasPressed('KeyP')) {
        const p = this.player.position;
        const payload = `{ x: ${Number(p.x.toFixed(2))}, y: ${Number(p.y.toFixed(2))}, z: ${Number(p.z.toFixed(2))} }`;
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(payload).catch(() => {});
        }
        this.pendingDebugToast = `Copied ${payload}`;
      }
    }
    this.scoreboardOpen = this.input.isDown('Tab');
  }

  private updatePhaseTimers(dt: number): void {
    // Prune old perception events (> 5s)
    for (let i = this.perceptions.length - 1; i >= 0; i--) {
      if (this.elapsedSec - this.perceptions[i].timestamp > 5.0) {
        this.perceptions.splice(i, 1);
      }
    }

    if (this.phase === 'FREEZE') {
      this.freezeTimeLeft -= dt;
      if (this.freezeTimeLeft <= 0) {
        this.freezeTimeLeft = 0;
        this.phase = 'LIVE';
        this.setBanner('GO! GO! GO!', '', 1.5);
        if (this.sound.isUnlocked()) this.sound.play('round_start', 0.55);
      }
      return;
    }

    if (this.phase === 'ROUND_END') {
      this.roundEndTimer -= dt;
      if (this.roundEndTimer <= 0) {
        this.roundNumber += 1;
        this.startRound(false);
      }
      return;
    }

    if (this.phase === 'LIVE') {
      this.roundTimeLeft -= dt;
      if (this.roundTimeLeft <= 0) {
        this.roundTimeLeft = 0;
        this.endRound('CT', 'TIME_EXPIRED');
        return;
      }
    } else if (this.phase === 'BOMB_PLANTED') {
      this.bombTimerLeft -= dt;
      const beepInterval = Math.max(0.16, 0.2 + (this.bombTimerLeft / 35) * 0.8);
      this.bombBeepAccum += dt;
      this.bombLedMesh.visible = (this.bombBeepAccum % beepInterval) < beepInterval * 0.35;
      if (this.bombBeepAccum >= beepInterval) {
        this.bombBeepAccum = 0;
        if (this.sound.isUnlocked()) {
          this.sound.playAt('bomb_beep', this.bombPosition, this.player.position, this.player.yaw, 0.55);
        }
        this.broadcastSound(this.bombPosition, 32, 'T', false);
      }
      if (this.bombTimerLeft <= 0) {
        this.bombTimerLeft = 0;
        this.detonateC4();
        return;
      }
    }

    // Elimination check
    let aliveT = 0;
    let aliveCT = 0;
    for (let i = 0; i < this.combatants.length; i++) {
      const c = this.combatants[i];
      if (!c.alive) continue;
      if (c.team === 'T') aliveT++;
      else aliveCT++;
    }
    if (aliveCT === 0) {
      this.endRound('T', 'CT_ELIMINATED');
    } else if (aliveT === 0 && !this.bombPlanted) {
      this.endRound('CT', 'T_ELIMINATED');
    }
  }

  private updatePlayer(dt: number): void {
    const p = this.player;
    this.updateFlashDecay(p, dt);

    if (!p.alive) {
      this.playerDeathTimer += dt;
      this.updateSpectator(dt);
      return;
    }

    // Look input
    this.input.consumeLookDelta(this.lookDelta);
    if (!this.buyMenuOpen && !this.teamMenuOpen && this.input.pointerLocked) {
      const scopeSens =
        p.weapons.scopeStage === 2 ? 0.32 : p.weapons.scopeStage === 1 ? 0.55 : 1.0;
      p.yaw -= this.lookDelta.dx * scopeSens;
      p.pitch = Math.max(
        -Math.PI * 0.47,
        Math.min(Math.PI * 0.47, p.pitch - this.lookDelta.dy * scopeSens)
      );
    }

    // Movement
    let moveFwd = 0;
    let moveRight = 0;
    if (!this.buyMenuOpen && !this.teamMenuOpen && this.phase !== 'FREEZE') {
      if (this.input.isDown('KeyW')) moveFwd += 1;
      if (this.input.isDown('KeyS')) moveFwd -= 1;
      if (this.input.isDown('KeyD')) moveRight += 1;
      if (this.input.isDown('KeyA')) moveRight -= 1;
    }

    const sinY = Math.sin(p.yaw);
    const cosY = Math.cos(p.yaw);
    // Forward is (-sinY, -cosY), Right is (cosY, -sinY)
    const wishX = -sinY * moveFwd + cosY * moveRight;
    const wishZ = -cosY * moveFwd - sinY * moveRight;

    const walking = this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight');
    const crouching = this.input.isDown('ControlLeft') || this.input.isDown('ControlRight');
    const wantsJump = this.input.wasPressed('Space') && this.phase !== 'FREEZE';

    const maxSpeed = p.weapons.getEffectiveMoveSpeed() * (walking ? 0.54 : 1.0);
    if (this.phase !== 'FREEZE') {
      this.physics.stepCharacter(p, wishX, wishZ, maxSpeed, wantsJump, crouching, dt);
    }

    const horizSpeed = Math.hypot(p.velocity.x, p.velocity.z);
    if (p.grounded && horizSpeed > 2.3 && !walking && !crouching) {
      p.stepTimer -= dt * (horizSpeed / 5.4);
      if (p.stepTimer <= 0) {
        p.stepTimer = 0.34;
        if (this.sound.isUnlocked()) this.sound.playFootstep(p.surface as never, p.position, p.position, p.yaw, true);
        this.broadcastSound(p.position, 20, p.team, false);
      }
    }

    // Radio quick commands (1-5 while Z/X/C menu is open) or weapon switches & actions
    if (!this.buyMenuOpen && !this.teamMenuOpen) {
      let consumedRadioDigit = false;
      if (this.radioMenuMode !== null) {
        const radioBindings: readonly [string, RadioCommandId, PlayerRadioOrder][] = [
          ['Digit1', 'NEED_BACKUP', 'FOLLOW_ME'],
          ['Digit2', 'FOLLOW_ME', 'FOLLOW_ME'],
          ['Digit3', 'STORM_A', 'GO_A'],
          ['Digit4', 'STORM_B', 'GO_B'],
          ['Digit5', 'REGROUP', 'REGROUP'],
        ];
        for (let i = 0; i < radioBindings.length; i++) {
          if (this.input.wasPressed(radioBindings[i][0])) {
            const [, cmdId, order] = radioBindings[i];
            this.handlePlayerRadioCommand(cmdId, order);
            this.radioMenuMode = null;
            consumedRadioDigit = true;
            break;
          }
        }
      }

      if (!consumedRadioDigit) {
        const slots: [string, WeaponSlot][] = [
          ['Digit1', 1],
          ['Digit2', 2],
          ['Digit3', 3],
          ['Digit4', 4],
          ['Digit5', 5],
        ];
        for (let i = 0; i < slots.length; i++) {
          if (this.input.wasPressed(slots[i][0])) {
            if (p.weapons.selectSlot(slots[i][1])) this.syncPlayerViewmodel();
          }
        }
      }
      if (this.input.wasPressed('KeyQ')) {
        if (p.weapons.quickSwitch()) this.syncPlayerViewmodel();
      }
      if (this.input.wasPressed('KeyR')) {
        if (p.weapons.startReload()) {
          if (this.sound.isUnlocked()) this.sound.play('reload', 0.6);
          this.broadcastSound(p.position, 10, p.team, false);
        }
      }
    }

    const burstEv = p.weapons.update(dt, horizSpeed, p.grounded, p.crouching);
    if (burstEv && burstEv.fired) {
      this.executeCombatantAttack(p, burstEv);
    }

    if (!this.buyMenuOpen && !this.teamMenuOpen && this.input.pointerLocked && this.phase !== 'FREEZE') {
      const fireEv = p.weapons.tryPrimaryFire(
        this.input.isMouseDown(0),
        this.input.wasMousePressed(0),
        horizSpeed,
        p.grounded,
        p.crouching
      );
      if (fireEv && fireEv.fired) {
        this.executeCombatantAttack(p, fireEv);
      }

      if (this.input.wasMousePressed(2)) {
        const secEv = p.weapons.trySecondaryAction();
        if (secEv && secEv.fired) {
          this.executeCombatantAttack(p, secEv);
        }
      }
    }

    this.syncPlayerViewmodel();
  }

  private updateBots(dt: number): void {
    for (let i = 0; i < this.combatants.length; i++) {
      const c = this.combatants[i];
      if (c.isPlayer) continue;
      this.updateFlashDecay(c, dt);

      if (!c.alive) {
        if (this.activePlanterId === c.id) {
          this.activePlanterId = null;
          this.plantProgress = 0;
        }
        if (this.activeDefuserId === c.id) {
          this.activeDefuserId = null;
          this.defuseProgress = 0;
        }
        c.deathTime += dt;
        _animState.alive = false;
        _animState.deathTime = c.deathTime;
        _animState.deathDirX = c.deathDirX;
        _animState.deathDirZ = c.deathDirZ;
        const g = this.physics.sampleGroundHeight(c.position.x, c.position.z, c.position.y);
        _groundNormal.nx = g.nx;
        _groundNormal.ny = g.ny;
        _groundNormal.nz = g.nz;
        (c.rig.update as (
          dt: number,
          state: CharacterAnimationState,
          groundY: number,
          groundNormal?: { nx: number; ny: number; nz: number }
        ) => void)(dt, _animState, g.y, _groundNormal);
        continue;
      }

      const ctrl = c.bot!;
      const aw = c.weapons.getActiveWeapon();
      const awSpec = c.weapons.getActiveSpec();

      this.botAmmo.clip = aw.clip;
      this.botAmmo.reserve = aw.reserve;
      this.botAmmo.reloading = c.weapons.getIsReloading();
      this.botAmmo.hasPrimary = c.weapons.getWeaponInSlot(1) !== null;

      const assignment = this.director.getAssignment(c.id) ?? {
        strategy: c.team === 'T' ? 'T_DEFAULT' : 'CT_DEFAULT_212',
        role: 'ENTRY',
        targetZone: 'MID',
        holdNodeId: 0,
        routeZones: ['MID'],
      };

      this.botInput.dt = dt;
      this.botInput.nowSec = this.elapsedSec;
      this.botInput.self = this.snapshots[i];
      this.botInput.assignment = assignment;
      this.botInput.rotation = this.director.getRotationRecommendation(c.team);
      this.botInput.phase = this.phase;
      this.botInput.bombPlanted = this.bombPlanted;
      this.botInput.bombSite = this.bombSite;
      this.botInput.bombPosition = this.bombPlanted ? this.bombPosition : null;
      this.botInput.inBombsite = this.getBombsiteAt(c.position);

      let out: BotControlOutput;
      if (this.phase === 'FREEZE') {
        FREEZE_BOT_OUTPUT.yaw = c.yaw;
        out = FREEZE_BOT_OUTPUT;
      } else {
        out = ctrl.update(this.botInput);
      }
      c.lastBotSpread = out.extraSpreadRad;

      if (out.switchSlot && c.weapons.selectSlot(out.switchSlot)) {
        c.rig.setWeaponVisual(c.weapons.getActiveWeapon().id);
      }
      if (out.reload) {
        if (c.weapons.startReload()) {
          this.broadcastSound(c.position, 10, c.team, false);
        }
      }

      c.yaw = out.yaw;
      c.pitch = out.pitch;

      if (this.phase !== 'FREEZE') {
        this.physics.stepCharacter(
          c,
          out.wishX,
          out.wishZ,
          c.weapons.getEffectiveMoveSpeed(),
          out.jump,
          out.crouch,
          dt
        );
      }

      const horizSpeed = Math.hypot(c.velocity.x, c.velocity.z);
      if (c.grounded && horizSpeed > 2.5 && !c.crouching && !assignment.silentWalk) {
        c.stepTimer -= dt * (horizSpeed / 5.4);
        if (c.stepTimer <= 0) {
          c.stepTimer = 0.36;
          if (this.sound.isUnlocked()) {
            this.sound.playFootstep('sand', c.position, this.player.position, this.player.yaw, false);
          }
          this.broadcastSound(c.position, 20, c.team, false);
        }
      }

      // Rate-limited bot radio callouts for player's team (enemy spotted / rotating)
      if (c.team === this.player.team && this.phase !== 'FREEZE') {
        const botState = ctrl.getState();
        if (botState === 'ENGAGE' && this.elapsedSec - this.lastEnemyCalloutSec >= 4.0) {
          const zone = getZoneAt(c.position.x, c.position.z);
          if (this.radioComms.calloutEnemySpotted(c.name, c.team, zone, this.elapsedSec)) {
            this.lastEnemyCalloutSec = this.elapsedSec;
            if (this.sound.isUnlocked()) this.sound.play('radio_chirp', 0.32);
          }
        }
        const rot = this.botInput.rotation;
        if (
          rot &&
          rot.reason !== 'NONE' &&
          rot.urgency >= 0.35 &&
          rot.targetSite !== this.lastAnnouncedRotation
        ) {
          this.lastAnnouncedRotation = rot.targetSite;
          const zone = getZoneAt(c.position.x, c.position.z);
          if (
            this.radioComms.calloutEnemySpotted(
              c.name,
              c.team,
              zone,
              this.elapsedSec,
              2,
              rot.targetSite
            )
          ) {
            if (this.sound.isUnlocked()) this.sound.play('radio_chirp', 0.32);
          }
        }
      }

      const burstEv = c.weapons.update(dt, horizSpeed, c.grounded, c.crouching);
      if (burstEv && burstEv.fired) {
        this.executeCombatantAttack(c, burstEv, c.lastBotSpread);
      }

      if (out.fire && this.phase !== 'FREEZE') {
        const fireEv = c.weapons.tryPrimaryFire(true, true, horizSpeed, c.grounded, c.crouching);
        if (fireEv && fireEv.fired) {
          this.executeCombatantAttack(c, fireEv, c.lastBotSpread);
        }
      }

      // Bot planting / defusing
      if (out.plantOrDefuse && this.phase !== 'FREEZE') {
        if (c.team === 'T' && c.hasC4 && !this.bombPlanted && this.getBombsiteAt(c.position)) {
          this.advancePlant(c, dt);
        } else if (
          c.team === 'CT' &&
          this.bombPlanted &&
          c.position.distanceTo(this.bombPosition) < 2.3
        ) {
          this.advanceDefuse(c, dt);
        }
      } else {
        if (this.activePlanterId === c.id) {
          this.activePlanterId = null;
          this.plantProgress = 0;
        }
        if (this.activeDefuserId === c.id) {
          this.activeDefuserId = null;
          this.defuseProgress = 0;
        }
      }

      // Update 3rd-person CharacterRig
      c.recoilVisualKick = Math.max(0, c.recoilVisualKick - dt * 5.2);
      c.rig.root.position.copy(c.position);
      c.rig.root.rotation.set(0, c.yaw, 0);

      const sinY = Math.sin(c.yaw);
      const cosY = Math.cos(c.yaw);
      const fwdVel = c.velocity.x * -sinY + c.velocity.z * -cosY;
      const rightVel = c.velocity.x * cosY + c.velocity.z * -sinY;

      _animState.moveSpeed = fwdVel;
      _animState.strafeSpeed = rightVel;
      _animState.grounded = c.grounded;
      _animState.crouching = c.crouching;
      _animState.aimPitch = c.pitch;
      _animState.recoilKick = c.recoilVisualKick;
      _animState.alive = true;
      _animState.weaponCategory =
        awSpec.category === 'sniper' || awSpec.category === 'rifle'
          ? 'rifle'
          : awSpec.category === 'pistol'
            ? 'pistol'
            : awSpec.category === 'melee'
              ? 'knife'
              : 'grenade';

      const g = this.physics.sampleGroundHeight(c.position.x, c.position.z, c.position.y);
      _groundNormal.nx = g.nx;
      _groundNormal.ny = g.ny;
      _groundNormal.nz = g.nz;
      (c.rig.update as (
        dt: number,
        state: CharacterAnimationState,
        groundY: number,
        groundNormal?: { nx: number; ny: number; nz: number }
      ) => void)(dt, _animState, g.y, _groundNormal);
    }
  }

  private updateBombInteraction(dt: number): void {
    const p = this.player;
    if (!p.alive || this.phase === 'FREEZE' || this.phase === 'ROUND_END') {
      if (!this.activePlanterId) this.plantProgress = 0;
      if (!this.activeDefuserId) this.defuseProgress = 0;
      return;
    }

    const site = this.getBombsiteAt(p.position);
    const holdingUse = this.input.isDown('KeyE');
    const holdingC4Fire =
      p.weapons.getActiveWeapon().id === 'breach' && this.input.isMouseDown(0);

    if (p.team === 'T' && p.hasC4 && !this.bombPlanted && site && (holdingUse || holdingC4Fire)) {
      this.advancePlant(p, dt);
    } else if (this.activePlanterId === p.id) {
      this.activePlanterId = null;
      this.plantProgress = 0;
    }

    if (
      p.team === 'CT' &&
      this.bombPlanted &&
      holdingUse &&
      p.position.distanceTo(this.bombPosition) < 2.3
    ) {
      this.advanceDefuse(p, dt);
    } else if (this.activeDefuserId === p.id) {
      this.activeDefuserId = null;
      this.defuseProgress = 0;
    }
  }

  private advancePlant(planter: Combatant, dt: number): void {
    const site = this.getBombsiteAt(planter.position);
    if (!site || this.bombPlanted) return;
    if (this.activePlanterId !== planter.id) {
      this.activePlanterId = planter.id;
      this.plantProgress = 0;
      this.broadcastSound(planter.position, 32, 'T', false);
    }
    this.plantProgress += dt / 3.2;
    if (this.plantProgress >= 1) {
      this.plantProgress = 0;
      this.activePlanterId = null;
      this.bombPlanted = true;
      this.bombSite = site;
      this.bombTimerLeft = 35;
      this.bombBeepAccum = 0;
      this.phase = 'BOMB_PLANTED';
      planter.hasC4 = false;
      planter.weapons.dropC4();
      planter.money = Math.min(16000, planter.money + 300);

      const g = this.physics.sampleGroundHeight(planter.position.x, planter.position.z, planter.position.y);
      this.bombPosition.set(planter.position.x, g.y, planter.position.z);
      this.bombMesh.position.copy(this.bombPosition);
      this.bombMesh.visible = true;

      this.setBanner('The Breach Charge has been planted!', `Zone ${site} — 35 seconds to detonation`, 3.5);
      if (this.sound.isUnlocked()) this.sound.play('plant', 0.75);
      const ev: BotPerceptionEvent = {
        type: 'BOMB_PLANTED',
        team: 'T',
        position: this.bombPosition.clone(),
        timestamp: this.elapsedSec,
      };
      this.perceptions.push(ev);
      this.director.reportPerception(ev);
      this.broadcastSound(this.bombPosition, 35, 'T', false);
      if (this.player.team === 'T') {
        if (this.radioComms.calloutC4(planter.name, 'T', 'planted', this.elapsedSec, site)) {
          if (this.sound.isUnlocked()) this.sound.play('radio_chirp', 0.35);
        }
      }
    }
  }

  private advanceDefuse(defuser: Combatant, dt: number): void {
    if (!this.bombPlanted) return;
    if (this.activeDefuserId !== defuser.id) {
      this.activeDefuserId = defuser.id;
      this.defuseProgress = 0;
      this.broadcastSound(defuser.position, 32, 'CT', false);
      if (defuser.team === this.player.team && !defuser.isPlayer) {
        if (this.radioComms.calloutC4(defuser.name, 'CT', 'defusing', this.elapsedSec)) {
          if (this.sound.isUnlocked()) this.sound.play('radio_chirp', 0.35);
        }
      }
    }
    const defuseTime = defuser.hasDefuseKit ? 5.0 : 10.0;
    this.defuseProgress += dt / defuseTime;
    if (this.defuseProgress >= 1) {
      this.defuseProgress = 0;
      this.activeDefuserId = null;
      this.bombPlanted = false;
      this.bombMesh.visible = false;
      defuser.money = Math.min(16000, defuser.money + 300);
      if (this.sound.isUnlocked()) this.sound.play('defuse', 0.75);
      this.endRound('CT', 'BOMB_DEFUSED');
    }
  }

  private detonateC4(): void {
    this.bombMesh.visible = false;
    this.bombPlanted = false;
    if (this.sound.isUnlocked()) this.sound.play('frag_explode', 1.0);
    for (let i = 0; i < this.combatants.length; i++) {
      const c = this.combatants[i];
      if (!c.alive) continue;
      const dist = c.position.distanceTo(this.bombPosition);
      if (dist < 28) {
        const dmg = Math.round((1 - dist / 28) * 180);
        if (dmg > 0) this.applyDamage(c, null, 'T', dmg, false, 'breach');
      }
    }
    this.endRound('T', 'BOMB_EXPLODED');
  }

  private executeCombatantAttack(
    shooter: Combatant,
    ev: WeaponFireEvent,
    extraSpread = 0
  ): void {
    const eyeY = shooter.crouching ? PLAYER_CROUCH_EYE : PLAYER_STAND_EYE;
    _rayOrigin.set(shooter.position.x, shooter.position.y + eyeY, shooter.position.z);

    // Direction from yaw/pitch
    const cp = Math.cos(shooter.pitch);
    _rayDir.set(
      -Math.sin(shooter.yaw) * cp,
      Math.sin(shooter.pitch),
      -Math.cos(shooter.yaw) * cp
    ).normalize();

    if (ev.isGrenade) {
      this.grenades.throwGrenade(
        ev.weaponId === 'stun' ? 'stun' : 'frag',
        _rayOrigin,
        _rayDir,
        shooter.velocity,
        shooter.id,
        shooter.team
      );
      if (shooter.isPlayer) this.syncPlayerViewmodel();
      return;
    }

    if (ev.isMelee) {
      if (this.sound.isUnlocked()) {
        this.sound.playAt('knife_swing', _rayOrigin, this.player.position, this.player.yaw, 0.5);
      }
      this.resolveMeleeHit(shooter, _rayOrigin, _rayDir, ev);
      return;
    }

    // Firearm shot
    shooter.recoilVisualKick = Math.min(1.0, shooter.recoilVisualKick + 0.45);
    if (shooter.isPlayer) {
      this.viewmodel.triggerShot(ev.weaponId === 'sr338' || ev.weaponId === 'h50');
      shooter.pitch = Math.min(Math.PI * 0.47, shooter.pitch + ev.recoilPitch * 0.35);
      shooter.yaw -= ev.recoilYaw * 0.25;
    }

    if (this.sound.isUnlocked()) {
      this.sound.playWeaponFire(
        ev.weaponId,
        ev.silenced,
        _rayOrigin,
        this.player.position,
        this.player.yaw,
        shooter.isPlayer
      );
    }

    if (!ev.silenced) {
      const gunEv: BotPerceptionEvent = {
        type: 'GUNFIRE',
        team: shooter.team,
        position: shooter.position.clone(),
        timestamp: this.elapsedSec,
      };
      this.perceptions.push(gunEv);
      this.director.reportPerception(gunEv);
      this.broadcastSound(shooter.position, 50, shooter.team, true);
    } else {
      this.broadcastSound(shooter.position, 12, shooter.team, true);
    }

    // Visual muzzle & casing
    _right.crossVectors(_rayDir, _up).normalize();
    _muzzlePos
      .copy(_rayOrigin)
      .addScaledVector(_rayDir, shooter.isPlayer ? 0.42 : 0.72)
      .addScaledVector(_right, shooter.isPlayer ? 0.14 : 0.18);
    if (!shooter.isPlayer && !ev.silenced) {
      this.pools.spawnMuzzleFlash(_muzzlePos);
    }
    this.pools.spawnCasing(_muzzlePos, _right.x, _right.z, _rayDir.x, _rayDir.z);

    // Ballistic raycast (include realistic bot weapon dispersion)
    shooter.weapons.computeShotDirection(_rayDir, ev.spreadRad + extraSpread, _shotDir);
    const maxDist = 140;
    const hitWorld = this.physics.raycastWorld(_rayOrigin, _shotDir, maxDist, _wallHit);
    let wallDist = hitWorld ? _wallHit.distance : maxDist;

    // Check enemy hitboxes
    let bestVictim: Combatant | null = null;
    let bestDist = wallDist;
    let bestZone: 'HEAD' | 'CHEST' | 'STOMACH' | 'LIMB' = 'CHEST';
    let bestPointX = 0;
    let bestPointY = 0;
    let bestPointZ = 0;

    for (let i = 0; i < this.combatants.length; i++) {
      const target = this.combatants[i];
      if (!target.alive || target.team === shooter.team) continue;

      if (target.isPlayer) {
        // Player doesn't render 3rd-person CharacterRig; test analytical player cylinder
        const hitDist = this.raycastPlayerBody(_rayOrigin, _shotDir, bestDist, target);
        if (hitDist > 0 && hitDist < bestDist) {
          bestDist = hitDist;
          bestVictim = target;
          const hitY = _rayOrigin.y + _shotDir.y * hitDist - target.position.y;
          const headStart = target.crouching ? 0.85 : 1.44;
          bestZone = hitY >= headStart ? 'HEAD' : hitY >= 0.72 ? 'CHEST' : 'LIMB';
          bestPointX = _rayOrigin.x + _shotDir.x * hitDist;
          bestPointY = _rayOrigin.y + _shotDir.y * hitDist;
          bestPointZ = _rayOrigin.z + _shotDir.z * hitDist;
        }
      } else {
        if (raycastHitboxes(_rayOrigin, _shotDir, bestDist, target.rig.hitboxes, _hitboxRes)) {
          bestDist = _hitboxRes.distance;
          bestVictim = target;
          bestZone = _hitboxRes.zone;
          bestPointX = _hitboxRes.point.x;
          bestPointY = _hitboxRes.point.y;
          bestPointZ = _hitboxRes.point.z;
        }
      }
    }

    if (bestVictim) {
      const endPt = _penHit.point.set(bestPointX, bestPointY, bestPointZ);
      this.pools.spawnTracer(_muzzlePos, endPt);
      const hitNormal = _shotDir.clone().negate();
      this.pools.spawnPuff(endPt, hitNormal, 0xa81212, 0.95, 0.28);
      if (bestZone === 'HEAD') {
        // Metallic helmet spark burst on headshot
        this.pools.spawnPuff(endPt, hitNormal, 0xffe46b, 0.65, 0.18);
      }

      const zoneMult = getHitboxDamageMultiplier(bestZone);
      const distDrop = Math.pow(ev.rangeModifier, bestDist / 12.7);
      const rawDmg = ev.damage * zoneMult * distDrop;
      this.applyDamage(
        bestVictim,
        shooter,
        shooter.team,
        rawDmg,
        bestZone === 'HEAD',
        ev.weaponId,
        ev.armorRatio,
        ev.killReward
      );
      return;
    }

    if (hitWorld) {
      this.pools.spawnTracer(_muzzlePos, _wallHit.point);
      this.pools.spawnDecal(_wallHit.point, _wallHit.normal);
      const puffColor =
        _wallHit.surface === 'wood'
          ? 0x8f6b43
          : _wallHit.surface === 'metal'
            ? 0xffe49c
            : 0xc8b28e;
      this.pools.spawnPuff(_wallHit.point, _wallHit.normal, puffColor, 0.85, 0.3);

      // Penetrable wallbang (crates / Mid Doors / Long Doors)
      if (_wallHit.penetrable && ev.penetrationPower >= 1) {
        const startPen = _penHit.point.copy(_wallHit.point).addScaledVector(_shotDir, 0.35);
        for (let i = 0; i < this.combatants.length; i++) {
          const target = this.combatants[i];
          if (!target.alive || target.team === shooter.team || target.isPlayer) continue;
          if (raycastHitboxes(startPen, _shotDir, 22, target.rig.hitboxes, _hitboxRes)) {
            const dmg =
              ev.damage * getHitboxDamageMultiplier(_hitboxRes.zone) * 0.48;
            this.applyDamage(
              target,
              shooter,
              shooter.team,
              dmg,
              _hitboxRes.zone === 'HEAD',
              ev.weaponId,
              ev.armorRatio,
              ev.killReward
            );
            break;
          }
        }
      }
    } else {
      const farPt = _penHit.point.copy(_rayOrigin).addScaledVector(_shotDir, 85);
      this.pools.spawnTracer(_muzzlePos, farPt);
    }
  }

  private resolveMeleeHit(
    attacker: Combatant,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    ev: WeaponFireEvent
  ): void {
    const reach = 2.15;
    let hitTarget: Combatant | null = null;
    let bestDist = reach;

    for (let i = 0; i < this.combatants.length; i++) {
      const t = this.combatants[i];
      if (!t.alive || t.team === attacker.team) continue;
      if (t.isPlayer) {
        const d = this.raycastPlayerBody(origin, dir, bestDist, t);
        if (d > 0 && d < bestDist) {
          bestDist = d;
          hitTarget = t;
        }
      } else if (raycastHitboxes(origin, dir, bestDist, t.rig.hitboxes, _hitboxRes)) {
        bestDist = _hitboxRes.distance;
        hitTarget = t;
      }
    }

    if (hitTarget) {
      // Backstab check for heavy RMB knife
      _forward.set(-Math.sin(hitTarget.yaw), 0, -Math.cos(hitTarget.yaw));
      const dot = _forward.x * dir.x + _forward.z * dir.z;
      const dmg = ev.isHeavyMelee && dot > 0.45 ? 195 : ev.damage;
      if (this.sound.isUnlocked()) {
        this.sound.playAt('knife_hit', origin, this.player.position, this.player.yaw, 0.65);
      }
      this.applyDamage(hitTarget, attacker, attacker.team, dmg, false, 'blade', 0.85, 1500);
    }
  }

  private raycastPlayerBody(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    target: Combatant
  ): number {
    const height = target.crouching ? 1.18 : 1.82;
    const radius = 0.38;
    const ox = origin.x - target.position.x;
    const oz = origin.z - target.position.z;
    const a = dir.x * dir.x + dir.z * dir.z;
    if (a < 1e-6) return -1;
    const b = 2 * (ox * dir.x + oz * dir.z);
    const c = ox * ox + oz * oz - radius * radius;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return -1;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t < 0 || t > maxDist) return -1;
    const hy = origin.y + dir.y * t - target.position.y;
    if (hy < 0 || hy > height) return -1;
    return t;
  }

  private applyDamage(
    victim: Combatant,
    attacker: Combatant | null,
    attackerTeam: Team,
    rawDmg: number,
    headshot: boolean,
    weaponId: WeaponId,
    armorRatio = 0.75,
    killReward = 300
  ): void {
    if (!victim.alive) return;

    let finalDmg = rawDmg;
    const protectedByArmor =
      victim.armor > 0 && (!headshot || victim.hasHelmet) && weaponId !== 'blade';

    if (protectedByArmor) {
      const armorDmg = finalDmg * armorRatio;
      const armorLoss = Math.max(1, Math.round((finalDmg - armorDmg) * 0.5));
      victim.armor = Math.max(0, victim.armor - armorLoss);
      finalDmg = armorDmg;
    }

    const dmgInt = Math.max(1, Math.round(finalDmg));
    victim.hp = Math.max(0, victim.hp - dmgInt);

    if (this.sound.isUnlocked()) {
      if (headshot) {
        this.sound.playAt('dink', victim.position, this.player.position, this.player.yaw, 0.85);
      } else {
        this.sound.playAt('hit_flesh', victim.position, this.player.position, this.player.yaw, 0.55);
      }
    }

    if (victim.isPlayer) {
      this.damageFlashAlpha = Math.min(0.85, this.damageFlashAlpha + 0.5);
    }

    if (victim.hp <= 0) {
      victim.alive = false;
      victim.deaths += 1;
      victim.deathTime = 0;

      if (victim.isPlayer) {
        this.playerDeathTimer = 0;
        this.spectatorActive = false;
        this.spectatorTargetId = null;
      }

      if (attacker && attacker.id !== victim.id) {
        const dirX = victim.position.x - attacker.position.x;
        const dirZ = victim.position.z - attacker.position.z;
        const len = Math.max(0.01, Math.hypot(dirX, dirZ));
        victim.deathDirX = dirX / len;
        victim.deathDirZ = dirZ / len;

        if (attacker.team !== victim.team) {
          attacker.kills += 1;
          attacker.money = Math.min(16000, attacker.money + killReward);
        }
      }

      // Drop C4 transfer to nearest alive teammate if carrier dies
      if (victim.hasC4) {
        victim.hasC4 = false;
        victim.weapons.dropC4();
        const mate = this.combatants.find((c) => c.alive && c.team === 'T');
        if (mate) {
          mate.hasC4 = true;
          mate.weapons.giveC4();
        }
      }

      this.killFeed.unshift({
        id: this.nextKillId++,
        killerName: attacker ? attacker.name : 'Breach Charge',
        killerTeam: attackerTeam,
        victimName: victim.name,
        victimTeam: victim.team,
        weaponId,
        headshot,
        timestamp: this.elapsedSec,
      });
      if (this.killFeed.length > 5) this.killFeed.length = 5;
    }
  }

  private endRound(winner: Team, reason: RoundEndReason): void {
    if (this.phase === 'ROUND_END') return;
    this.phase = 'ROUND_END';
    this.roundEndTimer = 3.2;

    if (winner === 'T') this.tScore += 1;
    else this.ctScore += 1;

    for (let i = 0; i < this.combatants.length; i++) {
      const c = this.combatants[i];
      const bonus = c.team === winner ? 3250 : 1900;
      c.money = Math.min(16000, c.money + bonus);
    }

    const msgMap: Record<RoundEndReason, string> = {
      T_ELIMINATED: 'Defenders (Blue Team) Win!',
      CT_ELIMINATED: 'Attackers (Red Team) Win!',
      BOMB_EXPLODED: 'Target Successfully Breached!',
      BOMB_DEFUSED: 'Charge Defused — Defenders (Blue Team) Win!',
      TIME_EXPIRED: 'Round Time Expired — Defenders (Blue Team) Win!',
    };
    this.setBanner(msgMap[reason], `DEF ${this.ctScore} — ${this.tScore} ATK`, 3.1);
    if (this.sound.isUnlocked()) {
      this.sound.play(winner === 'CT' ? 'ct_win' : 't_win', 0.65);
    }
  }

  private syncPlayerViewmodel(): void {
    const w = this.player.weapons.getActiveWeapon();
    if (w.id !== this.currentVmWeaponId || w.silenced !== this.currentVmSilenced) {
      this.currentVmWeaponId = w.id;
      this.currentVmSilenced = w.silenced;
      this.viewmodel.setWeapon(w.id, w.silenced, this.player.team);
    }
  }

  private updateSpectator(dt: number): void {
    this.input.consumeLookDelta(this.lookDelta);

    // Wait 1.5s for death collapse before transitioning into Spectator Mode
    if (this.playerDeathTimer < 1.5) {
      return;
    }

    if (!this.spectatorActive) {
      this.spectatorActive = true;
      this.spectatorMode = 'THIRD_PERSON';
      this.specOrbitYaw = this.player.yaw;
      this.specOrbitPitch = -0.22;
      this.selectSpectatorTarget(0);
    }

    let target = this.getSpectatorTarget();
    if (!target || !target.alive) {
      this.selectSpectatorTarget(1);
      target = this.getSpectatorTarget();
    }

    // Spectator input: LMB Next, RMB Prev, Space Toggle View Mode
    if (!this.buyMenuOpen && !this.teamMenuOpen) {
      if (this.input.wasMousePressed(0)) {
        this.selectSpectatorTarget(1);
        target = this.getSpectatorTarget();
      } else if (this.input.wasMousePressed(2)) {
        this.selectSpectatorTarget(-1);
        target = this.getSpectatorTarget();
      }

      if (this.input.wasPressed('Space')) {
        if (this.spectatorMode === 'FIRST_PERSON') {
          this.spectatorMode = 'THIRD_PERSON';
          if (target) this.specOrbitYaw = target.yaw;
          this.specOrbitPitch = -0.22;
        } else if (this.spectatorMode === 'THIRD_PERSON') {
          this.spectatorMode = 'FREE_LOOK';
          this.freeCamPos.copy(this.renderer.worldCamera.position);
          this.freeCamYaw = this.renderer.worldCamera.rotation.y;
          this.freeCamPitch = this.renderer.worldCamera.rotation.x;
        } else {
          this.spectatorMode = 'FIRST_PERSON';
        }
      }

      if (this.input.pointerLocked) {
        if (this.spectatorMode === 'THIRD_PERSON') {
          this.specOrbitYaw -= this.lookDelta.dx;
          this.specOrbitPitch = Math.max(
            -Math.PI * 0.42,
            Math.min(Math.PI * 0.35, this.specOrbitPitch - this.lookDelta.dy)
          );
        } else if (this.spectatorMode === 'FREE_LOOK') {
          this.freeCamYaw -= this.lookDelta.dx;
          this.freeCamPitch = Math.max(
            -Math.PI * 0.47,
            Math.min(Math.PI * 0.47, this.freeCamPitch - this.lookDelta.dy)
          );
        }
      }

      if (this.spectatorMode === 'FREE_LOOK') {
        let fwd = 0;
        let right = 0;
        if (this.input.isDown('KeyW')) fwd += 1;
        if (this.input.isDown('KeyS')) fwd -= 1;
        if (this.input.isDown('KeyD')) right += 1;
        if (this.input.isDown('KeyA')) right -= 1;
        if (fwd !== 0 || right !== 0) {
          const cp = Math.cos(this.freeCamPitch);
          _forward.set(
            -Math.sin(this.freeCamYaw) * cp,
            Math.sin(this.freeCamPitch),
            -Math.cos(this.freeCamYaw) * cp
          );
          _right.set(Math.cos(this.freeCamYaw), 0, -Math.sin(this.freeCamYaw));
          const speed = 14.0 * dt;
          this.freeCamPos.addScaledVector(_forward, fwd * speed);
          this.freeCamPos.addScaledVector(_right, right * speed);
          this.freeCamPos.x = Math.max(
            this.map.bounds.minX,
            Math.min(this.map.bounds.maxX, this.freeCamPos.x)
          );
          this.freeCamPos.y = Math.max(0.6, Math.min(28, this.freeCamPos.y));
          this.freeCamPos.z = Math.max(
            this.map.bounds.minZ,
            Math.min(this.map.bounds.maxZ, this.freeCamPos.z)
          );
        }
      }
    }
  }

  private getSpectatorTarget(): Combatant | null {
    if (!this.spectatorTargetId) return null;
    for (let i = 0; i < this.combatants.length; i++) {
      if (this.combatants[i].id === this.spectatorTargetId) return this.combatants[i];
    }
    return null;
  }

  private selectSpectatorTarget(delta: number): void {
    // Prefer alive teammates; fall back to any alive enemy if team eliminated
    let hasTeamAlive = false;
    for (let i = 0; i < this.combatants.length; i++) {
      const c = this.combatants[i];
      if (!c.isPlayer && c.alive && c.team === this.player.team) {
        hasTeamAlive = true;
        break;
      }
    }

    const candidates: Combatant[] = [];
    for (let i = 0; i < this.combatants.length; i++) {
      const c = this.combatants[i];
      if (c.isPlayer || !c.alive) continue;
      if (!hasTeamAlive || c.team === this.player.team) {
        candidates.push(c);
      }
    }

    if (candidates.length === 0) {
      this.spectatorTargetId = null;
      return;
    }

    let curIdx = candidates.findIndex((c) => c.id === this.spectatorTargetId);
    if (curIdx < 0) curIdx = 0;
    else curIdx = (curIdx + delta + candidates.length) % candidates.length;

    const chosen = candidates[curIdx];
    this.spectatorTargetId = chosen.id;
    this.specOrbitYaw = chosen.yaw;
  }

  private updateCameraAndViewmodel(dt: number): void {
    const p = this.player;

    // Restore visibility for all bot rigs, hiding only a 1st-person spectated bot
    for (let i = 0; i < this.combatants.length; i++) {
      const c = this.combatants[i];
      if (!c.isPlayer) c.rig.root.visible = true;
    }

    if (p.alive) {
      const eyeY = p.crouching ? PLAYER_CROUCH_EYE : PLAYER_STAND_EYE;
      this.renderer.worldCamera.position.set(p.position.x, p.position.y + eyeY, p.position.z);
      this.renderer.worldCamera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');

      this.renderer.setWorldFov(p.weapons.getTargetFov());
      this.syncPlayerViewmodel();
      const horizSpeed = Math.hypot(p.velocity.x, p.velocity.z);
      const vmParams = p.weapons.getViewmodelParams(
        this.elapsedSec,
        horizSpeed,
        p.grounded,
        p.crouching,
        this.lookDelta.dx,
        this.lookDelta.dy
      );
      this.viewmodel.update(dt, vmParams);
      return;
    }

    // Dead: either 1.5s death collapse camera or active Spectator Mode
    if (!this.spectatorActive) {
      const collapseFrac = Math.min(1, this.playerDeathTimer / 0.55);
      const eyeY = 1.55 - collapseFrac * 1.07;
      this.renderer.worldCamera.position.set(p.position.x, p.position.y + eyeY, p.position.z);
      this.renderer.worldCamera.rotation.set(
        p.pitch + collapseFrac * 0.28,
        p.yaw,
        collapseFrac * 0.35,
        'YXZ'
      );
      this.renderer.setWorldFov(this.renderer.getBaseFov());
      return;
    }

    const specTarget = this.getSpectatorTarget();
    if (this.spectatorMode === 'FREE_LOOK' || !specTarget) {
      this.renderer.worldCamera.position.copy(this.freeCamPos);
      this.renderer.worldCamera.rotation.set(this.freeCamPitch, this.freeCamYaw, 0, 'YXZ');
      this.renderer.setWorldFov(this.renderer.getBaseFov());
      return;
    }

    if (this.spectatorMode === 'THIRD_PERSON') {
      // THIRD_PERSON chase camera: 3.2m behind and 1.1m above lookTarget (feet + 1.35m)
      _rayOrigin.set(specTarget.position.x, specTarget.position.y + 1.35, specTarget.position.z);
      const cp = Math.cos(this.specOrbitPitch);
      _desiredCam.set(
        _rayOrigin.x + Math.sin(this.specOrbitYaw) * cp * 3.2,
        _rayOrigin.y - Math.sin(this.specOrbitPitch) * 3.2 + 0.4,
        _rayOrigin.z + Math.cos(this.specOrbitYaw) * cp * 3.2
      );

      _rayDir.subVectors(_desiredCam, _rayOrigin);
      const desiredDist = Math.max(0.01, _rayDir.length());
      _rayDir.multiplyScalar(1 / desiredDist);

      const hitWall = this.physics.raycastWorld(_rayOrigin, _rayDir, desiredDist, _wallHit);
      const clampedDist = hitWall ? _wallHit.distance - 0.25 : desiredDist;

      if (clampedDist < 1.2) {
        // Squeezed closer than minDist=1.2m against a wall: auto-transition to FIRST_PERSON POV
        this.spectatorMode = 'FIRST_PERSON';
      } else {
        this.renderer.worldCamera.position.copy(_rayOrigin).addScaledVector(_rayDir, clampedDist);
        this.renderer.worldCamera.lookAt(_rayOrigin);
        this.renderer.setWorldFov(this.renderer.getBaseFov());
        return;
      }
    }

    if (this.spectatorMode === 'FIRST_PERSON') {
      specTarget.rig.root.visible = false;
      const eyeY = specTarget.crouching ? PLAYER_CROUCH_EYE : PLAYER_STAND_EYE;
      this.renderer.worldCamera.position.set(
        specTarget.position.x,
        specTarget.position.y + eyeY,
        specTarget.position.z
      );
      this.renderer.worldCamera.rotation.set(specTarget.pitch, specTarget.yaw, 0, 'YXZ');
      this.renderer.setWorldFov(specTarget.weapons.getTargetFov());

      const tw = specTarget.weapons.getActiveWeapon();
      if (tw.id !== this.currentVmWeaponId || tw.silenced !== this.currentVmSilenced) {
        this.currentVmWeaponId = tw.id;
        this.currentVmSilenced = tw.silenced;
        this.viewmodel.setWeapon(tw.id, tw.silenced, specTarget.team);
      }
      const speed = Math.hypot(specTarget.velocity.x, specTarget.velocity.z);
      const vmParams = specTarget.weapons.getViewmodelParams(
        this.elapsedSec,
        speed,
        specTarget.grounded,
        specTarget.crouching,
        0,
        0
      );
      this.viewmodel.update(dt, vmParams);
      return;
    }
  }

  private updateSnapshots(): void {
    for (let i = 0; i < this.combatants.length; i++) {
      const c = this.combatants[i];
      const s = this.snapshots[i];
      s.team = c.team;
      s.name = c.name;
      s.alive = c.alive;
      s.hp = c.hp;
      s.armor = c.armor;
      s.hasHelmet = c.hasHelmet;
      s.hasDefuseKit = c.hasDefuseKit;
      s.hasC4 = c.hasC4;
      s.yaw = c.yaw;
      s.pitch = c.pitch;
      s.crouching = c.crouching;
      s.activeWeaponId = c.weapons.getActiveWeapon().id;
      s.flashAlpha = c.flashAlpha;

      const row = this.scores[i];
      row.team = c.team;
      row.name = c.name;
      row.alive = c.alive;
      row.kills = c.kills;
      row.deaths = c.deaths;
      row.money = c.money;
    }
  }

  private syncHudState(fps: number, drawCalls: number): void {
    const p = this.player;
    const specTarget = this.spectatorActive ? this.getSpectatorTarget() : null;
    const viewSubject =
      specTarget && this.spectatorMode !== 'FREE_LOOK' ? specTarget : p;
    const aw = viewSubject.weapons.getActiveWeapon();
    const spec = viewSubject.weapons.getActiveSpec();
    const horizSpeed = Math.hypot(viewSubject.velocity.x, viewSubject.velocity.z);

    // Target ID check under crosshair
    let targetText = '';
    let targetFriendly = false;
    if (p.alive) {
      const eyeY = p.crouching ? PLAYER_CROUCH_EYE : PLAYER_STAND_EYE;
      _rayOrigin.set(p.position.x, p.position.y + eyeY, p.position.z);
      const cp = Math.cos(p.pitch);
      _rayDir.set(
        -Math.sin(p.yaw) * cp,
        Math.sin(p.pitch),
        -Math.cos(p.yaw) * cp
      ).normalize();
      const wall = this.physics.raycastWorld(_rayOrigin, _rayDir, 55, _wallHit);
      let bestDist = wall ? _wallHit.distance : 55;
      for (let i = 0; i < this.combatants.length; i++) {
        const c = this.combatants[i];
        if (c.isPlayer || !c.alive) continue;
        if (raycastHitboxes(_rayOrigin, _rayDir, bestDist, c.rig.hitboxes, _hitboxRes)) {
          bestDist = _hitboxRes.distance;
          if (c.team === p.team) {
            targetFriendly = true;
            targetText = `Friend : ${c.name}  Health: ${c.hp}%`;
          } else {
            targetFriendly = false;
            targetText = `Enemy : ${c.name}`;
          }
        }
      }
    }

    // Radar blips (viewSubject + teammates + planted bomb)
    this.radarBlips.length = 0;
    const radarTeam = viewSubject.team;
    for (let i = 0; i < this.combatants.length; i++) {
      const c = this.combatants[i];
      if (!c.alive) continue;
      if (c.id === viewSubject.id || c.team === radarTeam) {
        this.radarBlips.push({
          x: c.position.x,
          z: c.position.z,
          team: c.team,
          isPlayer: c.id === viewSubject.id,
          yaw: c.yaw,
        });
      }
    }
    if (this.bombPlanted) {
      this.radarBlips.push({
        x: this.bombPosition.x,
        z: this.bombPosition.z,
        team: 'T',
        isPlayer: false,
        isBomb: true,
      });
    }

    const h = this.hudState;
    h.phase = this.phase;
    h.playerTeam = p.team;
    h.hp = viewSubject.hp;
    h.armor = viewSubject.armor;
    h.hasHelmet = viewSubject.hasHelmet;
    h.hasDefuseKit = viewSubject.hasDefuseKit;
    h.hasC4 = viewSubject.hasC4;
    h.money = p.money;
    h.roundTimeLeft = this.roundTimeLeft;
    h.freezeTimeLeft = this.freezeTimeLeft;
    h.tScore = this.tScore;
    h.ctScore = this.ctScore;
    h.roundNumber = this.roundNumber;
    h.bombPlanted = this.bombPlanted;
    h.bombSite = this.bombSite;
    h.bombTimerLeft = this.bombTimerLeft;
    h.plantProgress = this.plantProgress;
    h.defuseProgress = this.defuseProgress;
    h.inBuyZone = p.alive && this.isInBuyZone(p);
    h.inBombsite = this.getBombsiteAt(viewSubject.position);
    h.activeWeaponName = spec.hudLabel;
    h.activeSlot = viewSubject.weapons.getActiveSlot();
    h.clip = aw.clip;
    h.reserve = aw.reserve;
    h.silenced = aw.silenced;
    h.burstMode = aw.burstMode;
    h.scopeStage = viewSubject.weapons.scopeStage;
    h.spreadRad = viewSubject.weapons.getCurrentSpread(
      horizSpeed,
      viewSubject.grounded,
      viewSubject.crouching
    );
    h.fps = fps;
    h.drawCalls = drawCalls;
    h.bannerText = this.bannerText;
    h.bannerSubtext = this.bannerSubtext;
    h.targetIdText = targetText;
    h.targetIdFriendly = targetFriendly;
    h.flashAlpha = viewSubject.flashAlpha;
    h.damageFlashAlpha = p.alive ? this.damageFlashAlpha : 0;
    h.pointerLocked = this.input.pointerLocked;
    h.buyMenuOpen = this.buyMenuOpen;
    h.teamMenuOpen = this.teamMenuOpen;
    h.scoreboardOpen = this.scoreboardOpen;
    h.spectatorActive = this.spectatorActive;
    h.spectatorName = specTarget ? specTarget.name : '';
    h.spectatorTeam = specTarget ? specTarget.team : p.team;
    h.spectatorHp = specTarget ? specTarget.hp : 0;
    h.spectatorWeapon = specTarget ? specTarget.weapons.getActiveSpec().hudLabel : '';
    h.spectatorMode = this.spectatorMode;
    h.bombPosition = this.bombPlanted ? this.bombPosition : null;
  }

  public isViewmodelVisible(): boolean {
    if (this.player.alive) {
      return this.player.weapons.scopeStage === 0;
    }
    if (this.spectatorActive && this.spectatorMode === 'FIRST_PERSON') {
      const target = this.getSpectatorTarget();
      return target !== null && target.alive && target.weapons.scopeStage === 0;
    }
    return false;
  }

  public getCurrentZone(): string {
    return getZoneAt(this.player.position.x, this.player.position.z);
  }

  public getRadioMessages(): readonly RadioMessage[] {
    return this.radioComms.getVisibleMessages(this.elapsedSec);
  }

  public getRadioMenuMode(): 'Z' | 'X' | 'C' | null {
    return this.radioMenuMode;
  }

  public getDirector(): TacticalDirector {
    return this.director;
  }

  private handlePlayerRadioCommand(cmdId: RadioCommandId, order: PlayerRadioOrder): void {
    this.radioComms.calloutCommand(this.player.name, this.player.team, cmdId, this.elapsedSec);
    if (this.sound.isUnlocked()) {
      this.sound.play('radio_chirp', 0.4);
    }

    const dir = this.director as TacticalDirector & {
      applyPlayerRadioOrder?: (team: Team, order: PlayerRadioOrder, pos?: THREE.Vector3) => void;
    };
    dir.applyPlayerRadioOrder?.(this.player.team, order, this.player.position);

    // One alive teammate bot acknowledges the player's radio order
    for (let i = 0; i < this.combatants.length; i++) {
      const c = this.combatants[i];
      if (!c.isPlayer && c.alive && c.team === this.player.team) {
        this.radioComms.calloutAck(c.name, c.team, this.elapsedSec, 'roger');
        break;
      }
    }
  }

  private broadcastSound(
    pos: THREE.Vector3,
    radius: number,
    sourceTeam: Team | null,
    isTeammateCombat: boolean
  ): void {
    let radioCalled = false;
    for (let i = 0; i < this.combatants.length; i++) {
      const c = this.combatants[i];
      if (!c.alive || !c.bot) continue;
      const isEnemySound = sourceTeam === null ? true : c.team !== sourceTeam;
      c.bot.onSoundHeard(
        pos.x,
        pos.y,
        pos.z,
        radius,
        isEnemySound,
        this.elapsedSec,
        isTeammateCombat && !isEnemySound
      );

      // Rate-limited bot radio callout when a teammate hears enemy footsteps or gunfire
      if (
        !radioCalled &&
        isEnemySound &&
        c.team === this.player.team &&
        this.phase !== 'FREEZE' &&
        this.elapsedSec - this.lastSoundCalloutSec >= 5.0
      ) {
        const distSq = c.position.distanceToSquared(pos);
        if (distSq <= radius * radius) {
          const kind = radius >= 35 ? 'gunfire' : 'footsteps';
          const zone = getZoneAt(pos.x, pos.z);
          if (this.radioComms.calloutSoundHeard(c.name, c.team, kind, zone, this.elapsedSec)) {
            this.lastSoundCalloutSec = this.elapsedSec;
            radioCalled = true;
            if (this.sound.isUnlocked()) this.sound.play('radio_chirp', 0.3);
          }
        }
      }
    }
  }

  private updateFlashDecay(c: Combatant, dt: number): void {
    if (c.flashAlpha <= 0) return;
    c.flashElapsed += dt;
    const t = c.flashElapsed / Math.max(0.25, c.flashDuration);
    if (t >= 1) {
      c.flashAlpha = 0;
    } else {
      c.flashAlpha = c.flashAlpha * Math.max(0, 1 - dt * 1.45);
    }
  }

  private isInBuyZone(c: Combatant): boolean {
    const bz = c.team === 'T' ? this.map.tBuyZone : this.map.ctBuyZone;
    return (
      c.position.x >= bz.minX &&
      c.position.x <= bz.maxX &&
      c.position.z >= bz.minZ &&
      c.position.z <= bz.maxZ
    );
  }

  private getBombsiteAt(pos: THREE.Vector3): 'A' | 'B' | null {
    const a = this.map.bombsiteA;
    if (
      pos.x >= a.minX &&
      pos.x <= a.maxX &&
      pos.y >= a.minY - 0.5 &&
      pos.y <= a.maxY &&
      pos.z >= a.minZ &&
      pos.z <= a.maxZ
    ) {
      return 'A';
    }
    const b = this.map.bombsiteB;
    if (
      pos.x >= b.minX &&
      pos.x <= b.maxX &&
      pos.y >= b.minY - 0.5 &&
      pos.y <= b.maxY &&
      pos.z >= b.minZ &&
      pos.z <= b.maxZ
    ) {
      return 'B';
    }
    return null;
  }

  private computePan(pos: THREE.Vector3): number {
    const dx = pos.x - this.player.position.x;
    const dz = pos.z - this.player.position.z;
    const rightX = Math.cos(this.player.yaw);
    const rightZ = -Math.sin(this.player.yaw);
    const dist = Math.max(1, Math.hypot(dx, dz));
    return Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) / dist));
  }

  private setBanner(text: string, subtext: string, duration: number): void {
    this.bannerText = text;
    this.bannerSubtext = subtext;
    this.bannerTimer = duration;
  }

  // Diagnostic helper for automated verification (read-only / test teleport)
  public setPlayerCameraPose(x: number, y: number, z: number, yaw: number, pitch = 0): void {
    this.player.position.set(x, y, z);
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = yaw;
    this.player.pitch = pitch;
    this.updateCameraAndViewmodel(0.016);
  }

  private computeInspectCamDistance(
    originX: number,
    originY: number,
    originZ: number,
    dirX: number,
    dirZ: number,
    desiredDist: number
  ): number {
    _rayOrigin.set(originX, originY + 1.2, originZ);
    _rayDir.set(dirX, 0, dirZ).normalize();
    const hit = this.physics.raycastWorld(_rayOrigin, _rayDir, desiredDist + 0.6, _wallHit);
    return hit ? Math.max(1.3, _wallHit.distance - 0.5) : desiredDist;
  }

  public applyInspectPreset(preset: string): void {
    const ctSpawn = this.map.ctSpawns[0];
    const tSpawn = this.map.tSpawns[0];

    if (preset === 't16_mid') {
      this.player.weapons.giveWeapon('t16');
      this.player.weapons.update(2.0, 0, true, false);
      this.syncPlayerViewmodel();
      const g = this.physics.sampleGroundHeight(
        ctSpawn.position.x,
        ctSpawn.position.z,
        ctSpawn.position.y + 1.5
      );
      this.setPlayerCameraPose(ctSpawn.position.x, g.y, ctSpawn.position.z, ctSpawn.yaw, -0.02);
    } else if (preset === 'catwalk_defender') {
      this.player.weapons.giveWeapon('t16');
      this.player.weapons.update(2.0, 0, true, false);
      this.syncPlayerViewmodel();
      const g = this.physics.sampleGroundHeight(
        ctSpawn.position.x,
        ctSpawn.position.z,
        ctSpawn.position.y + 1.5
      );
      this.setPlayerCameraPose(ctSpawn.position.x, g.y, ctSpawn.position.z, ctSpawn.yaw, -0.06);
    } else if (preset === 'r47_siteA') {
      this.player.weapons.giveWeapon('r47');
      this.player.weapons.update(2.0, 0, true, false);
      this.syncPlayerViewmodel();
      const a = this.map.bombsiteA.center;
      const g = this.physics.sampleGroundHeight(a.x, a.z, a.y + 2.0);
      this.setPlayerCameraPose(a.x, g.y, a.z, -Math.PI * 0.78, -0.02);
    } else if (preset === 'longA') {
      this.player.weapons.giveWeapon('r47');
      this.player.weapons.update(2.0, 0, true, false);
      this.syncPlayerViewmodel();
      const g = this.physics.sampleGroundHeight(
        tSpawn.position.x,
        tSpawn.position.z,
        tSpawn.position.y + 1.5
      );
      this.setPlayerCameraPose(tSpawn.position.x, g.y, tSpawn.position.z, tSpawn.yaw, -0.02);
    } else if (preset === 'siteB') {
      this.player.weapons.giveWeapon('t16');
      this.player.weapons.update(2.0, 0, true, false);
      this.syncPlayerViewmodel();
      const b = this.map.bombsiteB.center;
      const g = this.physics.sampleGroundHeight(b.x, b.z, b.y + 2.0);
      this.setPlayerCameraPose(b.x, g.y, b.z, -Math.PI * 0.74, -0.05);
    } else if (preset === 'spectator') {
      this.phase = 'LIVE';
      this.freezeTimeLeft = 0;
      this.bannerTimer = 0;
      this.bannerText = '';
      this.bannerSubtext = '';
      this.player.alive = false;
      this.player.hp = 0;
      this.playerDeathTimer = 2.5;
      this.spectatorActive = true;
      this.spectatorMode = 'THIRD_PERSON';
      this.selectSpectatorTarget(0);
      this.updateCameraAndViewmodel(0.016);
    } else if (preset === 'corpse') {
      this.phase = 'FREEZE';
      this.freezeTimeLeft = 999;
      this.bannerTimer = 0;
      this.bannerText = '';
      this.bannerSubtext = '';
      const sp = ctSpawn;
      const gBot = this.physics.sampleGroundHeight(sp.position.x, sp.position.z, sp.position.y + 1.5);
      const bot = this.combatants.find((c) => !c.isPlayer && c.team === 'CT');
      if (bot) {
        bot.alive = false;
        bot.hp = 0;
        bot.deathTime = 1.0;
        bot.deathDirX = 0.2;
        bot.deathDirZ = 0.98;
        bot.position.set(sp.position.x, gBot.y, sp.position.z);
        bot.rig.root.position.copy(bot.position);
        bot.rig.root.rotation.set(0, sp.yaw, 0);
        _animState.alive = false;
        _animState.deathTime = 1.0;
        _animState.deathDirX = 0.2;
        _animState.deathDirZ = 0.98;
        _groundNormal.nx = gBot.nx;
        _groundNormal.ny = gBot.ny;
        _groundNormal.nz = gBot.nz;
        (bot.rig.update as (
          dt: number,
          state: CharacterAnimationState,
          groundY: number,
          groundNormal?: { nx: number; ny: number; nz: number }
        ) => void)(0.016, _animState, gBot.y, _groundNormal);
      }
      const fwdX = -Math.sin(sp.yaw);
      const fwdZ = -Math.cos(sp.yaw);
      const camDist = this.computeInspectCamDistance(
        sp.position.x,
        gBot.y,
        sp.position.z,
        fwdX,
        fwdZ,
        2.8
      );
      const camX = sp.position.x + fwdX * camDist;
      const camZ = sp.position.z + fwdZ * camDist;
      const gCam = this.physics.sampleGroundHeight(camX, camZ, gBot.y + 1.5);
      this.player.weapons.giveWeapon('t16');
      this.player.weapons.update(2.0, 0, true, false);
      this.syncPlayerViewmodel();
      this.setPlayerCameraPose(camX, gCam.y, camZ, sp.yaw + Math.PI, -0.22);
    } else if (preset === 'bot_ct' || preset === 'bot_t') {
      this.phase = 'FREEZE';
      this.freezeTimeLeft = 999;
      this.bannerTimer = 0;
      this.bannerText = '';
      this.bannerSubtext = '';
      const targetTeam: Team = preset === 'bot_ct' ? 'CT' : 'T';
      const sp = targetTeam === 'CT' ? ctSpawn : tSpawn;
      const gBot = this.physics.sampleGroundHeight(sp.position.x, sp.position.z, sp.position.y + 1.5);
      const bot = this.combatants.find((c) => !c.isPlayer && c.team === targetTeam);
      if (bot) {
        bot.alive = true;
        bot.position.set(sp.position.x, gBot.y, sp.position.z);
        bot.velocity.set(0, 0, 0);
        bot.yaw = sp.yaw;
        bot.pitch = 0;
        bot.crouching = false;
        bot.weapons.giveWeapon(targetTeam === 'CT' ? 't16' : 'r47');
        bot.weapons.update(2.0, 0, true, false);
        bot.rig.setWeaponVisual(bot.weapons.getActiveWeapon().id);
        bot.rig.root.position.copy(bot.position);
        bot.rig.root.rotation.set(0, bot.yaw, 0);
        _animState.moveSpeed = 0;
        _animState.strafeSpeed = 0;
        _animState.grounded = true;
        _animState.crouching = false;
        _animState.aimPitch = 0;
        _animState.recoilKick = 0;
        _animState.alive = true;
        _animState.weaponCategory = 'rifle';
        _groundNormal.nx = gBot.nx;
        _groundNormal.ny = gBot.ny;
        _groundNormal.nz = gBot.nz;
        (bot.rig.update as (
          dt: number,
          state: CharacterAnimationState,
          groundY: number,
          groundNormal?: { nx: number; ny: number; nz: number }
        ) => void)(0.016, _animState, gBot.y, _groundNormal);
      }
      const fwdX = -Math.sin(sp.yaw);
      const fwdZ = -Math.cos(sp.yaw);
      const camDist = this.computeInspectCamDistance(
        sp.position.x,
        gBot.y,
        sp.position.z,
        fwdX,
        fwdZ,
        2.5
      );
      const camX = sp.position.x + fwdX * camDist;
      const camZ = sp.position.z + fwdZ * camDist;
      const gCam = this.physics.sampleGroundHeight(camX, camZ, gBot.y + 1.5);
      this.player.weapons.giveWeapon(targetTeam === 'CT' ? 't16' : 'r47');
      this.player.weapons.update(2.0, 0, true, false);
      this.syncPlayerViewmodel();
      this.setPlayerCameraPose(camX, gCam.y, camZ, sp.yaw + Math.PI, -0.05);
    }
  }

  public setDumbRunnerMode(enabled: boolean): void {
    for (let i = 0; i < this.combatants.length; i++) {
      this.combatants[i].bot?.setDumbRunnerMode(enabled);
    }
  }

  public toggleNavDebug(): boolean {
    this.setNavDebugVisible(!this.navDebugVisible);
    return this.navDebugVisible;
  }

  public isNavDebugVisible(): boolean {
    return this.navDebugVisible;
  }

  public getPlayerFeetPosition(): THREE.Vector3 {
    return this.player.position;
  }

  public consumeDebugToast(): string | null {
    const t = this.pendingDebugToast;
    this.pendingDebugToast = null;
    return t;
  }

  public setNavDebugVisible(visible: boolean): void {
    this.navDebugVisible = visible;
    if (visible && !this.navDebugGroup) {
      this.navDebugGroup = this.buildNavDebugGroup();
      this.renderer.worldScene.add(this.navDebugGroup);
    }
    if (this.navDebugGroup) {
      this.navDebugGroup.visible = visible;
    }
  }

  private buildNavDebugGroup(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'nav_debug_overlay';
    const nodes = this.navGraph.getNodes();
    if (nodes.length === 0) return group;

    const sphereGeo = new THREE.SphereGeometry(0.28, 8, 6);
    const sphereMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const inst = new THREE.InstancedMesh(sphereGeo, sphereMat, nodes.length);
    const dummy = new THREE.Object3D();
    const green = new THREE.Color(0x22ff55);
    const red = new THREE.Color(0xff2233);

    let edgeCount = 0;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      dummy.position.set(n.x, n.y + 0.55, n.z);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      const isBad = n.edges.length < 2 || this.navGraph.failedGroundNodes.has(n.id);
      inst.setColorAt(i, isBad ? red : green);
      edgeCount += n.edges.length;
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);

    const linePositions = new Float32Array(edgeCount * 6);
    let ptr = 0;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let e = 0; e < a.edges.length; e++) {
        const b = this.navGraph.getNode(a.edges[e].to);
        if (!b) continue;
        linePositions[ptr++] = a.x;
        linePositions[ptr++] = a.y + 0.55;
        linePositions[ptr++] = a.z;
        linePositions[ptr++] = b.x;
        linePositions[ptr++] = b.y + 0.55;
        linePositions[ptr++] = b.z;
      }
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions.subarray(0, ptr), 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x33ff99,
      transparent: true,
      opacity: 0.9,
    });
    const lines = new THREE.LineSegments(lineGeo, lineMat);
    group.add(lines);

    // Log connectivity summary for ?navdebug=1 / N verification
    let redCount = 0;
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].edges.length < 2 || this.navGraph.failedGroundNodes.has(nodes[i].id)) {
        redCount++;
      }
    }
    const checkZoneReach = (zone: 'A_RAMP' | 'MID_ARCH' | 'MID_DOORS' | 'B_DOORS'): boolean => {
      const targets = this.navGraph.getNodesInZone(zone);
      if (targets.length === 0) return false;
      for (let i = 0; i < this.map.ctSpawns.length; i++) {
        const sp = this.map.ctSpawns[i].position;
        const startId = this.navGraph.findNearestNode(sp.x, sp.y, sp.z);
        if (this.navGraph.findPath(startId, targets[0].id).length === 0) return false;
      }
      return true;
    };
    console.info(`[NavDebug] Total red/invalid nodes: ${redCount}`);
    console.info(
      `[NavDebug] CT Spawn paths -> A_RAMP:${checkZoneReach('A_RAMP') ? 'OK' : 'FAIL'} MID_ARCH:${checkZoneReach('MID_ARCH') ? 'OK' : 'FAIL'} MID_DOORS:${checkZoneReach('MID_DOORS') ? 'OK' : 'FAIL'} B_DOORS:${checkZoneReach('B_DOORS') ? 'OK' : 'FAIL'}`
    );

    return group;
  }
}
