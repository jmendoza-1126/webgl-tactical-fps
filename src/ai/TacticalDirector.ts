import {
  BotPerceptionEvent,
  BotRole,
  BotTacticalAssignment,
  PlayerRadioOrder,
  RoundBuyContext,
  StratMetadata,
  TacticStrategy,
} from '../types/ai';
import { CombatantSnapshot, MatchPhase, Team } from '../types/game';
import { ZoneId } from '../types/map';
import { NavGraph } from './NavGraph';

export interface RotationRecommendation {
  team: Team;
  targetSite: 'A' | 'B';
  targetZone: ZoneId;
  urgency: number;
  reason: 'BOMB_PLANTED' | 'HEAVY_CONTACT' | 'SINGLE_CONTACT' | 'BOMB_CARRIER_SPOTTED' | 'NONE';
  timestamp: number;
}

export interface RoundStartContext {
  tBuyContext?: RoundBuyContext;
  ctBuyContext?: RoundBuyContext;
  tAlive?: number;
  ctAlive?: number;
}

interface RolePlan {
  role: BotRole;
  targetZone: ZoneId;
  holdNodeId: number;
  routeZones: readonly ZoneId[];
  routeNodeIds?: readonly number[];
  delaySec?: number;
  silentWalk?: boolean;
  noiseBaitSec?: number;
}

interface PlaybookEntry extends StratMetadata {
  slots: readonly [RolePlan, RolePlan, RolePlan, RolePlan, RolePlan];
}

// Reusable route constants to keep the 40-strat data tables compact and readable
const R_T_B_UPPER: readonly ZoneId[] = ['T_SPAWN', 'OUTSIDE_B', 'B_TUNNEL_UPPER', 'SITE_B'];
const R_T_B_DOORS: readonly ZoneId[] = ['T_SPAWN', 'OUTSIDE_B', 'B_TUNNEL_UPPER', 'SITE_B', 'B_DOORS'];
const R_T_LONG_A: readonly ZoneId[] = ['T_SPAWN', 'OUTSIDE_LONG', 'LONG_DOORS', 'LONG_A', 'A_RAMP', 'SITE_A'];
const R_T_LONG_PIT: readonly ZoneId[] = ['T_SPAWN', 'OUTSIDE_LONG', 'LONG_DOORS', 'ABOVE_PIT', 'PIT'];
const R_T_CATWALK: readonly ZoneId[] = ['T_SPAWN', 'MID_ARCH', 'MID', 'MID_CRATE', 'CATWALK', 'SHORT_A', 'SHORT_STAIRS', 'SITE_A'];
const R_T_MID_DOORS: readonly ZoneId[] = ['T_SPAWN', 'MID_ARCH', 'MID', 'MID_DOORS', 'CT_SPAWN'];
const R_T_MID_TO_B: readonly ZoneId[] = ['T_SPAWN', 'MID_ARCH', 'MID', 'MID_DOORS', 'CT_SPAWN', 'ROCKS', 'B_DOORS', 'SITE_B'];
const R_T_MID_TO_A: readonly ZoneId[] = ['T_SPAWN', 'MID_ARCH', 'MID', 'MID_DOORS', 'CT_SPAWN', 'A_RAMP', 'SITE_A'];
const R_T_LOWER_B: readonly ZoneId[] = ['T_SPAWN', 'OUTSIDE_B', 'B_TUNNEL_UPPER', 'B_TUNNEL_LOWER', 'MID'];
const R_T_LOWER_B_WRAP: readonly ZoneId[] = ['T_SPAWN', 'OUTSIDE_B', 'B_TUNNEL_UPPER', 'B_TUNNEL_LOWER', 'MID', 'MID_DOORS', 'CT_SPAWN', 'ROCKS', 'B_DOORS', 'SITE_B'];

const R_CT_A_LONG: readonly ZoneId[] = ['CT_SPAWN', 'A_RAMP', 'LONG_A'];
const R_CT_A_SITE: readonly ZoneId[] = ['CT_SPAWN', 'A_RAMP', 'SITE_A'];
const R_CT_A_SHORT: readonly ZoneId[] = ['CT_SPAWN', 'SITE_A', 'SHORT_STAIRS', 'SHORT_A'];
const R_CT_A_CAT: readonly ZoneId[] = ['CT_SPAWN', 'SITE_A', 'SHORT_STAIRS', 'SHORT_A', 'CATWALK'];
const R_CT_A_PIT: readonly ZoneId[] = ['CT_SPAWN', 'A_RAMP', 'LONG_A', 'ABOVE_PIT', 'PIT'];
const R_CT_MID_DOORS: readonly ZoneId[] = ['CT_SPAWN', 'MID_DOORS'];
const R_CT_MID_LOWER: readonly ZoneId[] = ['CT_SPAWN', 'MID_DOORS', 'MID', 'B_TUNNEL_LOWER'];
const R_CT_B_SITE: readonly ZoneId[] = ['CT_SPAWN', 'ROCKS', 'B_DOORS', 'SITE_B'];
const R_CT_B_PLAT: readonly ZoneId[] = ['CT_SPAWN', 'ROCKS', 'B_DOORS', 'SITE_B', 'B_PLATFORM'];
const R_CT_B_DOORS: readonly ZoneId[] = ['CT_SPAWN', 'ROCKS', 'B_DOORS'];
const R_CT_B_UPPER: readonly ZoneId[] = ['CT_SPAWN', 'ROCKS', 'B_DOORS', 'SITE_B', 'B_TUNNEL_UPPER'];

