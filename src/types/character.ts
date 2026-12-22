import * as THREE from 'three';
import { Team } from './game';

export type FactionSkinId =
  | 'DEFENDER_01'
  | 'DEFENDER_02'
  | 'DEFENDER_03'
  | 'DEFENDER_04'
  | 'ATTACKER_01'
  | 'ATTACKER_02'
  | 'ATTACKER_03'
  | 'ATTACKER_04';

export type HitboxZone = 'HEAD' | 'CHEST' | 'STOMACH' | 'LIMB';

export interface HitboxVolume {
  zone: HitboxZone;
  bone: THREE.Object3D;
  localOffset: THREE.Vector3;
  radius: number;
  halfHeight: number;
}

export interface CharacterAnimationState {
  moveSpeed: number;
  strafeSpeed: number;
  grounded: boolean;
  crouching: boolean;
  aimPitch: number;
  recoilKick: number;
  alive: boolean;
  deathTime: number;
  deathDirX: number;
  deathDirZ: number;
  weaponCategory: 'rifle' | 'pistol' | 'knife' | 'grenade';
}

export interface CharacterEntitySpec {
  id: string;
  team: Team;
  skin: FactionSkinId;
}
