import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  CharacterAnimationState,
  FactionSkinId,
  HitboxVolume,
} from '../types/character';
import {
  ArticulatedCharacterRig,
  buildArticulatedCharacterRig,
  cloneNormalizedCharacterModel,
  FactionSkinBundle,
  getFactionSkinBundle,
  getGroundShadowTexture,
  getSharedWeaponMaterials,
  preloadCharacterModels,
} from './FactionSkins';
import { createLoftGeometry } from './LoftMesh';

export { preloadCharacterModels };

interface SharedWeaponGeometries {
  rifleReceiver: THREE.BufferGeometry;
  rifleBarrel: THREE.BufferGeometry;
  rifleStock: THREE.BufferGeometry;
  curvedMag: THREE.BufferGeometry;
  straightMag: THREE.BufferGeometry;
  carryHandle: THREE.BufferGeometry;
  sniperStock: THREE.BufferGeometry;
  sniperScope: THREE.BufferGeometry;
  pistolFrame: THREE.BufferGeometry;
  pistolSlide: THREE.BufferGeometry;
  pistolGrip: THREE.BufferGeometry;
  knifeBlade: THREE.BufferGeometry;
  knifeHandle: THREE.BufferGeometry;
  fragGrenade: THREE.BufferGeometry;
  stunGrenade: THREE.BufferGeometry;
  breachPack: THREE.BufferGeometry;
}

interface JointCapGeometries {
  shoulder: THREE.BufferGeometry;
  elbow: THREE.BufferGeometry;
  hip: THREE.BufferGeometry;
  knee: THREE.BufferGeometry;
  handWrap: THREE.BufferGeometry;
}

let cachedShadowDiscGeo: THREE.BufferGeometry | null = null;
let cachedWeaponGeos: SharedWeaponGeometries | null = null;
let cachedMergedWeaponMat: THREE.MeshLambertMaterial | null = null;
let cachedJointCapGeos: JointCapGeometries | null = null;
const cachedWeaponMergedGeos = new Map<string, THREE.BufferGeometry>();

// Forearm length from elbow pivot (x = +/-0.43) to palm center (x = +/-0.685)
const FOREARM_PALM_OFFSET_X = 0.255;
const UPPER_ARM_LENGTH = Math.hypot(0.23, 0.01);
const FOREARM_LENGTH = FOREARM_PALM_OFFSET_X;

// Module-scoped scratch objects for zero per-frame GC allocations
const _fallAxis = new THREE.Vector3(1, 0, 0);
const _upVec = new THREE.Vector3(0, 1, 0);
const _yAxis = new THREE.Vector3(0, 1, 0);
const _groundNorm = new THREE.Vector3(0, 1, 0);
const _qSlope = new THREE.Quaternion();
const _qFall = new THREE.Quaternion();
const _qSocketWorld = new THREE.Quaternion();
const _qDesiredWorld = new THREE.Quaternion();
const _qAimLocal = new THREE.Quaternion();
const _qDropFlat = new THREE.Quaternion().setFromEuler(
  new THREE.Euler(0, 0.42, Math.PI / 2)
);
const _eulerScratch = new THREE.Euler();
const _shadowFlatQuat = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  -Math.PI / 2
);

// 2-bone analytical IK scratch math
const _invTorsoMat = new THREE.Matrix4();
const _basisMat = new THREE.Matrix4();
const _targetPos = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _poleDir = new THREE.Vector3();
const _bendNormal = new THREE.Vector3();
const _elbowDir = new THREE.Vector3();
const _forearmDir = new THREE.Vector3();
const _hinge = new THREE.Vector3();
const _xAxis = new THREE.Vector3();
const _yBasis = new THREE.Vector3();
const _zAxis = new THREE.Vector3();

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function getShadowDiscGeometry(): THREE.BufferGeometry {
  if (!cachedShadowDiscGeo) {
    cachedShadowDiscGeo = new THREE.PlaneGeometry(0.95, 0.95);
  }
  return cachedShadowDiscGeo;
}

function getJointCapGeometries(): JointCapGeometries {
  if (!cachedJointCapGeos) {
    cachedJointCapGeos = {
      shoulder: new THREE.SphereGeometry(0.062, 6, 4),
      elbow: new THREE.SphereGeometry(0.048, 6, 4),
      hip: new THREE.SphereGeometry(0.075, 6, 4),
      knee: new THREE.SphereGeometry(0.062, 6, 4),
      handWrap: createLoftGeometry(
        [
          { y: -0.026, radiusX: 0.032, radiusZ: 0.034 },
          { y: 0.0, radiusX: 0.036, radiusZ: 0.038 },
          { y: 0.026, radiusX: 0.030, radiusZ: 0.032 },
        ],
        { segments: 6 }
      ),
    };
  }
  return cachedJointCapGeos;
}