const T_PLAYBOOK: readonly PlaybookEntry[] = [
  {
    id: 'T_RUSH_B', team: 'T', name: 'Rush B Tunnels',
    callout: 'Rush B Tunnels — No Stop!', targetSite: 'B', buyContext: 'PISTOL_ECO', minAlive: 1, weight: 1.2,
    slots: [
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 65, routeZones: R_T_B_UPPER, routeNodeIds: [73, 51, 52, 53, 55, 57, 61, 64, 65] },
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 62, routeZones: R_T_B_UPPER },
      { role: 'CARRIER', targetZone: 'SITE_B', holdNodeId: 61, routeZones: R_T_B_UPPER, delaySec: 0.6 },
      { role: 'SUPPORT', targetZone: 'SITE_B', holdNodeId: 63, routeZones: R_T_B_UPPER },
      { role: 'LURK', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_T_B_DOORS },
    ],
  },
  {
    id: 'T_LONG_A_FAST', team: 'T', name: 'Long A Fast Execute',
    callout: 'Fast Long A Execute!', targetSite: 'A', buyContext: 'ANY', minAlive: 1, weight: 1.1,
    slots: [
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_T_LONG_A, routeNodeIds: [72, 34, 35, 36, 39, 44, 47, 48, 33, 30] },
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 29, routeZones: R_T_LONG_A },
      { role: 'CARRIER', targetZone: 'SITE_A', holdNodeId: 28, routeZones: R_T_LONG_A, delaySec: 0.8 },
      { role: 'SUPPORT', targetZone: 'PIT', holdNodeId: 41, routeZones: R_T_LONG_PIT },
      { role: 'LURK', targetZone: 'SHORT_A', holdNodeId: 24, routeZones: R_T_CATWALK, delaySec: 2.0 },
    ],
  },
  {
    id: 'T_A_SPLIT', team: 'T', name: 'A Split (Long + Cat)',
    callout: 'A Split — 3 Long A, 2 Catwalk!', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 2, weight: 1.3,
    slots: [
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_T_LONG_A },
      { role: 'CARRIER', targetZone: 'SITE_A', holdNodeId: 29, routeZones: R_T_LONG_A, delaySec: 1.0 },
      { role: 'SUPPORT', targetZone: 'PIT', holdNodeId: 40, routeZones: R_T_LONG_PIT },
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 28, routeZones: R_T_CATWALK, delaySec: 1.5 },
      { role: 'LURK', targetZone: 'SHORT_A', holdNodeId: 25, routeZones: R_T_CATWALK, delaySec: 2.0 },
    ],
  },
  {
    id: 'T_B_SPLIT', team: 'T', name: 'B Split (Upper + Mid-to-B)',
    callout: 'B Split — Mid-to-B & Upper Tunnels!', targetSite: 'B', buyContext: 'FULL_BUY', minAlive: 2, weight: 1.3,
    slots: [
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 63, routeZones: R_T_MID_TO_B, routeNodeIds: [71, 4, 7, 9, 11, 13, 14, 69, 68, 67, 63] },
      { role: 'SUPPORT', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_T_MID_TO_B },
      { role: 'ROTATOR', targetZone: 'ROCKS', holdNodeId: 69, routeZones: R_T_MID_TO_B, delaySec: 1.2 },
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 62, routeZones: R_T_B_UPPER, delaySec: 2.5 },
      { role: 'CARRIER', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_T_B_UPPER, delaySec: 3.0 },
    ],
  },
  {
    id: 'T_FAST_CATWALK_POP', team: 'T', name: 'Fast Catwalk Pop',
    callout: 'Fast Catwalk Pop onto A!', targetSite: 'A', buyContext: 'ANY', minAlive: 1, weight: 1.15,
    slots: [
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 29, routeZones: R_T_CATWALK, routeNodeIds: [71, 4, 7, 9, 19, 21, 23, 25, 27, 29] },
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_T_CATWALK },
      { role: 'CARRIER', targetZone: 'SITE_A', holdNodeId: 28, routeZones: R_T_CATWALK, delaySec: 0.7 },
      { role: 'SUPPORT', targetZone: 'SHORT_STAIRS', holdNodeId: 26, routeZones: R_T_CATWALK },
      { role: 'LURK', targetZone: 'LONG_DOORS', holdNodeId: 37, routeZones: ['T_SPAWN', 'OUTSIDE_LONG', 'LONG_DOORS'], noiseBaitSec: 3.5 },
    ],
  },
  {
    id: 'T_DEFAULT', team: 'T', name: 'Default 1-2-2 Control',
    callout: 'Default 1-2-2 Map Control', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 3, weight: 1.35,
    slots: [
      { role: 'LURK', targetZone: 'B_TUNNEL_UPPER', holdNodeId: 56, routeZones: ['T_SPAWN', 'OUTSIDE_B', 'B_TUNNEL_UPPER'] },
      { role: 'ENTRY', targetZone: 'MID', holdNodeId: 9, routeZones: ['T_SPAWN', 'MID_ARCH', 'MID'] },
      { role: 'SUPPORT', targetZone: 'MID_CRATE', holdNodeId: 19, routeZones: ['T_SPAWN', 'MID_ARCH', 'MID', 'MID_CRATE'] },
      { role: 'ENTRY', targetZone: 'LONG_A', holdNodeId: 45, routeZones: ['T_SPAWN', 'OUTSIDE_LONG', 'LONG_DOORS', 'LONG_A'] },
      { role: 'CARRIER', targetZone: 'ABOVE_PIT', holdNodeId: 38, routeZones: ['T_SPAWN', 'OUTSIDE_LONG', 'LONG_DOORS', 'ABOVE_PIT'], delaySec: 1.5 },
    ],
  },
  {
    id: 'T_DEFAULT_212_SLOW', team: 'T', name: 'Default 2-1-2 Slow Pinch',
    callout: 'Default 2-1-2 Slow Pinch', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 3, weight: 1.1,
    slots: [
      { role: 'ENTRY', targetZone: 'B_TUNNEL_UPPER', holdNodeId: 56, routeZones: ['T_SPAWN', 'OUTSIDE_B', 'B_TUNNEL_UPPER'], silentWalk: true },
      { role: 'SUPPORT', targetZone: 'B_TUNNEL_LOWER', holdNodeId: 60, routeZones: R_T_LOWER_B, silentWalk: true },
      { role: 'CARRIER', targetZone: 'MID_ARCH', holdNodeId: 5, routeZones: ['T_SPAWN', 'MID_ARCH'], delaySec: 2.0 },
      { role: 'ENTRY', targetZone: 'LONG_DOORS', holdNodeId: 37, routeZones: ['T_SPAWN', 'OUTSIDE_LONG', 'LONG_DOORS'], silentWalk: true },
      { role: 'LURK', targetZone: 'PIT', holdNodeId: 40, routeZones: R_T_LONG_PIT, delaySec: 2.5 },
    ],
  },
  {
    id: 'T_FAKE_B_EXEC_LONG_A', team: 'T', name: 'Fake B -> Execute Long A',
    callout: 'Fake B Tunnels -> Execute Long A!', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 3, weight: 1.0,
    slots: [
      { role: 'LURK', targetZone: 'B_TUNNEL_UPPER', holdNodeId: 56, routeZones: ['T_SPAWN', 'OUTSIDE_B', 'B_TUNNEL_UPPER'], noiseBaitSec: 5.5 },
      { role: 'SUPPORT', targetZone: 'B_TUNNEL_UPPER', holdNodeId: 54, routeZones: ['T_SPAWN', 'OUTSIDE_B', 'B_TUNNEL_UPPER'], noiseBaitSec: 5.0 },
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_T_LONG_A, delaySec: 4.5 },
      { role: 'CARRIER', targetZone: 'SITE_A', holdNodeId: 29, routeZones: R_T_LONG_A, delaySec: 5.5 },
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 33, routeZones: R_T_LONG_A, delaySec: 4.8 },
    ],
  },
  {
    id: 'T_FAKE_LONG_A_RUSH_B', team: 'T', name: 'Fake Long A -> Rush B',
    callout: 'Fake Long A -> Hit B Tunnels!', targetSite: 'B', buyContext: 'ANY', minAlive: 3, weight: 1.0,
    slots: [
      { role: 'LURK', targetZone: 'LONG_DOORS', holdNodeId: 37, routeZones: ['T_SPAWN', 'OUTSIDE_LONG', 'LONG_DOORS'], noiseBaitSec: 5.0 },
      { role: 'SUPPORT', targetZone: 'OUTSIDE_LONG', holdNodeId: 35, routeZones: ['T_SPAWN', 'OUTSIDE_LONG'], noiseBaitSec: 4.5 },
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 65, routeZones: R_T_B_UPPER, delaySec: 3.5 },
      { role: 'CARRIER', targetZone: 'SITE_B', holdNodeId: 62, routeZones: R_T_B_UPPER, delaySec: 4.2 },
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 63, routeZones: R_T_B_UPPER, delaySec: 3.8 },
    ],
  },
  {
    id: 'T_MID_DOORS_CT_RUSH', team: 'T', name: 'Mid Doors Rush to CT Spawn',
    callout: 'Mid Doors Rush -> CT Spawn!', targetSite: 'B', buyContext: 'PISTOL_ECO', minAlive: 2, weight: 1.05,
    slots: [
      { role: 'ENTRY', targetZone: 'CT_SPAWN', holdNodeId: 16, routeZones: R_T_MID_DOORS, routeNodeIds: [71, 4, 7, 9, 11, 13, 14, 16] },
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 63, routeZones: R_T_MID_TO_B },
      { role: 'CARRIER', targetZone: 'SITE_B', holdNodeId: 61, routeZones: R_T_MID_TO_B, delaySec: 0.8 },
      { role: 'SUPPORT', targetZone: 'ROCKS', holdNodeId: 69, routeZones: R_T_MID_TO_B },
      { role: 'LURK', targetZone: 'A_RAMP', holdNodeId: 49, routeZones: R_T_MID_TO_A, delaySec: 1.5 },
    ],
  },
  {
    id: 'T_LOWER_B_WRAP', team: 'T', name: 'Lower B Tunnels Wrap',
    callout: 'Lower B Tunnels -> Mid-to-B Wrap!', targetSite: 'B', buyContext: 'ANY', minAlive: 2, weight: 0.95,
    slots: [
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 63, routeZones: R_T_LOWER_B_WRAP },
      { role: 'ENTRY', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_T_LOWER_B_WRAP },
      { role: 'CARRIER', targetZone: 'SITE_B', holdNodeId: 62, routeZones: R_T_B_UPPER, delaySec: 4.0 },
      { role: 'SUPPORT', targetZone: 'B_TUNNEL_LOWER', holdNodeId: 60, routeZones: R_T_LOWER_B },
      { role: 'LURK', targetZone: 'CATWALK', holdNodeId: 21, routeZones: ['T_SPAWN', 'MID_ARCH', 'MID', 'MID_CRATE', 'CATWALK'], delaySec: 2.0 },
    ],
  },
  {
    id: 'T_MID_TO_A_WRAP', team: 'T', name: 'Mid-to-A Wrap (CT Spawn)',
    callout: 'Mid-to-A Wrap via CT Spawn!', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 2, weight: 1.0,
    slots: [
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 33, routeZones: R_T_MID_TO_A },
      { role: 'SUPPORT', targetZone: 'A_RAMP', holdNodeId: 49, routeZones: R_T_MID_TO_A },
      { role: 'CARRIER', targetZone: 'SITE_A', holdNodeId: 29, routeZones: R_T_CATWALK, delaySec: 2.5 },
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 28, routeZones: R_T_CATWALK, delaySec: 2.0 },
      { role: 'LURK', targetZone: 'ROCKS', holdNodeId: 69, routeZones: ['T_SPAWN', 'MID_ARCH', 'MID', 'MID_DOORS', 'CT_SPAWN', 'ROCKS'], delaySec: 1.5 },
    ],
  },
  {
    id: 'T_CONTACT_B', team: 'T', name: 'Contact B (Silent Walk)',
    callout: 'Contact B — Silent Walk Tunnels!', targetSite: 'B', buyContext: 'ANY', minAlive: 1, weight: 1.05,
    slots: [
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 61, routeZones: R_T_B_UPPER, silentWalk: true },
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 62, routeZones: R_T_B_UPPER, silentWalk: true },
      { role: 'CARRIER', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_T_B_UPPER, silentWalk: true, delaySec: 1.0 },
      { role: 'SUPPORT', targetZone: 'SITE_B', holdNodeId: 63, routeZones: R_T_B_UPPER, silentWalk: true },
      { role: 'LURK', targetZone: 'B_TUNNEL_LOWER', holdNodeId: 60, routeZones: R_T_LOWER_B, silentWalk: true },
    ],
  },
  {
    id: 'T_CONTACT_LONG_A', team: 'T', name: 'Contact Long A',
    callout: 'Contact Long A — Silent Walk!', targetSite: 'A', buyContext: 'ANY', minAlive: 1, weight: 1.0,
    slots: [
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_T_LONG_A, silentWalk: true },
      { role: 'SUPPORT', targetZone: 'PIT', holdNodeId: 41, routeZones: R_T_LONG_PIT, silentWalk: true },
      { role: 'CARRIER', targetZone: 'SITE_A', holdNodeId: 29, routeZones: R_T_LONG_A, silentWalk: true, delaySec: 1.2 },
      { role: 'ENTRY', targetZone: 'LONG_A', holdNodeId: 47, routeZones: R_T_LONG_A, silentWalk: true },
      { role: 'LURK', targetZone: 'MID', holdNodeId: 9, routeZones: ['T_SPAWN', 'MID_ARCH', 'MID'], silentWalk: true },
    ],
  },
  {
    id: 'T_DOUBLE_FAKE_MID_TO_B', team: 'T', name: 'Double Fake (A+B) -> Mid-to-B',
    callout: 'Double Fake (Long + Upper) -> Mid-to-B!', targetSite: 'B', buyContext: 'FULL_BUY', minAlive: 3, weight: 0.9,
    slots: [
      { role: 'LURK', targetZone: 'LONG_DOORS', holdNodeId: 37, routeZones: ['T_SPAWN', 'OUTSIDE_LONG', 'LONG_DOORS'], noiseBaitSec: 5.0 },
      { role: 'LURK', targetZone: 'B_TUNNEL_UPPER', holdNodeId: 56, routeZones: ['T_SPAWN', 'OUTSIDE_B', 'B_TUNNEL_UPPER'], noiseBaitSec: 5.0 },
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 63, routeZones: R_T_MID_TO_B, delaySec: 4.0 },
      { role: 'CARRIER', targetZone: 'SITE_B', holdNodeId: 62, routeZones: R_T_MID_TO_B, delaySec: 4.8 },
      { role: 'SUPPORT', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_T_MID_TO_B, delaySec: 4.2 },
    ],
  },
  {
    id: 'T_A_SITE_DELAYED_WRAP', team: 'T', name: 'A-Site Delayed Wrap',
    callout: 'Delayed A-Site Wrap (Long + Short)!', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 2, weight: 1.0,
    slots: [
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_T_LONG_A, delaySec: 5.0 },
      { role: 'SUPPORT', targetZone: 'LONG_A', holdNodeId: 47, routeZones: R_T_LONG_A, delaySec: 4.5 },
      { role: 'CARRIER', targetZone: 'SITE_A', holdNodeId: 29, routeZones: R_T_CATWALK, delaySec: 6.0 },
      { role: 'ENTRY', targetZone: 'SHORT_A', holdNodeId: 25, routeZones: R_T_CATWALK, delaySec: 5.0 },
      { role: 'LURK', targetZone: 'MID_DOORS', holdNodeId: 12, routeZones: R_T_MID_DOORS, noiseBaitSec: 3.0 },
    ],
  },
  {
    id: 'T_ANTI_ECO_MID_CONTROL', team: 'T', name: 'Anti-Eco Mid Control',
    callout: 'Anti-Eco Mid Control -> Safe Split!', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 2, weight: 1.05,
    slots: [
      { role: 'SUPPORT', targetZone: 'MID', holdNodeId: 9, routeZones: ['T_SPAWN', 'MID_ARCH', 'MID'] },
      { role: 'ENTRY', targetZone: 'CATWALK', holdNodeId: 23, routeZones: R_T_CATWALK },
      { role: 'CARRIER', targetZone: 'SITE_A', holdNodeId: 28, routeZones: R_T_CATWALK, delaySec: 2.0 },
      { role: 'ENTRY', targetZone: 'LONG_A', holdNodeId: 45, routeZones: R_T_LONG_A },
      { role: 'LURK', targetZone: 'B_TUNNEL_LOWER', holdNodeId: 59, routeZones: R_T_LOWER_B },
    ],
  },
  {
    id: 'T_SUICIDE_BAIT_LURK', team: 'T', name: 'Suicide Bait & Lurk Execute',
    callout: 'Mid Bait + Late Lurk Execute!', targetSite: 'B', buyContext: 'FORCE', minAlive: 2, weight: 0.95,
    slots: [
      { role: 'SUPPORT', targetZone: 'MID_ARCH', holdNodeId: 5, routeZones: ['T_SPAWN', 'MID_ARCH'], noiseBaitSec: 6.0 },
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 61, routeZones: R_T_B_UPPER, delaySec: 3.0 },
      { role: 'CARRIER', targetZone: 'SITE_B', holdNodeId: 62, routeZones: R_T_B_UPPER, delaySec: 3.8 },
      { role: 'ENTRY', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_T_B_UPPER, delaySec: 3.2 },
      { role: 'LURK', targetZone: 'CATWALK', holdNodeId: 22, routeZones: R_T_CATWALK, delaySec: 5.0 },
    ],
  },
  {
    id: 'T_B_TUNNELS_REHIT', team: 'T', name: 'B-Tunnels Re-Hit (Bait Rotate)',
    callout: 'B-Tunnels Re-Hit — Bait CT Rotate!', targetSite: 'B', buyContext: 'ANY', minAlive: 2, weight: 0.95,
    slots: [
      { role: 'ENTRY', targetZone: 'B_TUNNEL_UPPER', holdNodeId: 56, routeZones: ['T_SPAWN', 'OUTSIDE_B', 'B_TUNNEL_UPPER'], noiseBaitSec: 4.0 },
      { role: 'LURK', targetZone: 'LONG_DOORS', holdNodeId: 37, routeZones: ['T_SPAWN', 'OUTSIDE_LONG', 'LONG_DOORS'], noiseBaitSec: 4.0, delaySec: 2.5 },
      { role: 'ENTRY', targetZone: 'SITE_B', holdNodeId: 62, routeZones: R_T_B_UPPER, delaySec: 6.0 },
      { role: 'CARRIER', targetZone: 'SITE_B', holdNodeId: 61, routeZones: R_T_B_UPPER, delaySec: 6.5 },
      { role: 'SUPPORT', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_T_B_DOORS, delaySec: 6.2 },
    ],
  },
  {
    id: 'T_CATWALK_TRAIN', team: 'T', name: 'Full 5-Man Catwalk Train',
    callout: '5-Man Catwalk Train to A!', targetSite: 'A', buyContext: 'PISTOL_ECO', minAlive: 1, weight: 1.15,
    slots: [
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_T_CATWALK, routeNodeIds: [71, 4, 7, 9, 19, 21, 23, 25, 27, 29, 30] },
      { role: 'ENTRY', targetZone: 'SITE_A', holdNodeId: 29, routeZones: R_T_CATWALK },
      { role: 'CARRIER', targetZone: 'SITE_A', holdNodeId: 28, routeZones: R_T_CATWALK, delaySec: 0.5 },
      { role: 'SUPPORT', targetZone: 'SITE_A', holdNodeId: 31, routeZones: R_T_CATWALK },
      { role: 'ROTATOR', targetZone: 'SHORT_A', holdNodeId: 25, routeZones: R_T_CATWALK },
    ],
  },
];

