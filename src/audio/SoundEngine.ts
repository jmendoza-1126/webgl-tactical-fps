import * as THREE from 'three';
import type { SurfaceMaterialType } from '../types/map';
import type { WeaponId } from '../types/weapons';

export type SoundId =
  | 'r47'
  | 't16'
  | 't16_silenced'
  | 'sr338'
  | 'h50'
  | 'p45'
  | 'p45_silenced'
  | 'p9'
  | 'knife_swing'
  | 'knife_hit'
  | 'knife_deploy'
  | 'dink'
  | 'hit_flesh'
  | 'ricochet'
  | 'shell_clink'
  | 'step_sand'
  | 'step_flagstone'
  | 'step_tunnel'
  | 'step_wood'
  | 'step_metal'
  | 'reload'
  | 'grenade_bounce'
  | 'frag_explode'
  | 'stun_burst'
  | 'buy'
  | 'empty'
  | 'plant'
  | 'defuse'
  | 'round_start'
  | 't_win'
  | 'ct_win'
  | 'bomb_beep'
  | 'radio_chirp';

interface BiquadState {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

const MAX_AUDIBLE_DISTANCE = 68;
const TWO_PI = Math.PI * 2;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resetBiquad(state: BiquadState): void {
  state.x1 = 0;
  state.x2 = 0;
  state.y1 = 0;
  state.y2 = 0;
}

function runBiquad(
  data: Float32Array,
  b0: number,
  b1: number,
  b2: number,
  a1: number,
  a2: number,
  state: BiquadState
): void {
  let { x1, x2, y1, y2 } = state;
  for (let i = 0; i < data.length; i++) {
    const x0 = data[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    data[i] = y0;
  }
  state.x1 = x1;
  state.x2 = x2;
  state.y1 = y1;
  state.y2 = y2;
}

function applyOnePoleLowpass(data: Float32Array, sampleRate: number, cutoffHz: number): void {
  const rc = 1 / (TWO_PI * Math.max(20, cutoffHz));
  const dt = 1 / sampleRate;
  const alpha = dt / (rc + dt);
  let prev = 0;
  for (let i = 0; i < data.length; i++) {
    prev += alpha * (data[i] - prev);
    data[i] = prev;
  }
}

function applyOnePoleHighpass(data: Float32Array, sampleRate: number, cutoffHz: number): void {
  const rc = 1 / (TWO_PI * Math.max(20, cutoffHz));
  const dt = 1 / sampleRate;
  const alpha = rc / (rc + dt);
  let prevIn = 0;
  let prevOut = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const y = alpha * (prevOut + x - prevIn);
    prevIn = x;
    prevOut = y;
    data[i] = y;
  }
}

function applyBandpass(
  data: Float32Array,
  sampleRate: number,
  centerHz: number,
  q: number,
  state: BiquadState
): void {
  resetBiquad(state);
  const w0 = (TWO_PI * clamp(centerHz, 40, sampleRate * 0.45)) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.25, q));
  const a0 = 1 + alpha;
  runBiquad(data, alpha / a0, 0, -alpha / a0, (-2 * cosW0) / a0, (1 - alpha) / a0, state);
}

function applyBiquadLowpass(
  data: Float32Array,
  sampleRate: number,
  cutoffHz: number,
  q: number,
  state: BiquadState
): void {
  resetBiquad(state);
  const w0 = (TWO_PI * clamp(cutoffHz, 40, sampleRate * 0.45)) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.25, q));
  const a0 = 1 + alpha;
  const b1 = (1 - cosW0) / a0;
  const b0 = b1 * 0.5;
  runBiquad(data, b0, b1, b0, (-2 * cosW0) / a0, (1 - alpha) / a0, state);
}

function applyPeakingEq(
  data: Float32Array,
  sampleRate: number,
  centerHz: number,
  q: number,
  gainDb: number,
  state: BiquadState
): void {
  resetBiquad(state);
  const A = Math.pow(10, gainDb / 40);
  const w0 = (TWO_PI * clamp(centerHz, 40, sampleRate * 0.45)) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.25, q));
  const a0 = 1 + alpha / A;
  runBiquad(
    data,
    (1 + alpha * A) / a0,
    (-2 * cosW0) / a0,
    (1 - alpha * A) / a0,
    (-2 * cosW0) / a0,
    (1 - alpha / A) / a0,
    state
  );
}

function addEarlyReflections(
  data: Float32Array,
  sampleRate: number,
  tapsSec: readonly number[],
  gains: readonly number[]
): void {
  const len = data.length;
  for (let t = 0; t < tapsSec.length; t++) {
    const delaySamples = Math.floor(tapsSec[t] * sampleRate);
    const g = gains[t];
    for (let i = len - 1; i >= delaySamples; i--) {
      data[i] += data[i - delaySamples] * g;
    }
  }
}

/**
 * Adds discrete early reflections plus a short, low-passed diffuse tail to simulate
 * sandstone walls/courtyards or enclosed tunnels without runtime ConvolverNode overhead.
 */
function addDesertTail(
  data: Float32Array,
  sampleRate: number,
  tapsSec: readonly number[],
  gains: readonly number[],
  tailMix: number,
  tailDecay: number,
  tailLpHz: number,
  seed: number
): void {
  addEarlyReflections(data, sampleRate, tapsSec, gains);
  if (tailMix <= 0) return;

  const rand = createRng(seed);
  const tail = new Float32Array(data.length);
  const startDelay = Math.floor((tapsSec[0] ?? 0.025) * sampleRate);
  let energy = 0;
  for (let i = 0; i < data.length; i++) {
    energy = energy * 0.996 + Math.abs(data[i]) * 0.004;
    if (i > startDelay) {
      const t = (i - startDelay) / sampleRate;
      tail[i] = (rand() * 2 - 1) * energy * Math.exp(-t * tailDecay);
    }
  }
  applyOnePoleLowpass(tail, sampleRate, tailLpHz);
  for (let i = 0; i < data.length; i++) {
    data[i] += tail[i] * tailMix;
  }
}

