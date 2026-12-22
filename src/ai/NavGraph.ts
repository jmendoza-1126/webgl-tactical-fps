import * as THREE from 'three';
import { WorldPhysics, WorldRayHit } from '../engine/Physics';
import { NavEdge, NavNode } from '../types/ai';
import { ZoneId } from '../types/map';

const _losA = new THREE.Vector3();
const _losB = new THREE.Vector3();
const _losHit: WorldRayHit = {
  hit: false,
  distance: 0,
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  surface: 'sandstone',
  penetrable: false,
};

interface NodeDef {
  id: number;
  zone: ZoneId;
  x: number;
  y: number;
  z: number;
  isCover?: boolean;
  isPeek?: boolean;
  watchYaw?: number;
}

/**
 * Connected waypoint navigation graph matching the normalized arena map (1 unit = 1m).
 * Uses pre-allocated typed arrays for zero-GC A* pathfinding during gameplay.
 */
export class NavGraph {
  private readonly nodes: NavNode[] = [];
  private readonly zoneIndex = new Map<ZoneId, NavNode[]>();
  public readonly failedGroundNodes = new Set<number>();

  // Pre-allocated A* scratch buffers (zero GC allocations per path query)
  private readonly gScore: Float32Array;
  private readonly fScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly closedSet: Uint8Array;
  private readonly openSetFlag: Uint8Array;
  private readonly openHeap: Int32Array;
  private readonly reversePathScratch: Int32Array;

  constructor() {
    this.buildArenaGraph();

    const n = this.nodes.length;
    this.gScore = new Float32Array(n);
    this.fScore = new Float32Array(n);
    this.cameFrom = new Int32Array(n);
    this.closedSet = new Uint8Array(n);
    this.openSetFlag = new Uint8Array(n);
    this.openHeap = new Int32Array(n);
    this.reversePathScratch = new Int32Array(n);
  }

  /**
   * Snaps all waypoint Y coordinates to the loaded triangle-mesh ground height,
   * validates edges using walkable floor continuity + ground-following waist/capsule
   * clearance (preserving ramps and archways), and runs a BFS reachability check
   * from every T_SPAWN and CT_SPAWN node to SITE_A, SITE_B, and MID (auto-repairing
   * fallback spawn-exit edges if any spawn node would be isolated).
   */
  public snapToPhysics(physics: WorldPhysics): void {
    const n = this.nodes.length;
    this.failedGroundNodes.clear();
    for (let i = 0; i < n; i++) {
      const node = this.nodes[i];
      const ground = physics.sampleGroundHeight(node.x, node.z, node.y + 1.15);
      if (ground.y > -50) {
        node.y = ground.y;
      } else {
        this.failedGroundNodes.add(node.id);
        console.warn(
          `[NavGraph] Node ${node.id} (${node.zone}) at (${node.x.toFixed(2)}, ${node.y.toFixed(2)}, ${node.z.toFixed(2)}) failed to hit solid ground (y=${ground.y.toFixed(2)})`
        );
      }
    }

    // Snapshot original edges before validation so spawn-exit repair can restore blocked links
    const originalEdges: NavEdge[][] = new Array(n);
    for (let i = 0; i < n; i++) {
      originalEdges[i] = this.nodes[i].edges.map((e) => ({ ...e }));
    }

    for (let i = 0; i < n; i++) {
      const node = this.nodes[i];
      for (let e = node.edges.length - 1; e >= 0; e--) {
        const edge = node.edges[e];
        const nb = this.nodes[edge.to];
        if (!nb) {
          node.edges.splice(e, 1);
          continue;
        }

        const clear = this.validateEdgeWithPhysics(physics, node, nb, edge);
        if (!clear) {
          node.edges.splice(e, 1);
          continue;
        }

        const baseDist = Math.hypot(nb.x - node.x, nb.y - node.y, nb.z - node.z);
        edge.cost = Math.max(0.25, baseDist);
      }
    }

    this.ensureSpawnReachability(originalEdges);
  }