const CT_PLAYBOOK: readonly PlaybookEntry[] = [
  {
    id: 'CT_DEFAULT_212', team: 'CT', name: '2-1-2 Standard Default',
    callout: '2-1-2 Standard Default', targetSite: 'MID', buyContext: 'ANY', minAlive: 1, weight: 1.4,
    slots: [
      { role: 'ANCHOR', targetZone: 'LONG_A', holdNodeId: 47, routeZones: R_CT_A_LONG },
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_CT_A_SITE },
      { role: 'ROTATOR', targetZone: 'MID_DOORS', holdNodeId: 11, routeZones: R_CT_MID_DOORS },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
      { role: 'ANCHOR', targetZone: 'SITE_B', holdNodeId: 63, routeZones: R_CT_B_SITE },
    ],
  },
  {
    id: 'CT_HEAVY_A_311', team: 'CT', name: '3-1-1 Heavy A',
    callout: '3-1-1 Heavy A Defense', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 2, weight: 1.2,
    slots: [
      { role: 'ANCHOR', targetZone: 'LONG_A', holdNodeId: 47, routeZones: R_CT_A_LONG },
      { role: 'SUPPORT', targetZone: 'SHORT_A', holdNodeId: 24, routeZones: R_CT_A_SHORT },
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 31, routeZones: R_CT_A_SITE },
      { role: 'ROTATOR', targetZone: 'MID_DOORS', holdNodeId: 12, routeZones: R_CT_MID_DOORS },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
    ],
  },
  {
    id: 'CT_HEAVY_B_113', team: 'CT', name: '1-1-3 Heavy B',
    callout: '1-1-3 Heavy B Defense', targetSite: 'B', buyContext: 'ANY', minAlive: 2, weight: 1.1,
    slots: [
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_CT_A_SITE },
      { role: 'ROTATOR', targetZone: 'CT_SPAWN', holdNodeId: 15, routeZones: ['CT_SPAWN'] },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
      { role: 'ANCHOR', targetZone: 'SITE_B', holdNodeId: 62, routeZones: R_CT_B_SITE },
      { role: 'SUPPORT', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_CT_B_DOORS },
    ],
  },
  {
    id: 'CT_MID_LOCK_221', team: 'CT', name: '2-2-1 Mid Lock',
    callout: '2-2-1 Mid & Short Lock', targetSite: 'MID', buyContext: 'FULL_BUY', minAlive: 2, weight: 1.15,
    slots: [
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_CT_A_SITE },
      { role: 'ROTATOR', targetZone: 'SHORT_A', holdNodeId: 24, routeZones: R_CT_A_SHORT },
      { role: 'SUPPORT', targetZone: 'MID_DOORS', holdNodeId: 11, routeZones: R_CT_MID_DOORS },
      { role: 'ROTATOR', targetZone: 'ROCKS', holdNodeId: 69, routeZones: ['CT_SPAWN', 'ROCKS'] },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
    ],
  },
  {
    id: 'CT_AGGRO_LONG_A', team: 'CT', name: 'Aggro Long A Push',
    callout: 'Aggressive Long A Push!', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 2, weight: 1.0,
    slots: [
      { role: 'ENTRY', targetZone: 'LONG_DOORS', holdNodeId: 37, routeZones: ['CT_SPAWN', 'A_RAMP', 'LONG_A', 'ABOVE_PIT', 'LONG_DOORS'] },
      { role: 'SUPPORT', targetZone: 'PIT', holdNodeId: 41, routeZones: R_CT_A_PIT },
      { role: 'ROTATOR', targetZone: 'SHORT_A', holdNodeId: 24, routeZones: R_CT_A_SHORT },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
      { role: 'ANCHOR', targetZone: 'SITE_B', holdNodeId: 63, routeZones: R_CT_B_SITE },
    ],
  },
  {
    id: 'CT_AGGRO_UPPER_B', team: 'CT', name: 'Aggro Upper B Tunnels Push',
    callout: 'Aggressive Upper B Tunnels Push!', targetSite: 'B', buyContext: 'FORCE', minAlive: 2, weight: 0.95,
    slots: [
      { role: 'ENTRY', targetZone: 'B_TUNNEL_UPPER', holdNodeId: 54, routeZones: R_CT_B_UPPER },
      { role: 'SUPPORT', targetZone: 'B_TUNNEL_UPPER', holdNodeId: 56, routeZones: R_CT_B_UPPER },
      { role: 'ROTATOR', targetZone: 'MID_DOORS', holdNodeId: 12, routeZones: R_CT_MID_DOORS },
      { role: 'ANCHOR', targetZone: 'A_RAMP', holdNodeId: 48, routeZones: ['CT_SPAWN', 'A_RAMP'] },
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_CT_A_SITE },
    ],
  },
  {
    id: 'CT_AGGRO_LOWER_B', team: 'CT', name: 'Aggro Lower B Crunch',
    callout: 'Aggressive Lower B Crunch!', targetSite: 'B', buyContext: 'FORCE', minAlive: 2, weight: 0.95,
    slots: [
      { role: 'ENTRY', targetZone: 'B_TUNNEL_LOWER', holdNodeId: 60, routeZones: R_CT_MID_LOWER },
      { role: 'SUPPORT', targetZone: 'B_TUNNEL_UPPER', holdNodeId: 56, routeZones: R_CT_B_UPPER },
      { role: 'ANCHOR', targetZone: 'SITE_B', holdNodeId: 63, routeZones: R_CT_B_SITE },
      { role: 'ANCHOR', targetZone: 'LONG_A', holdNodeId: 47, routeZones: R_CT_A_LONG },
      { role: 'ROTATOR', targetZone: 'SHORT_A', holdNodeId: 24, routeZones: R_CT_A_SHORT },
    ],
  },
  {
    id: 'CT_AGGRO_CATWALK', team: 'CT', name: 'Aggro Catwalk Control',
    callout: 'Aggressive Catwalk Control!', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 2, weight: 1.15,
    slots: [
      { role: 'ENTRY', targetZone: 'CATWALK', holdNodeId: 22, routeZones: R_CT_A_CAT },
      { role: 'SUPPORT', targetZone: 'SHORT_A', holdNodeId: 24, routeZones: R_CT_A_SHORT },
      { role: 'ANCHOR', targetZone: 'LONG_A', holdNodeId: 47, routeZones: R_CT_A_LONG },
      { role: 'ROTATOR', targetZone: 'MID_DOORS', holdNodeId: 11, routeZones: R_CT_MID_DOORS },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
    ],
  },
  {
    id: 'CT_MID_DOORS_COUNTER_PEEK', team: 'CT', name: 'Mid Double-Door Counter-Peek',
    callout: 'Mid Double-Door Counter-Peek!', targetSite: 'MID', buyContext: 'FULL_BUY', minAlive: 1, weight: 1.05,
    slots: [
      { role: 'SUPPORT', targetZone: 'MID_DOORS', holdNodeId: 11, routeZones: R_CT_MID_DOORS },
      { role: 'ANCHOR', targetZone: 'LONG_A', holdNodeId: 47, routeZones: R_CT_A_LONG },
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_CT_A_SITE },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
      { role: 'ROTATOR', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_CT_B_DOORS },
    ],
  },
  {
    id: 'CT_PASSIVE_SITE_CROSSFIRE', team: 'CT', name: 'Passive Site-Only Crossfire',
    callout: 'Passive Site Crossfires — Hold Angles!', targetSite: 'MID', buyContext: 'ANY', minAlive: 2, weight: 1.15,
    slots: [
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 31, routeZones: R_CT_A_SITE },
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 28, routeZones: R_CT_A_SITE },
      { role: 'ROTATOR', targetZone: 'CT_SPAWN', holdNodeId: 16, routeZones: ['CT_SPAWN'] },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
      { role: 'ANCHOR', targetZone: 'SITE_B', holdNodeId: 62, routeZones: R_CT_B_SITE },
    ],
  },
  {
    id: 'CT_GAMBLE_STACK_A', team: 'CT', name: '4-1 Gamble Stack A',
    callout: '4-1 Gamble Stack A!', targetSite: 'A', buyContext: 'PISTOL_ECO', minAlive: 3, weight: 0.9,
    slots: [
      { role: 'ANCHOR', targetZone: 'LONG_A', holdNodeId: 47, routeZones: R_CT_A_LONG },
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_CT_A_SITE },
      { role: 'SUPPORT', targetZone: 'SHORT_A', holdNodeId: 24, routeZones: R_CT_A_SHORT },
      { role: 'ROTATOR', targetZone: 'A_RAMP', holdNodeId: 48, routeZones: ['CT_SPAWN', 'A_RAMP'] },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
    ],
  },
  {
    id: 'CT_GAMBLE_STACK_B', team: 'CT', name: '4-1 Gamble Stack B',
    callout: '4-1 Gamble Stack B!', targetSite: 'B', buyContext: 'PISTOL_ECO', minAlive: 3, weight: 0.9,
    slots: [
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_CT_A_SITE },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
      { role: 'ANCHOR', targetZone: 'SITE_B', holdNodeId: 62, routeZones: R_CT_B_SITE },
      { role: 'SUPPORT', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_CT_B_DOORS },
      { role: 'ROTATOR', targetZone: 'ROCKS', holdNodeId: 69, routeZones: ['CT_SPAWN', 'ROCKS'] },
    ],
  },
  {
    id: 'CT_RETAKE_A_YIELD_LONG', team: 'CT', name: 'Retake A Setup (Yield Long)',
    callout: 'Yield Long — Play A Retake Crossfire!', targetSite: 'A', buyContext: 'ANY', minAlive: 2, weight: 1.0,
    slots: [
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 31, routeZones: R_CT_A_SITE },
      { role: 'ROTATOR', targetZone: 'CT_SPAWN', holdNodeId: 17, routeZones: ['CT_SPAWN'] },
      { role: 'ROTATOR', targetZone: 'SHORT_STAIRS', holdNodeId: 26, routeZones: ['CT_SPAWN', 'SITE_A', 'SHORT_STAIRS'] },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
      { role: 'ANCHOR', targetZone: 'SITE_B', holdNodeId: 63, routeZones: R_CT_B_SITE },
    ],
  },
  {
    id: 'CT_RETAKE_B_ANCHOR_MID', team: 'CT', name: 'Retake B Setup (Anchor + CT Mid)',
    callout: 'B Retake Setup — Anchor + CT Mid!', targetSite: 'B', buyContext: 'ANY', minAlive: 2, weight: 1.0,
    slots: [
      { role: 'ANCHOR', targetZone: 'LONG_A', holdNodeId: 47, routeZones: R_CT_A_LONG },
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_CT_A_SITE },
      { role: 'ROTATOR', targetZone: 'CT_SPAWN', holdNodeId: 14, routeZones: ['CT_SPAWN'] },
      { role: 'ROTATOR', targetZone: 'ROCKS', holdNodeId: 69, routeZones: ['CT_SPAWN', 'ROCKS'] },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
    ],
  },
  {
    id: 'CT_DOUBLE_PIT_LONG_TRAP', team: 'CT', name: 'Double Pit Long Trap',
    callout: 'Double Pit / Long A Trap!', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 2, weight: 0.95,
    slots: [
      { role: 'ANCHOR', targetZone: 'PIT', holdNodeId: 40, routeZones: R_CT_A_PIT },
      { role: 'SUPPORT', targetZone: 'LONG_PLATFORM', holdNodeId: 42, routeZones: ['CT_SPAWN', 'A_RAMP', 'LONG_A', 'LONG_PLATFORM'] },
      { role: 'ROTATOR', targetZone: 'SHORT_A', holdNodeId: 24, routeZones: R_CT_A_SHORT },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
      { role: 'ANCHOR', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_CT_B_DOORS },
    ],
  },
  {
    id: 'CT_SPAWN_CROSSFIRE_TRAP', team: 'CT', name: 'CT Spawn Crossfire Trap',
    callout: 'CT Spawn Crossfire Trap!', targetSite: 'MID', buyContext: 'FORCE', minAlive: 2, weight: 0.95,
    slots: [
      { role: 'ANCHOR', targetZone: 'A_RAMP', holdNodeId: 50, routeZones: ['CT_SPAWN', 'A_RAMP'] },
      { role: 'ROTATOR', targetZone: 'CT_SPAWN', holdNodeId: 15, routeZones: ['CT_SPAWN'] },
      { role: 'SUPPORT', targetZone: 'MID_DOORS', holdNodeId: 12, routeZones: R_CT_MID_DOORS },
      { role: 'ROTATOR', targetZone: 'ROCKS', holdNodeId: 70, routeZones: ['CT_SPAWN', 'ROCKS'] },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
    ],
  },
  {
    id: 'CT_ANTI_SPLIT_SHORT_MID', team: 'CT', name: 'Anti-Split Short + Mid',
    callout: 'Anti-Split Short A + Mid Control!', targetSite: 'A', buyContext: 'FULL_BUY', minAlive: 2, weight: 1.1,
    slots: [
      { role: 'ANCHOR', targetZone: 'SHORT_A', holdNodeId: 24, routeZones: R_CT_A_SHORT },
      { role: 'SUPPORT', targetZone: 'CATWALK', holdNodeId: 23, routeZones: R_CT_A_CAT },
      { role: 'ANCHOR', targetZone: 'LONG_A', holdNodeId: 47, routeZones: R_CT_A_LONG },
      { role: 'ROTATOR', targetZone: 'MID_DOORS', holdNodeId: 11, routeZones: R_CT_MID_DOORS },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
    ],
  },
  {
    id: 'CT_B_DOORS_WINDOW_BAIT', team: 'CT', name: 'B-Doors & Window Bait',
    callout: 'B-Doors & Platform Bait Crossfire!', targetSite: 'B', buyContext: 'ANY', minAlive: 2, weight: 1.0,
    slots: [
      { role: 'ANCHOR', targetZone: 'LONG_A', holdNodeId: 47, routeZones: R_CT_A_LONG },
      { role: 'ANCHOR', targetZone: 'SITE_A', holdNodeId: 30, routeZones: R_CT_A_SITE },
      { role: 'ROTATOR', targetZone: 'ROCKS', holdNodeId: 69, routeZones: ['CT_SPAWN', 'ROCKS'] },
      { role: 'SUPPORT', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_CT_B_DOORS },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
    ],
  },
  {
    id: 'CT_DYNAMIC_SOUND_HUNT', team: 'CT', name: 'Dynamic Sound-Hunt Defense',
    callout: 'Dynamic Sound-Hunt & Trade!', targetSite: 'MID', buyContext: 'ANY', minAlive: 2, weight: 1.05,
    slots: [
      { role: 'ROTATOR', targetZone: 'A_RAMP', holdNodeId: 48, routeZones: ['CT_SPAWN', 'A_RAMP'] },
      { role: 'ROTATOR', targetZone: 'SHORT_A', holdNodeId: 24, routeZones: R_CT_A_SHORT },
      { role: 'ROTATOR', targetZone: 'MID_DOORS', holdNodeId: 11, routeZones: R_CT_MID_DOORS },
      { role: 'ROTATOR', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_CT_B_DOORS },
      { role: 'ANCHOR', targetZone: 'B_PLATFORM', holdNodeId: 65, routeZones: R_CT_B_PLAT },
    ],
  },
  {
    id: 'CT_ECO_CLOSE_AMBUSH', team: 'CT', name: 'Eco/Force Close-Range Ambush',
    callout: 'Eco Close-Range Ambush — Hold Tight!', targetSite: 'MID', buyContext: 'PISTOL_ECO', minAlive: 1, weight: 1.15,
    slots: [
      { role: 'ANCHOR', targetZone: 'SHORT_STAIRS', holdNodeId: 26, routeZones: ['CT_SPAWN', 'SITE_A', 'SHORT_STAIRS'], silentWalk: true },
      { role: 'ANCHOR', targetZone: 'A_RAMP', holdNodeId: 48, routeZones: ['CT_SPAWN', 'A_RAMP'], silentWalk: true },
      { role: 'ROTATOR', targetZone: 'MID_DOORS', holdNodeId: 12, routeZones: R_CT_MID_DOORS, silentWalk: true },
      { role: 'ANCHOR', targetZone: 'B_DOORS', holdNodeId: 67, routeZones: R_CT_B_DOORS, silentWalk: true },
      { role: 'ANCHOR', targetZone: 'SITE_B', holdNodeId: 61, routeZones: R_CT_B_SITE, silentWalk: true },
    ],
  },
];