function getSharedWeaponGeometries(): SharedWeaponGeometries {
  if (cachedWeaponGeos) {
    return cachedWeaponGeos;
  }

  // All weapon parts built organically with LoftMesh, barrel pointing strictly -Z
  cachedWeaponGeos = {
    rifleReceiver: createLoftGeometry(
      [
        { y: -0.032, radiusX: 0.022, radiusZ: 0.16, offsetZ: -0.08 },
        { y: 0.012, radiusX: 0.024, radiusZ: 0.17, offsetZ: -0.08 },
        { y: 0.034, radiusX: 0.018, radiusZ: 0.14, offsetZ: -0.07 },
      ],
      { segments: 8 }
    ),
    rifleBarrel: createLoftGeometry(
      [
        { y: 0.004, radiusX: 0.010, radiusZ: 0.22, offsetZ: -0.44 },
        { y: 0.018, radiusX: 0.010, radiusZ: 0.22, offsetZ: -0.44 },
      ],
      { segments: 8 }
    ),
    rifleStock: createLoftGeometry(
      [
        { y: -0.050, radiusX: 0.016, radiusZ: 0.11, offsetZ: 0.14 },
        { y: 0.010, radiusX: 0.019, radiusZ: 0.12, offsetZ: 0.13 },
      ],
      { segments: 8 }
    ),
    curvedMag: createLoftGeometry(
      [
        { y: -0.16, radiusX: 0.014, radiusZ: 0.032, offsetZ: -0.15 },
        { y: -0.09, radiusX: 0.015, radiusZ: 0.034, offsetZ: -0.125 },
        { y: -0.02, radiusX: 0.015, radiusZ: 0.034, offsetZ: -0.11 },
      ],
      { segments: 6 }
    ),
    straightMag: createLoftGeometry(
      [
        { y: -0.14, radiusX: 0.014, radiusZ: 0.030, offsetZ: -0.12 },
        { y: -0.02, radiusX: 0.015, radiusZ: 0.032, offsetZ: -0.11 },
      ],
      { segments: 6 }
    ),
    carryHandle: createLoftGeometry(
      [
        { y: 0.032, radiusX: 0.012, radiusZ: 0.075, offsetZ: -0.07 },
        { y: 0.056, radiusX: 0.010, radiusZ: 0.068, offsetZ: -0.07 },
      ],
      { segments: 6 }
    ),
    sniperStock: createLoftGeometry(
      [
        { y: -0.045, radiusX: 0.022, radiusZ: 0.26, offsetZ: -0.03 },
        { y: 0.016, radiusX: 0.024, radiusZ: 0.27, offsetZ: -0.03 },
      ],
      { segments: 8 }
    ),
    sniperScope: createLoftGeometry(
      [
        { y: 0.036, radiusX: 0.015, radiusZ: 0.13, offsetZ: -0.09 },
        { y: 0.064, radiusX: 0.017, radiusZ: 0.14, offsetZ: -0.09 },
      ],
      { segments: 10 }
    ),
    pistolFrame: createLoftGeometry(
      [
        { y: -0.012, radiusX: 0.014, radiusZ: 0.088, offsetZ: -0.06 },
        { y: 0.010, radiusX: 0.015, radiusZ: 0.092, offsetZ: -0.06 },
      ],
      { segments: 6 }
    ),
    pistolSlide: createLoftGeometry(
      [
        { y: 0.010, radiusX: 0.015, radiusZ: 0.094, offsetZ: -0.062 },
        { y: 0.032, radiusX: 0.014, radiusZ: 0.092, offsetZ: -0.062 },
      ],
      { segments: 6 }
    ),
    pistolGrip: createLoftGeometry(
      [
        { y: -0.085, radiusX: 0.014, radiusZ: 0.024, offsetZ: 0.014 },
        { y: -0.010, radiusX: 0.015, radiusZ: 0.026, offsetZ: 0.0 },
      ],
      { segments: 6 }
    ),
    knifeBlade: createLoftGeometry(
      [
        { y: 0.002, radiusX: 0.004, radiusZ: 0.085, offsetZ: -0.10 },
        { y: 0.018, radiusX: 0.003, radiusZ: 0.075, offsetZ: -0.095 },
      ],
      { segments: 6 }
    ),
    knifeHandle: createLoftGeometry(
      [
        { y: -0.010, radiusX: 0.012, radiusZ: 0.050, offsetZ: 0.01 },
        { y: 0.012, radiusX: 0.012, radiusZ: 0.050, offsetZ: 0.01 },
      ],
      { segments: 8 }
    ),
    fragGrenade: createLoftGeometry(
      [
        { y: -0.045, radiusX: 0.024, radiusZ: 0.024 },
        { y: 0.0, radiusX: 0.036, radiusZ: 0.036 },
        { y: 0.045, radiusX: 0.022, radiusZ: 0.022 },
        { y: 0.062, radiusX: 0.014, radiusZ: 0.014 },
      ],
      { segments: 10 }
    ),
    stunGrenade: createLoftGeometry(
      [
        { y: -0.052, radiusX: 0.023, radiusZ: 0.023 },
        { y: 0.0, radiusX: 0.025, radiusZ: 0.025 },
        { y: 0.052, radiusX: 0.023, radiusZ: 0.023 },
        { y: 0.068, radiusX: 0.014, radiusZ: 0.014 },
      ],
      { segments: 10 }
    ),
    breachPack: createLoftGeometry(
      [
        { y: -0.035, radiusX: 0.075, radiusZ: 0.055, offsetZ: -0.02 },
        { y: 0.035, radiusX: 0.075, radiusZ: 0.055, offsetZ: -0.02 },
      ],
      { segments: 8 }
    ),
  };

  return cachedWeaponGeos;
}

function colorizeGeo(
  geo: THREE.BufferGeometry,
  mat: THREE.MeshLambertMaterial
): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
  const count = nonIdx.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const c = mat.color;
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return nonIdx;
}

