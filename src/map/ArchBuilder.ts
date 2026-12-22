import * as THREE from 'three';
import { MapMaterialKey } from '../textures/TextureAtlas';

export interface TaggedGeometry {
  material: MapMaterialKey;
  geometry: THREE.BufferGeometry;
}

export function finalizeGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (!nonIndexed.getAttribute('normal')) {
    nonIndexed.computeVertexNormals();
  }
  const pos = nonIndexed.getAttribute('position');
  if (!nonIndexed.getAttribute('uv')) {
    const uvs = new Float32Array(pos.count * 2);
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  if (!nonIndexed.getAttribute('color')) {
    const colors = new Float32Array(pos.count * 3);
    colors.fill(1.0);
    nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  return nonIndexed;
}

function pushTri(
  positions: number[],
  normals: number[],
  uvs: number[],
  ax: number,
  ay: number,
  az: number,
  au: number,
  av: number,
  bx: number,
  by: number,
  bz: number,
  bu: number,
  bv: number,
  cx: number,
  cy: number,
  cz: number,
  cu: number,
  cv: number,
  nx?: number,
  ny?: number,
  nz?: number
): void {
  positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  uvs.push(au, av, bu, bv, cu, cv);
  if (nx !== undefined && ny !== undefined && nz !== undefined) {
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  } else {
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let fnx = uy * vz - uz * vy;
    let fny = uz * vx - ux * vz;
    let fnz = ux * vy - uy * vx;
    const len = Math.hypot(fnx, fny, fnz) || 1;
    fnx /= len;
    fny /= len;
    fnz /= len;
    normals.push(fnx, fny, fnz, fnx, fny, fnz, fnx, fny, fnz);
  }
}

function pushQuad(
  positions: number[],
  normals: number[],
  uvs: number[],
  ax: number,
  ay: number,
  az: number,
  au: number,
  av: number,
  bx: number,
  by: number,
  bz: number,
  bu: number,
  bv: number,
  cx: number,
  cy: number,
  cz: number,
  cu: number,
  cv: number,
  dx: number,
  dy: number,
  dz: number,
  du: number,
  dv: number,
  nx?: number,
  ny?: number,
  nz?: number
): void {
  // CCW quad A -> B -> C and A -> C -> D
  pushTri(positions, normals, uvs, ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv, nx, ny, nz);
  pushTri(positions, normals, uvs, ax, ay, az, au, av, cx, cy, cz, cu, cv, dx, dy, dz, du, dv, nx, ny, nz);
}

function buildGeometryFromArrays(
  positions: number[],
  normals: number[],
  uvs: number[]
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const colors = new Float32Array((positions.length / 3) * 3);
  colors.fill(1.0);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

export interface BoxBuildOptions {
  uvScale?: number;
  fitUnitUV?: boolean;
  subdivideStep?: number;
  skipTop?: boolean;
  skipBottom?: boolean;
  rotY?: number;
}

export function createWorldBoxGeometry(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  opts: BoxBuildOptions = {}
): THREE.BufferGeometry {
  const uvScale = opts.uvScale ?? 0.32;
  const fitUnit = opts.fitUnitUV ?? false;
  const step = opts.subdivideStep ?? 3.2;

  const w = maxX - minX;
  const h = maxY - minY;
  const d = maxZ - minZ;

  const segX = fitUnit ? 1 : Math.max(1, Math.min(12, Math.ceil(w / step)));
  const segY = fitUnit ? 1 : Math.max(1, Math.min(8, Math.ceil(h / step)));
  const segZ = fitUnit ? 1 : Math.max(1, Math.min(12, Math.ceil(d / step)));

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const getU = (dist: number, total: number) => (fitUnit ? dist / Math.max(1e-5, total) : dist * uvScale);

  // +Y top
  if (!opts.skipTop) {
    for (let ix = 0; ix < segX; ix++) {
      const x0 = minX + (w * ix) / segX;
      const x1 = minX + (w * (ix + 1)) / segX;
      for (let iz = 0; iz < segZ; iz++) {
        const z0 = minZ + (d * iz) / segZ;
        const z1 = minZ + (d * (iz + 1)) / segZ;
        pushQuad(
          positions, normals, uvs,
          x0, maxY, z1, getU(x0 - minX, w), getU(z1 - minZ, d),
          x1, maxY, z1, getU(x1 - minX, w), getU(z1 - minZ, d),
          x1, maxY, z0, getU(x1 - minX, w), getU(z0 - minZ, d),
          x0, maxY, z0, getU(x0 - minX, w), getU(z0 - minZ, d),
          0, 1, 0
        );
      }
    }
  }

  // -Y bottom
  if (!opts.skipBottom) {
    for (let ix = 0; ix < segX; ix++) {
      const x0 = minX + (w * ix) / segX;
      const x1 = minX + (w * (ix + 1)) / segX;
      for (let iz = 0; iz < segZ; iz++) {
        const z0 = minZ + (d * iz) / segZ;
        const z1 = minZ + (d * (iz + 1)) / segZ;
        pushQuad(
          positions, normals, uvs,
          x0, minY, z0, getU(x0 - minX, w), getU(z0 - minZ, d),
          x1, minY, z0, getU(x1 - minX, w), getU(z0 - minZ, d),
          x1, minY, z1, getU(x1 - minX, w), getU(z1 - minZ, d),
          x0, minY, z1, getU(x0 - minX, w), getU(z1 - minZ, d),
          0, -1, 0
        );
      }
    }
  }

  // +Z front
  for (let ix = 0; ix < segX; ix++) {
    const x0 = minX + (w * ix) / segX;
    const x1 = minX + (w * (ix + 1)) / segX;
    for (let iy = 0; iy < segY; iy++) {
      const y0 = minY + (h * iy) / segY;
      const y1 = minY + (h * (iy + 1)) / segY;
      pushQuad(
        positions, normals, uvs,
        x0, y0, maxZ, getU(x0 - minX, w), getU(y0 - minY, h),
        x1, y0, maxZ, getU(x1 - minX, w), getU(y0 - minY, h),
        x1, y1, maxZ, getU(x1 - minX, w), getU(y1 - minY, h),
        x0, y1, maxZ, getU(x0 - minX, w), getU(y1 - minY, h),
        0, 0, 1
      );
    }
  }

  // -Z back
  for (let ix = 0; ix < segX; ix++) {
    const x0 = minX + (w * ix) / segX;
    const x1 = minX + (w * (ix + 1)) / segX;
    for (let iy = 0; iy < segY; iy++) {
      const y0 = minY + (h * iy) / segY;
      const y1 = minY + (h * (iy + 1)) / segY;
      pushQuad(
        positions, normals, uvs,
        x1, y0, minZ, getU(maxX - x1, w), getU(y0 - minY, h),
        x0, y0, minZ, getU(maxX - x0, w), getU(y0 - minY, h),
        x0, y1, minZ, getU(maxX - x0, w), getU(y1 - minY, h),
        x1, y1, minZ, getU(maxX - x1, w), getU(y1 - minY, h),
        0, 0, -1
      );
    }
  }

  // +X right
  for (let iz = 0; iz < segZ; iz++) {
    const z0 = minZ + (d * iz) / segZ;
    const z1 = minZ + (d * (iz + 1)) / segZ;
    for (let iy = 0; iy < segY; iy++) {
      const y0 = minY + (h * iy) / segY;
      const y1 = minY + (h * (iy + 1)) / segY;
      pushQuad(
        positions, normals, uvs,
        maxX, y0, z1, getU(maxZ - z1, d), getU(y0 - minY, h),
        maxX, y0, z0, getU(maxZ - z0, d), getU(y0 - minY, h),
        maxX, y1, z0, getU(maxZ - z0, d), getU(y1 - minY, h),
        maxX, y1, z1, getU(maxZ - z1, d), getU(y1 - minY, h),
        1, 0, 0
      );
    }
  }

  // -X left
  for (let iz = 0; iz < segZ; iz++) {
    const z0 = minZ + (d * iz) / segZ;
    const z1 = minZ + (d * (iz + 1)) / segZ;
    for (let iy = 0; iy < segY; iy++) {
      const y0 = minY + (h * iy) / segY;
      const y1 = minY + (h * (iy + 1)) / segY;
      pushQuad(
        positions, normals, uvs,
        minX, y0, z0, getU(z0 - minZ, d), getU(y0 - minY, h),
        minX, y0, z1, getU(z1 - minZ, d), getU(y0 - minY, h),
        minX, y1, z1, getU(z1 - minZ, d), getU(y1 - minY, h),
        minX, y1, z0, getU(z0 - minZ, d), getU(y1 - minY, h),
        -1, 0, 0
      );
    }
  }

  const geo = buildGeometryFromArrays(positions, normals, uvs);
  if (opts.rotY) {
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    geo.translate(-cx, -cy, -cz);
    geo.rotateY(opts.rotY);
    geo.translate(cx, cy, cz);
  }
  return geo;
}

export function createRampGeometry(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  axis: 'x' | 'z',
  startY: number,
  endY: number,
  baseBottomY: number,
  uvScale = 0.34,
  step = 2.5
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const w = maxX - minX;
  const d = maxZ - minZ;
  const segX = Math.max(1, Math.min(10, Math.ceil(w / step)));
  const segZ = Math.max(1, Math.min(10, Math.ceil(d / step)));

  const yAt = (x: number, z: number): number => {
    const t = axis === 'x' ? (x - minX) / Math.max(1e-5, w) : (z - minZ) / Math.max(1e-5, d);
    return startY + (endY - startY) * t;
  };

  // Top sloped surface
  for (let ix = 0; ix < segX; ix++) {
    const x0 = minX + (w * ix) / segX;
    const x1 = minX + (w * (ix + 1)) / segX;
    for (let iz = 0; iz < segZ; iz++) {
      const z0 = minZ + (d * iz) / segZ;
      const z1 = minZ + (d * (iz + 1)) / segZ;
      pushQuad(
        positions, normals, uvs,
        x0, yAt(x0, z1), z1, x0 * uvScale, z1 * uvScale,
        x1, yAt(x1, z1), z1, x1 * uvScale, z1 * uvScale,
        x1, yAt(x1, z0), z0, x1 * uvScale, z0 * uvScale,
        x0, yAt(x0, z0), z0, x0 * uvScale, z0 * uvScale
      );
    }
  }

  // Side skirts down to baseBottomY
  for (let ix = 0; ix < segX; ix++) {
    const x0 = minX + (w * ix) / segX;
    const x1 = minX + (w * (ix + 1)) / segX;
    // +Z side
    pushQuad(
      positions, normals, uvs,
      x0, baseBottomY, maxZ, x0 * uvScale, baseBottomY * uvScale,
      x1, baseBottomY, maxZ, x1 * uvScale, baseBottomY * uvScale,
      x1, yAt(x1, maxZ), maxZ, x1 * uvScale, yAt(x1, maxZ) * uvScale,
      x0, yAt(x0, maxZ), maxZ, x0 * uvScale, yAt(x0, maxZ) * uvScale,
      0, 0, 1
    );
    // -Z side
    pushQuad(
      positions, normals, uvs,
      x1, baseBottomY, minZ, x1 * uvScale, baseBottomY * uvScale,
      x0, baseBottomY, minZ, x0 * uvScale, baseBottomY * uvScale,
      x0, yAt(x0, minZ), minZ, x0 * uvScale, yAt(x0, minZ) * uvScale,
      x1, yAt(x1, minZ), minZ, x1 * uvScale, yAt(x1, minZ) * uvScale,
      0, 0, -1
    );
  }

  for (let iz = 0; iz < segZ; iz++) {
    const z0 = minZ + (d * iz) / segZ;
    const z1 = minZ + (d * (iz + 1)) / segZ;
    // +X side
    pushQuad(
      positions, normals, uvs,
      maxX, baseBottomY, z1, z1 * uvScale, baseBottomY * uvScale,
      maxX, baseBottomY, z0, z0 * uvScale, baseBottomY * uvScale,
      maxX, yAt(maxX, z0), z0, z0 * uvScale, yAt(maxX, z0) * uvScale,
      maxX, yAt(maxX, z1), z1, z1 * uvScale, yAt(maxX, z1) * uvScale,
      1, 0, 0
    );
    // -X side
    pushQuad(
      positions, normals, uvs,
      minX, baseBottomY, z0, z0 * uvScale, baseBottomY * uvScale,
      minX, baseBottomY, z1, z1 * uvScale, baseBottomY * uvScale,
      minX, yAt(minX, z1), z1, z1 * uvScale, yAt(minX, z1) * uvScale,
      minX, yAt(minX, z0), z0, z0 * uvScale, yAt(minX, z0) * uvScale,
      -1, 0, 0
    );
  }

  return buildGeometryFromArrays(positions, normals, uvs);
}

export interface BarrelVaultArchOptions {
  centerX: number;
  baseY: number;
  centerZ: number;
  openWidth: number;
  pierWidth: number;
  depth: number;
  springHeight: number;
  archHeight: number;
  topY: number;
  axis: 'x' | 'z'; // 'z' = passage runs along Z (arch faces Z), 'x' = passage runs along X
  segments?: number;
  voussoirCount?: number;
  wallMaterial?: MapMaterialKey;
  trimMaterial?: MapMaterialKey;
}

export function createBarrelVaultArch(opts: BarrelVaultArchOptions): TaggedGeometry[] {
  const segs = opts.segments ?? 12;
  const vCount = opts.voussoirCount ?? 11;
  const wallMat = opts.wallMaterial ?? 'sandstone';
  const trimMat = opts.trimMaterial ?? 'sandstone';
  const uvScale = 0.3;

  const rx = opts.openWidth * 0.5;
  const ry = opts.archHeight;
  const springY = opts.baseY + opts.springHeight;
  const halfDepth = opts.depth * 0.5;
  const outerHalfSpan = rx + opts.pierWidth;

  const wallPos: number[] = [];
  const wallNorm: number[] = [];
  const wallUv: number[] = [];

  const trimPos: number[] = [];
  const trimNorm: number[] = [];
  const trimUv: number[] = [];

  // Helper transforms local (u = span, y = height, w = depth) into world (x, y, z)
  const toWorld = (u: number, y: number, w: number): [number, number, number] => {
    if (opts.axis === 'z') {
      return [opts.centerX + u, y, opts.centerZ + w];
    }
    return [opts.centerX + w, y, opts.centerZ + u];
  };

  // Build radial curved barrel-vault soffit & front/back spandrels
  for (let i = 0; i < segs; i++) {
    const a0 = (Math.PI * i) / segs;
    const a1 = (Math.PI * (i + 1)) / segs;
    // Go from left (-rx) to right (+rx): cos(PI - a) = -cos(a)
    const u0 = -Math.cos(a0) * rx;
    const y0 = springY + Math.sin(a0) * ry;
    const u1 = -Math.cos(a1) * rx;
    const y1 = springY + Math.sin(a1) * ry;

    // Inner curved soffit face (normals pointing inward toward arch center)
    const [s0x, s0y, s0z] = toWorld(u0, y0, -halfDepth);
    const [s1x, s1y, s1z] = toWorld(u0, y0, halfDepth);
    const [s2x, s2y, s2z] = toWorld(u1, y1, halfDepth);
    const [s3x, s3y, s3z] = toWorld(u1, y1, -halfDepth);

    const su0 = (i / segs) * Math.PI * rx * uvScale;
    const su1 = ((i + 1) / segs) * Math.PI * rx * uvScale;
    const sv0 = -halfDepth * uvScale;
    const sv1 = halfDepth * uvScale;

    if (opts.axis === 'z') {
      pushQuad(
        wallPos, wallNorm, wallUv,
        s0x, s0y, s0z, su0, sv0,
        s3x, s3y, s3z, su1, sv0,
        s2x, s2y, s2z, su1, sv1,
        s1x, s1y, s1z, su0, sv1
      );
    } else {
      pushQuad(
        wallPos, wallNorm, wallUv,
        s0x, s0y, s0z, su0, sv0,
        s1x, s1y, s1z, su0, sv1,
        s2x, s2y, s2z, su1, sv1,
        s3x, s3y, s3z, su1, sv0
      );
    }

    // Spandrel wall above each arch segment up to topY (front & back faces)
    const topU0 = (u0 / rx) * outerHalfSpan;
    const topU1 = (u1 / rx) * outerHalfSpan;

    // Front face (+halfDepth)
    const [f0x, f0y, f0z] = toWorld(u0, y0, halfDepth);
    const [f1x, f1y, f1z] = toWorld(u1, y1, halfDepth);
    const [f2x, f2y, f2z] = toWorld(topU1, opts.topY, halfDepth);
    const [f3x, f3y, f3z] = toWorld(topU0, opts.topY, halfDepth);
    if (opts.axis === 'z') {
      pushQuad(
        wallPos, wallNorm, wallUv,
        f0x, f0y, f0z, u0 * uvScale, y0 * uvScale,
        f1x, f1y, f1z, u1 * uvScale, y1 * uvScale,
        f2x, f2y, f2z, topU1 * uvScale, opts.topY * uvScale,
        f3x, f3y, f3z, topU0 * uvScale, opts.topY * uvScale,
        0, 0, 1
      );
    } else {
      pushQuad(
        wallPos, wallNorm, wallUv,
        f1x, f1y, f1z, u1 * uvScale, y1 * uvScale,
        f0x, f0y, f0z, u0 * uvScale, y0 * uvScale,
        f3x, f3y, f3z, topU0 * uvScale, opts.topY * uvScale,
        f2x, f2y, f2z, topU1 * uvScale, opts.topY * uvScale,
        1, 0, 0
      );
    }

    // Back face (-halfDepth)
    const [b0x, b0y, b0z] = toWorld(u0, y0, -halfDepth);
    const [b1x, b1y, b1z] = toWorld(u1, y1, -halfDepth);
    const [b2x, b2y, b2z] = toWorld(topU1, opts.topY, -halfDepth);
    const [b3x, b3y, b3z] = toWorld(topU0, opts.topY, -halfDepth);
    if (opts.axis === 'z') {
      pushQuad(
        wallPos, wallNorm, wallUv,
        b1x, b1y, b1z, u1 * uvScale, y1 * uvScale,
        b0x, b0y, b0z, u0 * uvScale, y0 * uvScale,
        b3x, b3y, b3z, topU0 * uvScale, opts.topY * uvScale,
        b2x, b2y, b2z, topU1 * uvScale, opts.topY * uvScale,
        0, 0, -1
      );
    } else {
      pushQuad(
        wallPos, wallNorm, wallUv,
        b0x, b0y, b0z, u0 * uvScale, y0 * uvScale,
        b1x, b1y, b1z, u1 * uvScale, y1 * uvScale,
        b2x, b2y, b2z, topU1 * uvScale, opts.topY * uvScale,
        b3x, b3y, b3z, topU0 * uvScale, opts.topY * uvScale,
        -1, 0, 0
      );
    }
  }

  // Left & right side spandrel triangles filling piers between springY and topY
  const fillPierSpandrel = (sideSign: -1 | 1) => {
    const innerU = sideSign * rx;
    const outerU = sideSign * outerHalfSpan;
    for (const faceSign of [-1, 1] as const) {
      const w = faceSign * halfDepth;
      const [p0x, p0y, p0z] = toWorld(innerU, springY, w);
      const [p1x, p1y, p1z] = toWorld(outerU, springY, w);
      const [p2x, p2y, p2z] = toWorld(outerU, opts.topY, w);
      const flip = (opts.axis === 'z' ? 1 : -1) * sideSign * faceSign < 0;
      if (flip) {
        pushTri(
          wallPos, wallNorm, wallUv,
          p0x, p0y, p0z, innerU * uvScale, springY * uvScale,
          p2x, p2y, p2z, outerU * uvScale, opts.topY * uvScale,
          p1x, p1y, p1z, outerU * uvScale, springY * uvScale
        );
      } else {
        pushTri(
          wallPos, wallNorm, wallUv,
          p0x, p0y, p0z, innerU * uvScale, springY * uvScale,
          p1x, p1y, p1z, outerU * uvScale, springY * uvScale,
          p2x, p2y, p2z, outerU * uvScale, opts.topY * uvScale
        );
      }
    }
  };
  fillPierSpandrel(-1);
  fillPierSpandrel(1);

  // Top cap & outer vertical walls
  const [t0x, t0y, t0z] = toWorld(-outerHalfSpan, opts.topY, halfDepth);
  const [t1x, t1y, t1z] = toWorld(outerHalfSpan, opts.topY, halfDepth);
  const [t2x, t2y, t2z] = toWorld(outerHalfSpan, opts.topY, -halfDepth);
  const [t3x, t3y, t3z] = toWorld(-outerHalfSpan, opts.topY, -halfDepth);
  if (opts.axis === 'z') {
    pushQuad(
      wallPos, wallNorm, wallUv,
      t0x, t0y, t0z, -outerHalfSpan * uvScale, halfDepth * uvScale,
      t1x, t1y, t1z, outerHalfSpan * uvScale, halfDepth * uvScale,
      t2x, t2y, t2z, outerHalfSpan * uvScale, -halfDepth * uvScale,
      t3x, t3y, t3z, -outerHalfSpan * uvScale, -halfDepth * uvScale,
      0, 1, 0
    );
  } else {
    pushQuad(
      wallPos, wallNorm, wallUv,
      t3x, t3y, t3z, -outerHalfSpan * uvScale, -halfDepth * uvScale,
      t2x, t2y, t2z, -outerHalfSpan * uvScale, halfDepth * uvScale,
      t1x, t1y, t1z, outerHalfSpan * uvScale, halfDepth * uvScale,
      t0x, t0y, t0z, outerHalfSpan * uvScale, -halfDepth * uvScale,
      0, 1, 0
    );
  }

  // Radial stone voussoir wedge blocks around front and back arch rims
  const centerIdx = Math.floor(vCount / 2);
  for (let i = 0; i < vCount; i++) {
    const isKeystone = i === centerIdx;
    const gap = 0.012;
    const a0 = (Math.PI * i) / vCount + gap;
    const a1 = (Math.PI * (i + 1)) / vCount - gap;
    const thick = isKeystone ? 0.44 : 0.34;
    const protrude = isKeystone ? 0.12 : 0.08;

    const iu0 = -Math.cos(a0) * (rx - 0.02);
    const iy0 = springY + Math.sin(a0) * (ry - 0.02);
    const iu1 = -Math.cos(a1) * (rx - 0.02);
    const iy1 = springY + Math.sin(a1) * (ry - 0.02);

    const ou0 = -Math.cos(a0) * (rx + thick);
    const oy0 = springY + Math.sin(a0) * (ry + thick);
    const ou1 = -Math.cos(a1) * (rx + thick);
    const oy1 = springY + Math.sin(a1) * (ry + thick);

    for (const side of [-1, 1] as const) {
      const wIn = side * (halfDepth - 0.02);
      const wOut = side * (halfDepth + protrude);

      // Front/outer face of voussoir
      const [va0, vb0, vc0] = toWorld(iu0, iy0, wOut);
      const [va1, vb1, vc1] = toWorld(iu1, iy1, wOut);
      const [va2, vb2, vc2] = toWorld(ou1, oy1, wOut);
      const [va3, vb3, vc3] = toWorld(ou0, oy0, wOut);

      const frontNormalFlip = (opts.axis === 'z' ? side : -side) < 0;
      if (!frontNormalFlip) {
        pushQuad(trimPos, trimNorm, trimUv, va0, vb0, vc0, 0, 0, va1, vb1, vc1, 1, 0, va2, vb2, vc2, 1, 1, va3, vb3, vc3, 0, 1);
      } else {
        pushQuad(trimPos, trimNorm, trimUv, va1, vb1, vc1, 1, 0, va0, vb0, vc0, 0, 0, va3, vb3, vc3, 0, 1, va2, vb2, vc2, 1, 1);
      }

      // Outer arc edge of voussoir
      const [oa0, ob0, oc0] = toWorld(ou0, oy0, wIn);
      const [oa1, ob1, oc1] = toWorld(ou1, oy1, wIn);
      if (!frontNormalFlip) {
        pushQuad(trimPos, trimNorm, trimUv, va3, vb3, vc3, 0, 0, va2, vb2, vc2, 1, 0, oa1, ob1, oc1, 1, 1, oa0, ob0, oc0, 0, 1);
      } else {
        pushQuad(trimPos, trimNorm, trimUv, oa0, ob0, oc0, 0, 1, oa1, ob1, oc1, 1, 1, va2, vb2, vc2, 1, 0, va3, vb3, vc3, 0, 0);
      }

      // Inner soffit rim of voussoir
      const [ia0, ib0, ic0] = toWorld(iu0, iy0, wIn);
      const [ia1, ib1, ic1] = toWorld(iu1, iy1, wIn);
      if (!frontNormalFlip) {
        pushQuad(trimPos, trimNorm, trimUv, ia0, ib0, ic0, 0, 0, ia1, ib1, ic1, 1, 0, va1, vb1, vc1, 1, 1, va0, vb0, vc0, 0, 1);
      } else {
        pushQuad(trimPos, trimNorm, trimUv, va0, vb0, vc0, 0, 1, va1, vb1, vc1, 1, 1, ia1, ib1, ic1, 1, 0, ia0, ib0, ic0, 0, 0);
      }
    }
  }

  // Left & Right solid piers below springY
  const buildPier = (u0: number, u1: number) => {
    const pMinU = Math.min(u0, u1);
    const pMaxU = Math.max(u0, u1);
    const pierGeo =
      opts.axis === 'z'
        ? createWorldBoxGeometry(
            opts.centerX + pMinU,
            opts.baseY,
            opts.centerZ - halfDepth,
            opts.centerX + pMaxU,
            springY,
            opts.centerZ + halfDepth,
            { uvScale }
          )
        : createWorldBoxGeometry(
            opts.centerX - halfDepth,
            opts.baseY,
            opts.centerZ + pMinU,
            opts.centerX + halfDepth,
            springY,
            opts.centerZ + pMaxU,
            { uvScale }
          );
    const pPos = pierGeo.getAttribute('position');
    const pNorm = pierGeo.getAttribute('normal');
    const pUv = pierGeo.getAttribute('uv');
    for (let k = 0; k < pPos.count; k++) {
      wallPos.push(pPos.getX(k), pPos.getY(k), pPos.getZ(k));
      wallNorm.push(pNorm.getX(k), pNorm.getY(k), pNorm.getZ(k));
      wallUv.push(pUv.getX(k), pUv.getY(k));
    }
    pierGeo.dispose();
  };

  if (opts.pierWidth > 0.01) {
    buildPier(-outerHalfSpan, -rx);
    buildPier(rx, outerHalfSpan);
  }

  const out: TaggedGeometry[] = [
    { material: wallMat, geometry: buildGeometryFromArrays(wallPos, wallNorm, wallUv) },
  ];
  if (trimPos.length > 0) {
    out.push({ material: trimMat, geometry: buildGeometryFromArrays(trimPos, trimNorm, trimUv) });
  }
  return out;
}

export interface OctagonalDomeOptions {
  centerX: number;
  baseY: number;
  centerZ: number;
  radius: number;
  drumHeight: number;
  domeHeight: number;
  sides?: number;
  plinthHeight?: number;
}

export function createOctagonalDome(opts: OctagonalDomeOptions): TaggedGeometry[] {
  const sides = opts.sides ?? 8;
  const plinthHeight = opts.plinthHeight ?? 0.42;
  const plinthHalf = opts.radius * 1.14;

  // Solid square sandstone parapet plinth grounded flush onto supporting roof
  const plinthGeo = createWorldBoxGeometry(
    opts.centerX - plinthHalf,
    opts.baseY,
    opts.centerZ - plinthHalf,
    opts.centerX + plinthHalf,
    opts.baseY + plinthHeight,
    opts.centerZ + plinthHalf,
    { uvScale: 0.3, subdivideStep: 3.0, skipBottom: true }
  );

  const drumBaseY = opts.baseY + plinthHeight;
  const drumGeo = finalizeGeometry(
    new THREE.CylinderGeometry(opts.radius * 1.03, opts.radius * 1.08, opts.drumHeight, sides, 1, false)
  );
  drumGeo.translate(opts.centerX, drumBaseY + opts.drumHeight * 0.5, opts.centerZ);

  // Hemispherical faceted dome built manually for clean UVs and scaled height
  const rings = 6;
  const domePos: number[] = [];
  const domeNorm: number[] = [];
  const domeUv: number[] = [];
  const domeBaseY = drumBaseY + opts.drumHeight;

  for (let r = 0; r < rings; r++) {
    const phi0 = (Math.PI * 0.5 * r) / rings;
    const phi1 = (Math.PI * 0.5 * (r + 1)) / rings;
    const rad0 = Math.cos(phi0) * opts.radius;
    const rad1 = Math.cos(phi1) * opts.radius;
    const y0 = domeBaseY + Math.sin(phi0) * opts.domeHeight;
    const y1 = domeBaseY + Math.sin(phi1) * opts.domeHeight;

    for (let s = 0; s < sides; s++) {
      const th0 = (Math.PI * 2 * s) / sides + Math.PI / sides;
      const th1 = (Math.PI * 2 * (s + 1)) / sides + Math.PI / sides;

      const x00 = opts.centerX + Math.cos(th0) * rad0;
      const z00 = opts.centerZ + Math.sin(th0) * rad0;
      const x10 = opts.centerX + Math.cos(th1) * rad0;
      const z10 = opts.centerZ + Math.sin(th1) * rad0;
      const x11 = opts.centerX + Math.cos(th1) * rad1;
      const z11 = opts.centerZ + Math.sin(th1) * rad1;
      const x01 = opts.centerX + Math.cos(th0) * rad1;
      const z01 = opts.centerZ + Math.sin(th0) * rad1;

      const u0 = s / sides;
      const u1 = (s + 1) / sides;
      const v0 = r / rings;
      const v1 = (r + 1) / rings;

      if (r < rings - 1) {
        pushQuad(
          domePos, domeNorm, domeUv,
          x10, y0, z10, u1, v0,
          x00, y0, z00, u0, v0,
          x01, y1, z01, u0, v1,
          x11, y1, z11, u1, v1
        );
      } else {
        pushTri(
          domePos, domeNorm, domeUv,
          x10, y0, z10, u1, v0,
          x00, y0, z00, u0, v0,
          opts.centerX, domeBaseY + opts.domeHeight, opts.centerZ, (u0 + u1) * 0.5, 1
        );
      }
    }
  }

  // Finial collar at apex
  const finial = finalizeGeometry(new THREE.CylinderGeometry(0.14, 0.28, 0.42, sides));
  finial.translate(opts.centerX, domeBaseY + opts.domeHeight + 0.16, opts.centerZ);

  return [
    { material: 'sandstone', geometry: plinthGeo },
    { material: 'frieze', geometry: drumGeo },
    { material: 'dome', geometry: buildGeometryFromArrays(domePos, domeNorm, domeUv) },
    { material: 'sandstone', geometry: finial },
  ];
}

export interface FriezeCapOptions {
  outsetMinX?: number;
  outsetMaxX?: number;
  outsetMinZ?: number;
  outsetMaxZ?: number;
  copingOutset?: number;
  raiseCoping?: boolean;
}

export function createFriezeCap(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  topY: number,
  height = 0.45,
  opts: FriezeCapOptions = {}
): TaggedGeometry[] {
  const bMinX = minX - (opts.outsetMinX ?? 0);
  const bMaxX = maxX + (opts.outsetMaxX ?? 0);
  const bMinZ = minZ - (opts.outsetMinZ ?? 0);
  const bMaxZ = maxZ + (opts.outsetMaxZ ?? 0);

  const raise = opts.raiseCoping ?? true;
  const copingThick = 0.08;
  const bandTopY = raise ? topY - 0.02 : topY - copingThick;
  const copingBottomY = bandTopY;
  const copingTopY = raise ? topY + 0.06 : topY;
  const cOut = opts.copingOutset ?? 0.04;

  // Carved frieze trim band below coping lip
  const bandGeo = createWorldBoxGeometry(bMinX, topY - height, bMinZ, bMaxX, bandTopY, bMaxZ, {
    fitUnitUV: false,
    uvScale: 0.45,
    subdivideStep: 3.0,
    skipTop: true,
  });

  // Coping stone cap (proud only on outset edges when specified, or cOut around exposed perimeter)
  const cMinX = bMinX - (opts.outsetMinX !== undefined && opts.outsetMinX === 0 ? 0 : cOut);
  const cMaxX = bMaxX + (opts.outsetMaxX !== undefined && opts.outsetMaxX === 0 ? 0 : cOut);
  const cMinZ = bMinZ - (opts.outsetMinZ !== undefined && opts.outsetMinZ === 0 ? 0 : cOut);
  const cMaxZ = bMaxZ + (opts.outsetMaxZ !== undefined && opts.outsetMaxZ === 0 ? 0 : cOut);

  const copingGeo = createWorldBoxGeometry(
    cMinX,
    copingBottomY,
    cMinZ,
    cMaxX,
    copingTopY,
    cMaxZ,
    { uvScale: 0.35, subdivideStep: 3.0 }
  );
  return [
    { material: 'frieze', geometry: bandGeo },
    { material: 'sandstone', geometry: copingGeo },
  ];
}

export interface RecessedWindowOptions {
  x: number;
  y: number; // Sill height
  z: number;
  width: number;
  height: number;
  facing: '+x' | '-x' | '+z' | '-z';
  inset?: number; // Default 0.35m per prompt
}

export function createRecessedWindow(opts: RecessedWindowOptions): TaggedGeometry[] {
  const inset = opts.inset ?? 0.35;
  const hw = opts.width * 0.5;
  const frameT = 0.14;
  const out: TaggedGeometry[] = [];

  const placeBox = (
    uMin: number,
    vMin: number,
    wMin: number,
    uMax: number,
    vMax: number,
    wMax: number,
    mat: MapMaterialKey,
    fitUnit = false
  ) => {
    let minX = 0, maxX = 0, minZ = 0, maxZ = 0;
    const minY = opts.y + vMin;
    const maxY = opts.y + vMax;
    if (opts.facing === '+z') {
      minX = opts.x + uMin;
      maxX = opts.x + uMax;
      minZ = opts.z + wMin;
      maxZ = opts.z + wMax;
    } else if (opts.facing === '-z') {
      minX = opts.x - uMax;
      maxX = opts.x - uMin;
      minZ = opts.z - wMax;
      maxZ = opts.z - wMin;
    } else if (opts.facing === '+x') {
      minX = opts.x + wMin;
      maxX = opts.x + wMax;
      minZ = opts.z - uMax;
      maxZ = opts.z - uMin;
    } else {
      minX = opts.x - wMax;
      maxX = opts.x - wMin;
      minZ = opts.z + uMin;
      maxZ = opts.z + uMax;
    }
    out.push({
      material: mat,
      geometry: createWorldBoxGeometry(minX, minY, minZ, maxX, maxY, maxZ, {
        fitUnitUV: fitUnit,
        uvScale: 0.4,
      }),
    });
  };

  // Protruding sandstone casing creating 0.32m recessed shadow reveal in front of wall face
  placeBox(-hw - frameT, -frameT, 0.01, hw + frameT, 0, inset, 'sandstone'); // Sill
  placeBox(-hw - frameT, 0, 0.01, -hw, opts.height, inset, 'sandstone'); // Left jamb
  placeBox(hw, 0, 0.01, hw + frameT, opts.height, inset, 'sandstone'); // Right jamb
  placeBox(-hw - frameT, opts.height, 0.01, hw + frameT, opts.height + frameT * 1.4, inset, 'sandstone'); // Arched hood cap

  // Recessed dark shutter panel clearly visible inside the 3D window casing
  placeBox(-hw, 0, 0.01, hw, opts.height, 0.07, 'window_shutter', true);

  return out;
}

export interface StratifiedRockOptions {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  baseY: number;
  peakY: number;
  seed?: number;
}

export function createStratifiedRockCliff(opts: StratifiedRockOptions): THREE.BufferGeometry {
  const seed = opts.seed ?? 42;
  const layers = 5;
  const segX = Math.max(4, Math.ceil((opts.maxX - opts.minX) / 2.6));
  const segZ = Math.max(3, Math.ceil((opts.maxZ - opts.minZ) / 2.4));

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const hash = (ix: number, iy: number, iz: number) => {
    let h = (ix * 374761393 + iy * 668265263 + iz * 1442695041 + seed * 911) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5;
  };

  const w = opts.maxX - opts.minX;
  const d = opts.maxZ - opts.minZ;
  const hTotal = opts.peakY - opts.baseY;

  // Build stepped stratified rock terraces tapering toward peakY
  for (let l = 0; l < layers; l++) {
    const t0 = l / layers;
    const t1 = (l + 1) / layers;
    const y0 = opts.baseY + t0 * hTotal;
    const y1 = opts.baseY + t1 * hTotal;
    const insetZ = t0 * (d * 0.36);

    const gridW = segX + 1;
    const gridD = segZ + 1;

    const getPt = (ix: number, iz: number, top: boolean): [number, number, number] => {
      const fx = ix / segX;
      const fz = iz / segZ;
      const layerFrac = top ? t1 : t0;
      const jitterX = ix === 0 || ix === segX ? 0 : hash(ix, l + (top ? 1 : 0), iz) * 0.65;
      const jitterZ = hash(ix + 11, l + (top ? 1 : 0), iz + 7) * 0.55;
      const jitterY = top ? hash(ix + 3, l + 19, iz + 5) * 0.28 : 0;
      const px = opts.minX + fx * w + jitterX;
      const pz = opts.minZ + fz * (d - insetZ) + jitterZ;
      const py = (top ? y1 : y0) + jitterY * (1 - layerFrac * 0.3);
      return [px, py, pz];
    };

    const uvScale = 0.24;
    for (let ix = 0; ix < gridW - 1; ix++) {
      for (let iz = 0; iz < gridD - 1; iz++) {
        const a = getPt(ix, iz + 1, true);
        const b = getPt(ix + 1, iz + 1, true);
        const c = getPt(ix + 1, iz, true);
        const dPt = getPt(ix, iz, true);
        pushQuad(
          positions, normals, uvs,
          a[0], a[1], a[2], a[0] * uvScale, a[2] * uvScale,
          b[0], b[1], b[2], b[0] * uvScale, b[2] * uvScale,
          c[0], c[1], c[2], c[0] * uvScale, c[2] * uvScale,
          dPt[0], dPt[1], dPt[2], dPt[0] * uvScale, dPt[2] * uvScale
        );
      }

      // Front (+Z) stratified cliff face
      const bf0 = getPt(ix, segZ, false);
      const bf1 = getPt(ix + 1, segZ, false);
      const tf0 = getPt(ix, segZ, true);
      const tf1 = getPt(ix + 1, segZ, true);
      pushQuad(
        positions, normals, uvs,
        bf0[0], bf0[1], bf0[2], bf0[0] * uvScale, bf0[1] * uvScale,
        bf1[0], bf1[1], bf1[2], bf1[0] * uvScale, bf1[1] * uvScale,
        tf1[0], tf1[1], tf1[2], tf1[0] * uvScale, tf1[1] * uvScale,
        tf0[0], tf0[1], tf0[2], tf0[0] * uvScale, tf0[1] * uvScale
      );

      // Back (-Z) cliff face
      const bb0 = getPt(ix, 0, false);
      const bb1 = getPt(ix + 1, 0, false);
      const tb0 = getPt(ix, 0, true);
      const tb1 = getPt(ix + 1, 0, true);
      pushQuad(
        positions, normals, uvs,
        bb1[0], bb1[1], bb1[2], bb1[0] * uvScale, bb1[1] * uvScale,
        bb0[0], bb0[1], bb0[2], bb0[0] * uvScale, bb0[1] * uvScale,
        tb0[0], tb0[1], tb0[2], tb0[0] * uvScale, tb0[1] * uvScale,
        tb1[0], tb1[1], tb1[2], tb1[0] * uvScale, tb1[1] * uvScale
      );
    }

    for (let iz = 0; iz < gridD - 1; iz++) {
      // +X cliff face
      const br0 = getPt(segX, iz, false);
      const br1 = getPt(segX, iz + 1, false);
      const tr0 = getPt(segX, iz, true);
      const tr1 = getPt(segX, iz + 1, true);
      pushQuad(
        positions, normals, uvs,
        br1[0], br1[1], br1[2], br1[2] * uvScale, br1[1] * uvScale,
        br0[0], br0[1], br0[2], br0[2] * uvScale, br0[1] * uvScale,
        tr0[0], tr0[1], tr0[2], tr0[2] * uvScale, tr0[1] * uvScale,
        tr1[0], tr1[1], tr1[2], tr1[2] * uvScale, tr1[1] * uvScale
      );

      // -X cliff face
      const bl0 = getPt(0, iz, false);
      const bl1 = getPt(0, iz + 1, false);
      const tl0 = getPt(0, iz, true);
      const tl1 = getPt(0, iz + 1, true);
      pushQuad(
        positions, normals, uvs,
        bl0[0], bl0[1], bl0[2], bl0[2] * uvScale, bl0[1] * uvScale,
        bl1[0], bl1[1], bl1[2], bl1[2] * uvScale, bl1[1] * uvScale,
        tl1[0], tl1[1], tl1[2], tl1[2] * uvScale, tl1[1] * uvScale,
        tl0[0], tl0[1], tl0[2], tl0[2] * uvScale, tl0[1] * uvScale
      );
    }
  }

  return buildGeometryFromArrays(positions, normals, uvs);
}