const ALL_STRAT_METADATA: readonly StratMetadata[] = [...T_PLAYBOOK, ...CT_PLAYBOOK].map((s) => ({
  id: s.id,
  team: s.team,
  name: s.name,
  callout: s.callout,
  targetSite: s.targetSite,
  buyContext: s.buyContext,
  minAlive: s.minAlive,
  weight: s.weight,
}));

const SITE_A_HOLD_ZONES: readonly ZoneId[] = ['SITE_A', 'A_RAMP', 'LONG_A', 'SHORT_A'];
const SITE_B_HOLD_ZONES: readonly ZoneId[] = ['SITE_B', 'B_PLATFORM', 'B_DOORS', 'B_TUNNEL_UPPER'];

function classifyZoneSite(zone: ZoneId): 'A' | 'B' | 'MID' {
  switch (zone) {
    case 'OUTSIDE_LONG':
    case 'LONG_DOORS':
    case 'PIT':
    case 'ABOVE_PIT':
    case 'LONG_PLATFORM':
    case 'LONG_A':
    case 'A_RAMP':
    case 'SITE_A':
    case 'SHORT_STAIRS':
    case 'SHORT_A':
    case 'CATWALK':
      return 'A';
    case 'OUTSIDE_B':
    case 'B_TUNNEL_UPPER':
    case 'B_TUNNEL_LOWER':
    case 'B_DOORS':
    case 'SITE_B':
    case 'B_PLATFORM':
    case 'ROCKS':
      return 'B';
    default:
      return 'MID';
  }
}