function buildWeaponVisualGroup(weaponId: string): THREE.Group {
  const g = getSharedWeaponGeometries();
  const mats = getSharedWeaponMaterials();
  const group = new THREE.Group();

  if (!cachedMergedWeaponMat) {
    cachedMergedWeaponMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  }

  let mergedGeo = cachedWeaponMergedGeos.get(weaponId);
  if (!mergedGeo) {
    const parts: THREE.BufferGeometry[] = [];
    switch (weaponId) {
      case 'r47':
        parts.push(
          colorizeGeo(g.rifleReceiver, mats.metal),
          colorizeGeo(g.rifleBarrel, mats.metal),
          colorizeGeo(g.rifleStock, mats.wood),
          colorizeGeo(g.curvedMag, mats.metal)
        );
        break;
      case 't16':
        parts.push(
          colorizeGeo(g.rifleReceiver, mats.darkPolymer),
          colorizeGeo(g.rifleBarrel, mats.metal),
          colorizeGeo(g.rifleStock, mats.darkPolymer),
          colorizeGeo(g.straightMag, mats.metal),
          colorizeGeo(g.carryHandle, mats.darkPolymer)
        );
        break;
      case 'sr338':
        parts.push(
          colorizeGeo(g.sniperStock, mats.olivePolymer),
          colorizeGeo(g.rifleBarrel, mats.metal),
          colorizeGeo(g.sniperScope, mats.darkPolymer),
          colorizeGeo(g.straightMag, mats.darkPolymer)
        );
        break;
      case 'h50':
        parts.push(
          colorizeGeo(g.pistolFrame, mats.darkPolymer),
          colorizeGeo(g.pistolSlide, mats.metal),
          colorizeGeo(g.pistolGrip, mats.darkPolymer)
        );
        break;
      case 'p45':
      case 'p9':
        parts.push(
          colorizeGeo(g.pistolFrame, mats.darkPolymer),
          colorizeGeo(g.pistolSlide, mats.darkPolymer),
          colorizeGeo(g.pistolGrip, mats.darkPolymer)
        );
        break;
      case 'blade':
        parts.push(
          colorizeGeo(g.knifeHandle, mats.darkPolymer),
          colorizeGeo(g.knifeBlade, mats.metal)
        );
        break;
      case 'frag':
        parts.push(colorizeGeo(g.fragGrenade, mats.olivePolymer));
        break;
      case 'stun':
        parts.push(colorizeGeo(g.stunGrenade, mats.metal));
        break;
      case 'breach':
        parts.push(colorizeGeo(g.breachPack, mats.olivePolymer));
        break;
      default:
        parts.push(
          colorizeGeo(g.rifleReceiver, mats.metal),
          colorizeGeo(g.rifleBarrel, mats.metal),
          colorizeGeo(g.rifleStock, mats.darkPolymer)
        );
        break;
    }
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (merged) {
      mergedGeo = merged;
      cachedWeaponMergedGeos.set(weaponId, mergedGeo);
    }
  }

  if (mergedGeo) {
    group.add(new THREE.Mesh(mergedGeo, cachedMergedWeaponMat));
  }
  return group;
}

/**
 * Sandline Tactical character rig backed by preloaded, normalized GLB character models,
 * projected ground blob shadow, 3rd-person weapon mount parented to the right hand socket
 * with 2-bone left-arm IK onto the foregrip, velocity-synced locomotion & ready-aim idle,
 * slope-aligned grounded death collapse & dropped weapon, and live-synced capsule hitboxes.
 *
 * Local forward is -Z (character right is +X, up is +Y), matching BotController yaw.
 */
export class CharacterRig {
  public readonly root: THREE.Group;
  public readonly skinBundle: FactionSkinBundle;
  public readonly hitboxes: HitboxVolume[];

  private readonly fallPivot: THREE.Group;
  private readonly modelPivot: THREE.Group;
  private readonly articulated: ArticulatedCharacterRig | null;
  private readonly rightHandSocket: THREE.Group;
  private readonly weaponMount: THREE.Group;
  private readonly leftGripAnchor: THREE.Object3D;
  private readonly droppedWeaponGroup: THREE.Group;

  // Hitbox bones (synced directly to live articulated joint pivots when available)
  private readonly hitboxRig: THREE.Group;
  private readonly hbHead: THREE.Object3D;
  private readonly hbChest: THREE.Object3D;
  private readonly hbStomach: THREE.Object3D;
  private readonly hbArmL: THREE.Object3D;
  private readonly hbArmR: THREE.Object3D;
  private readonly hbLegL: THREE.Object3D;
  private readonly hbLegR: THREE.Object3D;

  private readonly shadowMesh: THREE.Mesh;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;

  private readonly weaponVisuals = new Map<string, THREE.Group>();
  private readonly droppedWeaponVisuals = new Map<string, THREE.Group>();
  private activeWeaponId = '';

  // Smooth animation state (zero per-frame heap allocations)
  private walkPhase = 0;
  private idleTime = 0;
  private strideBlend = 0;
  private crouchBlend = 0;
  private airBlend = 0;
  private smoothPitch = 0;