  private validateEdgeWithPhysics(
    physics: WorldPhysics,
    node: NavNode,
    nb: NavNode,
    edge: NavEdge
  ): boolean {
    if (edge.requiresJump) {
      const topY = Math.max(node.y, nb.y) + 0.95;
      _losA.set(node.x, topY, node.z);
      _losB.set(nb.x, topY, nb.z);
      return physics.hasLineOfSight(_losA, _losB, _losHit);
    }

    const dx = nb.x - node.x;
    const dz = nb.z - node.z;
    const dyTotal = nb.y - node.y;
    const horizLen = Math.hypot(dx, dz);

    // Sample intermediate points using interpolated segment height + 1.15m (never +2.0 above tunnel/bridge roofs)
    const g25 = physics.sampleGroundHeight(
      node.x + dx * 0.25,
      node.z + dz * 0.25,
      node.y + dyTotal * 0.25 + 1.15
    );
    const g50 = physics.sampleGroundHeight(
      node.x + dx * 0.5,
      node.z + dz * 0.5,
      node.y + dyTotal * 0.5 + 1.15
    );
    const g75 = physics.sampleGroundHeight(
      node.x + dx * 0.75,
      node.z + dz * 0.75,
      node.y + dyTotal * 0.75 + 1.15
    );

    const y25 = g25.y > -50 ? g25.y : node.y + dyTotal * 0.25;
    const y50 = g50.y > -50 ? g50.y : node.y + dyTotal * 0.5;
    const y75 = g75.y > -50 ? g75.y : node.y + dyTotal * 0.75;

    // Walkable floor continuity check across 4 sub-segments (stepUp <= 0.45m or smooth walkable ramp)
    const maxStepUp = 0.45;
    const maxDropDown = 2.4;
    const subHorizDist = horizLen * 0.25;
    const ys = [node.y, y25, y50, y75, nb.y];
    for (let s = 0; s < ys.length - 1; s++) {
      const dy = ys[s + 1] - ys[s];
      if (dy < -maxDropDown) {
        return false;
      }
      if (dy > maxStepUp) {
        if (dy > 1.35 || subHorizDist < 0.05 || dy / subHorizDist > 1.05) {
          return false;
        }
        // Verify smooth ramp continuity at sub-segment midpoint rather than a sheer ledge
        const tMid = s * 0.25 + 0.125;
        const gMid = physics.sampleGroundHeight(
          node.x + dx * tMid,
          node.z + dz * tMid,
          ys[s] + dy * 0.5 + 1.15
        );
        if (
          gMid.y <= -50 ||
          gMid.y - ys[s] > maxStepUp + 0.15 ||
          ys[s + 1] - gMid.y > maxStepUp + 0.15
        ) {
          return false;
        }
      }
    }

    // Ground-following waist (+0.85m) LOS via midpoint so ramps & arch lintels pass cleanly
    const midX = (node.x + nb.x) * 0.5;
    const midZ = (node.z + nb.z) * 0.5;
    if (!this.hasSegmentWaistClearance(physics, node.x, node.y, node.z, midX, y50, midZ, nb.x, nb.y, nb.z, 0, 0)) {
      return false;
    }

    // Capsule clearance (r = 0.38m lateral offset) — allow doorways where at least one side has full clearance
    if (horizLen > 0.2) {
      const inv = 1 / horizLen;
      const perpX = -dz * inv * 0.38;
      const perpZ = dx * inv * 0.38;
      const leftClear = this.hasSegmentWaistClearance(
        physics,
        node.x, node.y, node.z,
        midX, y50, midZ,
        nb.x, nb.y, nb.z,
        perpX, perpZ
      );
      const rightClear = this.hasSegmentWaistClearance(
        physics,
        node.x, node.y, node.z,
        midX, y50, midZ,
        nb.x, nb.y, nb.z,
        -perpX, -perpZ
      );
      if (!leftClear && !rightClear) {
        return false;
      }
    }

    return true;
  }

  private hasSegmentWaistClearance(
    physics: WorldPhysics,
    ax: number,
    ay: number,
    az: number,
    mx: number,
    my: number,
    mz: number,
    bx: number,
    by: number,
    bz: number,
    offX: number,
    offZ: number
  ): boolean {
    _losA.set(ax + offX, ay + 0.85, az + offZ);
    _losB.set(mx + offX, my + 0.85, mz + offZ);
    if (!physics.hasLineOfSight(_losA, _losB, _losHit)) {
      return false;
    }
    _losA.set(mx + offX, my + 0.85, mz + offZ);
    _losB.set(bx + offX, by + 0.85, bz + offZ);
    return physics.hasLineOfSight(_losA, _losB, _losHit);
  }

