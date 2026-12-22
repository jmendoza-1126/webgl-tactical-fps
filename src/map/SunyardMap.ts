import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  BombsiteBounds,
  ColliderBox,
  MapBuildResult,
  SpawnPoint,
  ZoneId,
} from '../types/map';

export const MAP_SCALE = 1.65;

export const T_BUY_ZONE: ColliderBox = {
  minX: -32,
  minY: 1.8,
  minZ: 36,
  maxX: 0,
  maxY: 5.0,
  maxZ: 46,
  surface: 'sand',
  penetrable: false,
  occludesLight: false,
};

export const CT_BUY_ZONE: ColliderBox = {
  minX: 6,
  minY: -3.6,
  minZ: -32,
  maxX: 20,
  maxY: -0.2,
  maxZ: -20,
  surface: 'flagstone',
  penetrable: false,
  occludesLight: false,
};

export const BOMBSITE_A: BombsiteBounds = {
  site: 'A',
  minX: 22,
  maxX: 38,
  minY: 1.2,
  maxY: 4.5,
  minZ: -42,
  maxZ: -28,
  center: new THREE.Vector3(28, 1.70, -33),
};

export const BOMBSITE_B: BombsiteBounds = {
  site: 'B',
  minX: -40,
  maxX: -24,
  minY: -0.8,
  maxY: 3.0,
  minZ: -40,
  maxZ: -24,
  center: new THREE.Vector3(-33, -0.41, -30),
};

export const T_SPAWNS: SpawnPoint[] = [
  { position: new THREE.Vector3(-24, 2.41, 42), yaw: 0.0 },
  { position: new THREE.Vector3(-20, 2.41, 42), yaw: 0.05 },
  { position: new THREE.Vector3(-16, 2.41, 42), yaw: 0.0 },
  { position: new THREE.Vector3(-12, 2.41, 42), yaw: -0.05 },
  { position: new THREE.Vector3(-8, 2.41, 42), yaw: -0.1 },
];

// Spread across open CT Spawn walkway (z = -22.8..-23.5) well clear of crates & Mid Doors sightline
export const CT_SPAWNS: SpawnPoint[] = [
  { position: new THREE.Vector3(7.5, -3.23, -23.0), yaw: Math.PI * 0.65 },
  { position: new THREE.Vector3(10.5, -3.23, -23.0), yaw: Math.PI * 0.65 },
  { position: new THREE.Vector3(13.5, -3.23, -23.2), yaw: Math.PI * 0.6 },
  { position: new THREE.Vector3(16.0, -3.23, -23.0), yaw: Math.PI * 0.7 },
  { position: new THREE.Vector3(18.5, -2.95, -23.0), yaw: Math.PI * 0.6 },
];

export function getSunyardZones(): {
  tSpawns: SpawnPoint[];
  ctSpawns: SpawnPoint[];
  tBuyZone: ColliderBox;
  ctBuyZone: ColliderBox;
  bombsiteA: BombsiteBounds;
  bombsiteB: BombsiteBounds;
} {
  return {
    tSpawns: T_SPAWNS,
    ctSpawns: CT_SPAWNS,
    tBuyZone: T_BUY_ZONE,
    ctBuyZone: CT_BUY_ZONE,
    bombsiteA: BOMBSITE_A,
    bombsiteB: BOMBSITE_B,
  };
}

/**
 * Maps normalized (X, Z) coordinates on the map GLB to tactical ZoneId callouts.
 */
export function getZoneAt(x: number, z: number): ZoneId {
  // Specific sub-landmarks first
  if (x >= 0 && x <= 5 && z >= -6 && z <= 0) return 'MID_CRATE';
  if (x >= 14 && x <= 20 && z >= -26 && z <= -14) return 'SHORT_A';
  if (x >= 20 && x <= 24 && z >= -34 && z <= -26) return 'SHORT_STAIRS';
  if (x >= 4 && x <= 18 && z >= -14 && z <= 4) return 'CATWALK';

  if (x >= 34 && x <= 44 && z >= 12 && z <= 24) return 'PIT';
  if (x >= 42 && x <= 48 && z >= 4 && z <= 16) return 'LONG_PLATFORM';
  if (x >= 14 && x <= 24 && z >= 18 && z <= 26) return 'LONG_DOORS';
  if (x >= 24 && x <= 34 && z >= 12 && z <= 22) return 'ABOVE_PIT';

  // Bombsite A & A Ramp
  if (x >= 22 && x <= 42 && z >= -44 && z <= -28) return 'SITE_A';
  if (x >= 20 && x <= 36 && z >= -28 && z <= -18) return 'A_RAMP';
  if (x >= 30 && x <= 46 && z >= -18 && z <= 12) return 'LONG_A';

  // Bombsite B & B Doors
  if (x >= -42 && x <= -24 && z >= -44 && z <= -22) return 'SITE_B';
  if (x >= -46 && x <= -38 && z >= -52 && z <= -22) return 'B_PLATFORM';
  if (x >= -24 && x <= -12 && z >= -30 && z <= -20) return 'B_DOORS';
  if (x >= -24 && x <= -10 && z >= -40 && z <= -30) return 'ROCKS';

  // B Tunnels
  if (x >= -26 && x <= -12 && z >= -6 && z <= 6) return 'B_TUNNEL_LOWER';
  if (x >= -38 && x <= -24 && z >= -18 && z <= 20) return 'B_TUNNEL_UPPER';
  if (x >= -38 && x <= -18 && z >= 20 && z <= 36) return 'OUTSIDE_B';

  // CT Spawn & Mid
  if (x >= -8 && x <= 20 && z >= -32 && z <= -20) return 'CT_SPAWN';
  if (x >= -8 && x <= 4 && z >= -20 && z <= -12) return 'MID_DOORS';
  if (x >= -10 && x <= 4 && z >= -12 && z <= 16) return 'MID';
  if (x >= -10 && x <= 6 && z >= 16 && z <= 34) return 'MID_ARCH';

  // Outside Long & T Spawn
  if (x >= 4 && x <= 24 && z >= 24 && z <= 42) return 'OUTSIDE_LONG';
  if (z >= 34) return 'T_SPAWN';

  return x < -10 ? 'B_TUNNEL_UPPER' : x > 18 ? 'LONG_A' : 'MID';
}