  constructor(skinId: FactionSkinId, maxAnisotropy = 4) {
    this.root = new THREE.Group();
    this.skinBundle = getFactionSkinBundle(skinId, maxAnisotropy);

    // Projected ground blob shadow (zero runtime shadowMap)
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      map: getGroundShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    this.shadowMesh = new THREE.Mesh(getShadowDiscGeometry(), this.shadowMaterial);
    this.shadowMesh.quaternion.copy(_shadowFlatQuat);
    this.shadowMesh.position.set(0, 0.025, 0);
    this.shadowMesh.renderOrder = 1;
    this.root.add(this.shadowMesh);

    // Fall pivot keeps shadow flat on ground during directional death collapse
    this.fallPivot = new THREE.Group();
    this.root.add(this.fallPivot);

    // Model pivot anchored at feet (y = 0)
    this.modelPivot = new THREE.Group();
    this.fallPivot.add(this.modelPivot);

    this.articulated = buildArticulatedCharacterRig(skinId);
    this.rightHandSocket = new THREE.Group();
    this.weaponMount = new THREE.Group();
    this.leftGripAnchor = new THREE.Object3D();
    this.leftGripAnchor.position.set(0, -0.01, -0.27);
    this.weaponMount.add(this.leftGripAnchor);

    if (this.articulated) {
      this.modelPivot.add(this.articulated.root);
      this.installJointCapsAndHandWraps(this.articulated);

      // Right hand socket at distal end of forearmR inside elbowRPivot
      this.rightHandSocket.position.set(FOREARM_PALM_OFFSET_X, -0.01, 0);
      this.articulated.elbowRPivot.add(this.rightHandSocket);

      // Weapon mount parented directly to rightHandSocket (pistol grip at palm origin 0,0,0)
      this.weaponMount.position.set(0, 0, 0);
      this.rightHandSocket.add(this.weaponMount);
    } else {
      const modelRoot = cloneNormalizedCharacterModel(skinId);
      if (modelRoot) {
        this.modelPivot.add(modelRoot);
      }
      this.weaponMount.position.set(0.19, 1.16, -0.24);
      this.modelPivot.add(this.weaponMount);
    }
    this.weaponMount.rotation.set(0, 0, 0);

    // Dropped weapon group resting flat on floor when dead
    this.droppedWeaponGroup = new THREE.Group();
    this.droppedWeaponGroup.visible = false;
    this.root.add(this.droppedWeaponGroup);

    // Pre-build third-person weapon visuals & dropped copies for zero-allocation switching
    const weaponIds = [
      'r47',
      't16',
      'sr338',
      'p45',
      'p9',
      'h50',
      'blade',
      'frag',
      'stun',
      'breach',
    ];
    for (let i = 0; i < weaponIds.length; i++) {
      const id = weaponIds[i];
      const vis = buildWeaponVisualGroup(id);
      vis.visible = false;
      this.weaponMount.add(vis);
      this.weaponVisuals.set(id, vis);

      const dropVis = buildWeaponVisualGroup(id);
      dropVis.visible = false;
      this.droppedWeaponGroup.add(dropVis);
      this.droppedWeaponVisuals.set(id, dropVis);
    }
    this.setWeaponVisual('r47');

    // Hitbox bones: attached directly to live articulated joint pivots (unit scale)
    this.hitboxRig = new THREE.Group();
    this.hbHead = new THREE.Object3D();
    this.hbChest = new THREE.Object3D();
    this.hbStomach = new THREE.Object3D();
    this.hbArmL = new THREE.Object3D();
    this.hbArmR = new THREE.Object3D();
    this.hbLegL = new THREE.Object3D();
    this.hbLegR = new THREE.Object3D();

    if (this.articulated) {
      this.hbHead.position.set(0, 0.14, 0);
      this.articulated.headPivot.add(this.hbHead);

      this.hbChest.position.set(0, 0.44, 0);
      this.articulated.torsoPivot.add(this.hbChest);

      this.hbStomach.position.set(0, 0.14, 0);
      this.articulated.torsoPivot.add(this.hbStomach);

      this.hbArmL.position.set(-0.14, 0, 0);
      this.hbArmL.rotation.z = Math.PI / 2;
      this.articulated.shoulderLPivot.add(this.hbArmL);

      this.hbArmR.position.set(0.14, 0, 0);
      this.hbArmR.rotation.z = -Math.PI / 2;
      this.articulated.shoulderRPivot.add(this.hbArmR);

      this.hbLegL.position.set(0, -0.36, 0);
      this.articulated.hipLPivot.add(this.hbLegL);

      this.hbLegR.position.set(0, -0.36, 0);
      this.articulated.hipRPivot.add(this.hbLegR);
    } else {
      this.root.add(this.hitboxRig);
      this.hbHead.position.set(0, 1.50, 0);
      this.hitboxRig.add(this.hbHead);
      this.hbChest.position.set(0, 1.22, 0);
      this.hitboxRig.add(this.hbChest);
      this.hbStomach.position.set(0, 0.92, 0);
      this.hitboxRig.add(this.hbStomach);
      this.hbArmL.position.set(-0.28, 1.24, 0);
      this.hitboxRig.add(this.hbArmL);
      this.hbArmR.position.set(0.28, 1.24, 0);
      this.hitboxRig.add(this.hbArmR);
      this.hbLegL.position.set(-0.11, 0.42, 0);
      this.hitboxRig.add(this.hbLegL);
      this.hbLegR.position.set(0.11, 0.42, 0);
      this.hitboxRig.add(this.hbLegR);
    }

    // Capsule hitboxes (HEAD = 4x, CHEST = 1x, STOMACH = 1.25x, LIMB = 0.75x)
    this.hitboxes = [
      {
        zone: 'HEAD',
        bone: this.hbHead,
        localOffset: new THREE.Vector3(0, this.articulated ? 0 : 0.08, 0),
        radius: 0.145,
        halfHeight: 0.06,
      },
      {
        zone: 'CHEST',
        bone: this.hbChest,
        localOffset: new THREE.Vector3(0, 0, 0),
        radius: 0.21,
        halfHeight: 0.12,
      },
      {
        zone: 'STOMACH',
        bone: this.hbStomach,
        localOffset: new THREE.Vector3(0, 0, 0),
        radius: 0.19,
        halfHeight: 0.10,
      },
      {
        zone: 'LIMB',
        bone: this.hbArmL,
        localOffset: new THREE.Vector3(0, 0, 0),
        radius: 0.095,
        halfHeight: 0.16,
      },
      {
        zone: 'LIMB',
        bone: this.hbArmR,
        localOffset: new THREE.Vector3(0, 0, 0),
        radius: 0.095,
        halfHeight: 0.16,
      },
      {
        zone: 'LIMB',
        bone: this.hbLegL,
        localOffset: new THREE.Vector3(0, 0, 0),
        radius: 0.115,
        halfHeight: 0.28,
      },
      {
        zone: 'LIMB',
        bone: this.hbLegR,
        localOffset: new THREE.Vector3(0, 0, 0),
        radius: 0.115,
        halfHeight: 0.28,
      },
    ];

    // Apply initial two-handed weapon stance immediately (never T-pose)
    this.root.updateMatrixWorld(true);
    this.applyWeaponStance('rifle', 0, 0, 0, 0, 1);
    this.root.updateMatrixWorld(true);
  }

