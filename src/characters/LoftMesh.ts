import * as THREE from 'three';

export interface LoftRing {
  y: number;
  radiusX: number;
  radiusZ: number;
  offsetX?: number;
  offsetZ?: number;
  twist?: number;
  v?: number;
}

export interface LoftUvRegion {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
}

export interface LoftOptions {
  segments?: number;
  capBottom?: boolean;
  capTop?: boolean;
  uvRegion?: LoftUvRegion;
  uRepeat?: number;
}

const DEFAULT_UV_REGION: LoftUvRegion = {
  uMin: 0,
  uMax: 1,
  vMin: 0,
  vMax: 1,
};

/**
 * Generates a smooth-shaded, UV-mapped organic BufferGeometry by lofting
 * elliptical cross-section rings with welded seam normals.
 */
export function createLoftGeometry(
  rings: readonly LoftRing[],
  options: LoftOptions = {}
): THREE.BufferGeometry {
  if (rings.length < 2) {
    throw new Error('createLoftGeometry requires at least 2 cross-section rings.');
  }

  const segments = Math.max(3, Math.floor(options.segments ?? 14));
  const capBottom = options.capBottom ?? true;
  const capTop = options.capTop ?? true;
  const uvRegion = options.uvRegion ?? DEFAULT_UV_REGION;
  const uRepeat = options.uRepeat ?? 1;

  // Ensure bottom-to-top ordering so triangle winding always faces outward
  const orderedRings: LoftRing[] =
    rings[rings.length - 1].y < rings[0].y ? [...rings].reverse() : [...rings];

  const ringCount = orderedRings.length;
  const stride = segments + 1;

  // Compute cumulative arc length along ring centers for proportional V mapping
  const ringVs = new Float32Array(ringCount);
  let totalLen = 0;
  ringVs[0] = 0;
  for (let r = 1; r < ringCount; r++) {
    const prev = orderedRings[r - 1];
    const curr = orderedRings[r];
    const dx = (curr.offsetX ?? 0) - (prev.offsetX ?? 0);
    const dy = curr.y - prev.y;
    const dz = (curr.offsetZ ?? 0) - (prev.offsetZ ?? 0);
    totalLen += Math.hypot(dx, dy, dz);
    ringVs[r] = totalLen;
  }
  const invTotalLen = totalLen > 1e-6 ? 1 / totalLen : 1;
  for (let r = 0; r < ringCount; r++) {
    const explicitV = orderedRings[r].v;
    ringVs[r] = explicitV !== undefined ? explicitV : ringVs[r] * invTotalLen;
  }

  const extraPoleVerts = (capBottom ? 1 : 0) + (capTop ? 1 : 0);
  const vertexCount = ringCount * stride + extraPoleVerts;

  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  const uSpan = (uvRegion.uMax - uvRegion.uMin) * uRepeat;
  const vSpan = uvRegion.vMax - uvRegion.vMin;

  for (let r = 0; r < ringCount; r++) {
    const ring = orderedRings[r];
    const ox = ring.offsetX ?? 0;
    const oz = ring.offsetZ ?? 0;
    const twist = ring.twist ?? 0;
    const cosT = Math.cos(twist);
    const sinT = Math.sin(twist);
    const vCoord = uvRegion.vMin + ringVs[r] * vSpan;

    for (let s = 0; s <= segments; s++) {
      const frac = s / segments;
      const theta = frac * Math.PI * 2;
      const lx = ring.radiusX * Math.cos(theta);
      const lz = -ring.radiusZ * Math.sin(theta);

      const wx = ox + lx * cosT - lz * sinT;
      const wz = oz + lx * sinT + lz * cosT;

      const vIdx = r * stride + s;
      positions[vIdx * 3] = wx;
      positions[vIdx * 3 + 1] = ring.y;
      positions[vIdx * 3 + 2] = wz;

      uvs[vIdx * 2] = uvRegion.uMin + frac * uSpan;
      uvs[vIdx * 2 + 1] = vCoord;
    }
  }

  let nextVert = ringCount * stride;
  let bottomPoleIndex = -1;
  let topPoleIndex = -1;

  if (capBottom) {
    const first = orderedRings[0];
    bottomPoleIndex = nextVert++;
    positions[bottomPoleIndex * 3] = first.offsetX ?? 0;
    positions[bottomPoleIndex * 3 + 1] = first.y;
    positions[bottomPoleIndex * 3 + 2] = first.offsetZ ?? 0;
    uvs[bottomPoleIndex * 2] = uvRegion.uMin + 0.5 * (uvRegion.uMax - uvRegion.uMin);
    uvs[bottomPoleIndex * 2 + 1] = uvRegion.vMin;
  }

  if (capTop) {
    const last = orderedRings[ringCount - 1];
    topPoleIndex = nextVert++;
    positions[topPoleIndex * 3] = last.offsetX ?? 0;
    positions[topPoleIndex * 3 + 1] = last.y;
    positions[topPoleIndex * 3 + 2] = last.offsetZ ?? 0;
    uvs[topPoleIndex * 2] = uvRegion.uMin + 0.5 * (uvRegion.uMax - uvRegion.uMin);
    uvs[topPoleIndex * 2 + 1] = uvRegion.vMax;
  }

  const sideTriCount = (ringCount - 1) * segments * 2;
  const capTriCount = (capBottom ? segments : 0) + (capTop ? segments : 0);
  const indices = new Uint16Array((sideTriCount + capTriCount) * 3);
  let ptr = 0;

  for (let r = 0; r < ringCount - 1; r++) {
    const row0 = r * stride;
    const row1 = (r + 1) * stride;
    for (let s = 0; s < segments; s++) {
      const a = row0 + s;
      const b = a + 1;
      const c = row1 + s;
      const d = c + 1;

      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = c;

      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = c;
    }
  }

  if (capBottom && bottomPoleIndex >= 0) {
    for (let s = 0; s < segments; s++) {
      indices[ptr++] = bottomPoleIndex;
      indices[ptr++] = s + 1;
      indices[ptr++] = s;
    }
  }

  if (capTop && topPoleIndex >= 0) {
    const lastRow = (ringCount - 1) * stride;
    for (let s = 0; s < segments; s++) {
      indices[ptr++] = topPoleIndex;
      indices[ptr++] = lastRow + s;
      indices[ptr++] = lastRow + s + 1;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  // Weld shading normals across the UV seam (s = 0 and s = segments) for each ring
  const normalAttr = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const normals = normalAttr.array as Float32Array;
  for (let r = 0; r < ringCount; r++) {
    const i0 = (r * stride) * 3;
    const i1 = (r * stride + segments) * 3;
    const nx = normals[i0] + normals[i1];
    const ny = normals[i0 + 1] + normals[i1 + 1];
    const nz = normals[i0 + 2] + normals[i1 + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-6) {
      const inv = 1 / len;
      normals[i0] = normals[i1] = nx * inv;
      normals[i0 + 1] = normals[i1 + 1] = ny * inv;
      normals[i0 + 2] = normals[i1 + 2] = nz * inv;
    }
  }
  normalAttr.needsUpdate = true;

  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return geometry;
}

export function createLoftMesh(
  rings: readonly LoftRing[],
  material: THREE.Material,
  options?: LoftOptions
): THREE.Mesh {
  return new THREE.Mesh(createLoftGeometry(rings, options), material);
}

/**
 * Smooth-shaded organic mesh built from lofted elliptical cross-section rings.
 */
export class LoftMesh extends THREE.Mesh {
  constructor(
    rings: readonly LoftRing[],
    material: THREE.Material,
    options?: LoftOptions
  ) {
    super(createLoftGeometry(rings, options), material);
  }
}
