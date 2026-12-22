import * as THREE from 'three';

export type ZoneId =
  | 'T_SPAWN'
  | 'OUTSIDE_LONG'
  | 'LONG_DOORS'
  | 'PIT'
  | 'ABOVE_PIT'
  | 'LONG_PLATFORM'
  | 'LONG_A'
  | 'A_RAMP'
  | 'SITE_A'
  | 'SHORT_STAIRS'
  | 'SHORT_A'
  | 'CATWALK'
  | 'MID_CRATE'
  | 'MID_ARCH'
  | 'MID'
  | 'MID_DOORS'
  | 'CT_SPAWN'
  | 'ROCKS'
  | 'B_DOORS'
  | 'SITE_B'
  | 'B_PLATFORM'
  | 'OUTSIDE_B'
  | 'B_TUNNEL_UPPER'
  | 'B_TUNNEL_LOWER';

export type SurfaceMaterialType =
  | 'sand'
  | 'flagstone'
  | 'sandstone'
  | 'tunnel'
  | 'wood'
  | 'metal';

export interface ColliderBox {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  surface: SurfaceMaterialType;
  penetrable: boolean;
  occludesLight: boolean;
}

export interface RampCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  axis: 'x' | 'z';
  startY: number;
  endY: number;
  surface: SurfaceMaterialType;
}

export interface BombsiteBounds {
  site: 'A' | 'B';
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  center: THREE.Vector3;
}

export interface SpawnPoint {
  position: THREE.Vector3;
  yaw: number;
}

export interface BakedPointLight {
  x: number;
  y: number;
  z: number;
  color: [number, number, number];
  radius: number;
  intensity: number;
}

export interface MapBuildResult {
  group: THREE.Group;
  colliders: ColliderBox[];
  ramps: RampCollider[];
  tSpawns: SpawnPoint[];
  ctSpawns: SpawnPoint[];
  tBuyZone: ColliderBox;
  ctBuyZone: ColliderBox;
  bombsiteA: BombsiteBounds;
  bombsiteB: BombsiteBounds;
  drawCallCount: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}