/**
 * Coordinates 5v5 Sandline Tactical round strategies (40-strat playbook)
 * and graduated no-wallhack site rotations.
 */
export class TacticalDirector {
  private readonly navGraph: NavGraph;
  private readonly assignments = new Map<string, BotTacticalAssignment>();
  private readonly tBotOrder: string[] = [];
  private readonly ctBotOrder: string[] = [];

  private tStrategy: TacticStrategy = 'T_A_SPLIT';
  private ctStrategy: TacticStrategy = 'CT_DEFAULT_212';
  private lastTStrategy: TacticStrategy | null = null;
  private lastCTStrategy: TacticStrategy | null = null;
  private tCallout = 'A Split — 3 Long A, 2 Catwalk!';
  private ctCallout = '2-1-2 Standard Default';

  private threatA = 0;
  private threatB = 0;
  private contactsA = 0;
  private contactsB = 0;
  private roundStartSec = 0;
  private lastUpdateSec = 0;
  private defaultCommitted = false;

  private readonly ctRotation: RotationRecommendation = {
    team: 'CT',
    targetSite: 'A',
    targetZone: 'SITE_A',
    urgency: 0,
    reason: 'NONE',
    timestamp: 0,
  };

  private readonly tRotation: RotationRecommendation = {
    team: 'T',
    targetSite: 'A',
    targetZone: 'SITE_A',
    urgency: 0,
    reason: 'NONE',
    timestamp: 0,
  };

