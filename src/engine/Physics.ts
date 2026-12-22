import * as THREE from 'three';
import { ColliderBox, RampCollider, SurfaceMaterialType } from '../types/map';

export const PLAYER_RADIUS = 0.38;
export const PLAYER_STAND_HEIGHT = 1.82;
export const PLAYER_CROUCH_HEIGHT = 1.18;
export const PLAYER_STAND_EYE = 1.60;
export const PLAYER_CROUCH_EYE = 1.00;
export const STEP_UP_HEIGHT = 0.45;
export const GRAVITY = 19.8;
export const JUMP_SPEED = 6.9;

const CELL_SIZE = 2.0;
const INV_CELL_SIZE = 1.0 / CELL_SIZE;

// Module-scoped scratch objects (zero per-frame GC allocations)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _n = new THREE.Vector3();
const _box = new THREE.Box3();

export interface WorldRayHit {
  hit: boolean;
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  surface: SurfaceMaterialType;
  penetrable: boolean;
}

export interface MoveState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  grounded: boolean;
  crouching: boolean;
  surface: SurfaceMaterialType;
}

export class WorldPhysics {
  private readonly colliders: ColliderBox[];
  private readonly ramps: RampCollider[];

  // Spatial-hash triangle mesh acceleration structure (built when worldRoot is provided)
  private readonly useTriMesh: boolean;
  private triVerts!: Float32Array;   // 9 floats per tri: ax,ay,az, bx,by,bz, cx,cy,cz
  private triNormals!: Float32Array; // 3 floats per tri: nx,ny,nz
  private triMinY!: Float32Array;
  private triMaxY!: Float32Array;
  private triStamp!: Uint32Array;
  private currentStamp = 0;

  private gridMinX = 0;
  private gridMinZ = 0;
  private gridCols = 0;
  private gridRows = 0;
  private cellOffsets!: Int32Array;
  private cellTris!: Int32Array;

  // Scratch for horizontal closest-point pushout
  private pushDx = 0;
  private pushDz = 0;
  private pushDistSq = 0;

  // Scratch for floor triangle normal sampling (zero per-frame GC)
  private floorHitY = -100;
  private floorHitNx = 0;
  private floorHitNy = 1;
  private floorHitNz = 0;

  constructor(colliders: ColliderBox[], ramps: RampCollider[], worldRoot?: THREE.Object3D) {
    this.colliders = colliders;
    this.ramps = ramps;

    if (worldRoot) {
      this.useTriMesh = this.buildTriMeshGrid(worldRoot);
    } else {
      this.useTriMesh = false;
    }
  }