  private ensureSpawnReachability(originalEdges: NavEdge[][]): void {
    const n = this.nodes.length;
    const visited = new Uint8Array(n);
    const queue = new Int32Array(n);

    const canReachTargets = (startId: number): boolean => {
      visited.fill(0);
      let head = 0;
      let tail = 0;
      queue[tail++] = startId;
      visited[startId] = 1;

      let sawA = false;
      let sawB = false;
      let sawMid = false;

      while (head < tail) {
        const curr = queue[head++];
        const currNode = this.nodes[curr];
        if (currNode.zone === 'SITE_A') sawA = true;
        else if (currNode.zone === 'SITE_B') sawB = true;
        else if (currNode.zone === 'MID') sawMid = true;

        if (sawA && sawB && sawMid) return true;

        const edges = currNode.edges;
        for (let i = 0; i < edges.length; i++) {
          const nb = edges[i].to;
          if (!visited[nb]) {
            visited[nb] = 1;
            queue[tail++] = nb;
          }
        }
      }
      return sawA && sawB && sawMid;
    };

    const restoreNodeEdges = (nodeId: number): void => {
      const node = this.nodes[nodeId];
      const orig = originalEdges[nodeId];
      for (let i = 0; i < orig.length; i++) {
        const candidate = orig[i];
        let exists = false;
        for (let j = 0; j < node.edges.length; j++) {
          if (node.edges[j].to === candidate.to) {
            exists = true;
            break;
          }
        }
        if (!exists) {
          node.edges.push({ ...candidate });
        }
      }
    };

    // First pass: restore original edges on any spawn node (and its 1-hop neighbors) that fails BFS
    for (let i = 0; i < n; i++) {
      const node = this.nodes[i];
      if (node.zone !== 'T_SPAWN' && node.zone !== 'CT_SPAWN') continue;
      if (canReachTargets(i)) continue;

      restoreNodeEdges(i);
      const orig = originalEdges[i];
      for (let j = 0; j < orig.length; j++) {
        restoreNodeEdges(orig[j].to);
      }
    }

    // Second pass: if any spawn node is still isolated, link it to a reachable node in the same zone
    for (let i = 0; i < n; i++) {
      const node = this.nodes[i];
      if (node.zone !== 'T_SPAWN' && node.zone !== 'CT_SPAWN') continue;
      if (canReachTargets(i)) continue;

      const sameZone = this.getNodesInZone(node.zone);
      let bestPartner = -1;
      let bestDist = Infinity;
      for (let j = 0; j < sameZone.length; j++) {
        const other = sameZone[j];
        if (other.id === i) continue;
        if (canReachTargets(other.id)) {
          const d = Math.hypot(other.x - node.x, other.y - node.y, other.z - node.z);
          if (d < bestDist) {
            bestDist = d;
            bestPartner = other.id;
          }
        }
      }
      if (bestPartner !== -1) {
        this.connectBidirectional(i, bestPartner);
      }
    }

    // Third pass: verify all 4 core lanes are connected from BOTH T_SPAWN and CT_SPAWN
    const coreLanes: readonly (readonly ZoneId[])[] = [
      // 1) Attacker Spawn -> Outside Long -> Long Doors -> Long A / Pit -> A-Ramp -> Zone A
      ['T_SPAWN', 'OUTSIDE_LONG', 'LONG_DOORS', 'ABOVE_PIT', 'PIT', 'LONG_A', 'A_RAMP', 'SITE_A', 'CT_SPAWN'],
      // 2) Attacker Spawn / Arch -> Mid -> Mid Crate -> Catwalk / Short Stairs -> Zone A
      ['T_SPAWN', 'MID_ARCH', 'MID', 'MID_CRATE', 'CATWALK', 'SHORT_A', 'SHORT_STAIRS', 'SITE_A', 'A_RAMP', 'CT_SPAWN'],
      // 3) Attacker Spawn -> Arch -> Mid Doors -> Defender Mid -> B Doors / Defender Spawn
      ['T_SPAWN', 'MID_ARCH', 'MID', 'MID_DOORS', 'CT_SPAWN', 'ROCKS', 'B_DOORS'],
      // 4) Attacker Spawn -> Upper B Tunnels -> Lower B Tunnels (to Mid) AND Upper B Tunnels -> Zone B
      ['T_SPAWN', 'OUTSIDE_B', 'B_TUNNEL_UPPER', 'B_TUNNEL_LOWER', 'MID', 'SITE_B', 'B_DOORS', 'ROCKS', 'CT_SPAWN'],
    ];

    const isLaneConnected = (startId: number, allowedZones: readonly ZoneId[], requiredZones: readonly ZoneId[]): boolean => {
      visited.fill(0);
      let head = 0;
      let tail = 0;
      queue[tail++] = startId;
      visited[startId] = 1;

      while (head < tail) {
        const curr = queue[head++];
        const edges = this.nodes[curr].edges;
        for (let i = 0; i < edges.length; i++) {
          const nb = edges[i].to;
          if (!visited[nb] && allowedZones.includes(this.nodes[nb].zone)) {
            visited[nb] = 1;
            queue[tail++] = nb;
          }
        }
      }

      for (let z = 0; z < requiredZones.length; z++) {
        const zNodes = this.getNodesInZone(requiredZones[z]);
        let zoneReached = false;
        for (let j = 0; j < zNodes.length; j++) {
          if (visited[zNodes[j].id]) {
            zoneReached = true;
            break;
          }
        }
        if (!zoneReached) return false;
      }
      return true;
    };

    const tSpawnNodes = this.getNodesInZone('T_SPAWN');
    const ctSpawnNodes = this.getNodesInZone('CT_SPAWN');
    const tAnchor = tSpawnNodes.length > 0 ? tSpawnNodes[0].id : -1;
    const ctAnchor = ctSpawnNodes.length > 0 ? ctSpawnNodes[0].id : -1;

    for (let l = 0; l < coreLanes.length; l++) {
      const laneZones = coreLanes[l];
      const tOk = tAnchor === -1 || isLaneConnected(tAnchor, laneZones, laneZones);
      const ctOk = ctAnchor === -1 || isLaneConnected(ctAnchor, laneZones, laneZones);

      if (!tOk || !ctOk) {
        // Restore original edges for all nodes in this lane's zones
        for (let z = 0; z < laneZones.length; z++) {
          const zNodes = this.getNodesInZone(laneZones[z]);
          for (let j = 0; j < zNodes.length; j++) {
            restoreNodeEdges(zNodes[j].id);
          }
        }

        // If still disconnected after restoring, link closest node pair between consecutive zones
        if (
          (tAnchor !== -1 && !isLaneConnected(tAnchor, laneZones, laneZones)) ||
          (ctAnchor !== -1 && !isLaneConnected(ctAnchor, laneZones, laneZones))
        ) {
          for (let z = 0; z < laneZones.length - 1; z++) {
            const nodesA = this.getNodesInZone(laneZones[z]);
            const nodesB = this.getNodesInZone(laneZones[z + 1]);
            if (nodesA.length === 0 || nodesB.length === 0) continue;

            let alreadyLinked = false;
            for (let a = 0; a < nodesA.length && !alreadyLinked; a++) {
              const edges = nodesA[a].edges;
              for (let e = 0; e < edges.length; e++) {
                if (this.nodes[edges[e].to].zone === laneZones[z + 1]) {
                  alreadyLinked = true;
                  break;
                }
              }
            }
            if (alreadyLinked) continue;

            let bestA = nodesA[0].id;
            let bestB = nodesB[0].id;
            let bestD = Infinity;
            for (let a = 0; a < nodesA.length; a++) {
              for (let b = 0; b < nodesB.length; b++) {
                const d = Math.hypot(
                  nodesB[b].x - nodesA[a].x,
                  nodesB[b].y - nodesA[a].y,
                  nodesB[b].z - nodesA[a].z
                );
                if (d < bestD) {
                  bestD = d;
                  bestA = nodesA[a].id;
                  bestB = nodesB[b].id;
                }
              }
            }
            this.connectBidirectional(bestA, bestB);
          }
        }
      }
    }
  }