  /**
   * Adds low-poly uniform-colored joint-cap spheres at shoulder/elbow/hip/knee pivots
   * to eliminate torn limb seams, plus compact gloved hand wraps to eliminate splayed jazz-hands.
   */
  private installJointCapsAndHandWraps(rig: ArticulatedCharacterRig): void {
    const geos = getJointCapGeometries();
    const uniformMat = this.skinBundle.bodyMaterial;
    const gloveMat = this.skinBundle.gloveMaterial;

    const addCap = (pivot: THREE.Group, geo: THREE.BufferGeometry): void => {
      const cap = new THREE.Mesh(geo, uniformMat);
      pivot.add(cap);
    };

    addCap(rig.shoulderLPivot, geos.shoulder);
    addCap(rig.shoulderRPivot, geos.shoulder);
    addCap(rig.elbowLPivot, geos.elbow);
    addCap(rig.elbowRPivot, geos.elbow);
    addCap(rig.hipLPivot, geos.hip);
    addCap(rig.hipRPivot, geos.hip);
    addCap(rig.kneeLPivot, geos.knee);
    addCap(rig.kneeRPivot, geos.knee);

    // Compact forearm taper so open palms don't splay outward like T-pose jazz hands
    const tuckForearm = (elbowPivot: THREE.Group): void => {
      for (let i = 0; i < elbowPivot.children.length; i++) {
        const child = elbowPivot.children[i];
        if ((child as THREE.Mesh).isMesh) {
          child.scale.set(0.96, 0.86, 0.86);
        }
      }
    };
    tuckForearm(rig.elbowLPivot);
    tuckForearm(rig.elbowRPivot);

    // Compact gloved gripping wraps at left and right palm centers
    const rightWrap = new THREE.Mesh(geos.handWrap, gloveMat);
    rightWrap.position.set(FOREARM_PALM_OFFSET_X, -0.01, 0);
    rightWrap.rotation.z = Math.PI / 2;
    rig.elbowRPivot.add(rightWrap);

    const leftWrap = new THREE.Mesh(geos.handWrap, gloveMat);
    leftWrap.position.set(-FOREARM_PALM_OFFSET_X, -0.01, 0);
    leftWrap.rotation.z = Math.PI / 2;
    rig.elbowLPivot.add(leftWrap);
  }

  /**
   * Switches the active third-person weapon model held in the right hand (and dropped copy)
   * with zero heap allocation.
   */
  public setWeaponVisual(weaponId: string): void {
    if (this.activeWeaponId === weaponId) {
      return;
    }
    const prev = this.weaponVisuals.get(this.activeWeaponId);
    if (prev) {
      prev.visible = false;
    }
    const prevDrop = this.droppedWeaponVisuals.get(this.activeWeaponId);
    if (prevDrop) {
      prevDrop.visible = false;
    }

    let next = this.weaponVisuals.get(weaponId);
    if (!next) {
      next = this.weaponVisuals.get('r47');
    }
    if (next) {
      next.visible = true;
    }

    let nextDrop = this.droppedWeaponVisuals.get(weaponId);
    if (!nextDrop) {
      nextDrop = this.droppedWeaponVisuals.get('r47');
    }
    if (nextDrop) {
      nextDrop.visible = true;
    }

    this.activeWeaponId = weaponId;
  }

  /**
   * Lightweight 2-bone analytical IK solver driving shoulderLPivot and elbowLPivot
   * so the left palm touches leftGripAnchor in Idle, Walk, Run, Crouch, and Spectator views.
   * Zero per-frame heap allocations.
   */
  private solveLeftArmIK(rig: ArticulatedCharacterRig): void {
    rig.torsoPivot.updateMatrixWorld(true);
    this.weaponMount.updateMatrixWorld(true);

    // Transform leftGripAnchor world position into torsoPivot local space
    _targetPos.setFromMatrixPosition(this.leftGripAnchor.matrixWorld);
    _invTorsoMat.copy(rig.torsoPivot.matrixWorld).invert();
    _targetPos.applyMatrix4(_invTorsoMat);

    _toTarget.copy(_targetPos).sub(rig.shoulderLPivot.position);
    const rawDist = _toTarget.length();
    if (rawDist < 1e-4) {
      return;
    }

    const L1 = UPPER_ARM_LENGTH;
    const L2 = FOREARM_LENGTH;
    const d = clamp(rawDist, 0.06, L1 + L2 - 0.005);
    _dir.copy(_toTarget).divideScalar(rawDist);
    _toTarget.copy(_dir).multiplyScalar(d);

    const cosAlpha = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
    const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

    // Natural downward-left pole hint for left elbow
    _poleDir.set(-0.52, -0.82, 0.24).normalize();
    _bendNormal.copy(_poleDir).addScaledVector(_dir, -_poleDir.dot(_dir));
    if (_bendNormal.lengthSq() < 1e-6) {
      _bendNormal.set(0, -1, 0);
    } else {
      _bendNormal.normalize();
    }

    // Upper arm vector (S -> E) and forearm direction (E -> T) in torsoPivot space
    _elbowDir
      .copy(_dir)
      .multiplyScalar(L1 * cosAlpha)
      .addScaledVector(_bendNormal, L1 * sinAlpha);
    _forearmDir.copy(_toTarget).sub(_elbowDir).normalize();

    // Unit upper arm direction
    _elbowDir.divideScalar(L1);

    // Hinge axis (elbow bends around -Y in shoulderLPivot local space)
    _hinge.crossVectors(_elbowDir, _forearmDir);
    if (_hinge.lengthSq() < 1e-6) {
      _hinge.crossVectors(_bendNormal, _elbowDir);
    }
    _hinge.normalize();

    // Orthonormal basis for shoulderLPivot where local -X = _elbowDir, local -Y = _hinge
    _xAxis.copy(_elbowDir).negate();
    _yBasis.copy(_hinge).negate();
    _zAxis.crossVectors(_xAxis, _yBasis).normalize();
    _basisMat.makeBasis(_xAxis, _yBasis, _zAxis);
    rig.shoulderLPivot.quaternion.setFromRotationMatrix(_basisMat);

    // Elbow bend angle around +Y (negative Y rotation swings -X forward toward -Z)
    const elbowTheta = Math.acos(clamp(_elbowDir.dot(_forearmDir), -1, 1));
    rig.elbowLPivot.quaternion.setFromAxisAngle(_yAxis, -elbowTheta);
  }