  constructor(navGraph: NavGraph) {
    this.navGraph = navGraph;
  }

  public getStratMetadata(): readonly StratMetadata[] {
    return ALL_STRAT_METADATA;
  }

  public getRoundCallout(team: Team): string {
    return team === 'T' ? this.tCallout : this.ctCallout;
  }

  public startRound(
    roundNumber: number,
    tBotIds: readonly string[],
    ctBotIds: readonly string[],
    nowSec = 0,
    context?: RoundStartContext
  ): void {
    this.assignments.clear();
    this.tBotOrder.length = 0;
    this.ctBotOrder.length = 0;

    for (let i = 0; i < tBotIds.length; i++) {
      this.tBotOrder.push(tBotIds[i]);
    }
    for (let i = 0; i < ctBotIds.length; i++) {
      this.ctBotOrder.push(ctBotIds[i]);
    }

    this.threatA = 0;
    this.threatB = 0;
    this.contactsA = 0;
    this.contactsB = 0;
    this.roundStartSec = nowSec;
    this.lastUpdateSec = nowSec;
    this.defaultCommitted = false;

    this.ctRotation.urgency = 0;
    this.ctRotation.reason = 'NONE';
    this.ctRotation.timestamp = nowSec;

    this.tRotation.urgency = 0;
    this.tRotation.reason = 'NONE';
    this.tRotation.timestamp = nowSec;

    const defaultBuy: RoundBuyContext = roundNumber <= 1 ? 'PISTOL_ECO' : 'FULL_BUY';
    const tBuy = context?.tBuyContext ?? defaultBuy;
    const ctBuy = context?.ctBuyContext ?? defaultBuy;
    const tAlive = context?.tAlive ?? Math.max(1, tBotIds.length);
    const ctAlive = context?.ctAlive ?? Math.max(1, ctBotIds.length);

    const tEntry = this.pickPlaybookEntry(T_PLAYBOOK, this.lastTStrategy, tBuy, tAlive);
    const ctEntry = this.pickPlaybookEntry(CT_PLAYBOOK, this.lastCTStrategy, ctBuy, ctAlive);

    this.tStrategy = tEntry.id;
    this.lastTStrategy = tEntry.id;
    this.tCallout = tEntry.callout;

    this.ctStrategy = ctEntry.id;
    this.lastCTStrategy = ctEntry.id;
    this.ctCallout = ctEntry.callout;

    this.assignPlaybookStrategy(tEntry, this.tBotOrder);
    this.assignPlaybookStrategy(ctEntry, this.ctBotOrder);
  }

  public getStrategy(team: Team): TacticStrategy {
    return team === 'T' ? this.tStrategy : this.ctStrategy;
  }

  public getAssignment(botId: string): BotTacticalAssignment | undefined {
    return this.assignments.get(botId);
  }

