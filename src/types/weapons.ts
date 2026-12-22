export type WeaponId =
  | 'r47'
  | 't16'
  | 'sr338'
  | 'p45'
  | 'p9'
  | 'h50'
  | 'blade'
  | 'frag'
  | 'stun'
  | 'breach';

export type WeaponSlot = 1 | 2 | 3 | 4 | 5;

export type WeaponCategory = 'rifle' | 'sniper' | 'pistol' | 'melee' | 'grenade' | 'c4';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  hudLabel: string;
  slot: WeaponSlot;
  category: WeaponCategory;
  teamRestriction: 'T' | 'CT' | 'BOTH';
  price: number;
  damage: number;
  armorRatio: number;
  rangeModifier: number;
  fireInterval: number;
  automatic: boolean;
  clipSize: number;
  maxReserve: number;
  reloadTime: number;
  deployTime: number;
  moveSpeed: number;
  baseSpread: number;
  moveSpreadFactor: number;
  crouchSpreadMultiplier: number;
  airSpreadPenalty: number;
  recoilClimb: number;
  recoilDecay: number;
  sprayPattern: readonly [number, number][];
  penetrationPower: number;
  hasSuppressor: boolean;
  hasScope: boolean;
  hasBurst: boolean;
  killReward: number;
  buyKey?: string;
}

export interface WeaponInstance {
  id: WeaponId;
  clip: number;
  reserve: number;
  silenced: boolean;
  burstMode: boolean;
}
