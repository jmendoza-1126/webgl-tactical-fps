import * as THREE from 'three';

interface TracerSlot {
  active: boolean;
  life: number;
  maxLife: number;
  mesh: THREE.Mesh;
}

interface CasingSlot {
  active: boolean;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  rz: number;
  mesh: THREE.Mesh;
}

interface PuffSlot {
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  baseScale: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

interface FlashSlot {
  active: boolean;
  life: number;
  mesh: THREE.Mesh;
}

const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

export class ObjectPools {
  private tracers: TracerSlot[] = [];
  private casings: CasingSlot[] = [];
  private puffs: PuffSlot[] = [];
  private decals: THREE.Mesh[] = [];
  private decalCursor = 0;
  private flashes: FlashSlot[] = [];

  private tracerCursor = 0;
  private casingCursor = 0;
  private puffCursor = 0;
  private flashCursor = 0;

  constructor(scene: THREE.Scene) {
    // 1. Bullet tracers
    const tracerGeo = new THREE.CylinderGeometry(0.011, 0.011, 1, 4, 1, true);
    const tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffe28a,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    for (let i = 0; i < 40; i++) {
      const mesh = new THREE.Mesh(tracerGeo, tracerMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.tracers.push({ active: false, life: 0, maxLife: 0.06, mesh });
    }

    // 2. Brass shell casings
    const casingGeo = new THREE.CylinderGeometry(0.008, 0.009, 0.036, 5);
    const casingMat = new THREE.MeshLambertMaterial({ color: 0xd9a83e });
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(casingGeo, casingMat);
      mesh.visible = false;
      scene.add(mesh);
      this.casings.push({
        active: false,
        life: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        rz: 0,
        mesh,
      });
    }

    // 3. Impact decals (ring buffer of 96)
    const decalGeo = new THREE.PlaneGeometry(0.11, 0.11);
    const decalMat = new THREE.MeshBasicMaterial({
      color: 0x1e1812,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (let i = 0; i < 96; i++) {
      const mesh = new THREE.Mesh(decalGeo, decalMat);
      mesh.visible = false;
      scene.add(mesh);
      this.decals.push(mesh);
    }

    // 4. Dust / blood / spark puffs
    const puffGeo = new THREE.IcosahedronGeometry(0.09, 0);
    for (let i = 0; i < 56; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xc8b28e,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(puffGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.puffs.push({
        active: false,
        life: 0,
        maxLife: 0.35,
        vx: 0,
        vy: 0,
        vz: 0,
        baseScale: 1,
        mesh,
        mat,
      });
    }

    // 5. Third-person muzzle flash stars
    const flashGeo = new THREE.OctahedronGeometry(0.14, 0);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffc84a,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    for (let i = 0; i < 12; i++) {
      const mesh = new THREE.Mesh(flashGeo, flashMat);
      mesh.visible = false;
      scene.add(mesh);
      this.flashes.push({ active: false, life: 0, mesh });
    }
  }

  public spawnTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    const slot = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;

    _dir.subVectors(end, start);
    const len = _dir.length();
    if (len < 0.25) return;
    _dir.divideScalar(len);
    _mid.addVectors(start, end).multiplyScalar(0.5);

    _quat.setFromUnitVectors(_up, _dir);
    slot.mesh.position.copy(_mid);
    slot.mesh.quaternion.copy(_quat);
    slot.mesh.scale.set(1, len, 1);
    slot.mesh.visible = true;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.055;
  }

  public spawnCasing(
    origin: THREE.Vector3,
    rightX: number,
    rightZ: number,
    forwardX: number,
    forwardZ: number
  ): void {
    const slot = this.casings[this.casingCursor];
    this.casingCursor = (this.casingCursor + 1) % this.casings.length;

    slot.mesh.position.copy(origin);
    slot.mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    slot.vx = rightX * (1.8 + Math.random() * 1.1) + forwardX * 0.4;
    slot.vy = 1.6 + Math.random() * 0.9;
    slot.vz = rightZ * (1.8 + Math.random() * 1.1) + forwardZ * 0.4;
    slot.rx = 12 + Math.random() * 14;
    slot.rz = 10 + Math.random() * 12;
    slot.life = 0;
    slot.active = true;
    slot.mesh.visible = true;
  }

  public spawnDecal(pos: THREE.Vector3, normal: THREE.Vector3): void {
    const mesh = this.decals[this.decalCursor];
    this.decalCursor = (this.decalCursor + 1) % this.decals.length;

    mesh.position.copy(pos).addScaledVector(normal, 0.014);
    _mid.copy(mesh.position).add(normal);
    mesh.lookAt(_mid);
    mesh.rotateZ(Math.random() * Math.PI * 2);
    const s = 0.8 + Math.random() * 0.45;
    mesh.scale.set(s, s, 1);
    mesh.visible = true;
  }

  public spawnPuff(
    pos: THREE.Vector3,
    normal: THREE.Vector3,
    colorHex: number,
    scale = 1.0,
    maxLife = 0.34
  ): void {
    const slot = this.puffs[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % this.puffs.length;

    slot.mesh.position.copy(pos).addScaledVector(normal, 0.05);
    slot.vx = normal.x * (1.2 + Math.random() * 1.2) + (Math.random() - 0.5) * 0.8;
    slot.vy = normal.y * (1.2 + Math.random() * 1.2) + 0.5 + Math.random() * 0.7;
    slot.vz = normal.z * (1.2 + Math.random() * 1.2) + (Math.random() - 0.5) * 0.8;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = 0.7;
    slot.baseScale = scale;
    slot.mesh.scale.setScalar(scale * 0.6);
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.active = true;
    slot.mesh.visible = true;
  }

  public spawnMuzzleFlash(pos: THREE.Vector3): void {
    const slot = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % this.flashes.length;

    slot.mesh.position.copy(pos);
    slot.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    slot.mesh.scale.setScalar(0.85 + Math.random() * 0.45);
    slot.life = 0;
    slot.active = true;
    slot.mesh.visible = true;
  }

  public update(dt: number, getGroundHeight: (x: number, z: number, curY: number) => number): void {
    for (let i = 0; i < this.tracers.length; i++) {
      const t = this.tracers[i];
      if (!t.active) continue;
      t.life += dt;
      if (t.life >= t.maxLife) {
        t.active = false;
        t.mesh.visible = false;
      }
    }

    for (let i = 0; i < this.casings.length; i++) {
      const c = this.casings[i];
      if (!c.active) continue;
      c.life += dt;
      if (c.life >= 1.35) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }
      c.vy -= 14.5 * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;
      c.mesh.rotation.x += c.rx * dt;
      c.mesh.rotation.z += c.rz * dt;

      const ground = getGroundHeight(c.mesh.position.x, c.mesh.position.z, c.mesh.position.y + 0.3);
      if (c.mesh.position.y <= ground + 0.015) {
        c.mesh.position.y = ground + 0.015;
        if (Math.abs(c.vy) > 0.6) {
          c.vy = -c.vy * 0.42;
          c.vx *= 0.65;
          c.vz *= 0.65;
        } else {
          c.vy = 0;
          c.vx *= 0.85;
          c.vz *= 0.85;
          c.rx *= 0.5;
          c.rz *= 0.5;
        }
      }
    }

    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      if (!p.active) continue;
      p.life += dt;
      const frac = p.life / p.maxLife;
      if (frac >= 1) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 1.2 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.scale.setScalar(p.baseScale * (0.7 + frac * 1.9));
      p.mat.opacity = 0.72 * (1 - frac);
    }

    for (let i = 0; i < this.flashes.length; i++) {
      const f = this.flashes[i];
      if (!f.active) continue;
      f.life += dt;
      if (f.life >= 0.045) {
        f.active = false;
        f.mesh.visible = false;
      }
    }
  }
}