  public getRotationRecommendation(team: Team): RotationRecommendation {
    return team === 'T' ? this.tRotation : this.ctRotation;
  }

  public getThreatSite(): 'A' | 'B' | null {
    if (this.ctRotation.urgency <= 0.15) return null;
    return this.ctRotation.targetSite;
  }

  public applyPlayerRadioOrder(
    team: Team,
    order: PlayerRadioOrder,
    playerZone: ZoneId,
    playerX: number,
    playerZ: number
  ): void {
    const botOrder = team === 'T' ? this.tBotOrder : this.ctBotOrder;
    if (botOrder.length === 0) return;

    if (order === 'GO_A' || order === 'GO_B') {
      const targetZone: ZoneId = order === 'GO_A' ? 'SITE_A' : 'SITE_B';
      const holdZones = order === 'GO_A' ? SITE_A_HOLD_ZONES : SITE_B_HOLD_ZONES;
      for (let i = 0; i < botOrder.length; i++) {
        const assignment = this.assignments.get(botOrder[i]);
        if (!assignment) continue;
        assignment.delaySec = 0;
        this.redirectBotAssignment(assignment, targetZone, holdZones, i);
      }
      return;
    }

    if (order === 'STORM_FRONT') {
      for (let i = 0; i < botOrder.length; i++) {
        const assignment = this.assignments.get(botOrder[i]);
        if (!assignment) continue;
        assignment.delaySec = 0;
        assignment.silentWalk = false;
      }
      return;
    }

    if (order === 'FOLLOW_ME' || order === 'REGROUP') {
      const playerNodeId = this.navGraph.findNearestNode(playerX, 0, playerZ);
      let redirected = 0;
      for (let i = 0; i < botOrder.length; i++) {
        const assignment = this.assignments.get(botOrder[i]);
        if (!assignment) continue;
        if (order === 'FOLLOW_ME' && redirected >= 2) break;
        assignment.targetZone = playerZone;
        assignment.holdNodeId = playerNodeId;
        assignment.routeZones = [playerZone];
        assignment.delaySec = 0;
        redirected++;
      }
      return;
    }

    if (order === 'HOLD_POSITION') {
      for (let i = 0; i < botOrder.length; i++) {
        const assignment = this.assignments.get(botOrder[i]);
        if (!assignment) continue;
        assignment.routeZones = [assignment.targetZone];
        assignment.delaySec = 0;
      }
      return;
    }

    if (order === 'FALL_BACK') {
      const fallbackZone: ZoneId = team === 'T' ? 'T_SPAWN' : 'CT_SPAWN';
      const fallbackNode = this.pickNodeInZone(fallbackZone, 0);
      for (let i = 0; i < botOrder.length; i++) {
        const assignment = this.assignments.get(botOrder[i]);
        if (!assignment) continue;
        assignment.targetZone = fallbackZone;
        assignment.holdNodeId = fallbackNode;
        assignment.routeZones = [fallbackZone];
        assignment.delaySec = 0;
      }
    }
  }

  public reportPerception(event: BotPerceptionEvent): void {
    const nodeId = this.navGraph.findNearestNode(
      event.position.x,
      event.position.y,
      event.position.z
    );
    const node = this.navGraph.getNode(nodeId);
    if (!node) return;

    const site = classifyZoneSite(node.zone);

    if (event.type === 'BOMB_PLANTED') {
      const plantedSite: 'A' | 'B' = site === 'B' ? 'B' : 'A';
      this.lockBombPlantRotation(plantedSite, event.timestamp);
      return;
    }

    if (event.team === 'T') {
      const weight = event.type === 'ENEMY_SPOTTED' ? 1.15 : 0.65;
      const contactInc = event.type === 'ENEMY_SPOTTED' ? 1 : 0.45;
      if (site === 'A') {
        this.threatA = Math.min(8.0, this.threatA + weight);
        this.contactsA = Math.min(6.0, this.contactsA + contactInc);
      } else if (site === 'B') {
        this.threatB = Math.min(8.0, this.threatB + weight);
        this.contactsB = Math.min(6.0, this.contactsB + contactInc);
      } else {
        this.threatA = Math.min(8.0, this.threatA + weight * 0.4);
        this.threatB = Math.min(8.0, this.threatB + weight * 0.4);
      }
      this.evaluateCTRotation(event.timestamp);
    } else if (event.team === 'CT' && event.type === 'ENEMY_SPOTTED') {
      if (site === 'A') {
        this.threatA = Math.min(8.0, this.threatA + 1.1);
        this.contactsA = Math.min(6.0, this.contactsA + 1);
        this.tRotation.targetSite = 'A';
        this.tRotation.targetZone = 'SITE_A';
      } else if (site === 'B') {
        this.threatB = Math.min(8.0, this.threatB + 1.1);
        this.contactsB = Math.min(6.0, this.contactsB + 1);
        this.tRotation.targetSite = 'B';
        this.tRotation.targetZone = 'SITE_B';
      } else {
        this.threatA = Math.min(8.0, this.threatA + 0.4);
        this.threatB = Math.min(8.0, this.threatB + 0.4);
      }
      this.tRotation.timestamp = event.timestamp;
      this.evaluateCTRotation(event.timestamp);
    }
  }

  public update(
    nowSec: number,
    matchPhase: MatchPhase,
    bombSite: 'A' | 'B' | null,
    snapshots: readonly CombatantSnapshot[]
  ): void {
    const dt = Math.max(0, nowSec - this.lastUpdateSec);
    this.lastUpdateSec = nowSec;

    if (dt > 0) {
      const decay = Math.exp(-0.22 * dt);
      this.threatA *= decay;
      this.threatB *= decay;
      this.contactsA *= decay;
      this.contactsB *= decay;
    }

    if (matchPhase === 'FREEZE') {
      this.roundStartSec = nowSec;
      return;
    }

    if (matchPhase === 'ROUND_END') {
      return;
    }

    if (matchPhase === 'BOMB_PLANTED' && bombSite !== null) {
      if (this.ctRotation.reason !== 'BOMB_PLANTED' || this.ctRotation.targetSite !== bombSite) {
        this.lockBombPlantRotation(bombSite, nowSec);
      }
      return;
    }

    if (
      matchPhase === 'LIVE' &&
      (this.tStrategy === 'T_DEFAULT' || this.tStrategy === 'T_DEFAULT_212_SLOW') &&
      !this.defaultCommitted &&
      nowSec - this.roundStartSec > 26
    ) {
      this.defaultCommitted = true;
      const executeSite: 'A' | 'B' = this.threatB < this.threatA ? 'B' : 'A';
      this.commitDefaultExecute(executeSite, snapshots);
    }

    this.evaluateCTRotation(nowSec);
  }

  private pickPlaybookEntry(
    playbook: readonly PlaybookEntry[],
    lastId: TacticStrategy | null,
    buyContext: RoundBuyContext,
    aliveCount: number
  ): PlaybookEntry {
    let totalWeight = 0;
    const weights = new Float32Array(playbook.length);

    for (let i = 0; i < playbook.length; i++) {
      const entry = playbook[i];
      if (entry.id === lastId && playbook.length > 1) {
        weights[i] = 0;
        continue;
      }
      let w = entry.weight;
      if (entry.buyContext === buyContext) {
        w *= 2.2;
      } else if (entry.buyContext === 'ANY') {
        w *= 1.1;
      } else if (buyContext === 'PISTOL_ECO' && entry.buyContext === 'FULL_BUY') {
        w *= 0.35;
      } else if (buyContext === 'FULL_BUY' && entry.buyContext === 'PISTOL_ECO') {
        w *= 0.4;
      }
      if (aliveCount < entry.minAlive) {
        w *= 0.15;
      }
      weights[i] = w;
      totalWeight += w;
    }

    if (totalWeight <= 0) {
      return playbook[0];
    }

    let roll = Math.random() * totalWeight;
    for (let i = 0; i < playbook.length; i++) {
      roll -= weights[i];
      if (roll <= 0) {
        return playbook[i];
      }
    }
    return playbook[playbook.length - 1];
  }