function computeMedianFloorY(root: THREE.Object3D): number {
  const ys: number[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const pos = mesh.geometry.attributes.position;
    if (!pos) return;
    const idx = mesh.geometry.index;
    const count = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);

    for (let t = 0; t < count; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

      a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

      e1.subVectors(b, a);
      e2.subVectors(c, a);
      n.crossVectors(e1, e2);
      const len = n.length();
      if (len > 1e-5 && n.y / len > 0.7) {
        ys.push((a.y + b.y + c.y) / 3);
      }
    }
  });

  if (ys.length === 0) return 0;
  ys.sort((u, v) => u - v);
  return ys[Math.floor(ys.length * 0.5)];
}

function configureTexture(tex: THREE.Texture | null | undefined, anisotropy: number): void {
  if (!tex) return;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
}

function toLambertMaterial(
  orig: THREE.Material,
  anisotropy: number
): THREE.MeshLambertMaterial {
  const std = orig as THREE.MeshStandardMaterial;
  configureTexture(std.map, anisotropy);

  const lambert = new THREE.MeshLambertMaterial({
    color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
    map: std.map ?? null,
    side: THREE.DoubleSide,
    transparent: std.transparent ?? false,
    opacity: std.opacity ?? 1.0,
    alphaTest: std.alphaTest ?? 0,
  });
  return lambert;
}

export async function buildSunyardMap(maxAnisotropy: number): Promise<MapBuildResult> {
  const loader = new GLTFLoader();
  const baseUrl = import.meta.env.BASE_URL ?? '/';
  let glbUrl = `${baseUrl}models/map.glb`;
  try {
    const manifestRes = await fetch(`${baseUrl}models/manifest.json`);
    if (manifestRes.ok) {
      const data = (await manifestRes.json()) as { map?: unknown };
      if (typeof data.map === 'string' && data.map.length > 0) {
        const rel = data.map.replace(/^\/+/, '');
        glbUrl = rel.startsWith('models/') ? `${baseUrl}${rel}` : `${baseUrl}models/${rel}`;
      }
    }
  } catch {
    // Fallback to default map.glb
  }

  const gltf = await loader.loadAsync(glbUrl);
  const root = gltf.scene;

  // 1. Scale uniformly by MAP_SCALE = 1.65
  root.scale.setScalar(MAP_SCALE);
  root.updateMatrixWorld(true);

  // 2. Center (X, Z) at (0, 0) and place median playable ground near Y = 0
  const scaledBox = new THREE.Box3().setFromObject(root);
  const centerX = (scaledBox.min.x + scaledBox.max.x) * 0.5;
  const centerZ = (scaledBox.min.z + scaledBox.max.z) * 0.5;
  const medianFloorY = computeMedianFloorY(root);

  root.position.set(-centerX, -medianFloorY, -centerZ);
  root.updateMatrixWorld(true);

  const normBox = new THREE.Box3().setFromObject(root);
  const bounds = {
    minX: normBox.min.x,
    maxX: normBox.max.x,
    minZ: normBox.min.z,
    maxZ: normBox.max.z,
  };

  // 3. Configure mipmapped textures & lightweight MeshLambertMaterial for 60+ FPS
  const clampedAniso = Math.min(4, Math.max(1, maxAnisotropy));
  let drawCallCount = 0;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    drawCallCount++;

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => toLambertMaterial(m, clampedAniso));
    } else if (mesh.material) {
      mesh.material = toLambertMaterial(mesh.material, clampedAniso);
    }
  });

  const group = new THREE.Group();
  group.name = 'sunyard_root';
  group.add(root);
  group.updateMatrixWorld(true);

  return {
    group,
    colliders: [],
    ramps: [],
    tSpawns: T_SPAWNS,
    ctSpawns: CT_SPAWNS,
    tBuyZone: T_BUY_ZONE,
    ctBuyZone: CT_BUY_ZONE,
    bombsiteA: BOMBSITE_A,
    bombsiteB: BOMBSITE_B,
    drawCallCount,
    bounds,
  };
}
