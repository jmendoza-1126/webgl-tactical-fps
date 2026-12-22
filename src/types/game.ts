import * as THREE from 'three';

export type Team = 'T' | 'CT';

export type MatchPhase = 'FREEZE' | 'LIVE' | 'BOMB_PLANTED' | 'ROUND_END';

export type RoundEndReason =
  | 'T_ELIMINATED'
  | 'CT_ELIMINATED'
  | 'BOMB_EXPLODED'
  | 'BOMB_DEFUSED'
  | 'TIME_EXPIRED';

export interface KillFeedEntry {
  id: number;
  killerName: string;
  killerTeam: Team;
  victimName: string;
  victimTeam: Team;
  weaponId: string;
  headshot: boolean;
  timestamp: number;
}

export interface ScoreRow {
  id: string;
  name: string;
  team: Team;
  isPlayer: boolean;
  alive: boolean;
  kills: number;
  deaths: number;
  ping: number;
  money: number;
}

export interface CombatantSnapshot {
  id: string;
  name: string;
  team: Team;
  isPlayer: boolean;
  alive: boolean;
  hp: number;
  armor: number;
  hasHelmet: boolean;
  hasDefuseKit: boolean;
  hasC4: boolean;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  yaw: number;
  pitch: number;
  crouching: boolean;
  activeWeaponId: string;
  flashAlpha: number;
}

export type SpectatorMode = 'FIRST_PERSON' | 'THIRD_PERSON' | 'FREE_LOOK';

export interface MatchHudState {
  phase: MatchPhase;
  playerTeam: Team;
  hp: number;
  armor: number;
  hasHelmet: boolean;
  hasDefuseKit: boolean;
  hasC4: boolean;
  money: number;
  roundTimeLeft: number;
  freezeTimeLeft: number;
  tScore: number;
  ctScore: number;
  roundNumber: number;
  bombPlanted: boolean;
  bombSite: 'A' | 'B' | null;
  bombTimerLeft: number;
  plantProgress: number;
  defuseProgress: number;
  inBuyZone: boolean;
  inBombsite: 'A' | 'B' | null;
  activeWeaponName: string;
  activeSlot: number;
  clip: number;
  reserve: number;
  silenced: boolean;
  burstMode: boolean;
  scopeStage: 0 | 1 | 2;
  spreadRad: number;
  fps: number;
  drawCalls: number;
  bannerText: string;
  bannerSubtext: string;
  targetIdText: string;
  targetIdFriendly: boolean;
  flashAlpha: number;
  damageFlashAlpha: number;
  pointerLocked: boolean;
  buyMenuOpen: boolean;
  teamMenuOpen: boolean;
  scoreboardOpen: boolean;
  spectatorActive: boolean;
  spectatorName: string;
  spectatorTeam: Team;
  spectatorHp: number;
  spectatorWeapon: string;
  spectatorMode: SpectatorMode;
  killFeed: KillFeedEntry[];
  scores: ScoreRow[];
  radarBlips: RadarBlip[];
  bombPosition: THREE.Vector3 | null;
}

export interface RadarBlip {
  x: number;
  z: number;
  team: Team;
  isPlayer: boolean;
  isBomb?: boolean;
  yaw?: number;
}
