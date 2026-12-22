import * as THREE from 'three';
import { BombsiteBounds, ColliderBox, SpawnPoint, ZoneId } from '../types/map';

export const MAP_BOUNDS = {
  minX: -52,
  maxX: 52,
  minZ: -60,
  maxZ: 60,
};

export interface RadarRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  kind: 'open' | 'elevated' | 'tunnel' | 'building' | 'crate' | 'rock' | 'pit';
}

export interface RadarDome {
  x: number;
  z: number;
  radius: number;
}

export const T_BUY_ZONE: ColliderBox = {
  minX: -14,
  minY: 1.4,
  minZ: 38,
  maxX: 14,
  maxY: 4.8,
  maxZ: 54,
  surface: 'sand',
  penetrable: false,
  occludesLight: false,
};

export const CT_BUY_ZONE: ColliderBox = {
  minX: -10,
  minY: -0.2,
  minZ: -46,
  maxX: 12.5,
  maxY: 3.4,
  maxZ: -32,
  surface: 'flagstone',
  penetrable: false,
  occludesLight: false,
};

export const BOMBSITE_A: BombsiteBounds = {
  site: 'A',
  minX: 24,
  maxX: 36,
  minY: 3.1,
  maxY: 6.0,
  minZ: -46,
  maxZ: -38,
  center: new THREE.Vector3(30, 3.2, -42),
};

export const BOMBSITE_B: BombsiteBounds = {
  site: 'B',
  minX: -41,
  maxX: -32,
  minY: -0.1,
  maxY: 3.0,
  minZ: -44,
  maxZ: -32,
  center: new THREE.Vector3(-36.5, 0.0, -38),
};

export const T_SPAWNS: SpawnPoint[] = [
  { position: new THREE.Vector3(-6, 1.6, 48), yaw: 0.05 },
  { position: new THREE.Vector3(-2, 1.6, 50), yaw: 0.0 },
  { position: new THREE.Vector3(2, 1.6, 47), yaw: -0.05 },
  { position: new THREE.Vector3(6, 1.6, 49), yaw: -0.1 },
  { position: new THREE.Vector3(-9, 1.6, 45), yaw: 0.12 },
];

export const CT_SPAWNS: SpawnPoint[] = [
  { position: new THREE.Vector3(4.2, 0.0, -42.5), yaw: Math.PI + 0.15 },
  { position: new THREE.Vector3(6.6, 0.0, -43.0), yaw: Math.PI + 0.15 },
  { position: new THREE.Vector3(8.8, 0.0, -41.2), yaw: Math.PI + 0.15 },
  { position: new THREE.Vector3(5.0, 0.0, -39.0), yaw: Math.PI + 0.15 },
  { position: new THREE.Vector3(8.2, 0.0, -38.4), yaw: Math.PI + 0.15 },
];

export const RADAR_DOMES: RadarDome[] = [
  { x: -4.0, z: 20.0, radius: 3.3 }, // Mid Arch grand dome
  { x: -6.5, z: -49.0, radius: 2.35 }, // CT Spawn domes
  { x: 0.5, z: -49.0, radius: 2.35 },
  { x: 7.5, z: -49.0, radius: 2.35 },
  { x: 23.6, z: 16.0, radius: 3.3 }, // Long Doors dome
  { x: 38.0, z: 30.0, radius: 3.8 }, // Outside Long building dome
  { x: -19.0, z: 7.0, radius: 3.8 }, // T Mid / Lower B building dome
];

