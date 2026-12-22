import * as THREE from 'three';
import { ZoneId } from './map';
import { Team } from './game';

export type BotRole = 'ENTRY' | 'SUPPORT' | 'LURK' | 'CARRIER' | 'ANCHOR' | 'ROTATOR';

export type TacticStrategy =
  // 20 T-Side Attack Plays
  | 'T_RUSH_B'
  | 'T_LONG_A_FAST'
  | 'T_A_SPLIT'
  | 'T_B_SPLIT'
  | 'T_FAST_CATWALK_POP'
  | 'T_DEFAULT'
  | 'T_DEFAULT_212_SLOW'
  | 'T_FAKE_B_EXEC_LONG_A'
  | 'T_FAKE_LONG_A_RUSH_B'
  | 'T_MID_DOORS_CT_RUSH'
  | 'T_LOWER_B_WRAP'
  | 'T_MID_TO_A_WRAP'
  | 'T_CONTACT_B'
  | 'T_CONTACT_LONG_A'
  | 'T_DOUBLE_FAKE_MID_TO_B'
  | 'T_A_SITE_DELAYED_WRAP'
  | 'T_ANTI_ECO_MID_CONTROL'
  | 'T_SUICIDE_BAIT_LURK'
  | 'T_B_TUNNELS_REHIT'
  | 'T_CATWALK_TRAIN'
  // 20 CT-Side Defense Plays
  | 'CT_DEFAULT_212'
  | 'CT_HEAVY_A_311'
  | 'CT_HEAVY_B_113'
  | 'CT_MID_LOCK_221'
  | 'CT_AGGRO_LONG_A'
  | 'CT_AGGRO_UPPER_B'
  | 'CT_AGGRO_LOWER_B'
  | 'CT_AGGRO_CATWALK'
  | 'CT_MID_DOORS_COUNTER_PEEK'
  | 'CT_PASSIVE_SITE_CROSSFIRE'
  | 'CT_GAMBLE_STACK_A'
  | 'CT_GAMBLE_STACK_B'
  | 'CT_RETAKE_A_YIELD_LONG'
  | 'CT_RETAKE_B_ANCHOR_MID'
  | 'CT_DOUBLE_PIT_LONG_TRAP'
  | 'CT_SPAWN_CROSSFIRE_TRAP'
  | 'CT_ANTI_SPLIT_SHORT_MID'
  | 'CT_B_DOORS_WINDOW_BAIT'
  | 'CT_DYNAMIC_SOUND_HUNT'
  | 'CT_ECO_CLOSE_AMBUSH';

export type BotActionState =
  | 'NAVIGATE'
  | 'HOLD_ANGLE'
  | 'PEEK'
  | 'ENGAGE'
  | 'RETREAT_COVER'
  | 'PLANT_BOMB'
  | 'DEFUSE_BOMB'
  | 'ROTATE';

export type RoundBuyContext = 'PISTOL_ECO' | 'FORCE' | 'FULL_BUY' | 'ANY';

export type PlayerRadioOrder =
  | 'FOLLOW_ME'
  | 'HOLD_POSITION'
  | 'GO_A'
  | 'GO_B'
  | 'REGROUP'
  | 'FALL_BACK'
  | 'STORM_FRONT';

export interface NavEdge {
  to: number;
  cost: number;
  requiresJump?: boolean;
  crouch?: boolean;
}

export interface NavNode {
  id: number;
  zone: ZoneId;
  x: number;
  y: number;
  z: number;
  edges: NavEdge[];
  isCover?: boolean;
  isPeek?: boolean;
  watchYaw?: number;
}

export interface StratMetadata {
  id: TacticStrategy;
  team: Team;
  name: string;
  callout: string;
  targetSite: 'A' | 'B' | 'MID';
  buyContext: RoundBuyContext;
  minAlive: number;
  weight: number;
}

export interface BotTacticalAssignment {
  strategy: TacticStrategy;
  role: BotRole;
  targetZone: ZoneId;
  holdNodeId: number;
  routeZones: ZoneId[];
  routeNodeIds?: readonly number[];
  delaySec?: number;
  silentWalk?: boolean;
  noiseBaitSec?: number;
  stratCallout?: string;
}

export interface BotPerceptionEvent {
  type: 'GUNFIRE' | 'BOMB_PLANTED' | 'ENEMY_SPOTTED';
  team: Team;
  position: THREE.Vector3;
  timestamp: number;
}