  private applyWeaponStance(
    category: CharacterAnimationState['weaponCategory'],
    pitch: number,
    recoil: number,
    stride: number,
    weaponBobY: number,
    cosW: number
  ): void {
    const rig = this.articulated;
    if (!rig) {
      return;
    }

    if (category === 'pistol') {
      rig.shoulderRPivot.rotation.set(
        0.54 + pitch * 0.50 + recoil * 0.16,
        0.64,
        -0.98
      );
      rig.elbowRPivot.rotation.set(0.06, 1.02 + weaponBobY * 0.8, 0.08);
      this.leftGripAnchor.position.set(0, -0.025, 0.0);
    } else if (category === 'knife' || category === 'grenade') {
      rig.shoulderRPivot.rotation.set(
        0.38 + pitch * 0.35 + cosW * 0.08 * stride,
        0.46,
        -1.04
      );
      rig.elbowRPivot.rotation.set(0.04, 1.15 + weaponBobY * 0.8, 0.06);
      rig.shoulderLPivot.rotation.set(0.20 - cosW * 0.08 * stride, -0.24, 1.16);
      rig.elbowLPivot.rotation.set(0.04, -0.68, -0.05);
    } else {
      // Two-handed rifle grip: right palm holds pistol grip, buttstock tucks to shoulder
      rig.shoulderRPivot.rotation.set(
        0.46 + pitch * 0.45 + recoil * 0.12 + cosW * 0.025 * stride,
        0.62,
        -0.94
      );
      rig.elbowRPivot.rotation.set(
        0.08,
        1.22 + weaponBobY * 0.6 - recoil * 0.08,
        0.10
      );
      this.leftGripAnchor.position.set(0, -0.01, -0.27);
    }

    // Orient weaponMount (child of rightHandSocket) so barrel points strictly down bot's aim ray (yaw + pitch)
    rig.pelvisPivot.updateMatrixWorld(true);
    this.rightHandSocket.getWorldQuaternion(_qSocketWorld);
    _eulerScratch.set(pitch * 0.88 + recoil * 0.20, 0, 0);
    _qAimLocal.setFromEuler(_eulerScratch);
    _qDesiredWorld.copy(this.root.quaternion).multiply(_qAimLocal);
    this.weaponMount.quaternion.copy(_qSocketWorld).invert().multiply(_qDesiredWorld);

    // Solve 2-bone analytical IK for left arm onto weapon's foregrip/pistol grip
    if (category !== 'knife' && category !== 'grenade') {
      this.solveLeftArmIK(rig);
    }
  }