  public getNodeCount(): number {
    return this.nodes.length;
  }

  public getNode(id: number): NavNode | undefined {
    if (id < 0 || id >= this.nodes.length) return undefined;
    return this.nodes[id];
  }

  public getNodes(): readonly NavNode[] {
    return this.nodes;
  }

  public getNodesInZone(zone: ZoneId): NavNode[] {
    return this.zoneIndex.get(zone) ?? [];
  }

  /**
   * Finds the nearest navigation node, weighting vertical separation strongly
   * so elevated walkways (Catwalk, B Platform, Pit ledge) do not falsely snap
   * to nodes directly above or below.
   */
  public findNearestNode(x: number, y: number, z: number): number {
    let bestId = 0;
    let bestDistSq = Infinity;

    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      const dx = node.x - x;
      const dy = (node.y - y) * 2.4;
      const dz = node.z - z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestId = i;
      }
    }

    return bestId;
  }

  /**
   * Finds a nearby cover node (or node further from threat) for tactical retreats.
   */
  public findCoverNodeNear(
    x: number,
    y: number,
    z: number,
    threatX: number,
    threatZ: number
  ): number {
    let bestId = this.findNearestNode(x, y, z);
    let bestScore = Infinity;

    const toThreatX = threatX - x;
    const toThreatZ = threatZ - z;
    const threatDist = Math.hypot(toThreatX, toThreatZ) || 1;
    const dirThreatX = toThreatX / threatDist;
    const dirThreatZ = toThreatZ / threatDist;

    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      const dx = node.x - x;
      const dy = node.y - y;
      const dz = node.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist > 26 || dist < 1.5 || Math.abs(dy) > 2.2) continue;

      const awayDot = -(dx * dirThreatX + dz * dirThreatZ) / dist;
      const coverBonus = node.isCover ? -6.0 : 0.0;
      const score = dist * 0.75 - awayDot * 8.0 + coverBonus;
      if (score < bestScore) {
        bestScore = score;
        bestId = i;
      }
    }

    return bestId;
  }

  public findPath(fromId: number, toId: number): number[] {
    const out: number[] = [];
    this.findPathInto(fromId, toId, out);
    return out;
  }

  public findPathInto(fromId: number, toId: number, outPath: number[]): number {
    outPath.length = 0;
    const n = this.nodes.length;
    if (fromId < 0 || fromId >= n || toId < 0 || toId >= n) {
      return 0;
    }
    if (fromId === toId) {
      outPath.push(fromId);
      return 1;
    }

    for (let i = 0; i < n; i++) {
      this.gScore[i] = Infinity;
      this.fScore[i] = Infinity;
      this.cameFrom[i] = -1;
      this.closedSet[i] = 0;
      this.openSetFlag[i] = 0;
    }

    const goal = this.nodes[toId];
    const start = this.nodes[fromId];

    this.gScore[fromId] = 0;
    this.fScore[fromId] = Math.hypot(goal.x - start.x, goal.y - start.y, goal.z - start.z);

    let heapSize = 0;
    this.openHeap[heapSize++] = fromId;
    this.openSetFlag[fromId] = 1;

    while (heapSize > 0) {
      const current = this.openHeap[0];
      heapSize--;
      if (heapSize > 0) {
        this.openHeap[0] = this.openHeap[heapSize];
        this.siftDown(0, heapSize);
      }
      this.openSetFlag[current] = 0;

      if (current === toId) {
        let len = 0;
        let curr = toId;
        while (curr !== -1 && len < n) {
          this.reversePathScratch[len++] = curr;
          curr = this.cameFrom[curr];
        }
        for (let i = len - 1; i >= 0; i--) {
          outPath.push(this.reversePathScratch[i]);
        }
        return outPath.length;
      }

      this.closedSet[current] = 1;
      const currentNode = this.nodes[current];
      const edges = currentNode.edges;

      for (let i = 0; i < edges.length; i++) {
        const edge = edges[i];
        const neighbor = edge.to;
        if (this.closedSet[neighbor]) continue;

        const tentativeG = this.gScore[current] + edge.cost;
        if (tentativeG < this.gScore[neighbor]) {
          this.cameFrom[neighbor] = current;
          this.gScore[neighbor] = tentativeG;
          const nbNode = this.nodes[neighbor];
          const h = Math.hypot(goal.x - nbNode.x, goal.y - nbNode.y, goal.z - nbNode.z);
          this.fScore[neighbor] = tentativeG + h;

          if (!this.openSetFlag[neighbor]) {
            this.openHeap[heapSize] = neighbor;
            this.openSetFlag[neighbor] = 1;
            this.siftUp(heapSize);
            heapSize++;
          } else {
            for (let k = 0; k < heapSize; k++) {
              if (this.openHeap[k] === neighbor) {
                this.siftUp(k);
                break;
              }
            }
          }
        }
      }
    }

    return 0;
  }

  private siftUp(idx: number): void {
    let i = idx;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.fScore[this.openHeap[i]] < this.fScore[this.openHeap[parent]]) {
        const tmp = this.openHeap[i];
        this.openHeap[i] = this.openHeap[parent];
        this.openHeap[parent] = tmp;
        i = parent;
      } else {
        break;
      }
    }
  }

  private siftDown(idx: number, size: number): void {
    let i = idx;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;
      if (left < size && this.fScore[this.openHeap[left]] < this.fScore[this.openHeap[smallest]]) {
        smallest = left;
      }
      if (right < size && this.fScore[this.openHeap[right]] < this.fScore[this.openHeap[smallest]]) {
        smallest = right;
      }
      if (smallest !== i) {
        const tmp = this.openHeap[i];
        this.openHeap[i] = this.openHeap[smallest];
        this.openHeap[smallest] = tmp;
        i = smallest;
      } else {
        break;
      }
    }
  }

  private addNode(def: NodeDef): void {
    const node: NavNode = {
      id: def.id,
      zone: def.zone,
      x: def.x,
      y: def.y,
      z: def.z,
      edges: [],
      isCover: def.isCover,
      isPeek: def.isPeek,
      watchYaw: def.watchYaw,
    };
    this.nodes[def.id] = node;
    let bucket = this.zoneIndex.get(def.zone);
    if (!bucket) {
      bucket = [];
      this.zoneIndex.set(def.zone, bucket);
    }
    bucket.push(node);
  }

  private connectOneWay(
    fromId: number,
    toId: number,
    costMultiplier = 1.0,
    requiresJump = false,
    requiresCrouch = false
  ): void {
    const a = this.nodes[fromId];
    const b = this.nodes[toId];
    if (!a || !b) return;
    const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const edge: NavEdge = {
      to: toId,
      cost: Math.max(0.25, dist * costMultiplier),
      requiresJump,
      crouch: requiresCrouch,
    };
    a.edges.push(edge);
  }

  private connectBidirectional(aId: number, bId: number, costMultiplier = 1.0): void {
    this.connectOneWay(aId, bId, costMultiplier);
    this.connectOneWay(bId, aId, costMultiplier);
  }

  private buildArenaGraph(): void {
    const defs: NodeDef[] = [
      // T_SPAWN (0..3)
      { id: 0, zone: 'T_SPAWN', x: -24, y: 2.41, z: 42, isCover: true },
      { id: 1, zone: 'T_SPAWN', x: -16, y: 2.41, z: 42 },
      { id: 2, zone: 'T_SPAWN', x: -8, y: 2.41, z: 42 },
      { id: 3, zone: 'T_SPAWN', x: 2, y: 0.80, z: 40 },

      // MID_ARCH & MID (4..10)
      { id: 4, zone: 'MID_ARCH', x: -4, y: -0.41, z: 30 },
      { id: 5, zone: 'MID_ARCH', x: -4, y: -0.41, z: 22, isPeek: true, watchYaw: 0 },
      { id: 6, zone: 'MID_ARCH', x: 0, y: -0.41, z: 16 },
      { id: 7, zone: 'MID', x: -4, y: -0.41, z: 12 },
      { id: 8, zone: 'MID', x: -4, y: -0.41, z: 4 },
      { id: 9, zone: 'MID', x: -2, y: -2.35, z: 0, isPeek: true, watchYaw: 0 },
      { id: 10, zone: 'MID', x: -1.9, y: -2.80, z: -8 },

      // MID_DOORS (centered in open gap x=-1.9) & CT_SPAWN (open walkway >= 0.85m clear of crates)
      { id: 11, zone: 'MID_DOORS', x: -1.9, y: -3.23, z: -12, isPeek: true, watchYaw: Math.PI },
      { id: 12, zone: 'MID_DOORS', x: -1.9, y: -3.23, z: -17, isCover: true },
      { id: 13, zone: 'MID_DOORS', x: -1.9, y: -3.23, z: -22.5 },
      { id: 14, zone: 'CT_SPAWN', x: -5.5, y: -3.23, z: -23.0, isCover: true },
      { id: 15, zone: 'CT_SPAWN', x: 2.0, y: -3.23, z: -23.0, isPeek: true, watchYaw: Math.PI },
      { id: 16, zone: 'CT_SPAWN', x: 11.0, y: -3.23, z: -23.0, isCover: true },
      { id: 17, zone: 'CT_SPAWN', x: 14.5, y: -3.23, z: -23.0, isCover: true },
      { id: 18, zone: 'CT_SPAWN', x: 16.5, y: -3.23, z: -23.2 },

      // MID_CRATE, CATWALK, SHORT_A, SHORT_STAIRS (19..29)
      { id: 19, zone: 'MID_CRATE', x: 2, y: -0.41, z: -2, isCover: true },
      { id: 20, zone: 'MID_CRATE', x: 4, y: -0.41, z: -2 },
      { id: 21, zone: 'CATWALK', x: 6, y: -0.41, z: -8 },
      { id: 22, zone: 'CATWALK', x: 12, y: -0.41, z: -8 },
      { id: 23, zone: 'CATWALK', x: 14.5, y: -0.41, z: -8.5 },
      { id: 24, zone: 'SHORT_A', x: 16, y: 1.70, z: -16, isPeek: true, watchYaw: 0 },
      { id: 25, zone: 'SHORT_A', x: 16, y: 1.70, z: -22 },
      { id: 26, zone: 'SHORT_STAIRS', x: 16.5, y: 1.70, z: -29.5, isPeek: true, watchYaw: -Math.PI * 0.5 },
      { id: 27, zone: 'SHORT_STAIRS', x: 20.5, y: 1.70, z: -32 },

      // SITE_A (28..33)
      { id: 28, zone: 'SITE_A', x: 26, y: 1.70, z: -32, isCover: true },
      { id: 29, zone: 'SITE_A', x: 28, y: 1.70, z: -33, isCover: true },
      { id: 30, zone: 'SITE_A', x: 32, y: 1.70, z: -33, isPeek: true, watchYaw: Math.PI },
      { id: 31, zone: 'SITE_A', x: 34, y: 2.40, z: -38, isCover: true },
      { id: 32, zone: 'SITE_A', x: 38, y: 2.40, z: -38, isCover: true },
      { id: 33, zone: 'SITE_A', x: 28, y: 1.70, z: -30 },

      // OUTSIDE_LONG, LONG_DOORS, ABOVE_PIT, PIT, LONG_PLATFORM, LONG_A, A_RAMP (34..53)
      { id: 34, zone: 'OUTSIDE_LONG', x: 10, y: -0.41, z: 36 },
      { id: 35, zone: 'OUTSIDE_LONG', x: 14, y: -0.41, z: 30 },
      { id: 36, zone: 'LONG_DOORS', x: 16, y: -0.41, z: 24 },
      { id: 37, zone: 'LONG_DOORS', x: 18, y: -0.41, z: 22, isCover: true },
      { id: 38, zone: 'ABOVE_PIT', x: 22, y: -0.41, z: 18, isPeek: true, watchYaw: -Math.PI * 0.5 },
      { id: 39, zone: 'ABOVE_PIT', x: 32, y: -0.41, z: 14 },
      { id: 40, zone: 'PIT', x: 38, y: -4.25, z: 18, isCover: true },
      { id: 41, zone: 'PIT', x: 40, y: -4.25, z: 14, isPeek: true, watchYaw: 0 },
      { id: 42, zone: 'LONG_PLATFORM', x: 42, y: 1.00, z: 10, isPeek: true, watchYaw: 0 },
      { id: 43, zone: 'LONG_PLATFORM', x: 42, y: 1.00, z: 6 },
      { id: 44, zone: 'LONG_A', x: 36, y: -0.41, z: 6 },
      { id: 45, zone: 'LONG_A', x: 38, y: -0.41, z: 0, isCover: true },
      { id: 46, zone: 'LONG_A', x: 38, y: -0.41, z: -10 },
      { id: 47, zone: 'LONG_A', x: 38, y: -0.41, z: -18, isPeek: true, watchYaw: 0 },
      { id: 48, zone: 'A_RAMP', x: 36, y: -0.41, z: -23.5 },
      { id: 49, zone: 'A_RAMP', x: 26, y: -1.20, z: -23.0 },
      { id: 50, zone: 'A_RAMP', x: 22, y: -2.20, z: -23.0 },

      // OUTSIDE_B, B_TUNNEL_UPPER, B_TUNNEL_LOWER (51..60)
      { id: 51, zone: 'OUTSIDE_B', x: -28, y: 2.41, z: 34 },
      { id: 52, zone: 'OUTSIDE_B', x: -30, y: 1.20, z: 26 },
      { id: 53, zone: 'B_TUNNEL_UPPER', x: -30, y: -0.41, z: 18 },
      { id: 54, zone: 'B_TUNNEL_UPPER', x: -30, y: -0.41, z: 12, isCover: true },
      { id: 55, zone: 'B_TUNNEL_UPPER', x: -30, y: -0.41, z: 2 },
      { id: 56, zone: 'B_TUNNEL_UPPER', x: -36, y: 0.29, z: -6, isPeek: true, watchYaw: 0 },
      { id: 57, zone: 'B_TUNNEL_UPPER', x: -36, y: 0.29, z: -12 },
      { id: 58, zone: 'B_TUNNEL_LOWER', x: -24, y: 0.00, z: 0 },
      { id: 59, zone: 'B_TUNNEL_LOWER', x: -18, y: -0.41, z: 0 },
      { id: 60, zone: 'B_TUNNEL_LOWER', x: -14, y: 0.29, z: -4, isPeek: true, watchYaw: -Math.PI * 0.5 },

      // SITE_B, B_PLATFORM, B_DOORS, ROCKS (61..70)
      { id: 61, zone: 'SITE_B', x: -36, y: -0.41, z: -20 },
      { id: 62, zone: 'SITE_B', x: -34, y: 0.29, z: -32, isCover: true },
      { id: 63, zone: 'SITE_B', x: -28, y: -0.41, z: -32, isCover: true },
      { id: 64, zone: 'SITE_B', x: -34, y: 0.30, z: -36 },
      { id: 65, zone: 'B_PLATFORM', x: -38, y: 0.29, z: -36, isCover: true },
      { id: 66, zone: 'B_PLATFORM', x: -38, y: 0.29, z: -32, isPeek: true, watchYaw: -Math.PI * 0.5 },
      { id: 67, zone: 'B_DOORS', x: -20, y: -0.41, z: -26, isPeek: true, watchYaw: Math.PI * 0.5 },
      { id: 68, zone: 'B_DOORS', x: -16, y: -1.20, z: -26 },
      { id: 69, zone: 'ROCKS', x: -12, y: -2.50, z: -26, isCover: true },
      { id: 70, zone: 'ROCKS', x: -14, y: -2.30, z: -30 },

      // Multi-lane spawn exit waypoints (T Spawn & CT Spawn)
      { id: 71, zone: 'T_SPAWN', x: -6, y: 2.41, z: 40 },
      { id: 72, zone: 'T_SPAWN', x: 6, y: 0.20, z: 38 },
      { id: 73, zone: 'T_SPAWN', x: -25, y: 2.41, z: 38 },
      { id: 74, zone: 'CT_SPAWN', x: 18.5, y: -2.90, z: -23.0 },
      { id: 75, zone: 'CT_SPAWN', x: 6.0, y: -3.23, z: -22.8 },
      { id: 76, zone: 'CT_SPAWN', x: -9.0, y: -3.00, z: -23.5 },
    ];

    for (let i = 0; i < defs.length; i++) {
      this.addNode(defs[i]);
    }

    // T_SPAWN interconnections
    this.connectBidirectional(0, 1);
    this.connectBidirectional(1, 2);
    this.connectBidirectional(2, 3);

    // T_SPAWN -> MID_ARCH -> MID -> MID_DOORS -> CT_SPAWN
    this.connectBidirectional(2, 4);
    this.connectBidirectional(3, 4);
    this.connectBidirectional(4, 5);
    this.connectBidirectional(5, 6);
    this.connectBidirectional(6, 7);
    this.connectBidirectional(7, 8);
    this.connectBidirectional(8, 9);
    this.connectBidirectional(9, 10);
    this.connectBidirectional(10, 11);
    this.connectBidirectional(11, 12);
    this.connectBidirectional(12, 13);
    this.connectBidirectional(13, 14);
    this.connectBidirectional(14, 15);
    this.connectBidirectional(15, 16);
    this.connectBidirectional(16, 17);
    this.connectBidirectional(17, 18);

    // MID -> MID_CRATE -> CATWALK -> SHORT_A -> SHORT_STAIRS -> SITE_A
    this.connectBidirectional(9, 19);
    this.connectBidirectional(19, 20);
    this.connectBidirectional(20, 21);
    this.connectBidirectional(21, 22);
    this.connectBidirectional(22, 23);
    this.connectBidirectional(23, 24);
    this.connectBidirectional(24, 25);
    this.connectBidirectional(25, 26);
    this.connectBidirectional(26, 27);
    this.connectBidirectional(27, 28);
    this.connectBidirectional(28, 29);

    // SITE_A interconnections
    this.connectBidirectional(29, 30);
    this.connectBidirectional(30, 31);
    this.connectBidirectional(31, 32);
    this.connectBidirectional(30, 32);
    this.connectBidirectional(29, 33);
    this.connectBidirectional(30, 33);

    // T_SPAWN -> OUTSIDE_LONG -> LONG_DOORS -> ABOVE_PIT -> LONG_A -> A_RAMP -> CT_SPAWN / SITE_A
    this.connectBidirectional(3, 34);
    this.connectBidirectional(34, 35);
    this.connectBidirectional(35, 36);
    this.connectBidirectional(36, 37);
    this.connectBidirectional(37, 38);
    this.connectBidirectional(38, 39);
    this.connectBidirectional(39, 40);
    this.connectBidirectional(40, 41);
    this.connectBidirectional(41, 42);
    this.connectBidirectional(42, 43);
    this.connectBidirectional(42, 44);
    this.connectBidirectional(39, 42);
    this.connectBidirectional(39, 44);
    this.connectBidirectional(43, 44);
    this.connectBidirectional(44, 45);
    this.connectBidirectional(45, 46);
    this.connectBidirectional(46, 47);
    this.connectBidirectional(47, 48);
    this.connectBidirectional(48, 49);
    this.connectBidirectional(49, 50);
    this.connectBidirectional(50, 17);
    this.connectBidirectional(50, 18);
    this.connectBidirectional(48, 33);
    this.connectBidirectional(49, 33);

    // T_SPAWN -> OUTSIDE_B -> B_TUNNEL_UPPER -> B_TUNNEL_LOWER -> MID
    this.connectBidirectional(0, 51);
    this.connectBidirectional(1, 51);
    this.connectBidirectional(51, 52);
    this.connectBidirectional(52, 53);
    this.connectBidirectional(53, 54);
    this.connectBidirectional(54, 55);
    this.connectBidirectional(55, 56);
    this.connectBidirectional(56, 57);
    this.connectBidirectional(55, 58);
    this.connectBidirectional(58, 59);
    this.connectBidirectional(59, 60);
    this.connectBidirectional(60, 8);
    this.connectBidirectional(60, 9);

    // B_TUNNEL_UPPER -> SITE_B -> B_PLATFORM -> B_DOORS -> ROCKS -> CT_SPAWN
    this.connectBidirectional(57, 61);
    this.connectBidirectional(61, 62);
    this.connectBidirectional(62, 63);
    this.connectBidirectional(62, 64);
    this.connectBidirectional(63, 64);
    this.connectBidirectional(64, 65);
    this.connectBidirectional(65, 66);
    this.connectBidirectional(64, 66);
    this.connectBidirectional(61, 67);
    this.connectBidirectional(63, 67);
    this.connectBidirectional(67, 68);
    this.connectBidirectional(68, 69);
    this.connectBidirectional(69, 70);
    this.connectBidirectional(69, 14);
    this.connectBidirectional(70, 14);

    // Multi-lane T Spawn exits (Suicide/Mid, Outside Long, Upper B Tunnels)
    this.connectBidirectional(1, 71);
    this.connectBidirectional(2, 71);
    this.connectBidirectional(3, 71);
    this.connectBidirectional(71, 4);

    this.connectBidirectional(2, 72);
    this.connectBidirectional(3, 72);
    this.connectBidirectional(72, 34);

    this.connectBidirectional(0, 73);
    this.connectBidirectional(1, 73);
    this.connectBidirectional(73, 51);

    // Multi-lane CT Spawn exits (A-Ramp/Site A, Mid Doors, CT Mid/Site B)
    this.connectBidirectional(16, 74);
    this.connectBidirectional(17, 74);
    this.connectBidirectional(18, 74);
    this.connectBidirectional(74, 50);

    this.connectBidirectional(16, 75);
    this.connectBidirectional(17, 75);
    this.connectBidirectional(75, 15);
    this.connectBidirectional(75, 14);

    this.connectBidirectional(14, 76);
    this.connectBidirectional(76, 69);
    this.connectBidirectional(76, 70);
  }
}