function saturate(x: number, drive: number): number {
  const driven = x * drive;
  // Slight asymmetric soft-clip adds punchy even harmonics like analog saturation
  return Math.tanh(driven + 0.08 * driven * driven);
}

function normalizePeak(data: Float32Array, targetPeak: number): void {
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-5) {
    const scale = targetPeak / peak;
    for (let i = 0; i < data.length; i++) {
      data[i] *= scale;
    }
  }
}

/**
 * Procedural Web Audio API sound bank for Tactical Shooter (Sandstone Courtyard).
 * Pre-renders every weapon shot, headshot dink, footstep grain, foley cue, and explosion
 * into cached AudioBuffers with zero external network requests and zero per-frame allocations.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private buffers = new Map<SoundId, AudioBuffer>();
  private variantBuffers = new Map<SoundId, AudioBuffer[]>();
  private lastVariantIdx = new Map<SoundId, number>();
  private unlocked = false;
  private muted = false;
  private masterVolume = 0.78;
  private buffersBuilt = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      try {
        this.ctx = new AudioCtor();
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -10;
        this.compressor.knee.value = 12;
        this.compressor.ratio.value = 6;
        this.compressor.attack.value = 0.002;
        this.compressor.release.value = 0.12;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;

        this.compressor.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      } catch {
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Ignore autoplay rejection until next user gesture
      });
    }

    if (!this.buffersBuilt) {
      this.buildAllBuffers();
      this.buffersBuilt = true;
    }
    this.unlocked = true;
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public setMasterVolume(volume: number): void {
    this.masterVolume = clamp(volume, 0, 1);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime);
    }
  }

  private pickBuffer(id: SoundId): AudioBuffer | undefined {
    const variants = this.variantBuffers.get(id);
    if (variants && variants.length > 1) {
      const prev = this.lastVariantIdx.get(id) ?? -1;
      let idx = Math.floor(Math.random() * variants.length);
      if (idx === prev) {
        idx = (idx + 1) % variants.length;
      }
      this.lastVariantIdx.set(id, idx);
      return variants[idx];
    }
    return this.buffers.get(id);
  }

  private playDelayed(id: SoundId, delaySec: number, volume: number, playbackRate: number): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const buffer = this.pickBuffer(id);
    if (!buffer) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (playbackRate !== 1) {
      src.playbackRate.value = playbackRate;
    }
    const g = this.ctx.createGain();
    g.gain.value = clamp(volume, 0, 1.5);
    src.connect(g);
    g.connect(this.compressor);
    src.start(this.ctx.currentTime + delaySec);
  }

  /**
   * Play a sound non-spatially (UI, local player headshot confirmation, round cues).
   */
  public play(id: SoundId, volume = 1, playbackRate = 1): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const buffer = this.pickBuffer(id);
    if (!buffer) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (playbackRate !== 1) {
      src.playbackRate.value = playbackRate;
    }

    if (volume !== 1) {
      const g = this.ctx.createGain();
      g.gain.value = clamp(volume, 0, 1.5);
      src.connect(g);
      g.connect(this.compressor);
    } else {
      src.connect(this.compressor);
    }
    src.start();
  }

  /**
   * Play a spatialized sound with distance attenuation and stereo pan relative to listener yaw.
   * Performs zero object allocations.
   */
  public playAt(
    id: SoundId,
    sourcePos: THREE.Vector3,
    listenerPos: THREE.Vector3,
    listenerYaw: number,
    baseVolume = 1,
    rateJitter = 0.03
  ): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const buffer = this.pickBuffer(id);
    if (!buffer) return;

    const dx = sourcePos.x - listenerPos.x;
    const dy = sourcePos.y - listenerPos.y;
    const dz = sourcePos.z - listenerPos.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > MAX_AUDIBLE_DISTANCE * MAX_AUDIBLE_DISTANCE) return;

    const dist = Math.sqrt(distSq);
    const attenuation = 1 / (1 + dist * 0.045 + distSq * 0.0028);
    const gainValue = clamp(baseVolume * attenuation, 0, 1.35);
    if (gainValue < 0.012) return;

    // Three.js FPS camera right vector on XZ plane: (cos(yaw), -sin(yaw))
    const rightDot = dx * Math.cos(listenerYaw) - dz * Math.sin(listenerYaw);
    const horizDist = Math.sqrt(dx * dx + dz * dz);
    const nearScale = dist < 2 ? dist * 0.5 : 1;
    const pan = horizDist > 0.001 ? clamp((rightDot / horizDist) * nearScale, -1, 1) : 0;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (rateJitter > 0) {
      src.playbackRate.value = 1 + (Math.random() * 2 - 1) * rateJitter;
    }

    const g = this.ctx.createGain();
    g.gain.value = gainValue;

    if (typeof this.ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.02) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = pan;
      src.connect(g);
      g.connect(panner);
      panner.connect(this.compressor);
    } else {
      src.connect(g);
      g.connect(this.compressor);
    }

    src.start();
  }

  public playWeaponFire(
    weaponId: WeaponId,
    silenced: boolean,
    sourcePos?: THREE.Vector3,
    listenerPos?: THREE.Vector3,
    listenerYaw = 0,
    isLocal = false
  ): void {
    let soundId: SoundId;
    switch (weaponId) {
      case 'r47':
        soundId = 'r47';
        break;
      case 't16':
        soundId = silenced ? 't16_silenced' : 't16';
        break;
      case 'sr338':
        soundId = 'sr338';
        break;
      case 'h50':
        soundId = 'h50';
        break;
      case 'p45':
        soundId = silenced ? 'p45_silenced' : 'p45';
        break;
      case 'p9':
        soundId = 'p9';
        break;
      case 'blade':
        soundId = 'knife_swing';
        break;
      default:
        soundId = 'p9';
        break;
    }

    const vol = isLocal ? 0.94 : silenced ? 0.45 : 0.96;
    if (!isLocal && sourcePos && listenerPos) {
      this.playAt(soundId, sourcePos, listenerPos, listenerYaw, vol, 0.035);
    } else {
      const jitter = 1 + (Math.random() * 2 - 1) * 0.025;
      this.play(soundId, vol, jitter);

      // Tactile brass shell-casing clink on the ground after local firearm discharge
      if (isLocal && weaponId !== 'blade' && weaponId !== 'sr338') {
        const clinkDelay = 0.27 + Math.random() * 0.09;
        const clinkVol = silenced ? 0.16 : 0.22;
        this.playDelayed('shell_clink', clinkDelay, clinkVol, 0.92 + Math.random() * 0.16);
      }
    }
  }

  public playFootstep(
    surface: SurfaceMaterialType,
    sourcePos?: THREE.Vector3,
    listenerPos?: THREE.Vector3,
    listenerYaw = 0,
    isLocal = false
  ): void {
    let soundId: SoundId;
    switch (surface) {
      case 'sand':
        soundId = 'step_sand';
        break;
      case 'tunnel':
        soundId = 'step_tunnel';
        break;
      case 'wood':
        soundId = 'step_wood';
        break;
      case 'metal':
        soundId = 'step_metal';
        break;
      case 'flagstone':
      case 'sandstone':
      default:
        soundId = 'step_flagstone';
        break;
    }

    const baseVol = isLocal ? 0.35 : 0.54;
    if (!isLocal && sourcePos && listenerPos) {
      this.playAt(soundId, sourcePos, listenerPos, listenerYaw, baseVol, 0.08);
    } else {
      this.play(soundId, baseVol, 0.93 + Math.random() * 0.14);
    }
  }

  public dispose(): void {
    this.buffers.clear();
    this.variantBuffers.clear();
    this.lastVariantIdx.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.compressor = null;
    this.unlocked = false;
    this.buffersBuilt = false;
  }

  private createBuffer(durationSec: number, fill: (data: Float32Array, sr: number) => void): AudioBuffer {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const length = Math.max(1, Math.floor(durationSec * sr));
    const buf = ctx.createBuffer(1, length, sr);
    fill(buf.getChannelData(0), sr);
    return buf;
  }

  private setVariants(id: SoundId, list: AudioBuffer[]): void {
    this.variantBuffers.set(id, list);
    this.buffers.set(id, list[0]);
  }

  private buildAllBuffers(): void {
    const bpState: BiquadState = { x1: 0, x2: 0, y1: 0, y2: 0 };

    // 1. R-47 Rifle: Deep, punchy, barky 7.62x39mm metallic snap + stamped-steel bolt clack + courtyard tail
    this.buffers.set(
      'r47',
      this.createBuffer(0.52, (d, sr) => {
        const rand = createRng(101);
        const crack = new Float32Array(d.length);
        const bark = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const attack = t < 0.0007 ? t / 0.0007 : 1;
          const n = rand() * 2 - 1;
          crack[i] = n * Math.exp(-t * 19) * attack;
          bark[i] = n * Math.exp(-t * 25) * attack;
        }
        applyBandpass(crack, sr, 2150, 0.85, bpState);
        applyBandpass(bark, sr, 580, 1.05, bpState);

        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const attack = t < 0.0006 ? t / 0.0006 : 1;
          // 7.62mm chest thump
          const freq = 54 + 210 * Math.exp(-t * 58);
          const body = Math.sin(TWO_PI * freq * t) * Math.exp(-t * 21) * 1.28 * attack;
          // Supersonic muzzle whip
          const transient = (rand() * 2 - 1) * Math.exp(-t * 135) * 1.15 * attack;
          // Heavy stamped-steel bolt carrier clack
          const clack =
            t > 0.015 && t < 0.072
              ? (Math.sin(TWO_PI * 2420 * t) * 0.5 +
                  Math.sin(TWO_PI * 3980 * t) * 0.34 +
                  (rand() * 2 - 1) * 0.25) *
                Math.exp(-(t - 0.015) * 72)
              : 0;
          const raw =
            body +
            bark[i] * 2.1 +
            crack[i] * 2.35 +
            transient +
            clack +
            (rand() * 2 - 1) * Math.exp(-t * 9.5) * 0.22;
          d[i] = saturate(raw, 2.25);
        }
        applyPeakingEq(d, sr, 115, 1.1, 3.5, bpState);
        applyPeakingEq(d, sr, 3100, 1.2, 2.8, bpState);
        applyBiquadLowpass(d, sr, 6400, 0.75, bpState);
        addDesertTail(d, sr, [0.032, 0.078, 0.14, 0.23], [0.26, 0.16, 0.09, 0.045], 0.16, 7.2, 2400, 901);
        normalizePeak(d, 0.96);
      })
    );

    // 2. T-16 Carbine (unsuppressed): Crisp 5.56mm supersonic crack + buffer spring twang
    this.buffers.set(
      't16',
      this.createBuffer(0.42, (d, sr) => {
        const rand = createRng(102);
        const crack = new Float32Array(d.length);
        const mid = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const attack = t < 0.0006 ? t / 0.0006 : 1;
          const n = rand() * 2 - 1;
          crack[i] = n * Math.exp(-t * 24) * attack;
          mid[i] = n * Math.exp(-t * 32) * attack;
        }
        applyBandpass(crack, sr, 2650, 0.95, bpState);
        applyBandpass(mid, sr, 950, 1.0, bpState);

        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const freq = 76 + 245 * Math.exp(-t * 76);
          const body = Math.sin(TWO_PI * freq * t) * Math.exp(-t * 30) * 1.02;
          const whip = (rand() * 2 - 1) * Math.exp(-t * 165) * 1.05;
          const bolt =
            t > 0.011 && t < 0.06
              ? (Math.sin(TWO_PI * 1640 * t) * 0.24 + Math.sin(TWO_PI * 3350 * t) * 0.16) *
                Math.exp(-(t - 0.011) * 52)
              : 0;
          d[i] = saturate(
            body + crack[i] * 2.55 + mid[i] * 1.45 + whip + bolt + (rand() * 2 - 1) * Math.exp(-t * 13) * 0.16,
            2.05
          );
        }
        applyPeakingEq(d, sr, 3400, 1.1, 2.5, bpState);
        addDesertTail(d, sr, [0.026, 0.064, 0.12], [0.22, 0.12, 0.06], 0.12, 9.0, 2800, 902);
        normalizePeak(d, 0.93);
      })
    );

    // 3. T-16 Silenced: Tight, muffled "pfft-thwip" + crisp mechanical bolt action
    this.buffers.set(
      't16_silenced',
      this.createBuffer(0.21, (d, sr) => {
        const rand = createRng(103);
        const hiss = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const attack = t < 0.0012 ? t / 0.0012 : 1;
          hiss[i] = (rand() * 2 - 1) * Math.exp(-t * 36) * attack;
        }
        applyBandpass(hiss, sr, 3350, 1.25, bpState);

        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const freq = 85 + 170 * Math.exp(-t * 95);
          const thump = Math.sin(TWO_PI * freq * t) * Math.exp(-t * 46) * 0.68;
          const pff = (rand() * 2 - 1) * Math.exp(-t * 95) * 0.42;
          const bolt =
            t > 0.013 && t < 0.056
              ? (Math.sin(TWO_PI * 2980 * t) * 0.28 + Math.sin(TWO_PI * 4420 * t) * 0.16) *
                Math.exp(-(t - 0.013) * 90)
              : 0;
          d[i] = saturate(thump + hiss[i] * 2.1 + pff + bolt, 1.45);
        }
        applyBiquadLowpass(d, sr, 5400, 0.7, bpState);
        normalizePeak(d, 0.74);
      })
    );

    // 4. SR-338 Sniper: Massive booming .338 Lapua cannon crack + long echoing tail + crisp bolt-action cycle (clack-shhk-clack)
    this.buffers.set(
      'sr338',
      this.createBuffer(1.08, (d, sr) => {
        const rand = createRng(104);
        const blast = new Float32Array(d.length);
        const crack = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const attack = t < 0.0005 ? t / 0.0005 : 1;
          const n = rand() * 2 - 1;
          blast[i] = n * Math.exp(-t * 6.2) * attack;
          crack[i] = n * Math.exp(-t * 28) * attack;
        }
        applyBiquadLowpass(blast, sr, 1550, 0.7, bpState);
        applyBandpass(crack, sr, 2400, 0.9, bpState);

        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const freq = 30 + 150 * Math.exp(-t * 32);
          const sub = Math.sin(TWO_PI * freq * t) * Math.exp(-t * 8.8) * 1.45;
          const snap = (rand() * 2 - 1) * Math.exp(-t * 115) * 1.1;

          // Crisp 3-part bolt-action cycle: unlock clack -> slide shhk -> lock clack
          let bolt = 0;
          if (t >= 0.40 && t < 0.47) {
            const bt = t - 0.40;
            bolt +=
              (Math.sin(TWO_PI * 2340 * bt) + Math.sin(TWO_PI * 4120 * bt) * 0.65) *
              Math.exp(-bt * 96) *
              0.32;
          }
          if (t >= 0.48 && t < 0.57) {
            const bt = t - 0.48;
            bolt +=
              ((rand() * 2 - 1) * 0.55 + Math.sin(TWO_PI * 3100 * bt) * 0.35) *
              Math.exp(-bt * 55) *
              0.24;
          }
          if (t >= 0.58 && t < 0.66) {
            const bt = t - 0.58;
            bolt +=
              (Math.sin(TWO_PI * 1920 * bt) + Math.sin(TWO_PI * 3450 * bt) * 0.5 + (rand() * 2 - 1) * 0.4) *
              Math.exp(-bt * 88) *
              0.34;
          }

          d[i] = saturate(sub + blast[i] * 1.7 + crack[i] * 1.85 + snap, 2.15) + bolt;
        }
        applyPeakingEq(d, sr, 75, 1.0, 4.0, bpState);
        addDesertTail(
          d,
          sr,
          [0.068, 0.145, 0.24, 0.36, 0.52],
          [0.3, 0.2, 0.13, 0.08, 0.045],
          0.24,
          4.2,
          1900,
          904
        );
        normalizePeak(d, 0.98);
      })
    );

    // 5. H-50 Sidearm: Heavy booming .50 AE bark + heavy steel slide snap
    this.buffers.set(
      'h50',
      this.createBuffer(0.48, (d, sr) => {
        const rand = createRng(105);
        const crack = new Float32Array(d.length);
        const bark = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const attack = t < 0.0007 ? t / 0.0007 : 1;
          const n = rand() * 2 - 1;
          crack[i] = n * Math.exp(-t * 17) * attack;
          bark[i] = n * Math.exp(-t * 22) * attack;
        }
        applyBandpass(crack, sr, 1950, 0.85, bpState);
        applyBandpass(bark, sr, 620, 1.0, bpState);

        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const freq = 46 + 215 * Math.exp(-t * 52);
          const body = Math.sin(TWO_PI * freq * t) * Math.exp(-t * 18) * 1.32;
          const snap = (rand() * 2 - 1) * Math.exp(-t * 125) * 1.0;
          const ring =
            (Math.sin(TWO_PI * 2680 * t) * 0.24 + Math.sin(TWO_PI * 4120 * t) * 0.14) *
            Math.exp(-t * 38);
          d[i] = saturate(
            body + crack[i] * 2.4 + bark[i] * 1.55 + snap + ring + (rand() * 2 - 1) * Math.exp(-t * 10) * 0.2,
            2.15
          );
        }
        applyPeakingEq(d, sr, 110, 1.0, 3.2, bpState);
        addDesertTail(d, sr, [0.038, 0.092, 0.165], [0.25, 0.14, 0.07], 0.16, 6.8, 2200, 905);
        normalizePeak(d, 0.96);
      })
    );

    // 6. P-45 (unsuppressed): Crisp .45 ACP bark + slide clack
    this.buffers.set(
      'p45',
      this.createBuffer(0.32, (d, sr) => {
        const rand = createRng(106);
        const crack = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const attack = t < 0.0007 ? t / 0.0007 : 1;
          crack[i] = (rand() * 2 - 1) * Math.exp(-t * 25) * attack;
        }
        applyBandpass(crack, sr, 2100, 0.95, bpState);

        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const freq = 76 + 225 * Math.exp(-t * 70);
          const body = Math.sin(TWO_PI * freq * t) * Math.exp(-t * 31) * 1.0;
          const snap = (rand() * 2 - 1) * Math.exp(-t * 110) * 0.88;
          const slide =
            t > 0.014 && t < 0.055
              ? Math.sin(TWO_PI * 2850 * t) * Math.exp(-(t - 0.014) * 85) * 0.22
              : 0;
          d[i] = saturate(body + crack[i] * 2.15 + snap + slide, 1.85);
        }
        addDesertTail(d, sr, [0.028, 0.068], [0.19, 0.09], 0.1, 9.5, 2500, 906);
        normalizePeak(d, 0.88);
      })
    );

    // 7. P-45 Silenced: Tight suppressed "pfft-thwip"
    this.buffers.set(
      'p45_silenced',
      this.createBuffer(0.17, (d, sr) => {
        const rand = createRng(107);
        const puff = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const attack = t < 0.001 ? t / 0.001 : 1;
          puff[i] = (rand() * 2 - 1) * Math.exp(-t * 46) * attack;
        }
        applyBandpass(puff, sr, 3550, 1.35, bpState);

        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const freq = 115 + 275 * Math.exp(-t * 105);
          const chirp = Math.sin(TWO_PI * freq * t) * Math.exp(-t * 54) * 0.62;
          const slide =
            t > 0.012 && t < 0.046
              ? Math.sin(TWO_PI * 3320 * t) * Math.exp(-(t - 0.012) * 95) * 0.2
              : 0;
          d[i] = saturate(chirp + puff[i] * 2.05 + slide, 1.45);
        }
        normalizePeak(d, 0.7);
      })
    );

    // 8. P-9 Sidearm: Snappy 9mm polymer pop
    this.buffers.set(
      'p9',
      this.createBuffer(0.26, (d, sr) => {
        const rand = createRng(108);
        const pop = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const attack = t < 0.0007 ? t / 0.0007 : 1;
          pop[i] = (rand() * 2 - 1) * Math.exp(-t * 30) * attack;
        }
        applyBandpass(pop, sr, 2350, 1.0, bpState);

        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const freq = 92 + 255 * Math.exp(-t * 80);
          const body = Math.sin(TWO_PI * freq * t) * Math.exp(-t * 36) * 0.92;
          const snap = (rand() * 2 - 1) * Math.exp(-t * 115) * 0.82;
          d[i] = saturate(body + pop[i] * 1.95 + snap, 1.72);
        }
        addDesertTail(d, sr, [0.024, 0.058], [0.16, 0.08], 0.08, 10.5, 2600, 908);
        normalizePeak(d, 0.84);
      })
    );

    // 9. Blade swing: Crisp air whoosh + faint blade whistle
    this.buffers.set(
      'knife_swing',
      this.createBuffer(0.18, (d, sr) => {
        const rand = createRng(109);
        const whoosh = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const env = Math.pow(Math.sin(clamp(t / 0.17, 0, 1) * Math.PI), 1.35);
          whoosh[i] = (rand() * 2 - 1) * env;
        }
        applyBandpass(whoosh, sr, 1050, 0.85, bpState);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const whistle =
            Math.sin(TWO_PI * (2250 - 750 * (t / 0.18)) * t) *
            Math.sin(clamp(t / 0.18, 0, 1) * Math.PI) *
            0.09;
          d[i] = whoosh[i] * 1.45 + whistle;
        }
        normalizePeak(d, 0.68);
      })
    );

    // 10. Blade hit: Meaty low-end thud + wet/metallic slash transient
    this.buffers.set(
      'knife_hit',
      this.createBuffer(0.22, (d, sr) => {
        const rand = createRng(110);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const thud = Math.sin(TWO_PI * (58 + 160 * Math.exp(-t * 62)) * t) * Math.exp(-t * 26) * 1.15;
          const slash =
            (Math.sin(TWO_PI * 2120 * t) * 0.45 +
              Math.sin(TWO_PI * 3580 * t) * 0.25 +
              (rand() * 2 - 1) * 0.72) *
            Math.exp(-t * 44);
          d[i] = saturate(thud + slash, 1.85);
        }
        applyPeakingEq(d, sr, 130, 1.0, 3.0, bpState);
        normalizePeak(d, 0.9);
      })
    );

    // 10b. Blade deploy: Crisp steel draw *shing*
    this.buffers.set(
      'knife_deploy',
      this.createBuffer(0.24, (d, sr) => {
        const rand = createRng(131);
        const sheath = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          sheath[i] = (rand() * 2 - 1) * Math.exp(-t * 26);
        }
        applyBandpass(sheath, sr, 3200, 1.2, bpState);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const sweep = 2750 + 1650 * (1 - Math.exp(-t * 22));
          const shing =
            (Math.sin(TWO_PI * sweep * t) * 0.58 +
              Math.sin(TWO_PI * (sweep * 1.52) * t) * 0.34 +
              Math.sin(TWO_PI * (sweep * 2.18) * t) * 0.18) *
            Math.exp(-t * 16) *
            (t < 0.008 ? t / 0.008 : 1);
          const click =
            t > 0.005 && t < 0.03 ? Math.sin(TWO_PI * 4400 * t) * Math.exp(-(t - 0.005) * 140) * 0.35 : 0;
          d[i] = saturate(shing + sheath[i] * 0.85 + click, 1.35);
        }
        normalizePeak(d, 0.78);
      })
    );

    // 11. Iconic Tactical Headshot "DINK!"
    this.buffers.set(
      'dink',
      this.createBuffer(0.3, (d, sr) => {
        const rand = createRng(111);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const strike = (rand() * 2 - 1) * Math.exp(-t * 170) * 0.88;
          const p1 = Math.sin(TWO_PI * 1760 * t) * Math.exp(-t * 21);
          const p2 = Math.sin(TWO_PI * 2890 * t) * Math.exp(-t * 26) * 0.84;
          const p3 = Math.sin(TWO_PI * 4280 * t) * Math.exp(-t * 35) * 0.58;
          const p4 = Math.sin(TWO_PI * 5590 * t) * Math.exp(-t * 48) * 0.38;
          const skull = Math.sin(TWO_PI * (70 + 125 * Math.exp(-t * 72)) * t) * Math.exp(-t * 34) * 0.48;
          d[i] = saturate(strike + (p1 + p2 + p3 + p4) * 0.65 + skull, 1.65);
        }
        normalizePeak(d, 0.96);
      })
    );

    // 12. Flesh hit confirm
    this.buffers.set(
      'hit_flesh',
      this.createBuffer(0.15, (d, sr) => {
        const rand = createRng(112);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const thud = Math.sin(TWO_PI * (52 + 105 * Math.exp(-t * 78)) * t) * Math.exp(-t * 36) * 1.1;
          const wet = (rand() * 2 - 1) * Math.exp(-t * 52) * 0.65;
          d[i] = saturate(thud + wet, 1.4);
        }
        applyBiquadLowpass(d, sr, 980, 0.7, bpState);
        normalizePeak(d, 0.82);
      })
    );

    // 12b. Wall / wood ricochet impacts (3 variants)
    this.setVariants(
      'ricochet',
      [0, 1, 2].map((v) =>
        this.createBuffer(0.24, (d, sr) => {
          const rand = createRng(410 + v * 17);
          const fStart = 3400 + v * 420;
          const fEnd = 1150 + v * 180;
          for (let i = 0; i < d.length; i++) {
            const t = i / sr;
            const impact = (rand() * 2 - 1) * Math.exp(-t * 140) * 0.9;
            const freq = fEnd + (fStart - fEnd) * Math.exp(-t * 14);
            const whine =
              (Math.sin(TWO_PI * freq * t) * 0.7 + Math.sin(TWO_PI * freq * 1.48 * t) * 0.25) *
              Math.exp(-t * 18);
            d[i] = saturate(impact + whine, 1.4);
          }
          normalizePeak(d, 0.76);
        })
      )
    );

    // 12c. Brass shell-casing clinks (3 variants with bounce taps)
    this.setVariants(
      'shell_clink',
      [0, 1, 2].map((v) =>
        this.createBuffer(0.16, (d, sr) => {
          const f1 = 5600 + v * 380;
          const f2 = 7900 + v * 460;
          for (let i = 0; i < d.length; i++) {
            const t = i / sr;
            let s = 0;
            // First bounce
            s += (Math.sin(TWO_PI * f1 * t) * 0.6 + Math.sin(TWO_PI * f2 * t) * 0.45) * Math.exp(-t * 95);
            // Second micro-bounce
            if (t > 0.044) {
              const bt = t - 0.044;
              s +=
                (Math.sin(TWO_PI * (f1 * 1.04) * bt) * 0.42 +
                  Math.sin(TWO_PI * (f2 * 0.97) * bt) * 0.3) *
                Math.exp(-bt * 125);
            }
            // Third tiny settle tap
            if (t > 0.082) {
              const bt = t - 0.082;
              s += Math.sin(TWO_PI * (f1 * 1.08) * bt) * 0.22 * Math.exp(-bt * 150);
            }
            d[i] = s;
          }
          applyOnePoleHighpass(d, sr, 2400);
          normalizePeak(d, 0.62);
        })
      )
    );

    // 13-17. Varied Left/Right Surface Footstep Grains (4 variants per surface)
    this.setVariants(
      'step_sand',
      [0, 1, 2, 3].map((v) =>
        this.createBuffer(0.14, (d, sr) => {
          const rand = createRng(513 + v * 31);
          const grit = new Float32Array(d.length);
          const fine = new Float32Array(d.length);
          const shift = 0.008 + (v % 2) * 0.005;
          for (let i = 0; i < d.length; i++) {
            const t = i / sr;
            const env1 = Math.sin(clamp(t / 0.075, 0, 1) * Math.PI) * Math.exp(-t * 17);
            const env2 =
              t > shift
                ? Math.sin(clamp((t - shift) / 0.065, 0, 1) * Math.PI) * Math.exp(-(t - shift) * 24)
                : 0;
            const n = rand() * 2 - 1;
            grit[i] = n * env1;
            fine[i] = n * env2;
          }
          applyBandpass(grit, sr, 1500 + v * 120, 0.78, bpState);
          applyBandpass(fine, sr, 3900 + v * 180, 1.05, bpState);
          for (let i = 0; i < d.length; i++) {
            const t = i / sr;
            const heel = Math.sin(TWO_PI * (88 + v * 6) * t) * Math.exp(-t * 48) * 0.48;
            d[i] = grit[i] * 1.45 + fine[i] * 0.68 + heel;
          }
          normalizePeak(d, 0.68);
        })
      )
    );

    this.setVariants(
      'step_flagstone',
      [0, 1, 2, 3].map((v) =>
        this.createBuffer(0.11, (d, sr) => {
          const rand = createRng(614 + v * 29);
          for (let i = 0; i < d.length; i++) {
            const t = i / sr;
            const f = 135 + v * 10 + (175 + v * 12) * Math.exp(-t * 120);
            const tap = Math.sin(TWO_PI * f * t) * Math.exp(-t * 58);
            const slap = (rand() * 2 - 1) * Math.exp(-t * (92 + v * 6)) * 0.68;
            d[i] = tap + slap;
          }
          applyBiquadLowpass(d, sr, 2400 + v * 150, 0.7, bpState);
          addEarlyReflections(d, sr, [0.022], [0.14]);
          normalizePeak(d, 0.74);
        })
      )
    );

    this.setVariants(
      'step_tunnel',
      [0, 1, 2, 3].map((v) =>
        this.createBuffer(0.2, (d, sr) => {
          const rand = createRng(715 + v * 37);
          for (let i = 0; i < d.length; i++) {
            const t = i / sr;
            const f = 128 + v * 9 + 165 * Math.exp(-t * 112);
            const tap = Math.sin(TWO_PI * f * t) * Math.exp(-t * 54);
            const click = (rand() * 2 - 1) * Math.exp(-t * 88) * 0.62;
            d[i] = tap + click;
          }
          applyBiquadLowpass(d, sr, 2050 + v * 120, 0.75, bpState);
          addEarlyReflections(d, sr, [0.026, 0.056, 0.095], [0.44, 0.24, 0.11]);
          normalizePeak(d, 0.76);
        })
      )
    );

    this.setVariants(
      'step_wood',
      [0, 1, 2, 3].map((v) =>
        this.createBuffer(0.12, (d, sr) => {
          const rand = createRng(816 + v * 41);
          const f0 = 138 + v * 11;
          for (let i = 0; i < d.length; i++) {
            const t = i / sr;
            const hollow =
              (Math.sin(TWO_PI * f0 * t) +
                Math.sin(TWO_PI * (f0 * 2.04) * t) * 0.56 +
                Math.sin(TWO_PI * (f0 * 3.12) * t) * 0.22) *
              Math.exp(-t * 42);
            const knock = (rand() * 2 - 1) * Math.exp(-t * 88) * 0.36;
            d[i] = hollow + knock;
          }
          normalizePeak(d, 0.74);
        })
      )
    );

    this.setVariants(
      'step_metal',
      [0, 1, 2, 3].map((v) =>
        this.createBuffer(0.16, (d, sr) => {
          const rand = createRng(917 + v * 43);
          const base = 490 + v * 28;
          for (let i = 0; i < d.length; i++) {
            const t = i / sr;
            const clank =
              (Math.sin(TWO_PI * base * t) * 0.58 +
                Math.sin(TWO_PI * (base * 2.21) * t) * 0.44 +
                Math.sin(TWO_PI * (base * 3.68) * t) * 0.32 +
                Math.sin(TWO_PI * (base * 5.42) * t) * 0.16) *
              Math.exp(-t * 30);
            const impact = (rand() * 2 - 1) * Math.exp(-t * 95) * 0.45;
            d[i] = clank + impact;
          }
          normalizePeak(d, 0.76);
        })
      )
    );

    // 18. Reload foley: Mag release -> mag insert -> bolt rack
    this.buffers.set(
      'reload',
      this.createBuffer(0.36, (d, sr) => {
        const rand = createRng(118);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          let v = 0;
          // Stage 1: Magazine release click
          if (t < 0.045) {
            v += (Math.sin(TWO_PI * 1520 * t) * 0.65 + (rand() * 2 - 1) * 0.55) * Math.exp(-t * 95);
          }
          // Stage 2: Magazine seat thud + latch
          if (t >= 0.11 && t < 0.18) {
            const bt = t - 0.11;
            v +=
              (Math.sin(TWO_PI * 340 * bt) * 0.7 +
                Math.sin(TWO_PI * 1880 * bt) * 0.45 +
                (rand() * 2 - 1) * 0.35) *
              Math.exp(-bt * 78);
          }
          // Stage 3: Bolt rack (shhk-clack)
          if (t >= 0.22 && t < 0.33) {
            const bt = t - 0.22;
            v +=
              (Math.sin(TWO_PI * 2420 * bt) * 0.6 +
                Math.sin(TWO_PI * 3780 * bt) * 0.42 +
                (rand() * 2 - 1) * 0.45) *
              Math.exp(-bt * 72);
          }
          d[i] = v;
        }
        normalizePeak(d, 0.78);
      })
    );

    // 19. Grenade bounce
    this.buffers.set(
      'grenade_bounce',
      this.createBuffer(0.12, (d, sr) => {
        const rand = createRng(119);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const ping =
            (Math.sin(TWO_PI * 940 * t) * 0.6 + Math.sin(TWO_PI * 2180 * t) * 0.45) *
            Math.exp(-t * 52);
          const clack = (rand() * 2 - 1) * Math.exp(-t * 110) * 0.4;
          d[i] = ping + clack;
        }
        normalizePeak(d, 0.7);
      })
    );

    // 20. Frag Grenade explosion
    this.buffers.set(
      'frag_explode',
      this.createBuffer(1.2, (d, sr) => {
        const rand = createRng(120);
        const roar = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          roar[i] = (rand() * 2 - 1) * Math.exp(-t * 3.6);
        }
        applyOnePoleLowpass(roar, sr, 950);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const sub = Math.sin(TWO_PI * (24 + 92 * Math.exp(-t * 18)) * t) * Math.exp(-t * 5.0) * 1.35;
          const crackle = (rand() * 2 - 1) * Math.exp(-t * 14) * 0.6;
          d[i] = saturate(sub + roar[i] * 1.95 + crackle, 1.9);
        }
        addDesertTail(d, sr, [0.09, 0.21, 0.37], [0.28, 0.16, 0.08], 0.2, 3.5, 1100, 920);
        normalizePeak(d, 0.98);
      })
    );

    // 21. Stun Charge pop + ear ring
    this.buffers.set(
      'stun_burst',
      this.createBuffer(1.35, (d, sr) => {
        const rand = createRng(121);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const pop = (rand() * 2 - 1) * Math.exp(-t * 36) * 0.98;
          const thump = Math.sin(TWO_PI * 160 * t) * Math.exp(-t * 42) * 0.6;
          const ring =
            (Math.sin(TWO_PI * 3340 * t) + Math.sin(TWO_PI * 3354 * t) * 0.5) *
            Math.exp(-t * 2.1) *
            0.34;
          d[i] = saturate(pop + thump, 1.6) + ring;
        }
        normalizePeak(d, 0.9);
      })
    );

    // 22. Buy cue
    this.buffers.set(
      'buy',
      this.createBuffer(0.14, (d, sr) => {
        const rand = createRng(122);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const click1 = Math.sin(TWO_PI * 1850 * t) * Math.exp(-t * 95);
          const click2 =
            t > 0.045 ? Math.sin(TWO_PI * 2650 * (t - 0.045)) * Math.exp(-(t - 0.045) * 80) : 0;
          const zip = (rand() * 2 - 1) * Math.exp(-t * 45) * 0.25;
          d[i] = click1 + click2 + zip;
        }
        normalizePeak(d, 0.65);
      })
    );

    // 23. Empty dry-fire click
    this.buffers.set(
      'empty',
      this.createBuffer(0.05, (d, sr) => {
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          d[i] =
            (Math.sin(TWO_PI * 2700 * t) * 0.6 + Math.sin(TWO_PI * 4300 * t) * 0.5) *
            Math.exp(-t * 140);
        }
        applyOnePoleHighpass(d, sr, 420);
        normalizePeak(d, 0.62);
      })
    );

    // 24. Bomb plant keypad beeps (7355608 tactile DTMF-like chirps)
    this.buffers.set(
      'plant',
      this.createBuffer(0.36, (d, sr) => {
        const freqs = [1520, 1780, 2120, 2650];
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const idx = Math.floor(t / 0.08);
          if (idx < freqs.length) {
            const local = t - idx * 0.08;
            if (local < 0.05) {
              const f = freqs[idx];
              d[i] =
                (Math.sin(TWO_PI * f * local) * 0.72 + Math.sin(TWO_PI * f * 1.5 * local) * 0.2) *
                Math.exp(-local * 26);
            }
          }
        }
        normalizePeak(d, 0.7);
      })
    );

    // 25. Bomb defuse ticks & confirmation
    this.buffers.set(
      'defuse',
      this.createBuffer(0.22, (d, sr) => {
        const rand = createRng(125);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const c1 = (Math.sin(TWO_PI * 2140 * t) + (rand() * 2 - 1) * 0.25) * Math.exp(-t * 90);
          const c2 =
            t > 0.075
              ? (Math.sin(TWO_PI * 1480 * (t - 0.075)) + (rand() * 2 - 1) * 0.2) *
                Math.exp(-(t - 0.075) * 65)
              : 0;
          d[i] = c1 + c2;
        }
        normalizePeak(d, 0.7);
      })
    );

    // 26. Round start cue
    this.buffers.set(
      'round_start',
      this.createBuffer(0.36, (d, sr) => {
        const rand = createRng(126);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const squelch = (rand() * 2 - 1) * Math.exp(-t * 65) * 0.25;
          const n1 = t < 0.14 ? Math.sin(TWO_PI * 587.33 * t) * Math.exp(-t * 14) * 0.6 : 0;
          const n2 =
            t >= 0.11 ? Math.sin(TWO_PI * 880 * (t - 0.11)) * Math.exp(-(t - 0.11) * 12) * 0.7 : 0;
          d[i] = squelch + n1 + n2;
        }
        normalizePeak(d, 0.7);
      })
    );

    // 27. Terrorists Win sting
    this.buffers.set(
      't_win',
      this.createBuffer(0.75, (d, sr) => {
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const note = t < 0.22 ? 220 : t < 0.44 ? 261.63 : 329.63;
          const lt = t < 0.22 ? t : t < 0.44 ? t - 0.22 : t - 0.44;
          const brass =
            (Math.sin(TWO_PI * note * t) +
              0.5 * Math.sin(TWO_PI * note * 2 * t) +
              0.25 * Math.sin(TWO_PI * note * 3 * t)) *
            Math.exp(-lt * 6.5);
          d[i] = Math.tanh(brass * 0.9);
        }
        applyOnePoleLowpass(d, sr, 2400);
        normalizePeak(d, 0.76);
      })
    );

    // 28. Counter-Terrorists Win sting
    this.buffers.set(
      'ct_win',
      this.createBuffer(0.75, (d, sr) => {
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const note = t < 0.2 ? 293.66 : t < 0.4 ? 369.99 : 440;
          const lt = t < 0.2 ? t : t < 0.4 ? t - 0.2 : t - 0.4;
          const brass =
            (Math.sin(TWO_PI * note * t) +
              0.45 * Math.sin(TWO_PI * note * 2 * t) +
              0.2 * Math.sin(TWO_PI * note * 3 * t)) *
            Math.exp(-lt * 6.0);
          d[i] = Math.tanh(brass * 0.9);
        }
        applyOnePoleLowpass(d, sr, 2800);
        normalizePeak(d, 0.76);
      })
    );

    // 29. Iconic Breach Charge beep
    this.buffers.set(
      'bomb_beep',
      this.createBuffer(0.15, (d, sr) => {
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const gate = t < 0.068 ? 1 : Math.exp(-(t - 0.068) * 55);
          const env = (t < 0.0025 ? t / 0.0025 : 1) * gate;
          d[i] = (Math.sin(TWO_PI * 2820 * t) * 0.8 + Math.sin(TWO_PI * 5640 * t) * 0.22) * env;
        }
        addEarlyReflections(d, sr, [0.028, 0.062], [0.24, 0.1]);
        normalizePeak(d, 0.86);
      })
    );

    // 30. Tactical radio click / squelch chirp
    this.buffers.set(
      'radio_chirp',
      this.createBuffer(0.11, (d, sr) => {
        const rand = createRng(130);
        const burst = new Float32Array(d.length);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const env = Math.exp(-t * 48) * (t < 0.0012 ? t / 0.0012 : 1);
          burst[i] = (rand() * 2 - 1) * env;
        }
        applyBandpass(burst, sr, 2350, 1.35, bpState);

        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const click = (rand() * 2 - 1) * Math.exp(-t * 170) * 0.55;
          const chirpA =
            t < 0.028 ? Math.sin(TWO_PI * 1920 * t) * Math.exp(-t * 55) * 0.48 : 0;
          const chirpB =
            t >= 0.024 && t < 0.075
              ? Math.sin(TWO_PI * 2680 * (t - 0.024)) * Math.exp(-(t - 0.024) * 62) * 0.42
              : 0;
          d[i] = Math.tanh((burst[i] * 2.1 + click + chirpA + chirpB) * 1.45);
        }
        normalizePeak(d, 0.62);
      })
    );
  }
}