  /**
   * Updates velocity-synced locomotion, ready-aim idle breathing, two-handed weapon stance
   * with right-hand socket & 2-bone left-arm IK, crouch compression, aim pitch, recoil kick,
   * slope-aligned grounded death collapse & dropped weapon, projected blob shadow, and synced hitboxes.
   * Zero GC allocations.
   */
  public update(
    dt: number,
    state: CharacterAnimationState,
    groundY: number,
    groundNormal?: { nx: number; ny: number; nz: number }
  ): void {
    const safeDt = dt > 0.05 ? 0.05 : dt;
    const blendFast = 1 - Math.exp(-14 * safeDt);
    const blendMed = 1 - Math.exp(-10 * safeDt);

    this.crouchBlend = lerp(
      this.crouchBlend,
      state.crouching ? 1 : 0,
      blendFast
    );
    this.airBlend = lerp(this.airBlend, state.grounded ? 0 : 1, blendMed);
    this.smoothPitch = lerp(
      this.smoothPitch,
      clamp(state.aimPitch, -1.35, 1.35),
      blendFast
    );

    const planarSpeed = Math.hypot(state.moveSpeed, state.strafeSpeed);
    const maxRefSpeed = 5.4;
    const speedRatio = clamp(planarSpeed / maxRefSpeed, 0, 1);
    const targetStride = state.grounded ? speedRatio : 0;
    this.strideBlend = lerp(this.strideBlend, targetStride, blendMed);

    if (planarSpeed > 0.15 && state.grounded && state.alive) {
      const dirSign = state.moveSpeed >= -0.25 ? 1 : -1;
      this.walkPhase += dirSign * planarSpeed * safeDt * 2.45;
    }
    this.idleTime += safeDt;

    // Resolve floor normal (default +Y)
    if (groundNormal) {
      _groundNorm.set(groundNormal.nx, groundNormal.ny, groundNormal.nz);
      if (_groundNorm.lengthSq() > 1e-6) {
        _groundNorm.normalize();
      } else {
        _groundNorm.set(0, 1, 0);
      }
    } else {
      _groundNorm.set(0, 1, 0);
    }
    _qSlope.setFromUnitVectors(_upVec, _groundNorm);

    // Update projected ground blob shadow under character aligned to ground slope
    const relGroundY = groundY - this.root.position.y;
    const heightAbove = Math.max(0, -relGroundY);
    this.shadowMesh.position.set(0, relGroundY + 0.025, 0);
    this.shadowMesh.quaternion.copy(_qSlope).multiply(_shadowFlatQuat);

    if (!state.alive) {
      // Hide weapon in dead hand and place dropped weapon flat on ground aligned to slope
      this.weaponMount.visible = false;
      this.droppedWeaponGroup.visible = true;
      this.droppedWeaponGroup.position.set(0.28, relGroundY + 0.03, -0.18);
      this.droppedWeaponGroup.quaternion.copy(_qSlope).multiply(_qDropFlat);

      // Grounded death collapse over 0.45s: rotate flat onto sloped floor normal under feet
      const t = clamp(state.deathTime / 0.45, 0, 1);
      const ease = 1 - (1 - t) * (1 - t);
      const fallAngle = ease * 1.48;

      // Convert world knockback direction to root local space
      const ry = this.root.rotation.y;
      const cosY = Math.cos(ry);
      const sinY = Math.sin(ry);
      let lx = state.deathDirX * cosY - state.deathDirZ * sinY;
      let lz = state.deathDirX * sinY + state.deathDirZ * cosY;
      let len = Math.hypot(lx, lz);
      if (len < 1e-3) {
        lx = 0;
        lz = 1;
      } else {
        lx /= len;
        lz /= len;
      }

      // Bias toward forward/backward collapse so limbs never plunge below groundY
      lx = clamp(lx, -0.30, 0.30);
      if (Math.abs(lz) < 0.25) {
        lz = lz >= 0 ? 0.95 : -0.95;
      }
      len = Math.hypot(lx, lz);
      lx /= len;
      lz /= len;

      // Axis perpendicular to (+Y) x (lx, 0, lz) = (lz, 0, -lx)
      _fallAxis.set(lz, 0, -lx).normalize();
      _qFall.setFromAxisAngle(_fallAxis, fallAngle);
      this.fallPivot.quaternion.copy(_qSlope).multiply(_qFall);

      const fallHeight = 0.16 + Math.abs(lx) * 0.12;
      const targetFallY = clamp(relGroundY, -2.0, 0.5) + fallHeight;
      this.fallPivot.position.set(0, lerp(0, targetFallY, ease), 0);

      this.modelPivot.position.set(0, 0, 0);
      this.modelPivot.rotation.set(0, 0, 0);
      this.modelPivot.scale.set(1, 1, 1);

      if (this.articulated) {
        const rig = this.articulated;
        rig.pelvisPivot.position.set(0, lerp(rig.pelvisPivot.position.y, 0.78, ease), 0);
        rig.pelvisPivot.rotation.set(0, 0, 0);
        rig.torsoPivot.rotation.set(lerp(rig.torsoPivot.rotation.x, -0.14, ease), 0, 0);
        rig.headPivot.rotation.set(lerp(rig.headPivot.rotation.x, 0.28, ease), 0.16 * ease, 0);

        // Relax knees, hips, shoulders, and elbows into a natural ragdoll collapse
        rig.hipRPivot.rotation.set(lerp(rig.hipRPivot.rotation.x, 0.24, ease), 0, 0.12 * ease);
        rig.hipLPivot.rotation.set(lerp(rig.hipLPivot.rotation.x, 0.12, ease), 0, -0.14 * ease);
        rig.kneeRPivot.rotation.set(lerp(rig.kneeRPivot.rotation.x, -0.36, ease), 0, 0);
        rig.kneeLPivot.rotation.set(lerp(rig.kneeLPivot.rotation.x, -0.58, ease), 0, 0);

        rig.shoulderRPivot.rotation.set(
          lerp(rig.shoulderRPivot.rotation.x, 0.16, ease),
          lerp(rig.shoulderRPivot.rotation.y, 0.22, ease),
          lerp(rig.shoulderRPivot.rotation.z, -1.20, ease)
        );
        rig.elbowRPivot.rotation.set(0, lerp(rig.elbowRPivot.rotation.y, 0.52, ease), 0);
        rig.shoulderLPivot.rotation.set(
          lerp(rig.shoulderLPivot.rotation.x, 0.10, ease),
          lerp(rig.shoulderLPivot.rotation.y, -0.24, ease),
          lerp(rig.shoulderLPivot.rotation.z, 1.24, ease)
        );
        rig.elbowLPivot.rotation.set(0, lerp(rig.elbowLPivot.rotation.y, -0.48, ease), 0);
      } else {
        const crouchScale = 1.0 - this.crouchBlend * 0.35;
        this.modelPivot.scale.set(1, crouchScale, 1);
      }

      const deathShadowScale = 1.0 + ease * 0.35;
      this.shadowMesh.scale.set(deathShadowScale, deathShadowScale * 1.25, 1);
      this.shadowMaterial.opacity = lerp(0.9, 0.52, ease);

      this.root.updateMatrixWorld(true);
      return;
    }

    // Alive state: show weapon in hand, hide dropped copy, reset fall pivot
    this.weaponMount.visible = true;
    this.droppedWeaponGroup.visible = false;
    this.fallPivot.quaternion.identity();
    this.fallPivot.position.set(0, 0, 0);

    const sinW = Math.sin(this.walkPhase);
    const cosW = Math.cos(this.walkPhase);
    const crouch = this.crouchBlend;
    const stride = this.strideBlend;
    const idleWeight = 1 - stride;
    const air = this.airBlend;
    const recoil = clamp(state.recoilKick, 0, 1.5);
    const pitch = this.smoothPitch;

    // Subtle ready-aim idle breathing bob when stationary
    const breath = Math.sin(this.idleTime * 2.1);
    const idleBob = breath * 0.004 * idleWeight * (1 - crouch * 0.5);

    const walkBob =
      Math.abs(sinW) * 0.028 * stride * (1 - crouch * 0.5) + air * 0.03 + idleBob;
    const strafeLean = clamp(state.strafeSpeed / 5.0, -1, 1);
    const weaponBobY =
      Math.sin(this.walkPhase * 2) * 0.014 * stride + breath * 0.005 * idleWeight;

    if (this.articulated) {
      const rig = this.articulated;
      this.modelPivot.scale.set(1, 1, 1);
      this.modelPivot.position.set(0, 0, 0);
      this.modelPivot.rotation.set(0, 0, 0);

      // Pelvis drop for tactical crouch (~1.15m eye height) with velocity-scaled hip bounce
      const pelvisY = 0.78 - crouch * 0.346 + walkBob;
      rig.pelvisPivot.position.set(0, pelvisY, 0);
      rig.pelvisPivot.rotation.set(0, sinW * 0.045 * stride, 0);

      // Upper-body lean, pitch tracking, breathing, and strafe tilt
      rig.torsoPivot.rotation.set(
        crouch * 0.18 - stride * 0.06 + breath * 0.012 * idleWeight + recoil * 0.06 - pitch * 0.14,
        sinW * 0.055 * stride,
        -strafeLean * 0.08 * (1 - crouch * 0.35)
      );

      // Head tracks aimPitch and subtle counter-bob
      rig.headPivot.rotation.set(
        pitch * 0.72 + recoil * 0.08 - crouch * 0.12 + breath * 0.008 * idleWeight,
        -sinW * 0.035 * stride,
        strafeLean * 0.04
      );

      // Velocity-synced leg stride swing + staggered ready-aim idle stance + knee flexion
      const idleHipR = 0.08 * idleWeight * (1 - crouch);
      const idleHipL = -0.06 * idleWeight * (1 - crouch);
      const hipSwing = sinW * 0.60 * stride;
      const crouchHip = crouch * 1.15;
      const airHip = air * 0.42;
      rig.hipRPivot.rotation.set(crouchHip + airHip + hipSwing + idleHipR, 0, 0.035);
      rig.hipLPivot.rotation.set(crouchHip + airHip * 0.7 - hipSwing + idleHipL, 0, -0.035);

      const idleKneeR = -0.14 * idleWeight * (1 - crouch);
      const idleKneeL = -0.10 * idleWeight * (1 - crouch);
      const kneeSwingR = -(0.12 + 0.62 * Math.max(0, cosW)) * stride;
      const kneeSwingL = -(0.12 + 0.62 * Math.max(0, -cosW)) * stride;
      const crouchKnee = -crouch * 1.95;
      const airKnee = -air * 0.78;
      rig.kneeRPivot.rotation.set(
        clamp(crouchKnee + airKnee + kneeSwingR * (1 - crouch * 0.55) + idleKneeR, -2.2, -0.05),
        0,
        0
      );
      rig.kneeLPivot.rotation.set(
        clamp(crouchKnee + airKnee + kneeSwingL * (1 - crouch * 0.55) + idleKneeL, -2.2, -0.05),
        0,
        0
      );

      // Two-handed weapon stance (right-hand socket + 2-bone left-arm IK)
      this.applyWeaponStance(
        state.weaponCategory,
        pitch,
        recoil,
        stride,
        weaponBobY,
        cosW
      );
    } else {
      // Fallback if GLB preload hasn't completed
      const crouchScale = 1.0 - crouch * 0.35;
      const volumeScale = 1.0 + crouch * 0.06;
      this.hbHead.position.y = 1.50 * crouchScale;
      this.hbChest.position.y = 1.22 * crouchScale;
      this.hbStomach.position.y = 0.92 * crouchScale;
      this.hbArmL.position.y = 1.24 * crouchScale;
      this.hbArmR.position.y = 1.24 * crouchScale;
      this.hbLegL.position.y = 0.42 * crouchScale;
      this.hbLegR.position.y = 0.42 * crouchScale;

      this.modelPivot.scale.set(volumeScale, crouchScale, volumeScale);
      this.modelPivot.position.set(0, walkBob, 0);
      this.modelPivot.rotation.set(
        -stride * 0.045 + crouch * 0.08 + recoil * 0.05 - pitch * 0.10,
        sinW * 0.045 * stride,
        -strafeLean * 0.075 * (1 - crouch * 0.4) + cosW * 0.024 * stride
      );
      this.weaponMount.position.set(0.19, 1.16 + weaponBobY, -0.24 - recoil * 0.03);
      this.weaponMount.rotation.set(pitch * 0.72 + recoil * 0.22, 0, 0);
    }

    // Shadow disc scales subtly with height above ground
    const shadowScale = Math.max(0.55, 1.0 - heightAbove * 0.22) * (1.0 + crouch * 0.08);
    this.shadowMesh.scale.set(shadowScale, shadowScale, 1);
    this.shadowMaterial.opacity = 0.9 * Math.max(0.25, 1.0 - heightAbove * 0.35);

    this.root.updateMatrixWorld(true);
  }
}