  private assignPlaybookStrategy(entry: PlaybookEntry, botOrder: readonly string[]): void {
    for (let i = 0; i < botOrder.length; i++) {
      const botId = botOrder[i];
      const slot = entry.slots[i % entry.slots.length];
      const nodeExists = this.navGraph.getNode(slot.holdNodeId) !== undefined;
      const holdNodeId = nodeExists ? slot.holdNodeId : this.pickNodeInZone(slot.targetZone, i);

      this.assignments.set(botId, {
        strategy: entry.id,
        role: slot.role,
        targetZone: slot.targetZone,
        holdNodeId,
        routeZones: [...slot.routeZones],
        routeNodeIds: slot.routeNodeIds,
        delaySec: slot.delaySec !== undefined ? Math.min(4.5, slot.delaySec) : undefined,
        silentWalk: slot.silentWalk,
        noiseBaitSec: slot.noiseBaitSec,
        stratCallout: entry.callout,
      });
    }
  }

  private evaluateCTRotation(nowSec: number): void {
    if (this.ctRotation.reason === 'BOMB_PLANTED') return;

    const diff = Math.abs(this.threatA - this.threatB);
    const maxThreat = Math.max(this.threatA, this.threatB);
    const targetSite: 'A' | 'B' = this.threatA >= this.threatB ? 'A' : 'B';
    const targetContacts = targetSite === 'A' ? this.contactsA : this.contactsB;

    if (maxThreat < 0.7 || diff < 0.55) {
      this.ctRotation.urgency = Math.max(0, this.ctRotation.urgency - 0.05);
      if (this.ctRotation.urgency <= 0.1) {
        this.ctRotation.reason = 'NONE';
      }
      return;
    }

    const targetZone: ZoneId = targetSite === 'A' ? 'SITE_A' : 'SITE_B';
    const isHeavy = maxThreat >= 2.2 || targetContacts >= 1.8;

    if (!isHeavy) {
      // Graduated single-contact response: shift ONLY 1 nearby floater/rotator (preserving fake counterplay)
      this.ctRotation.targetSite = targetSite;
      this.ctRotation.targetZone = targetZone;
      this.ctRotation.urgency = Math.min(0.42, Math.max(0.26, maxThreat / 4.0));
      this.ctRotation.reason = 'SINGLE_CONTACT';
      this.ctRotation.timestamp = nowSec;

      const holdZones = targetSite === 'A' ? SITE_A_HOLD_ZONES : SITE_B_HOLD_ZONES;
      for (let i = 0; i < this.ctBotOrder.length; i++) {
        const assignment = this.assignments.get(this.ctBotOrder[i]);
        if (!assignment) continue;
        if (assignment.role === 'ROTATOR' || assignment.role === 'SUPPORT') {
          this.redirectBotAssignment(assignment, targetZone, holdZones, i);
          break;
        }
      }
      return;
    }

    // Heavy contact (2+ contacts or sustained gunfire): coordinated squad rotate
    const urgency = Math.min(0.95, Math.max(0.55, (diff + maxThreat * 0.35) / 5.0));
    this.ctRotation.targetSite = targetSite;
    this.ctRotation.targetZone = targetZone;
    this.ctRotation.urgency = urgency;
    this.ctRotation.reason = 'HEAVY_CONTACT';
    this.ctRotation.timestamp = nowSec;

    const holdZones = targetSite === 'A' ? SITE_A_HOLD_ZONES : SITE_B_HOLD_ZONES;
    let rotatedOppositeAnchor = false;

    for (let i = 0; i < this.ctBotOrder.length; i++) {
      const assignment = this.assignments.get(this.ctBotOrder[i]);
      if (!assignment) continue;

      if (assignment.role === 'ROTATOR' || assignment.role === 'SUPPORT') {
        this.redirectBotAssignment(assignment, targetZone, holdZones, i);
      } else if (
        urgency >= 0.72 &&
        !rotatedOppositeAnchor &&
        assignment.role === 'ANCHOR' &&
        classifyZoneSite(assignment.targetZone) !== targetSite
      ) {
        this.redirectBotAssignment(assignment, targetZone, holdZones, i);
        rotatedOppositeAnchor = true;
      }
    }
  }

  private lockBombPlantRotation(plantedSite: 'A' | 'B', nowSec: number): void {
    const targetZone: ZoneId = plantedSite === 'A' ? 'SITE_A' : 'SITE_B';
    this.ctRotation.targetSite = plantedSite;
    this.ctRotation.targetZone = targetZone;
    this.ctRotation.urgency = 1.0;
    this.ctRotation.reason = 'BOMB_PLANTED';
    this.ctRotation.timestamp = nowSec;

    this.tRotation.targetSite = plantedSite;
    this.tRotation.targetZone = targetZone;
    this.tRotation.urgency = 1.0;
    this.tRotation.reason = 'BOMB_PLANTED';
    this.tRotation.timestamp = nowSec;

    const holdZones = plantedSite === 'A' ? SITE_A_HOLD_ZONES : SITE_B_HOLD_ZONES;

    for (let i = 0; i < this.ctBotOrder.length; i++) {
      const assignment = this.assignments.get(this.ctBotOrder[i]);
      if (!assignment) continue;
      assignment.delaySec = 0;
      this.redirectBotAssignment(assignment, targetZone, [targetZone], i);
    }

    for (let i = 0; i < this.tBotOrder.length; i++) {
      const assignment = this.assignments.get(this.tBotOrder[i]);
      if (!assignment) continue;
      assignment.delaySec = 0;
      this.redirectBotAssignment(assignment, targetZone, holdZones, i);
    }
  }

  private commitDefaultExecute(
    site: 'A' | 'B',
    snapshots: readonly CombatantSnapshot[]
  ): void {
    const targetZone: ZoneId = site === 'A' ? 'SITE_A' : 'SITE_B';
    const holdZones = site === 'A' ? SITE_A_HOLD_ZONES : SITE_B_HOLD_ZONES;

    for (let i = 0; i < snapshots.length; i++) {
      const snap = snapshots[i];
      if (!snap.alive || snap.team !== 'T' || snap.isPlayer) continue;
      const assignment = this.assignments.get(snap.id);
      if (!assignment) continue;
      assignment.delaySec = 0;
      assignment.silentWalk = false;
      this.redirectBotAssignment(assignment, targetZone, holdZones, i);
    }
  }

  private redirectBotAssignment(
    assignment: BotTacticalAssignment,
    targetZone: ZoneId,
    candidateHoldZones: readonly ZoneId[],
    seedIdx: number
  ): void {
    if (
      assignment.targetZone === targetZone &&
      assignment.routeZones.length === 1 &&
      assignment.routeZones[0] === targetZone
    ) {
      return;
    }

    assignment.targetZone = targetZone;
    assignment.routeZones.length = 0;
    assignment.routeZones.push(targetZone);

    const pickZone = candidateHoldZones[seedIdx % candidateHoldZones.length];
    const pickedId = this.pickNodeInZone(pickZone, seedIdx);
    const pickedNode = this.navGraph.getNode(pickedId);
    if (pickedNode && pickedNode.zone === pickZone) {
      assignment.holdNodeId = pickedId;
    } else {
      assignment.holdNodeId = this.pickNodeInZone(targetZone, seedIdx);
    }
  }

  private pickNodeInZone(zone: ZoneId, index: number): number {
    const nodes = this.navGraph.getNodesInZone(zone);
    if (nodes.length === 0) return 0;

    let preferredCount = 0;
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].isCover || nodes[i].isPeek) preferredCount++;
    }

    if (preferredCount > 0) {
      let targetIdx = index % preferredCount;
      for (let i = 0; i < nodes.length; i++) {
        if (nodes[i].isCover || nodes[i].isPeek) {
          if (targetIdx === 0) return nodes[i].id;
          targetIdx--;
        }
      }
    }

    return nodes[index % nodes.length].id;
  }
}