  private buildTriMeshGrid(worldRoot: THREE.Object3D): boolean {
    worldRoot.updateMatrixWorld(true);
    _box.setFromObject(worldRoot);
    if (_box.isEmpty()) return false;

    const pad = 2.0;
    this.gridMinX = Math.floor((_box.min.x - pad) * INV_CELL_SIZE) * CELL_SIZE;
    this.gridMinZ = Math.floor((_box.min.z - pad) * INV_CELL_SIZE) * CELL_SIZE;
    const maxX = Math.ceil((_box.max.x + pad) * INV_CELL_SIZE) * CELL_SIZE;
    const maxZ = Math.ceil((_box.max.z + pad) * INV_CELL_SIZE) * CELL_SIZE;

    this.gridCols = Math.max(1, Math.ceil((maxX - this.gridMinX) * INV_CELL_SIZE));
    this.gridRows = Math.max(1, Math.ceil((maxZ - this.gridMinZ) * INV_CELL_SIZE));

    // Pass 1: Count triangles across all meshes
    let totalTris = 0;
    worldRoot.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const pos = mesh.geometry.attributes.position;
      if (!pos) return;
      const idx = mesh.geometry.index;
      totalTris += idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    });

    if (totalTris === 0) return false;

    this.triVerts = new Float32Array(totalTris * 9);
    this.triNormals = new Float32Array(totalTris * 3);
    this.triMinY = new Float32Array(totalTris);
    this.triMaxY = new Float32Array(totalTris);

    let validTris = 0;
    worldRoot.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const geo = mesh.geometry;
      const pos = geo.attributes.position;
      if (!pos) return;
      const idx = geo.index;
      const mat = mesh.matrixWorld;
      const count = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);

      for (let t = 0; t < count; t++) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

        _vA.fromBufferAttribute(pos, i0).applyMatrix4(mat);
        _vB.fromBufferAttribute(pos, i1).applyMatrix4(mat);
        _vC.fromBufferAttribute(pos, i2).applyMatrix4(mat);

        _e1.subVectors(_vB, _vA);
        _e2.subVectors(_vC, _vA);
        _n.crossVectors(_e1, _e2);
        const lenSq = _n.lengthSq();
        if (lenSq < 1e-10) continue;
        _n.multiplyScalar(1 / Math.sqrt(lenSq));

        const vBase = validTris * 9;
        this.triVerts[vBase] = _vA.x;
        this.triVerts[vBase + 1] = _vA.y;
        this.triVerts[vBase + 2] = _vA.z;
        this.triVerts[vBase + 3] = _vB.x;
        this.triVerts[vBase + 4] = _vB.y;
        this.triVerts[vBase + 5] = _vB.z;
        this.triVerts[vBase + 6] = _vC.x;
        this.triVerts[vBase + 7] = _vC.y;
        this.triVerts[vBase + 8] = _vC.z;

        const nBase = validTris * 3;
        this.triNormals[nBase] = _n.x;
        this.triNormals[nBase + 1] = _n.y;
        this.triNormals[nBase + 2] = _n.z;

        this.triMinY[validTris] = Math.min(_vA.y, _vB.y, _vC.y);
        this.triMaxY[validTris] = Math.max(_vA.y, _vB.y, _vC.y);
        validTris++;
      }
    });

    if (validTris === 0) return false;
    this.triStamp = new Uint32Array(validTris);

    // Build CSR 2D XZ grid
    const numCells = this.gridCols * this.gridRows;
    const cellCounts = new Int32Array(numCells);

    for (let t = 0; t < validTris; t++) {
      const b = t * 9;
      const minX = Math.min(this.triVerts[b], this.triVerts[b + 3], this.triVerts[b + 6]);
      const maxX = Math.max(this.triVerts[b], this.triVerts[b + 3], this.triVerts[b + 6]);
      const minZ = Math.min(this.triVerts[b + 2], this.triVerts[b + 5], this.triVerts[b + 8]);
      const maxZ = Math.max(this.triVerts[b + 2], this.triVerts[b + 5], this.triVerts[b + 8]);

      const c0 = Math.max(0, Math.min(this.gridCols - 1, Math.floor((minX - this.gridMinX) * INV_CELL_SIZE)));
      const c1 = Math.max(0, Math.min(this.gridCols - 1, Math.floor((maxX - this.gridMinX) * INV_CELL_SIZE)));
      const r0 = Math.max(0, Math.min(this.gridRows - 1, Math.floor((minZ - this.gridMinZ) * INV_CELL_SIZE)));
      const r1 = Math.max(0, Math.min(this.gridRows - 1, Math.floor((maxZ - this.gridMinZ) * INV_CELL_SIZE)));

      for (let r = r0; r <= r1; r++) {
        const rowOff = r * this.gridCols;
        for (let c = c0; c <= c1; c++) {
          cellCounts[rowOff + c]++;
        }
      }
    }

    this.cellOffsets = new Int32Array(numCells + 1);
    let running = 0;
    for (let i = 0; i < numCells; i++) {
      this.cellOffsets[i] = running;
      running += cellCounts[i];
    }
    this.cellOffsets[numCells] = running;

    this.cellTris = new Int32Array(running);
    const writeCursor = new Int32Array(this.cellOffsets);

    for (let t = 0; t < validTris; t++) {
      const b = t * 9;
      const minX = Math.min(this.triVerts[b], this.triVerts[b + 3], this.triVerts[b + 6]);
      const maxX = Math.max(this.triVerts[b], this.triVerts[b + 3], this.triVerts[b + 6]);
      const minZ = Math.min(this.triVerts[b + 2], this.triVerts[b + 5], this.triVerts[b + 8]);
      const maxZ = Math.max(this.triVerts[b + 2], this.triVerts[b + 5], this.triVerts[b + 8]);

      const c0 = Math.max(0, Math.min(this.gridCols - 1, Math.floor((minX - this.gridMinX) * INV_CELL_SIZE)));
      const c1 = Math.max(0, Math.min(this.gridCols - 1, Math.floor((maxX - this.gridMinX) * INV_CELL_SIZE)));
      const r0 = Math.max(0, Math.min(this.gridRows - 1, Math.floor((minZ - this.gridMinZ) * INV_CELL_SIZE)));
      const r1 = Math.max(0, Math.min(this.gridRows - 1, Math.floor((maxZ - this.gridMinZ) * INV_CELL_SIZE)));

      for (let r = r0; r <= r1; r++) {
        const rowOff = r * this.gridCols;
        for (let c = c0; c <= c1; c++) {
          const cell = rowOff + c;
          this.cellTris[writeCursor[cell]++] = t;
        }
      }
    }

    return true;
  }

  public sampleGroundHeight(x: number, z: number, refFootY: number): {
    y: number;
    surface: SurfaceMaterialType;
    nx: number;
    ny: number;
    nz: number;
  } {
    if (this.useTriMesh) {
      return this.sampleGroundTriMesh(x, z, refFootY);
    }
    return this.sampleGroundLegacy(x, z, refFootY);
  }

  private sampleGroundTriMesh(x: number, z: number, refFootY: number): {
    y: number;
    surface: SurfaceMaterialType;
    nx: number;
    ny: number;
    nz: number;
  } {
    // 5-point foot ray bundle cast downward from waist height (feetY + 0.90m, below ceilings/archways)
    const maxFeetSnap = refFootY + STEP_UP_HEIGHT;
    const waistY = refFootY + 0.90;
    const r = 0.22;

    this.sampleFloorPoint(x, z, maxFeetSnap, waistY);
    const centerY = this.floorHitY;
    let bestY = this.floorHitY;
    let bestNx = this.floorHitNx;
    let bestNy = this.floorHitNy;
    let bestNz = this.floorHitNz;
    let highHits = 0;
    const highThreshold = refFootY + 0.08;
    if (centerY > highThreshold) highHits += 2; // Center ray counts as full support

    this.sampleFloorPoint(x + r, z, maxFeetSnap, waistY);
    if (this.floorHitY > highThreshold) highHits++;
    if (this.floorHitY > bestY && (centerY > highThreshold || this.floorHitY <= highThreshold || highHits >= 2)) {
      bestY = this.floorHitY;
      bestNx = this.floorHitNx;
      bestNy = this.floorHitNy;
      bestNz = this.floorHitNz;
    }
    this.sampleFloorPoint(x - r, z, maxFeetSnap, waistY);
    if (this.floorHitY > highThreshold) highHits++;
    if (this.floorHitY > bestY && (centerY > highThreshold || this.floorHitY <= highThreshold || highHits >= 2)) {
      bestY = this.floorHitY;
      bestNx = this.floorHitNx;
      bestNy = this.floorHitNy;
      bestNz = this.floorHitNz;
    }
    this.sampleFloorPoint(x, z + r, maxFeetSnap, waistY);
    if (this.floorHitY > highThreshold) highHits++;
    if (this.floorHitY > bestY && (centerY > highThreshold || this.floorHitY <= highThreshold || highHits >= 2)) {
      bestY = this.floorHitY;
      bestNx = this.floorHitNx;
      bestNy = this.floorHitNy;
      bestNz = this.floorHitNz;
    }
    this.sampleFloorPoint(x, z - r, maxFeetSnap, waistY);
    if (this.floorHitY > highThreshold) highHits++;
    if (this.floorHitY > bestY && (centerY > highThreshold || this.floorHitY <= highThreshold || highHits >= 2)) {
      bestY = this.floorHitY;
      bestNx = this.floorHitNx;
      bestNy = this.floorHitNy;
      bestNz = this.floorHitNz;
    }

    if (bestY <= -100) {
      bestNx = 0;
      bestNy = 1;
      bestNz = 0;
    }

    return { y: bestY, surface: 'sand', nx: bestNx, ny: bestNy, nz: bestNz };
  }

  private sampleFloorPoint(
    px: number,
    pz: number,
    maxFeetSnap: number,
    waistY: number
  ): void {
    this.floorHitY = -100;
    this.floorHitNx = 0;
    this.floorHitNy = 1;
    this.floorHitNz = 0;

    const c = Math.floor((px - this.gridMinX) * INV_CELL_SIZE);
    const r = Math.floor((pz - this.gridMinZ) * INV_CELL_SIZE);
    if (c < 0 || c >= this.gridCols || r < 0 || r >= this.gridRows) {
      return;
    }

    const cell = r * this.gridCols + c;
    const start = this.cellOffsets[cell];
    const end = this.cellOffsets[cell + 1];

    for (let idx = start; idx < end; idx++) {
      const t = this.cellTris[idx];
      // Double-sided walkable slope check (<= 44 deg: reject vertical walls, archways & crate sides)
      if (Math.abs(this.triNormals[t * 3 + 1]) < 0.72) continue;
      if (this.triMinY[t] > maxFeetSnap) continue;

      const b = t * 9;
      const ax = this.triVerts[b];
      const ay = this.triVerts[b + 1];
      const az = this.triVerts[b + 2];
      const bx = this.triVerts[b + 3];
      const by = this.triVerts[b + 4];
      const bz = this.triVerts[b + 5];
      const cx = this.triVerts[b + 6];
      const cy = this.triVerts[b + 7];
      const cz = this.triVerts[b + 8];

      // 2D XZ barycentric point-in-triangle
      const v0x = cx - ax;
      const v0z = cz - az;
      const v1x = bx - ax;
      const v1z = bz - az;
      const v2x = px - ax;
      const v2z = pz - az;

      const dot00 = v0x * v0x + v0z * v0z;
      const dot01 = v0x * v1x + v0z * v1z;
      const dot02 = v0x * v2x + v0z * v2z;
      const dot11 = v1x * v1x + v1z * v1z;
      const dot12 = v1x * v2x + v1z * v2z;

      const denom = dot00 * dot11 - dot01 * dot01;
      if (Math.abs(denom) < 1e-9) continue;

      const inv = 1.0 / denom;
      const u = (dot11 * dot02 - dot01 * dot12) * inv;
      const v = (dot00 * dot12 - dot01 * dot02) * inv;

      if (u >= -0.002 && v >= -0.002 && u + v <= 1.002) {
        const y = ay + u * (cy - ay) + v * (by - ay);
        if (y <= maxFeetSnap && y <= waistY && y > this.floorHitY) {
          this.floorHitY = y;
          const nBase = t * 3;
          let nx = this.triNormals[nBase];
          let ny = this.triNormals[nBase + 1];
          let nz = this.triNormals[nBase + 2];
          if (ny < 0) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }
          this.floorHitNx = nx;
          this.floorHitNy = ny;
          this.floorHitNz = nz;
        }
      }
    }
  }

  private sampleGroundLegacy(x: number, z: number, refFootY: number): {
    y: number;
    surface: SurfaceMaterialType;
    nx: number;
    ny: number;
    nz: number;
  } {
    let bestY = -100;
    let bestSurface: SurfaceMaterialType = 'sand';
    let bestNx = 0;
    let bestNy = 1;
    let bestNz = 0;
    const maxFeetSnap = refFootY + STEP_UP_HEIGHT + 0.08;

    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (
        x + PLAYER_RADIUS > b.minX &&
        x - PLAYER_RADIUS < b.maxX &&
        z + PLAYER_RADIUS > b.minZ &&
        z - PLAYER_RADIUS < b.maxZ
      ) {
        if (b.maxY <= maxFeetSnap && b.maxY > bestY) {
          bestY = b.maxY;
          bestSurface = b.surface;
          bestNx = 0;
          bestNy = 1;
          bestNz = 0;
        }
      }
    }

    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      if (x >= r.minX - 0.15 && x <= r.maxX + 0.15 && z >= r.minZ - 0.15 && z <= r.maxZ + 0.15) {
        let t = 0;
        if (r.axis === 'x') {
          t = (x - r.minX) / Math.max(0.001, r.maxX - r.minX);
        } else {
          t = (z - r.minZ) / Math.max(0.001, r.maxZ - r.minZ);
        }
        if (t < 0) t = 0;
        if (t > 1) t = 1;
        const ry = r.startY + (r.endY - r.startY) * t;
        if (ry <= maxFeetSnap && ry > bestY) {
          bestY = ry;
          bestSurface = r.surface;
          const span = r.axis === 'x' ? r.maxX - r.minX : r.maxZ - r.minZ;
          const slope = (r.endY - r.startY) / Math.max(0.001, span);
          const nLen = Math.hypot(slope, 1);
          bestNx = r.axis === 'x' ? -slope / nLen : 0;
          bestNy = 1 / nLen;
          bestNz = r.axis === 'z' ? -slope / nLen : 0;
        }
      }
    }

    return { y: bestY, surface: bestSurface, nx: bestNx, ny: bestNy, nz: bestNz };
  }

  public stepCharacter(
    state: MoveState,
    wishDirX: number,
    wishDirZ: number,
    maxSpeed: number,
    wantsJump: boolean,
    wantsCrouch: boolean,
    dt: number
  ): void {
    state.crouching = wantsCrouch;
    const effectiveMax = wantsCrouch ? maxSpeed * 0.48 : maxSpeed;

    // Ground friction & crisp acceleration (snappy counter-strafing)
    if (state.grounded) {
      const speed = Math.hypot(state.velocity.x, state.velocity.z);
      if (speed > 0.001) {
        const drop = Math.max(speed, 2.2) * 5.6 * dt;
        const newSpeed = Math.max(0, speed - drop);
        const scale = newSpeed / speed;
        state.velocity.x *= scale;
        state.velocity.z *= scale;
      }
      this.accelerate(state.velocity, wishDirX, wishDirZ, effectiveMax, 11.5, dt);

      if (wantsJump) {
        state.velocity.y = JUMP_SPEED;
        state.grounded = false;
      }
    } else {
      // Tactical air-strafe control
      this.accelerate(state.velocity, wishDirX, wishDirZ, Math.min(effectiveMax, 1.35), 14.0, dt);
      state.velocity.y -= GRAVITY * dt;
    }

    const wasGrounded = state.grounded;
    const bodyHeight = state.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_STAND_HEIGHT;

    // Sub-step horizontal movement to prevent tunneling through thin doorways/walls
    const dx = state.velocity.x * dt;
    const dz = state.velocity.z * dt;
    const dist = Math.hypot(dx, dz);
    const steps = dist > 0.15 ? Math.ceil(dist / 0.15) : 1;
    const stepX = dx / steps;
    const stepZ = dz / steps;

    if (this.useTriMesh) {
      for (let s = 0; s < steps; s++) {
        state.position.x += stepX;
        state.position.z += stepZ;
        // 3 solver iterations for smooth multi-wall corner sliding
        this.resolveHorizontalTriMesh(state, bodyHeight);
        this.resolveHorizontalTriMesh(state, bodyHeight);
        this.resolveHorizontalTriMesh(state, bodyHeight);
      }
    } else {
      for (let s = 0; s < steps; s++) {
        state.position.x += stepX;
        this.resolveHorizontalLegacy(state, bodyHeight, 'x');
        state.position.z += stepZ;
        this.resolveHorizontalLegacy(state, bodyHeight, 'z');
      }
    }

    // Vertical movement & ground snap
    const prevY = state.position.y;
    state.position.y += state.velocity.y * dt;

    if (this.useTriMesh) {
      if (state.velocity.y > 0) {
        this.resolveCeilingTriMesh(state, prevY, bodyHeight);
      }
    } else {
      for (let i = 0; i < this.colliders.length; i++) {
        const b = this.colliders[i];
        if (
          state.position.x + PLAYER_RADIUS > b.minX &&
          state.position.x - PLAYER_RADIUS < b.maxX &&
          state.position.z + PLAYER_RADIUS > b.minZ &&
          state.position.z - PLAYER_RADIUS < b.maxZ
        ) {
          const headY = state.position.y + bodyHeight;
          if (prevY + bodyHeight <= b.minY + 0.15 && headY > b.minY && state.velocity.y > 0) {
            state.position.y = b.minY - bodyHeight;
            state.velocity.y = 0;
          }
        }
      }
    }

    const ground = this.sampleGroundHeight(state.position.x, state.position.z, prevY);
    if (ground.y > -99 && state.position.y <= ground.y + 0.02 && state.velocity.y <= 0) {
      state.position.y = ground.y;
      state.velocity.y = 0;
      state.grounded = true;
      state.surface = ground.surface;
    } else if (
      ground.y > -99 &&
      wasGrounded &&
      !wantsJump &&
      state.velocity.y <= 0 &&
      ground.y >= prevY - 0.55 &&
      ground.y <= prevY + STEP_UP_HEIGHT
    ) {
      // Smoothly snap to walkable slopes/stairs (max 0.45m step-up, max 0.1m air-gap tolerance)
      state.position.y = ground.y;
      state.velocity.y = 0;
      state.grounded = true;
      state.surface = ground.surface;
    } else if (
      ground.y > -99 &&
      !wantsJump &&
      state.velocity.y <= 0 &&
      state.position.y > ground.y &&
      state.position.y - ground.y <= 0.10
    ) {
      state.position.y = ground.y;
      state.velocity.y = 0;
      state.grounded = true;
      state.surface = ground.surface;
    } else if (ground.y <= -99 && state.position.y < -25) {
      // Hard void-plunge clamp
      state.position.y = prevY;
      state.velocity.y = 0;
      state.grounded = true;
    } else {
      state.grounded = false;
    }
  }

  private accelerate(
    vel: THREE.Vector3,
    wishX: number,
    wishZ: number,
    wishSpeed: number,
    accel: number,
    dt: number
  ): void {
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen < 0.001) return;
    const nx = wishX / wishLen;
    const nz = wishZ / wishLen;
    const currentSpeed = vel.x * nx + vel.z * nz;
    const addSpeed = wishSpeed - currentSpeed;
    if (addSpeed <= 0) return;
    let accelSpeed = accel * wishSpeed * dt;
    if (accelSpeed > addSpeed) accelSpeed = addSpeed;
    vel.x += accelSpeed * nx;
    vel.z += accelSpeed * nz;
  }

  private resolveHorizontalTriMesh(state: MoveState, bodyHeight: number): void {
    const px = state.position.x;
    const pz = state.position.z;
    const py = state.position.y;
    const minWallY = py + STEP_UP_HEIGHT + 0.02;
    const maxWallY = py + bodyHeight - 0.05;
    const radSq = PLAYER_RADIUS * PLAYER_RADIUS;

    // 3 capsule slice heights: shin (0.45m), waist (0.95m), chest (1.45m)
    const slice0 = py + 0.45;
    const slice1 = py + 0.95;
    const slice2 = py + 1.45;
    const checkSlice0 = 0.45 <= bodyHeight - 0.05;
    const checkSlice1 = 0.95 <= bodyHeight - 0.05;
    const checkSlice2 = 1.45 <= bodyHeight - 0.05;

    const cc = Math.floor((px - this.gridMinX) * INV_CELL_SIZE);
    const cr = Math.floor((pz - this.gridMinZ) * INV_CELL_SIZE);
    const c0 = Math.max(0, cc - 1);
    const c1 = Math.min(this.gridCols - 1, cc + 1);
    const r0 = Math.max(0, cr - 1);
    const r1 = Math.min(this.gridRows - 1, cr + 1);

    const stamp = ++this.currentStamp;

    for (let r = r0; r <= r1; r++) {
      const rowOff = r * this.gridCols;
      for (let c = c0; c <= c1; c++) {
        const cell = rowOff + c;
        const start = this.cellOffsets[cell];
        const end = this.cellOffsets[cell + 1];

        for (let idx = start; idx < end; idx++) {
          const t = this.cellTris[idx];
          if (this.triStamp[t] === stamp) continue;
          this.triStamp[t] = stamp;

          // Ignore walkable floors & flat ceilings (double-sided)
          const ny = this.triNormals[t * 3 + 1];
          if (Math.abs(ny) >= 0.45) continue;

          const triMin = this.triMinY[t];
          const triMax = this.triMaxY[t];
          if (triMax <= minWallY || triMin >= maxWallY) continue;

          const b = t * 9;
          const ax = this.triVerts[b];
          const ay = this.triVerts[b + 1];
          const az = this.triVerts[b + 2];
          const bx = this.triVerts[b + 3];
          const by = this.triVerts[b + 4];
          const bz = this.triVerts[b + 5];
          const cx = this.triVerts[b + 6];
          const cy = this.triVerts[b + 7];
          const cz = this.triVerts[b + 8];

          // Quick XZ AABB reject
          const minTx = Math.min(ax, bx, cx) - PLAYER_RADIUS;
          const maxTx = Math.max(ax, bx, cx) + PLAYER_RADIUS;
          if (state.position.x < minTx || state.position.x > maxTx) continue;
          const minTz = Math.min(az, bz, cz) - PLAYER_RADIUS;
          const maxTz = Math.max(az, bz, cz) + PLAYER_RADIUS;
          if (state.position.z < minTz || state.position.z > maxTz) continue;

          this.pushDistSq = radSq;
          this.pushDx = 0;
          this.pushDz = 0;

          let hitSlice = false;
          if (checkSlice0 && triMin < slice0 && triMax > slice0) {
            this.testTriangleSliceXZ(
              state.position.x,
              state.position.z,
              ax, ay, az, bx, by, bz, cx, cy, cz,
              slice0
            );
            hitSlice = true;
          }
          if (checkSlice1 && triMin < slice1 && triMax > slice1) {
            this.testTriangleSliceXZ(
              state.position.x,
              state.position.z,
              ax, ay, az, bx, by, bz, cx, cy, cz,
              slice1
            );
            hitSlice = true;
          }
          if (checkSlice2 && triMin < slice2 && triMax > slice2) {
            this.testTriangleSliceXZ(
              state.position.x,
              state.position.z,
              ax, ay, az, bx, by, bz, cx, cy, cz,
              slice2
            );
            hitSlice = true;
          }

          // Fallback for thin horizontal ledges/bars lying between slice heights
          if (!hitSlice) {
            this.testClippedEdgeXZ(state.position.x, state.position.z, ax, ay, az, bx, by, bz, minWallY, maxWallY);
            this.testClippedEdgeXZ(state.position.x, state.position.z, bx, by, bz, cx, cy, cz, minWallY, maxWallY);
            this.testClippedEdgeXZ(state.position.x, state.position.z, cx, cy, cz, ax, ay, az, minWallY, maxWallY);
          }

          if (this.pushDistSq < radSq) {
            const dist = Math.sqrt(this.pushDistSq);
            let nxPush: number;
            let nzPush: number;
            if (dist > 1e-5) {
              const inv = 1.0 / dist;
              nxPush = this.pushDx * inv;
              nzPush = this.pushDz * inv;
            } else {
              const nx = this.triNormals[t * 3];
              const nz = this.triNormals[t * 3 + 2];
              const nLen = Math.hypot(nx, nz) || 1;
              nxPush = nx / nLen;
              nzPush = nz / nLen;
              // Flip double-sided normal to oppose incoming velocity
              if (nxPush * state.velocity.x + nzPush * state.velocity.z > 0) {
                nxPush = -nxPush;
                nzPush = -nzPush;
              }
            }
            const penetration = PLAYER_RADIUS - dist;
            state.position.x += nxPush * penetration;
            state.position.z += nzPush * penetration;

            // Smooth velocity projection along wall surface normal: v - dot(v, n) * n
            const vn = state.velocity.x * nxPush + state.velocity.z * nzPush;
            if (vn < 0) {
              state.velocity.x -= vn * nxPush;
              state.velocity.z -= vn * nzPush;
            }
          }
        }
      }
    }
  }

  private testTriangleSliceXZ(
    px: number,
    pz: number,
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    sliceY: number
  ): void {
    let count = 0;
    let sx0 = 0;
    let sz0 = 0;
    let sx1 = 0;
    let sz1 = 0;

    if ((ay < sliceY && by >= sliceY) || (by < sliceY && ay >= sliceY)) {
      const t = (sliceY - ay) / (by - ay);
      sx0 = ax + (bx - ax) * t;
      sz0 = az + (bz - az) * t;
      count = 1;
    }
    if ((by < sliceY && cy >= sliceY) || (cy < sliceY && by >= sliceY)) {
      const t = (sliceY - by) / (cy - by);
      const ix = bx + (cx - bx) * t;
      const iz = bz + (cz - bz) * t;
      if (count === 0) {
        sx0 = ix;
        sz0 = iz;
        count = 1;
      } else {
        sx1 = ix;
        sz1 = iz;
        count = 2;
      }
    }
    if (count < 2 && ((cy < sliceY && ay >= sliceY) || (ay < sliceY && cy >= sliceY))) {
      const t = (sliceY - cy) / (ay - cy);
      const ix = cx + (ax - cx) * t;
      const iz = cz + (az - cz) * t;
      if (count === 0) {
        sx0 = ix;
        sz0 = iz;
        count = 1;
      } else {
        sx1 = ix;
        sz1 = iz;
        count = 2;
      }
    }

    if (count < 2) return;

    const ex = sx1 - sx0;
    const ez = sz1 - sz0;
    const lenSq = ex * ex + ez * ez;
    let s = 0;
    if (lenSq > 1e-8) {
      s = ((px - sx0) * ex + (pz - sz0) * ez) / lenSq;
      if (s < 0) s = 0;
      else if (s > 1) s = 1;
    }
    const qx = sx0 + ex * s;
    const qz = sz0 + ez * s;
    const dx = px - qx;
    const dz = pz - qz;
    const dSq = dx * dx + dz * dz;
    if (dSq < this.pushDistSq) {
      this.pushDistSq = dSq;
      this.pushDx = dx;
      this.pushDz = dz;
    }
  }

  private testClippedEdgeXZ(
    px: number,
    pz: number,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    minY: number,
    maxY: number
  ): void {
    // Clip segment (x0,y0,z0)-(x1,y1,z1) to vertical slab [minY, maxY]
    let t0 = 0;
    let t1 = 1;
    const dy = y1 - y0;
    if (Math.abs(dy) < 1e-6) {
      if (y0 < minY || y0 > maxY) return;
    } else {
      const invDy = 1.0 / dy;
      let a = (minY - y0) * invDy;
      let b = (maxY - y0) * invDy;
      if (a > b) {
        const tmp = a;
        a = b;
        b = tmp;
      }
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t0 > t1) return;
    }

    const sx0 = x0 + (x1 - x0) * t0;
    const sz0 = z0 + (z1 - z0) * t0;
    const sx1 = x0 + (x1 - x0) * t1;
    const sz1 = z0 + (z1 - z0) * t1;

    const ex = sx1 - sx0;
    const ez = sz1 - sz0;
    const lenSq = ex * ex + ez * ez;
    let s = 0;
    if (lenSq > 1e-8) {
      s = ((px - sx0) * ex + (pz - sz0) * ez) / lenSq;
      if (s < 0) s = 0;
      else if (s > 1) s = 1;
    }
    const qx = sx0 + ex * s;
    const qz = sz0 + ez * s;
    const dx = px - qx;
    const dz = pz - qz;
    const dSq = dx * dx + dz * dz;
    if (dSq < this.pushDistSq) {
      this.pushDistSq = dSq;
      this.pushDx = dx;
      this.pushDz = dz;
    }
  }

  private resolveCeilingTriMesh(state: MoveState, prevY: number, bodyHeight: number): void {
    const px = state.position.x;
    const pz = state.position.z;
    const c = Math.floor((px - this.gridMinX) * INV_CELL_SIZE);
    const r = Math.floor((pz - this.gridMinZ) * INV_CELL_SIZE);
    if (c < 0 || c >= this.gridCols || r < 0 || r >= this.gridRows) return;

    const cell = r * this.gridCols + c;
    const start = this.cellOffsets[cell];
    const end = this.cellOffsets[cell + 1];
    const prevHead = prevY + bodyHeight;
    const currHead = state.position.y + bodyHeight;

    for (let idx = start; idx < end; idx++) {
      const t = this.cellTris[idx];
      if (Math.abs(this.triNormals[t * 3 + 1]) <= 0.45) continue;
      if (this.triMaxY[t] < prevHead - 0.1 || this.triMinY[t] > currHead + 0.05) continue;

      const b = t * 9;
      const ax = this.triVerts[b];
      const ay = this.triVerts[b + 1];
      const az = this.triVerts[b + 2];
      const bx = this.triVerts[b + 3];
      const by = this.triVerts[b + 4];
      const bz = this.triVerts[b + 5];
      const cx = this.triVerts[b + 6];
      const cy = this.triVerts[b + 7];
      const cz = this.triVerts[b + 8];

      const v0x = cx - ax;
      const v0z = cz - az;
      const v1x = bx - ax;
      const v1z = bz - az;
      const v2x = px - ax;
      const v2z = pz - az;

      const dot00 = v0x * v0x + v0z * v0z;
      const dot01 = v0x * v1x + v0z * v1z;
      const dot02 = v0x * v2x + v0z * v2z;
      const dot11 = v1x * v1x + v1z * v1z;
      const dot12 = v1x * v2x + v1z * v2z;
      const denom = dot00 * dot11 - dot01 * dot01;
      if (Math.abs(denom) < 1e-9) continue;

      const inv = 1.0 / denom;
      const u = (dot11 * dot02 - dot01 * dot12) * inv;
      const v = (dot00 * dot12 - dot01 * dot02) * inv;
      if (u >= 0 && v >= 0 && u + v <= 1) {
        const ceilY = ay + u * (cy - ay) + v * (by - ay);
        if (prevHead <= ceilY + 0.15 && currHead > ceilY) {
          state.position.y = ceilY - bodyHeight;
          state.velocity.y = 0;
        }
      }
    }
  }

  private resolveHorizontalLegacy(state: MoveState, bodyHeight: number, axis: 'x' | 'z'): void {
    const px = state.position.x;
    const pz = state.position.z;
    const py = state.position.y;

    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (py + bodyHeight <= b.minY + 0.02 || py >= b.maxY - 0.02) continue;

      if (
        px + PLAYER_RADIUS > b.minX &&
        px - PLAYER_RADIUS < b.maxX &&
        pz + PLAYER_RADIUS > b.minZ &&
        pz - PLAYER_RADIUS < b.maxZ
      ) {
        const stepDiff = b.maxY - py;
        if (stepDiff > 0 && stepDiff <= STEP_UP_HEIGHT && state.velocity.y <= 0.5) {
          if (this.hasHeadroomLegacy(px, b.maxY, pz, bodyHeight, i)) {
            state.position.y = b.maxY;
            state.grounded = true;
            state.surface = b.surface;
            continue;
          }
        }

        if (axis === 'x') {
          const pushLeft = b.minX - (px + PLAYER_RADIUS);
          const pushRight = b.maxX - (px - PLAYER_RADIUS);
          state.position.x += Math.abs(pushLeft) < Math.abs(pushRight) ? pushLeft : pushRight;
          state.velocity.x = 0;
        } else {
          const pushBack = b.minZ - (pz + PLAYER_RADIUS);
          const pushFront = b.maxZ - (pz - PLAYER_RADIUS);
          state.position.z += Math.abs(pushBack) < Math.abs(pushFront) ? pushBack : pushFront;
          state.velocity.z = 0;
        }
      }
    }
  }

  private hasHeadroomLegacy(
    x: number,
    y: number,
    z: number,
    bodyHeight: number,
    ignoreIndex: number
  ): boolean {
    for (let i = 0; i < this.colliders.length; i++) {
      if (i === ignoreIndex) continue;
      const b = this.colliders[i];
      if (y + bodyHeight <= b.minY + 0.02 || y >= b.maxY - 0.02) continue;
      if (
        x + PLAYER_RADIUS > b.minX &&
        x - PLAYER_RADIUS < b.maxX &&
        z + PLAYER_RADIUS > b.minZ &&
        z - PLAYER_RADIUS < b.maxZ
      ) {
        return false;
      }
    }
    return true;
  }

  public raycastWorld(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    outHit: WorldRayHit
  ): boolean {
    if (this.useTriMesh) {
      return this.raycastTriMesh(origin, dir, maxDist, outHit);
    }
    return this.raycastLegacy(origin, dir, maxDist, outHit);
  }

  private raycastTriMesh(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    outHit: WorldRayHit
  ): boolean {
    let bestT = maxDist;
    let hitAny = false;
    let hitNx = 0;
    let hitNy = 1;
    let hitNz = 0;

    const ox = origin.x;
    const oy = origin.y;
    const oz = origin.z;
    const dx = dir.x;
    const dy = dir.y;
    const dz = dir.z;

    const stamp = ++this.currentStamp;

    // 2D Amanatides-Woo DDA grid traversal across XZ cells
    let c = Math.floor((ox - this.gridMinX) * INV_CELL_SIZE);
    let r = Math.floor((oz - this.gridMinZ) * INV_CELL_SIZE);

    const stepC = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepR = dz > 0 ? 1 : dz < 0 ? -1 : 0;

    const tDeltaX = Math.abs(dx) > 1e-7 ? CELL_SIZE / Math.abs(dx) : 1e9;
    const tDeltaZ = Math.abs(dz) > 1e-7 ? CELL_SIZE / Math.abs(dz) : 1e9;

    const nextGridX = this.gridMinX + (c + (dx > 0 ? 1 : 0)) * CELL_SIZE;
    const nextGridZ = this.gridMinZ + (r + (dz > 0 ? 1 : 0)) * CELL_SIZE;

    let tMaxX = Math.abs(dx) > 1e-7 ? (nextGridX - ox) / dx : 1e9;
    let tMaxZ = Math.abs(dz) > 1e-7 ? (nextGridZ - oz) / dz : 1e9;
    if (tMaxX < 0) tMaxX = 0;
    if (tMaxZ < 0) tMaxZ = 0;

    let tEntered = 0;
    const maxSteps = this.gridCols + this.gridRows + 4;

    for (let s = 0; s < maxSteps && tEntered <= bestT; s++) {
      if (c >= 0 && c < this.gridCols && r >= 0 && r < this.gridRows) {
        const cell = r * this.gridCols + c;
        const start = this.cellOffsets[cell];
        const end = this.cellOffsets[cell + 1];

        for (let idx = start; idx < end; idx++) {
          const tri = this.cellTris[idx];
          if (this.triStamp[tri] === stamp) continue;
          this.triStamp[tri] = stamp;

          const b = tri * 9;
          const ax = this.triVerts[b];
          const ay = this.triVerts[b + 1];
          const az = this.triVerts[b + 2];
          const e1x = this.triVerts[b + 3] - ax;
          const e1y = this.triVerts[b + 4] - ay;
          const e1z = this.triVerts[b + 5] - az;
          const e2x = this.triVerts[b + 6] - ax;
          const e2y = this.triVerts[b + 7] - ay;
          const e2z = this.triVerts[b + 8] - az;

          // Möller-Trumbore ray-triangle intersection (double-sided)
          const px = dy * e2z - dz * e2y;
          const py = dz * e2x - dx * e2z;
          const pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (Math.abs(det) < 1e-7) continue;

          const invDet = 1.0 / det;
          const tx = ox - ax;
          const ty = oy - ay;
          const tz = oz - az;
          const u = (tx * px + ty * py + tz * pz) * invDet;
          if (u < 0 || u > 1) continue;

          const qx = ty * e1z - tz * e1y;
          const qy = tz * e1x - tx * e1z;
          const qz = tx * e1y - ty * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * invDet;
          if (v < 0 || u + v > 1) continue;

          const tHit = (e2x * qx + e2y * qy + e2z * qz) * invDet;
          if (tHit >= 0 && tHit < bestT) {
            bestT = tHit;
            hitAny = true;
            const nBase = tri * 3;
            hitNx = this.triNormals[nBase];
            hitNy = this.triNormals[nBase + 1];
            hitNz = this.triNormals[nBase + 2];
            if (det < 0) {
              hitNx = -hitNx;
              hitNy = -hitNy;
              hitNz = -hitNz;
            }
          }
        }
      }

      if (tMaxX < tMaxZ) {
        tEntered = tMaxX;
        tMaxX += tDeltaX;
        c += stepC;
      } else {
        tEntered = tMaxZ;
        tMaxZ += tDeltaZ;
        r += stepR;
      }
      if (stepC === 0 && stepR === 0) break;
    }

    outHit.hit = hitAny;
    outHit.distance = bestT;
    if (hitAny) {
      outHit.point.set(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT);
      outHit.normal.set(hitNx, hitNy, hitNz);
      outHit.surface = Math.abs(hitNy) > 0.6 ? 'sand' : 'sandstone';
      outHit.penetrable = false;
    }
    return hitAny;
  }

  private raycastLegacy(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    outHit: WorldRayHit
  ): boolean {
    let bestT = maxDist;
    let hitAny = false;
    let nx = 0;
    let ny = 1;
    let nz = 0;
    let hitSurface: SurfaceMaterialType = 'sandstone';
    let hitPenetrable = false;

    const invX = Math.abs(dir.x) > 1e-6 ? 1 / dir.x : 1e9;
    const invY = Math.abs(dir.y) > 1e-6 ? 1 / dir.y : 1e9;
    const invZ = Math.abs(dir.z) > 1e-6 ? 1 / dir.z : 1e9;

    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      const tx1 = (b.minX - origin.x) * invX;
      const tx2 = (b.maxX - origin.x) * invX;
      let tmin = Math.min(tx1, tx2);
      let tmax = Math.max(tx1, tx2);
      let hitAxis = 0;
      let hitSign = tx1 < tx2 ? -1 : 1;

      const ty1 = (b.minY - origin.y) * invY;
      const ty2 = (b.maxY - origin.y) * invY;
      const tyMin = Math.min(ty1, ty2);
      const tyMax = Math.max(ty1, ty2);
      if (tyMin > tmin) {
        tmin = tyMin;
        hitAxis = 1;
        hitSign = ty1 < ty2 ? -1 : 1;
      }
      tmax = Math.min(tmax, tyMax);

      const tz1 = (b.minZ - origin.z) * invZ;
      const tz2 = (b.maxZ - origin.z) * invZ;
      const tzMin = Math.min(tz1, tz2);
      const tzMax = Math.max(tz1, tz2);
      if (tzMin > tmin) {
        tmin = tzMin;
        hitAxis = 2;
        hitSign = tz1 < tz2 ? -1 : 1;
      }
      tmax = Math.min(tmax, tzMax);

      if (tmax >= Math.max(0, tmin) && tmin >= 0 && tmin < bestT) {
        bestT = tmin;
        hitAny = true;
        nx = hitAxis === 0 ? hitSign : 0;
        ny = hitAxis === 1 ? hitSign : 0;
        nz = hitAxis === 2 ? hitSign : 0;
        hitSurface = b.surface;
        hitPenetrable = b.penetrable;
      }
    }

    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      const span = r.axis === 'x' ? r.maxX - r.minX : r.maxZ - r.minZ;
      const slope = (r.endY - r.startY) / Math.max(0.001, span);
      const denom = r.axis === 'x' ? dir.y - slope * dir.x : dir.y - slope * dir.z;
      if (Math.abs(denom) < 1e-5) continue;

      const baseCoord = r.axis === 'x' ? origin.x - r.minX : origin.z - r.minZ;
      const t = (r.startY + slope * baseCoord - origin.y) / denom;
      if (t >= 0 && t < bestT) {
        const hx = origin.x + dir.x * t;
        const hz = origin.z + dir.z * t;
        if (hx >= r.minX && hx <= r.maxX && hz >= r.minZ && hz <= r.maxZ) {
          bestT = t;
          hitAny = true;
          const nLen = Math.hypot(slope, 1);
          nx = r.axis === 'x' ? -slope / nLen : 0;
          ny = 1 / nLen;
          nz = r.axis === 'z' ? -slope / nLen : 0;
          hitSurface = r.surface;
          hitPenetrable = false;
        }
      }
    }

    outHit.hit = hitAny;
    outHit.distance = bestT;
    if (hitAny) {
      outHit.point.copy(origin).addScaledVector(dir, bestT);
      outHit.normal.set(nx, ny, nz);
      outHit.surface = hitSurface;
      outHit.penetrable = hitPenetrable;
    }
    return hitAny;
  }

  public hasLineOfSight(a: THREE.Vector3, b: THREE.Vector3, scratchHit: WorldRayHit): boolean {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.05) return true;
    const inv = 1 / dist;
    scratchHit.point.set(dx * inv, dy * inv, dz * inv); // temporary dir storage
    return !this.raycastWorld(a, scratchHit.point, dist - 0.12, scratchHit);
  }
}