export const RADAR_RECTS: RadarRect[] = [
  // Main playable outdoor areas
  { minX: -14, maxX: 14, minZ: 36, maxZ: 54, kind: 'elevated' }, // T Spawn
  { minX: -48, maxX: -14, minZ: 16, maxZ: 46, kind: 'open' }, // Outside B + T west
  { minX: -14, maxX: 8, minZ: 16, maxZ: 36, kind: 'open' }, // Mid Arch
  { minX: 8, maxX: 28, minZ: 20, maxZ: 38, kind: 'open' }, // Outside Long
  { minX: 28, maxX: 48, minZ: 22, maxZ: 38, kind: 'building' }, // Outside Long / Pit divider
  { minX: -10, maxX: 2, minZ: -20, maxZ: 16, kind: 'open' }, // Mid
  { minX: -10, maxX: 12, minZ: -46, maxZ: -20, kind: 'open' }, // CT Spawn
  { minX: -28, maxX: -10, minZ: -46, maxZ: -28, kind: 'open' }, // Rocks area
  { minX: -28, maxX: -10, minZ: -52, maxZ: -46, kind: 'rock' }, // Rocks cliff
  { minX: 20, maxX: 28, minZ: 12, maxZ: 20, kind: 'building' }, // Long Doors building
  { minX: 22, maxX: 27, minZ: 6, maxZ: 20, kind: 'open' }, // Long Doors passage
  { minX: 26, maxX: 46, minZ: -26, maxZ: 8, kind: 'open' }, // Long A
  { minX: 28, maxX: 42, minZ: 8, maxZ: 22, kind: 'pit' }, // Pit
  { minX: 42, maxX: 48, minZ: 2, maxZ: 22, kind: 'elevated' }, // Long Platform
  { minX: 28, maxX: 46, minZ: -40, maxZ: -26, kind: 'open' }, // A Ramp
  { minX: 16, maxX: 44, minZ: -52, maxZ: -34, kind: 'elevated' }, // Site A
  { minX: 12, maxX: 23, minZ: -45, maxZ: -37, kind: 'open' }, // CT->A Ramp
  { minX: 2, maxX: 12, minZ: -16, maxZ: 8, kind: 'elevated' }, // Catwalk + stairs
  { minX: 12, maxX: 20, minZ: -26, maxZ: -14, kind: 'elevated' }, // Short A
  { minX: 13, maxX: 20, minZ: -34, maxZ: -26, kind: 'elevated' }, // Short Stairs
  { minX: -48, maxX: -28, minZ: -52, maxZ: -20, kind: 'open' }, // Site B
  { minX: -48, maxX: -41, minZ: -52, maxZ: -26, kind: 'elevated' }, // B Platform + ramp

  // Enclosed B Tunnels
  { minX: -44, maxX: -28, minZ: -20, maxZ: 16, kind: 'tunnel' }, // Upper B
  { minX: -28, maxX: -10, minZ: -10, maxZ: -2, kind: 'tunnel' }, // Lower B

  // Architectural building masses (non-playable dividers)
  { minX: -28, maxX: -11, minZ: -28, maxZ: -10, kind: 'building' }, // Mid/B divider
  { minX: -28, maxX: -11, minZ: -2, maxZ: 16, kind: 'building' }, // Lower B / T Mid divider
  { minX: 12, maxX: 20, minZ: -14, maxZ: 12, kind: 'building' }, // Short / Long divider
  { minX: 12, maxX: 26, minZ: -34, maxZ: -26, kind: 'building' }, // Under Short

  // Major iconic crates / doors
  { minX: 0.2, maxX: 2.8, minZ: -9.0, maxZ: -6.0, kind: 'crate' }, // Mid crate
  { minX: 0.5, maxX: 2.8, minZ: -31.5, maxZ: -29.5, kind: 'crate' }, // CT Spawn Mid peek cover
  { minX: 34, maxX: 37, minZ: -44, maxZ: -41, kind: 'crate' }, // A site stack
  { minX: 34, maxX: 37, minZ: -6, maxZ: -3, kind: 'crate' }, // Long A corner
  { minX: -39, maxX: -36, minZ: -32, maxZ: -29, kind: 'crate' }, // B site stack
];

export function getZoneAt(x: number, z: number): ZoneId {
  // Specific sub-landmarks first
  if (x >= 0.0 && x <= 3.0 && z >= -9.2 && z <= -5.8) return 'MID_CRATE';
  if (x >= 13 && x <= 20 && z >= -34 && z < -26) return 'SHORT_STAIRS';
  if (x >= 12 && x <= 20 && z >= -26 && z <= -14) return 'SHORT_A';
  if (x >= 2 && x <= 12 && z >= -16 && z <= 8) return 'CATWALK';

  if (x >= 42 && x <= 48 && z >= 2 && z <= 22) return 'LONG_PLATFORM';
  if (x >= 28 && x <= 42 && z >= 8 && z <= 22) return 'PIT';
  if (x >= 22 && x <= 28 && z >= 6 && z < 12) return 'ABOVE_PIT';
  if (x >= 20 && x <= 28 && z >= 12 && z <= 20) return 'LONG_DOORS';

  if (x >= 28 && x <= 46 && z >= -40 && z < -26) return 'A_RAMP';
  if (x >= 16 && x <= 44 && z >= -52 && z <= -34) return 'SITE_A';
  if (x >= 26 && x <= 46 && z >= -26 && z <= 8) return 'LONG_A';
  if (x >= 8 && x <= 32 && z >= 20 && z <= 38) return 'OUTSIDE_LONG';

  if (x >= -10 && x <= 2 && z >= -22 && z <= -18.5) return 'MID_DOORS';
  if (x >= -10 && x <= 2 && z > -18.5 && z <= 16) return 'MID';
  if (x >= -12 && x <= 8 && z > 16 && z <= 36) return 'MID_ARCH';
  if (x >= -14 && x <= 14 && z > 36 && z <= 54) return 'T_SPAWN';

  if (x >= -29.5 && x <= -26.5 && z >= -37 && z <= -30) return 'B_DOORS';
  if (x >= -48 && x <= -41 && z >= -52 && z <= -26) return 'B_PLATFORM';
  if (x >= -48 && x <= -28 && z >= -52 && z <= -20) return 'SITE_B';
  if (x >= -44 && x <= -28 && z > -20 && z <= 16) return 'B_TUNNEL_UPPER';
  if (x >= -28 && x <= -10 && z >= -10 && z <= -2) return 'B_TUNNEL_LOWER';
  if (x >= -48 && x <= -14 && z > 16 && z <= 46) return 'OUTSIDE_B';

  if (x >= -28 && x < -10 && z >= -52 && z <= -28) return 'ROCKS';
  return 'CT_SPAWN';
}
