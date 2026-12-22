import type { MatchHudState, Team } from '../types/game';

export interface RadarBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface HudOverlayOptions {
  root?: HTMLElement;
  radarCanvas?: HTMLCanvasElement;
  radarBounds?: RadarBounds;
}

const RADAR_SIZE = 134;
const RADAR_HALF = RADAR_SIZE * 0.5;
const RADAR_PX_PER_METER = 1.95;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

function injectHudStyles(): void {
  if (document.getElementById('hud-styles')) return;
  const style = document.createElement('style');
  style.id = 'hud-styles';
  style.textContent = `
    .hud-layer {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 10;
      font-family: 'Tahoma', 'Trebuchet MS', 'Segoe UI', sans-serif;
      color: #ffb000;
      text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.92), 0 0 6px rgba(0, 0, 0, 0.72);
    }
    .hud-flash-overlay {
      position: absolute;
      inset: 0;
      background: #ffffff;
      opacity: 0;
      pointer-events: none;
      z-index: 28;
    }
    .hud-damage-vignette {
      position: absolute;
      inset: 0;
      background: radial-gradient(circle at center, rgba(180, 0, 0, 0) 42%, rgba(210, 18, 12, 0.85) 100%);
      opacity: 0;
      pointer-events: none;
      z-index: 22;
    }
    .hud-scope {
      position: absolute;
      inset: 0;
      display: none;
      pointer-events: none;
      z-index: 18;
    }
    .hud-scope.active {
      display: block;
    }
    .hud-scope-mask {
      position: absolute;
      inset: 0;
      background: radial-gradient(circle at center, transparent 0%, transparent 40.5vh, #000000 41.2vh);
    }
    .hud-scope-line-h {
      position: absolute;
      left: 0;
      right: 0;
      top: 50%;
      height: 1px;
      background: rgba(0, 0, 0, 0.92);
      transform: translateY(-0.5px);
    }
    .hud-scope-line-v {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 50%;
      width: 1px;
      background: rgba(0, 0, 0, 0.92);
      transform: translateX(-0.5px);
    }
    .hud-scope-dot {
      position: absolute;
      left: 50%;
      top: 50%;
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: #ff2020;
      box-shadow: 0 0 4px #ff2020;
      transform: translate(-50%, -50%);
    }
    .hud-scope-zoom-tag {
      position: absolute;
      left: calc(50% + 14vh);
      top: calc(50% + 14vh);
      font-size: 11px;
      letter-spacing: 1px;
      color: rgba(255, 176, 0, 0.72);
      font-variant-numeric: tabular-nums;
    }

    /* Top-left Radar + Perf */
    .hud-radar-wrap {
      position: absolute;
      top: 14px;
      left: 14px;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
    }
    .hud-perf-readout {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.4px;
      font-variant-numeric: tabular-nums;
      color: #64ef72;
      background: rgba(10, 14, 12, 0.48);
      padding: 2px 6px;
      border-radius: 2px;
      border: 1px solid rgba(100, 239, 114, 0.28);
    }
    .hud-radar-frame {
      width: 134px;
      height: 134px;
      border-radius: 50%;
      overflow: hidden;
      background: rgba(10, 32, 16, 0.74);
      border: 2px solid rgba(128, 210, 138, 0.62);
      box-shadow: 0 0 10px rgba(0, 0, 0, 0.65), inset 0 0 12px rgba(0, 0, 0, 0.7);
    }
    .hud-radar-canvas {
      display: block;
      width: 134px;
      height: 134px;
    }

    /* Crosshair */
    .hud-crosshair {
      position: absolute;
      left: 50%;
      top: 50%;
      width: 0;
      height: 0;
      pointer-events: none;
    }
    .hud-ch-tick {
      position: absolute;
      background: #38ff48;
      box-shadow: 0 0 1px rgba(0, 0, 0, 0.95);
    }
    .hud-ch-top {
      width: 2px;
      height: 9px;
      left: -1px;
    }
    .hud-ch-bottom {
      width: 2px;
      height: 9px;
      left: -1px;
    }
    .hud-ch-left {
      width: 9px;
      height: 2px;
      top: -1px;
    }
    .hud-ch-right {
      width: 9px;
      height: 2px;
      top: -1px;
    }

    /* Target ID */
    .hud-target-id {
      position: absolute;
      left: 50%;
      top: 57%;
      transform: translateX(-50%);
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.3px;
      white-space: nowrap;
      display: none;
    }

    /* Banner */
    .hud-banner {
      position: absolute;
      left: 50%;
      top: 24%;
      transform: translateX(-50%);
      text-align: center;
      display: none;
      padding: 8px 20px;
      background: rgba(12, 16, 20, 0.68);
      border: 1px solid rgba(255, 176, 0, 0.5);
      border-radius: 2px;
    }
    .hud-banner-title {
      font-size: 22px;
      font-weight: 700;
      letter-spacing: 1.4px;
      text-transform: uppercase;
      color: #ffb000;
    }
    .hud-banner-sub {
      margin-top: 2px;
      font-size: 12px;
      color: #e6e2d5;
      letter-spacing: 0.5px;
    }

    /* Plant / Defuse Progress */
    .hud-progress-wrap {
      position: absolute;
      left: 50%;
      bottom: 84px;
      transform: translateX(-50%);
      width: 240px;
      display: none;
      flex-direction: column;
      align-items: center;
      gap: 4px;
    }
    .hud-progress-label {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 1px;
      color: #ffb000;
      text-transform: uppercase;
    }
    .hud-progress-track {
      width: 100%;
      height: 10px;
      background: rgba(8, 12, 14, 0.78);
      border: 1px solid rgba(255, 176, 0, 0.7);
      padding: 1px;
    }
    .hud-progress-fill {
      height: 100%;
      width: 0%;
      background: #ffb000;
    }

    /* Bottom HUD Bar */
    .hud-bottom-bar {
      position: absolute;
      left: 18px;
      right: 18px;
      bottom: 14px;
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 16px;
    }
    .hud-bottom-left {
      display: flex;
      align-items: center;
      gap: 20px;
    }
    .hud-stat-group {
      display: flex;
      align-items: center;
      gap: 7px;
    }
    .hud-stat-value {
      font-size: 32px;
      font-weight: 700;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.5px;
    }
    .hud-stat-value.low {
      color: #ff3b30;
    }
    .hud-icon {
      width: 22px;
      height: 22px;
      flex-shrink: 0;
      filter: drop-shadow(1px 1px 0 rgba(0, 0, 0, 0.92));
    }
    .hud-helmet-badge {
      display: none;
      font-size: 11px;
      font-weight: 700;
      color: #ffb000;
      border: 1px solid rgba(255, 176, 0, 0.7);
      background: rgba(16, 18, 22, 0.55);
      padding: 1px 4px;
      border-radius: 2px;
      margin-left: -2px;
    }
    .hud-status-badges {
      display: flex;
      flex-direction: column;
      gap: 4px;
      position: absolute;
      left: 18px;
      bottom: 62px;
    }
    .hud-zone-badge {
      display: none;
      align-items: center;
      gap: 5px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.6px;
      padding: 2px 7px;
      background: rgba(12, 18, 14, 0.62);
      border: 1px solid currentColor;
      border-radius: 2px;
    }
    .hud-zone-badge.buy {
      color: #46e85a;
    }
    .hud-zone-badge.breach {
      color: #ff5646;
    }
    .hud-zone-badge.kit {
      color: #7cc9ff;
    }
    .hud-zone-badge.site {
      color: #ffb000;
    }

    .hud-bottom-center {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
    }
    .hud-score-pill {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.8px;
      color: #d7d0be;
      background: rgba(12, 16, 20, 0.56);
      border: 1px solid rgba(255, 176, 0, 0.35);
      padding: 2px 9px;
      border-radius: 2px;
      font-variant-numeric: tabular-nums;
    }
    .hud-score-ct {
      color: #9ad0ff;
    }
    .hud-score-t {
      color: #ff5a4a;
    }
    .hud-timer-row {
      display: flex;
      align-items: center;
      gap: 7px;
    }
    .hud-timer-value {
      font-size: 27px;
      font-weight: 700;
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }
    .hud-timer-value.charge-alert {
      color: #ff3b30;
      animation: hud-charge-blink 0.8s steps(2, start) infinite;
    }
    @keyframes hud-charge-blink {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.42; }
    }

    .hud-bottom-right {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 5px;
    }
    .hud-money {
      font-size: 20px;
      font-weight: 700;
      color: #54e865;
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }
    .hud-ammo-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .hud-weapon-tag {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.6px;
      color: rgba(255, 176, 0, 0.86);
      text-transform: uppercase;
    }
    .hud-ammo-numbers {
      display: flex;
      align-items: baseline;
      gap: 6px;
      font-variant-numeric: tabular-nums;
    }
    .hud-ammo-clip {
      font-size: 32px;
      font-weight: 700;
      line-height: 1;
    }
    .hud-ammo-sep {
      font-size: 24px;
      opacity: 0.7;
    }
    .hud-ammo-reserve {
      font-size: 22px;
      font-weight: 700;
      line-height: 1;
      opacity: 0.92;
    }

    /* Instant-join subtle hint */
    .hud-join-hint {
      position: absolute;
      left: 50%;
      bottom: 88px;
      transform: translateX(-50%);
      padding: 6px 14px;
      background: rgba(10, 14, 18, 0.68);
      border: 1px solid rgba(255, 176, 0, 0.45);
      border-radius: 2px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.6px;
      color: #ffe29a;
      white-space: nowrap;
      pointer-events: none;
    }

    /* Spectator Bar */
    .hud-spec-bar {
      position: absolute;
      left: 50%;
      bottom: 92px;
      transform: translateX(-50%);
      display: none;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 7px 18px;
      background: rgba(10, 14, 18, 0.78);
      border: 1px solid rgba(255, 176, 0, 0.55);
      border-radius: 2px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.6);
      white-space: nowrap;
      pointer-events: none;
      z-index: 21;
    }
    .hud-spec-main {
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.5px;
      color: #ffb000;
    }
    .hud-spec-sub {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.6px;
      color: #d7d0be;
    }
    .hud-timer-value.freeze-alert {
      color: #7ee3ff;
    }

    /* Lower-Left Radio / Team Chat Feed */
    .hud-radio-feed {
      position: absolute;
      left: 18px;
      bottom: 154px;
      width: 420px;
      max-width: calc(100vw - 36px);
      display: none;
      flex-direction: column;
      gap: 3px;
      pointer-events: none;
      z-index: 14;
    }
    .hud-radio-line {
      display: none;
      font-size: 12px;
      line-height: 1.35;
      padding: 2px 7px;
      background: rgba(8, 16, 10, 0.58);
      border-left: 2px solid rgba(100, 239, 114, 0.72);
      border-radius: 2px;
      text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.95);
    }
    .hud-radio-sender {
      font-weight: 700;
      margin-right: 5px;
      color: #64ef72;
    }
    .hud-radio-sender.ct {
      color: #8fd0ff;
    }
    .hud-radio-sender.t {
      color: #ff8c7a;
    }
    .hud-radio-text {
      color: #ffd778;
      font-weight: 600;
    }

    /* Left-Side Radio Command Menu (Z / X / C) */
    .hud-radio-menu {
      position: absolute;
      left: 18px;
      top: 186px;
      width: 220px;
      display: none;
      flex-direction: column;
      gap: 3px;
      padding: 8px 11px;
      background: rgba(10, 18, 12, 0.82);
      border: 1px solid rgba(255, 176, 0, 0.58);
      border-radius: 2px;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.55);
      pointer-events: none;
      z-index: 16;
    }
    .hud-radio-menu-title {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.7px;
      color: #ffb000;
      border-bottom: 1px solid rgba(255, 176, 0, 0.3);
      padding-bottom: 3px;
      margin-bottom: 2px;
      text-transform: uppercase;
    }
    .hud-radio-menu-item {
      font-size: 12px;
      font-weight: 600;
      color: #ffe29a;
      line-height: 1.4;
    }
    .hud-radio-menu-key {
      color: #64ef72;
      font-weight: 700;
      margin-right: 4px;
    }
    .hud-radio-menu-exit {
      margin-top: 3px;
      padding-top: 3px;
      border-top: 1px solid rgba(255, 176, 0, 0.2);
      font-size: 11px;
      color: #d7d0be;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Sandline Tactical HUD rendered into `#game-root`.
 * Updates DOM properties only on value changes and draws the circular radar with zero per-frame allocations.
 */
export class HudOverlay {
  private root: HTMLElement;
  private container: HTMLDivElement;

  private flashEl: HTMLDivElement;
  private damageEl: HTMLDivElement;
  private scopeEl: HTMLDivElement;
  private scopeZoomEl: HTMLDivElement;

  private perfEl: HTMLDivElement;
  private radarCanvasEl: HTMLCanvasElement;
  private radarCtx: CanvasRenderingContext2D;
  private radarSourceCanvas: HTMLCanvasElement | null = null;
  private radarBounds: RadarBounds = { minX: -65, maxX: 65, minZ: -65, maxZ: 65 };

  private crosshairEl: HTMLDivElement;
  private chTop: HTMLDivElement;
  private chBottom: HTMLDivElement;
  private chLeft: HTMLDivElement;
  private chRight: HTMLDivElement;

  private targetIdEl: HTMLDivElement;
  private bannerEl: HTMLDivElement;
  private bannerTitleEl: HTMLDivElement;
  private bannerSubEl: HTMLDivElement;

  private progressWrapEl: HTMLDivElement;
  private progressLabelEl: HTMLDivElement;
  private progressFillEl: HTMLDivElement;

  private hpEl: HTMLSpanElement;
  private armorEl: HTMLSpanElement;
  private helmetEl: HTMLSpanElement;
  private buyBadgeEl: HTMLDivElement;
  private c4BadgeEl: HTMLDivElement;
  private kitBadgeEl: HTMLDivElement;
  private siteBadgeEl: HTMLDivElement;

  private scoreCtEl: HTMLSpanElement;
  private scoreRoundEl: HTMLSpanElement;
  private scoreTEl: HTMLSpanElement;
  private timerEl: HTMLSpanElement;

  private moneyEl: HTMLDivElement;
  private weaponTagEl: HTMLSpanElement;
  private clipEl: HTMLSpanElement;
  private sepEl: HTMLSpanElement;
  private reserveEl: HTMLSpanElement;
  private bulletIconEl: SVGSVGElement;

  private joinHintEl: HTMLDivElement;
  private specBarEl: HTMLDivElement;
  private specMainEl: HTMLDivElement;
  private specSubEl: HTMLDivElement;

  private radioFeedEl: HTMLDivElement;
  private radioLines: { wrap: HTMLDivElement; sender: HTMLSpanElement; text: HTMLSpanElement }[] = [];
  private radioMenuEl: HTMLDivElement;
  private radioMenuTitleEl: HTMLDivElement;
  private debugCoordsEl: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private prevDebugCoordsText = '';
  private prevDebugCoordsVisible = false;
  private toastHideAtMs = 0;

  // Cached primitive states to prevent redundant DOM writes
  private prevPerfText = '';
  private prevHp = -1;
  private prevArmor = -1;
  private prevHelmet = false;
  private prevInBuy = false;
  private prevHasC4 = false;
  private prevHasKit = false;
  private prevSite: string | null = null;
  private prevCtScore = -1;
  private prevTScore = -1;
  private prevRound = -1;
  private prevTimerText = '';
  private prevBombAlert = false;
  private prevMoney = -1;
  private prevWeaponTag = '';
  private prevClip = -999;
  private prevReserve = -999;
  private prevScopeStage: 0 | 1 | 2 = 0;
  private prevGapPx = -1;
  private prevTargetText = '';
  private prevTargetFriendly = true;
  private prevBannerText = '';
  private prevBannerSub = '';
  private prevFlash = -1;
  private prevDamage = -1;
  private prevHintVisible = false;
  private prevProgressMode = 0; // 0 hidden, 1 plant, 2 defuse
  private prevProgressPct = -1;
  private prevSpecActive = false;
  private prevSpecText = '';
  private prevSpecSub = '';
  private prevFreezeAlert = false;
  private prevRadioCount = 0;
  private prevRadioSenders: string[] = ['', '', '', '', '', ''];
  private prevRadioTeams: string[] = ['', '', '', '', '', ''];
  private prevRadioTexts: string[] = ['', '', '', '', '', ''];
  private prevRadioMenuMode: 'Z' | 'X' | 'C' | null = null;

  constructor(options: HudOverlayOptions = {}) {
    injectHudStyles();
    this.root = options.root ?? document.getElementById('game-root') ?? document.body;
    if (options.radarCanvas) {
      this.radarSourceCanvas = options.radarCanvas;
    }
    if (options.radarBounds) {
      this.radarBounds = options.radarBounds;
    }

    this.container = document.createElement('div');
    this.container.className = 'hud-layer';

    // Flash & Damage overlays
    this.flashEl = document.createElement('div');
    this.flashEl.className = 'hud-flash-overlay';
    this.damageEl = document.createElement('div');
    this.damageEl.className = 'hud-damage-vignette';

    // Sniper Scope overlay
    this.scopeEl = document.createElement('div');
    this.scopeEl.className = 'hud-scope';
    const scopeMask = document.createElement('div');
    scopeMask.className = 'hud-scope-mask';
    const lineH = document.createElement('div');
    lineH.className = 'hud-scope-line-h';
    const lineV = document.createElement('div');
    lineV.className = 'hud-scope-line-v';
    const dot = document.createElement('div');
    dot.className = 'hud-scope-dot';
    this.scopeZoomEl = document.createElement('div');
    this.scopeZoomEl.className = 'hud-scope-zoom-tag';
    this.scopeZoomEl.textContent = 'ZOOM 1X';
    this.scopeEl.append(scopeMask, lineH, lineV, dot, this.scopeZoomEl);

    // Top-left Radar & FPS/DC
    this.debugCoordsEl = document.createElement('div');
    this.debugCoordsEl.style.cssText = [
      'position:absolute',
      'left:18px',
      'top:164px',
      'padding:3px 7px',
      'background:rgba(10,16,12,0.82)',
      'border:1px solid rgba(51,255,153,0.55)',
      'border-radius:2px',
      'color:#33ff99',
      'font-family:Consolas,monospace',
      'font-size:11px',
      'font-weight:700',
      'pointer-events:none',
      'display:none',
      'z-index:18',
    ].join(';');
    this.toastEl = document.createElement('div');
    this.toastEl.style.cssText = [
      'position:absolute',
      'left:18px',
      'top:190px',
      'padding:4px 8px',
      'background:rgba(10,16,12,0.9)',
      'border:1px solid #ffb000',
      'border-radius:2px',
      'color:#ffb000',
      'font-family:Consolas,monospace',
      'font-size:11px',
      'font-weight:700',
      'pointer-events:none',
      'display:none',
      'z-index:19',
    ].join(';');
    this.root.append(this.debugCoordsEl, this.toastEl);

    const radarWrap = document.createElement('div');
    radarWrap.className = 'hud-radar-wrap';
    this.perfEl = document.createElement('div');
    this.perfEl.className = 'hud-perf-readout';
    this.perfEl.textContent = '60 FPS | 0 DC';
    const radarFrame = document.createElement('div');
    radarFrame.className = 'hud-radar-frame';
    this.radarCanvasEl = document.createElement('canvas');
    this.radarCanvasEl.className = 'hud-radar-canvas';
    this.radarCanvasEl.width = RADAR_SIZE;
    this.radarCanvasEl.height = RADAR_SIZE;
    const ctx = this.radarCanvasEl.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to acquire 2D context for tactical radar');
    }
    this.radarCtx = ctx;
    radarFrame.appendChild(this.radarCanvasEl);
    radarWrap.append(this.perfEl, radarFrame);

    // Dynamic 4-tick green crosshair
    this.crosshairEl = document.createElement('div');
    this.crosshairEl.className = 'hud-crosshair';
    this.chTop = document.createElement('div');
    this.chTop.className = 'hud-ch-tick hud-ch-top';
    this.chBottom = document.createElement('div');
    this.chBottom.className = 'hud-ch-tick hud-ch-bottom';
    this.chLeft = document.createElement('div');
    this.chLeft.className = 'hud-ch-tick hud-ch-left';
    this.chRight = document.createElement('div');
    this.chRight.className = 'hud-ch-tick hud-ch-right';
    this.crosshairEl.append(this.chTop, this.chBottom, this.chLeft, this.chRight);

    // Target ID
    this.targetIdEl = document.createElement('div');
    this.targetIdEl.className = 'hud-target-id';

    // Banner
    this.bannerEl = document.createElement('div');
    this.bannerEl.className = 'hud-banner';
    this.bannerTitleEl = document.createElement('div');
    this.bannerTitleEl.className = 'hud-banner-title';
    this.bannerSubEl = document.createElement('div');
    this.bannerSubEl.className = 'hud-banner-sub';
    this.bannerEl.append(this.bannerTitleEl, this.bannerSubEl);

    // Plant / Defuse progress
    this.progressWrapEl = document.createElement('div');
    this.progressWrapEl.className = 'hud-progress-wrap';
    this.progressLabelEl = document.createElement('div');
    this.progressLabelEl.className = 'hud-progress-label';
    const progressTrack = document.createElement('div');
    progressTrack.className = 'hud-progress-track';
    this.progressFillEl = document.createElement('div');
    this.progressFillEl.className = 'hud-progress-fill';
    progressTrack.appendChild(this.progressFillEl);
    this.progressWrapEl.append(this.progressLabelEl, progressTrack);

    // Status badges (Buy zone, Breach Charge, Kit, Zone)
    const statusBadges = document.createElement('div');
    statusBadges.className = 'hud-status-badges';
    this.buyBadgeEl = document.createElement('div');
    this.buyBadgeEl.className = 'hud-zone-badge buy';
    this.buyBadgeEl.textContent = '[B] BUY ZONE';
    this.c4BadgeEl = document.createElement('div');
    this.c4BadgeEl.className = 'hud-zone-badge breach';
    this.c4BadgeEl.textContent = 'CHARGE CARRIER';
    this.kitBadgeEl = document.createElement('div');
    this.kitBadgeEl.className = 'hud-zone-badge kit';
    this.kitBadgeEl.textContent = 'DEFUSE KIT';
    this.siteBadgeEl = document.createElement('div');
    this.siteBadgeEl.className = 'hud-zone-badge site';
    statusBadges.append(this.buyBadgeEl, this.c4BadgeEl, this.kitBadgeEl, this.siteBadgeEl);

    // Bottom HUD Bar
    const bottomBar = document.createElement('div');
    bottomBar.className = 'hud-bottom-bar';

    // Bottom-left: HP + Armor
    const bottomLeft = document.createElement('div');
    bottomLeft.className = 'hud-bottom-left';

    const hpGroup = document.createElement('div');
    hpGroup.className = 'hud-stat-group';
    hpGroup.appendChild(this.createCrossSvg());
    this.hpEl = document.createElement('span');
    this.hpEl.className = 'hud-stat-value';
    this.hpEl.textContent = '100';
    hpGroup.appendChild(this.hpEl);

    const armorGroup = document.createElement('div');
    armorGroup.className = 'hud-stat-group';
    armorGroup.appendChild(this.createShieldSvg());
    this.armorEl = document.createElement('span');
    this.armorEl.className = 'hud-stat-value';
    this.armorEl.textContent = '0';
    this.helmetEl = document.createElement('span');
    this.helmetEl.className = 'hud-helmet-badge';
    this.helmetEl.textContent = 'HELM';
    armorGroup.append(this.armorEl, this.helmetEl);

    bottomLeft.append(hpGroup, armorGroup);

    // Bottom-center: Round Score + Clock + Timer
    const bottomCenter = document.createElement('div');
    bottomCenter.className = 'hud-bottom-center';

    const scorePill = document.createElement('div');
    scorePill.className = 'hud-score-pill';
    this.scoreCtEl = document.createElement('span');
    this.scoreCtEl.className = 'hud-score-ct';
    this.scoreRoundEl = document.createElement('span');
    this.scoreTEl = document.createElement('span');
    this.scoreTEl.className = 'hud-score-t';
    scorePill.append(this.scoreCtEl, '  ', this.scoreRoundEl, '  ', this.scoreTEl);

    const timerRow = document.createElement('div');
    timerRow.className = 'hud-timer-row';
    timerRow.appendChild(this.createClockSvg());
    this.timerEl = document.createElement('span');
    this.timerEl.className = 'hud-timer-value';
    this.timerEl.textContent = '1:45';
    timerRow.appendChild(this.timerEl);

    bottomCenter.append(scorePill, timerRow);

    // Bottom-right: Money + Weapon + Ammo
    const bottomRight = document.createElement('div');
    bottomRight.className = 'hud-bottom-right';
    this.moneyEl = document.createElement('div');
    this.moneyEl.className = 'hud-money';
    this.moneyEl.textContent = '$800';

    const ammoRow = document.createElement('div');
    ammoRow.className = 'hud-ammo-row';
    this.weaponTagEl = document.createElement('span');
    this.weaponTagEl.className = 'hud-weapon-tag';
    const ammoNumbers = document.createElement('div');
    ammoNumbers.className = 'hud-ammo-numbers';
    this.clipEl = document.createElement('span');
    this.clipEl.className = 'hud-ammo-clip';
    this.sepEl = document.createElement('span');
    this.sepEl.className = 'hud-ammo-sep';
    this.sepEl.textContent = '|';
    this.reserveEl = document.createElement('span');
    this.reserveEl.className = 'hud-ammo-reserve';
    ammoNumbers.append(this.clipEl, this.sepEl, this.reserveEl);
    this.bulletIconEl = this.createBulletSvg();
    ammoRow.append(this.weaponTagEl, ammoNumbers, this.bulletIconEl);

    bottomRight.append(this.moneyEl, ammoRow);

    bottomBar.append(bottomLeft, bottomCenter, bottomRight);

    // Subtle instant-join bottom-center hint
    this.joinHintEl = document.createElement('div');
    this.joinHintEl.className = 'hud-join-hint';
    this.joinHintEl.textContent =
      'CLICK ANYWHERE TO JOIN MATCH — WASD Move | LMB Shoot | B Buy | M Switch Team | Tab Scoreboard';

    // Spectator Bar
    this.specBarEl = document.createElement('div');
    this.specBarEl.className = 'hud-spec-bar';
    this.specMainEl = document.createElement('div');
    this.specMainEl.className = 'hud-spec-main';
    this.specSubEl = document.createElement('div');
    this.specSubEl.className = 'hud-spec-sub';
    this.specSubEl.textContent = '[LMB] Next   [RMB] Prev   [Space] View Mode';
    this.specBarEl.append(this.specMainEl, this.specSubEl);

    // Lower-Left Radio / Team Chat Feed (max 6 pre-allocated lines)
    this.radioFeedEl = document.createElement('div');
    this.radioFeedEl.className = 'hud-radio-feed';
    for (let i = 0; i < 6; i++) {
      const wrap = document.createElement('div');
      wrap.className = 'hud-radio-line';
      const sender = document.createElement('span');
      sender.className = 'hud-radio-sender';
      const text = document.createElement('span');
      text.className = 'hud-radio-text';
      wrap.append(sender, text);
      this.radioFeedEl.appendChild(wrap);
      this.radioLines.push({ wrap, sender, text });
    }

    // Left-Side Radio Command Menu
    this.radioMenuEl = document.createElement('div');
    this.radioMenuEl.className = 'hud-radio-menu';
    this.radioMenuTitleEl = document.createElement('div');
    this.radioMenuTitleEl.className = 'hud-radio-menu-title';
    this.radioMenuTitleEl.textContent = 'RADIO COMMANDS [Z]';
    this.radioMenuEl.appendChild(this.radioMenuTitleEl);

    const radioItems: readonly [string, string][] = [
      ['1.', 'Need backup'],
      ['2.', 'Follow me'],
      ['3.', 'Storm A'],
      ['4.', 'Storm B'],
      ['5.', 'Regroup'],
    ];
    for (let i = 0; i < radioItems.length; i++) {
      const item = document.createElement('div');
      item.className = 'hud-radio-menu-item';
      const key = document.createElement('span');
      key.className = 'hud-radio-menu-key';
      key.textContent = radioItems[i][0];
      item.append(key, radioItems[i][1]);
      this.radioMenuEl.appendChild(item);
    }
    const exitItem = document.createElement('div');
    exitItem.className = 'hud-radio-menu-exit';
    exitItem.textContent = '0. Exit';
    this.radioMenuEl.appendChild(exitItem);

    this.container.append(
      this.damageEl,
      this.scopeEl,
      radarWrap,
      this.radioMenuEl,
      this.crosshairEl,
      this.targetIdEl,
      this.bannerEl,
      this.progressWrapEl,
      this.radioFeedEl,
      statusBadges,
      bottomBar,
      this.specBarEl,
      this.joinHintEl,
      this.flashEl
    );

    this.root.appendChild(this.container);
    this.applyCrosshairGap(6);
  }

  public setRadarTexture(canvas: HTMLCanvasElement, bounds: RadarBounds): void {
    this.radarSourceCanvas = canvas;
    this.radarBounds = bounds;
  }

  /**
   * Update the lower-left radio/team chat feed with zero per-frame DOM thrashing.
   */
  public setRadioMessages(messages: readonly { sender: string; team: Team; text: string }[]): void {
    const count = Math.min(6, messages.length);
    let dirty = count !== this.prevRadioCount;
    if (!dirty) {
      for (let i = 0; i < count; i++) {
        const m = messages[i];
        if (
          m.sender !== this.prevRadioSenders[i] ||
          m.team !== this.prevRadioTeams[i] ||
          m.text !== this.prevRadioTexts[i]
        ) {
          dirty = true;
          break;
        }
      }
    }
    if (!dirty) return;

    this.prevRadioCount = count;
    this.radioFeedEl.style.display = count > 0 ? 'flex' : 'none';

    for (let i = 0; i < 6; i++) {
      const line = this.radioLines[i];
      if (i < count) {
        const m = messages[i];
        this.prevRadioSenders[i] = m.sender;
        this.prevRadioTeams[i] = m.team;
        this.prevRadioTexts[i] = m.text;
        line.sender.textContent = `(RADIO) ${m.sender}:`;
        line.sender.className = m.team === 'CT' ? 'hud-radio-sender ct' : 'hud-radio-sender t';
        line.text.textContent = m.text;
        line.wrap.style.display = 'block';
      } else {
        this.prevRadioSenders[i] = '';
        this.prevRadioTeams[i] = '';
        this.prevRadioTexts[i] = '';
        line.wrap.style.display = 'none';
      }
    }
  }

  /**
   * Toggle the compact radio command menu on the left side (`Z`, `X`, `C`, or `null`).
   */
  public setRadioMenu(mode: 'Z' | 'X' | 'C' | null): void {
    if (mode === this.prevRadioMenuMode) return;
    this.prevRadioMenuMode = mode;
    if (!mode) {
      this.radioMenuEl.style.display = 'none';
      return;
    }
    const label =
      mode === 'Z'
        ? 'RADIO COMMANDS [Z]'
        : mode === 'X'
          ? 'GROUP RADIO [X]'
          : 'TACTICAL RADIO [C]';
    this.radioMenuTitleEl.textContent = label;
    this.radioMenuEl.style.display = 'flex';
  }

  public setDebugCoords(visible: boolean, x: number, y: number, z: number): void {
    if (visible !== this.prevDebugCoordsVisible) {
      this.prevDebugCoordsVisible = visible;
      this.debugCoordsEl.style.display = visible ? 'block' : 'none';
    }
    if (!visible) return;
    const text = `X: ${x.toFixed(2)}  Y: ${y.toFixed(2)}  Z: ${z.toFixed(2)}  [P] Copy`;
    if (text !== this.prevDebugCoordsText) {
      this.prevDebugCoordsText = text;
      this.debugCoordsEl.textContent = text;
    }
  }

  public showToast(text: string, durationMs = 2200): void {
    this.toastEl.textContent = text;
    this.toastEl.style.display = 'block';
    this.toastHideAtMs = performance.now() + durationMs;
  }

  public update(state: MatchHudState, nowMs = performance.now()): void {
    if (this.toastHideAtMs > 0 && nowMs >= this.toastHideAtMs) {
      this.toastHideAtMs = 0;
      this.toastEl.style.display = 'none';
    }
    // 1. FPS + draw-call readout
    const fpsRound = Math.round(state.fps);
    const perfText = `${fpsRound} FPS | ${state.drawCalls} DC`;
    if (perfText !== this.prevPerfText) {
      this.prevPerfText = perfText;
      this.perfEl.textContent = perfText;
      this.perfEl.style.color = fpsRound >= 50 ? '#64ef72' : fpsRound >= 30 ? '#ffb000' : '#ff4a3d';
    }

    // 2. Health & Armor
    const hp = Math.max(0, Math.round(state.hp));
    if (hp !== this.prevHp) {
      this.prevHp = hp;
      this.hpEl.textContent = String(hp);
      if (hp <= 25) {
        this.hpEl.classList.add('low');
      } else {
        this.hpEl.classList.remove('low');
      }
    }

    const armor = Math.max(0, Math.round(state.armor));
    if (armor !== this.prevArmor) {
      this.prevArmor = armor;
      this.armorEl.textContent = String(armor);
    }

    if (state.hasHelmet !== this.prevHelmet) {
      this.prevHelmet = state.hasHelmet;
      this.helmetEl.style.display = state.hasHelmet ? 'inline-block' : 'none';
    }

    // 3. Status badges
    if (state.inBuyZone !== this.prevInBuy) {
      this.prevInBuy = state.inBuyZone;
      this.buyBadgeEl.style.display = state.inBuyZone ? 'flex' : 'none';
    }
    if (state.hasC4 !== this.prevHasC4) {
      this.prevHasC4 = state.hasC4;
      this.c4BadgeEl.style.display = state.hasC4 ? 'flex' : 'none';
    }
    if (state.hasDefuseKit !== this.prevHasKit) {
      this.prevHasKit = state.hasDefuseKit;
      this.kitBadgeEl.style.display = state.hasDefuseKit ? 'flex' : 'none';
    }
    if (state.inBombsite !== this.prevSite) {
      this.prevSite = state.inBombsite;
      if (state.inBombsite) {
        this.siteBadgeEl.textContent = `ZONE ${state.inBombsite}`;
        this.siteBadgeEl.style.display = 'flex';
      } else {
        this.siteBadgeEl.style.display = 'none';
      }
    }

    // 4. Scores & Round Timer
    if (
      state.ctScore !== this.prevCtScore ||
      state.tScore !== this.prevTScore ||
      state.roundNumber !== this.prevRound
    ) {
      this.prevCtScore = state.ctScore;
      this.prevTScore = state.tScore;
      this.prevRound = state.roundNumber;
      this.scoreCtEl.textContent = `DEF ${state.ctScore}`;
      this.scoreRoundEl.textContent = `R${state.roundNumber}`;
      this.scoreTEl.textContent = `${state.tScore} ATK`;
    }

    const isFreeze = state.phase === 'FREEZE';
    const timerText = state.bombPlanted
      ? `CHG ${formatTimer(state.bombTimerLeft)}`
      : isFreeze
        ? `FREEZE ${formatTimer(state.freezeTimeLeft)}`
        : formatTimer(state.roundTimeLeft);
    if (timerText !== this.prevTimerText) {
      this.prevTimerText = timerText;
      this.timerEl.textContent = timerText;
    }
    if (state.bombPlanted !== this.prevBombAlert) {
      this.prevBombAlert = state.bombPlanted;
      if (state.bombPlanted) {
        this.timerEl.classList.add('charge-alert');
      } else {
        this.timerEl.classList.remove('charge-alert');
      }
    }
    if (isFreeze !== this.prevFreezeAlert) {
      this.prevFreezeAlert = isFreeze;
      if (isFreeze) {
        this.timerEl.classList.add('freeze-alert');
      } else {
        this.timerEl.classList.remove('freeze-alert');
      }
    }

    // 5. Money & Ammo
    const money = Math.max(0, Math.round(state.money));
    if (money !== this.prevMoney) {
      this.prevMoney = money;
      this.moneyEl.textContent = `$${money}`;
    }

    let weaponTag = state.activeWeaponName;
    if (state.silenced) weaponTag += ' [SIL]';
    else if (state.burstMode) weaponTag += ' [BURST]';
    if (weaponTag !== this.prevWeaponTag) {
      this.prevWeaponTag = weaponTag;
      this.weaponTagEl.textContent = weaponTag;
    }

    if (state.clip !== this.prevClip || state.reserve !== this.prevReserve) {
      this.prevClip = state.clip;
      this.prevReserve = state.reserve;
      if (state.clip < 0) {
        this.clipEl.textContent = '';
        this.sepEl.textContent = '';
        this.reserveEl.textContent = '';
        this.bulletIconEl.style.display = 'none';
      } else {
        this.clipEl.textContent = String(state.clip);
        this.sepEl.textContent = '|';
        this.reserveEl.textContent = String(state.reserve);
        this.bulletIconEl.style.display = 'block';
      }
    }

    // 6. Scope & Crosshair
    if (state.scopeStage !== this.prevScopeStage) {
      this.prevScopeStage = state.scopeStage;
      if (state.scopeStage > 0) {
        this.scopeEl.classList.add('active');
        this.scopeZoomEl.textContent = state.scopeStage === 2 ? 'ZOOM 2X' : 'ZOOM 1X';
        this.crosshairEl.style.display = 'none';
      } else {
        this.scopeEl.classList.remove('active');
        this.crosshairEl.style.display = 'block';
      }
    }

    if (state.scopeStage === 0) {
      const gapPx = Math.round(clamp(5 + state.spreadRad * 540, 4, 46));
      if (gapPx !== this.prevGapPx) {
        this.prevGapPx = gapPx;
        this.applyCrosshairGap(gapPx);
      }
    }

    // 7. Target ID
    if (
      state.targetIdText !== this.prevTargetText ||
      state.targetIdFriendly !== this.prevTargetFriendly
    ) {
      this.prevTargetText = state.targetIdText;
      this.prevTargetFriendly = state.targetIdFriendly;
      if (state.targetIdText) {
        this.targetIdEl.textContent = state.targetIdText;
        this.targetIdEl.style.color = state.targetIdFriendly ? '#74d0ff' : '#ff5a4a';
        this.targetIdEl.style.display = 'block';
      } else {
        this.targetIdEl.style.display = 'none';
      }
    }

    // 8. Round Banner
    if (state.bannerText !== this.prevBannerText || state.bannerSubtext !== this.prevBannerSub) {
      this.prevBannerText = state.bannerText;
      this.prevBannerSub = state.bannerSubtext;
      if (state.bannerText) {
        this.bannerTitleEl.textContent = state.bannerText;
        this.bannerSubEl.textContent = state.bannerSubtext;
        this.bannerSubEl.style.display = state.bannerSubtext ? 'block' : 'none';
        this.bannerEl.style.display = 'block';
      } else {
        this.bannerEl.style.display = 'none';
      }
    }

    // 9. Plant / Defuse progress bar
    const mode = state.plantProgress > 0 ? 1 : state.defuseProgress > 0 ? 2 : 0;
    const pct =
      mode === 1
        ? Math.round(clamp(state.plantProgress, 0, 1) * 100)
        : mode === 2
          ? Math.round(clamp(state.defuseProgress, 0, 1) * 100)
          : 0;
    if (mode !== this.prevProgressMode) {
      this.prevProgressMode = mode;
      if (mode === 0) {
        this.progressWrapEl.style.display = 'none';
      } else {
        this.progressLabelEl.textContent = mode === 1 ? 'PLANTING CHARGE...' : 'DEFUSING CHARGE...';
        this.progressWrapEl.style.display = 'flex';
      }
    }
    if (mode !== 0 && pct !== this.prevProgressPct) {
      this.prevProgressPct = pct;
      this.progressFillEl.style.width = `${pct}%`;
    }

    // 10. Stun & Damage vignette
    const flash = Math.round(clamp(state.flashAlpha, 0, 1) * 100) / 100;
    if (flash !== this.prevFlash) {
      this.prevFlash = flash;
      this.flashEl.style.opacity = String(flash);
    }
    const dmg = Math.round(clamp(state.damageFlashAlpha, 0, 1) * 100) / 100;
    if (dmg !== this.prevDamage) {
      this.prevDamage = dmg;
      this.damageEl.style.opacity = String(dmg);
    }

    // 11. Subtle bottom-center instant-join hint & Spectator Bar
    const hintVisible =
      !state.pointerLocked && !state.buyMenuOpen && !state.teamMenuOpen && !state.spectatorActive;
    if (hintVisible !== this.prevHintVisible) {
      this.prevHintVisible = hintVisible;
      this.joinHintEl.style.display = hintVisible ? 'block' : 'none';
    }

    if (state.spectatorActive !== this.prevSpecActive) {
      this.prevSpecActive = state.spectatorActive;
      this.specBarEl.style.display = state.spectatorActive ? 'flex' : 'none';
    }
    if (state.spectatorActive) {
      const modeLabel =
        state.spectatorMode === 'FIRST_PERSON'
          ? 'FIRST-PERSON'
          : state.spectatorMode === 'THIRD_PERSON'
            ? 'THIRD-PERSON'
            : 'FREE-LOOK';
      const teamLabel = state.spectatorTeam === 'CT' ? 'DEF' : 'ATK';
      const mainText =
        state.spectatorMode === 'FREE_LOOK'
          ? `Spectating: FREE-LOOK CAMERA`
          : `Spectating: ${state.spectatorName} (${teamLabel})  |  HP: ${state.spectatorHp}  |  ${state.spectatorWeapon}  [${modeLabel}]`;
      if (mainText !== this.prevSpecText) {
        this.prevSpecText = mainText;
        this.specMainEl.textContent = mainText;
      }
      const subText = `[LMB] Next   [RMB] Prev   [Space] View Mode (${modeLabel})`;
      if (subText !== this.prevSpecSub) {
        this.prevSpecSub = subText;
        this.specSubEl.textContent = subText;
      }
    }

    // 12. Circular Radar draw
    this.drawRadar(state, nowMs);
  }

  public dispose(): void {
    this.container.remove();
  }

  private applyCrosshairGap(gapPx: number): void {
    this.chTop.style.top = `${-gapPx - 9}px`;
    this.chBottom.style.top = `${gapPx}px`;
    this.chLeft.style.left = `${-gapPx - 9}px`;
    this.chRight.style.left = `${gapPx}px`;
  }

  private drawRadar(state: MatchHudState, nowMs: number): void {
    const ctx = this.radarCtx;
    ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);

    // Find player position & yaw from radarBlips
    let playerX = (this.radarBounds.minX + this.radarBounds.maxX) * 0.5;
    let playerZ = (this.radarBounds.minZ + this.radarBounds.maxZ) * 0.5;
    let playerYaw = 0;

    for (let i = 0; i < state.radarBlips.length; i++) {
      const b = state.radarBlips[i];
      if (b.isPlayer) {
        playerX = b.x;
        playerZ = b.z;
        playerYaw = b.yaw ?? 0;
        break;
      }
    }

    ctx.save();
    ctx.beginPath();
    ctx.arc(RADAR_HALF, RADAR_HALF, RADAR_HALF - 1, 0, Math.PI * 2);
    ctx.clip();

    // Base dark-green radar backdrop
    ctx.fillStyle = 'rgba(10, 32, 16, 0.84)';
    ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);

    const cosY = Math.cos(playerYaw);
    const sinY = Math.sin(playerYaw);

    // Draw rotated/translated offscreen Sunyard radar texture
    if (this.radarSourceCanvas) {
      const mapW = Math.max(1, this.radarBounds.maxX - this.radarBounds.minX);
      const mapH = Math.max(1, this.radarBounds.maxZ - this.radarBounds.minZ);
      ctx.save();
      ctx.translate(RADAR_HALF, RADAR_HALF);
      ctx.rotate(playerYaw);
      ctx.globalAlpha = 0.88;
      ctx.drawImage(
        this.radarSourceCanvas,
        -(playerX - this.radarBounds.minX) * RADAR_PX_PER_METER,
        -(playerZ - this.radarBounds.minZ) * RADAR_PX_PER_METER,
        mapW * RADAR_PX_PER_METER,
        mapH * RADAR_PX_PER_METER
      );
      ctx.restore();
    } else {
      // Tactical concentric rings fallback before radar texture is provided
      ctx.strokeStyle = 'rgba(110, 195, 120, 0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(RADAR_HALF, RADAR_HALF, 26, 0, Math.PI * 2);
      ctx.arc(RADAR_HALF, RADAR_HALF, 50, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle radar crosshairs
    ctx.strokeStyle = 'rgba(160, 230, 170, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(RADAR_HALF, 0);
    ctx.lineTo(RADAR_HALF, RADAR_SIZE);
    ctx.moveTo(0, RADAR_HALF);
    ctx.lineTo(RADAR_SIZE, RADAR_HALF);
    ctx.stroke();

    // White player FOV cone pointing UP
    const fovGrad = ctx.createRadialGradient(
      RADAR_HALF,
      RADAR_HALF,
      2,
      RADAR_HALF,
      RADAR_HALF,
      56
    );
    fovGrad.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
    fovGrad.addColorStop(1, 'rgba(255, 255, 255, 0.02)');
    ctx.fillStyle = fovGrad;
    ctx.beginPath();
    ctx.moveTo(RADAR_HALF, RADAR_HALF);
    ctx.arc(RADAR_HALF, RADAR_HALF, 56, -Math.PI * 0.5 - 0.58, -Math.PI * 0.5 + 0.58);
    ctx.closePath();
    ctx.fill();

    // Draw teammate & enemy blips
    const maxBlipRadius = RADAR_HALF - 7;
    for (let i = 0; i < state.radarBlips.length; i++) {
      const b = state.radarBlips[i];
      if (b.isPlayer || b.isBomb) continue;

      const rx = (b.x - playerX) * RADAR_PX_PER_METER;
      const rz = (b.z - playerZ) * RADAR_PX_PER_METER;
      let sx = rx * cosY - rz * sinY;
      let sy = rx * sinY + rz * cosY;

      const dist = Math.sqrt(sx * sx + sy * sy);
      if (dist > maxBlipRadius) {
        const scale = maxBlipRadius / dist;
        sx *= scale;
        sy *= scale;
      }

      const px = RADAR_HALF + sx;
      const py = RADAR_HALF + sy;
      ctx.fillStyle = b.team === 'CT' ? '#6ec8ff' : '#40ff52';
      ctx.strokeStyle = '#061208';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, 3.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Pulsing red bomb blip
    if (state.bombPosition || state.bombPlanted) {
      let bx = state.bombPosition ? state.bombPosition.x : 0;
      let bz = state.bombPosition ? state.bombPosition.z : 0;
      let hasBombCoord = state.bombPosition !== null;
      if (!hasBombCoord) {
        for (let i = 0; i < state.radarBlips.length; i++) {
          const b = state.radarBlips[i];
          if (b.isBomb) {
            bx = b.x;
            bz = b.z;
            hasBombCoord = true;
            break;
          }
        }
      }
      if (hasBombCoord) {
        const rx = (bx - playerX) * RADAR_PX_PER_METER;
        const rz = (bz - playerZ) * RADAR_PX_PER_METER;
        let sx = rx * cosY - rz * sinY;
        let sy = rx * sinY + rz * cosY;
        const dist = Math.sqrt(sx * sx + sy * sy);
        if (dist > maxBlipRadius) {
          const scale = maxBlipRadius / dist;
          sx *= scale;
          sy *= scale;
        }
        const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.01);
        const px = RADAR_HALF + sx;
        const py = RADAR_HALF + sy;
        ctx.fillStyle = `rgba(255, 58, 42, ${0.42 + pulse * 0.45})`;
        ctx.beginPath();
        ctx.arc(px, py, 4.5 + pulse * 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ff3626';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(px, py, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Center player dot
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#07140a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(RADAR_HALF, RADAR_HALF, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private createCrossSvg(): SVGSVGElement {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'hud-icon');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill', '#ffb000');
    path.setAttribute('d', 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3z');
    svg.appendChild(path);
    return svg;
  }

  private createShieldSvg(): SVGSVGElement {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'hud-icon');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill', '#ffb000');
    path.setAttribute(
      'd',
      'M12 2L4 5v6.2c0 5.1 3.4 9.7 8 10.8 4.6-1.1 8-5.7 8-10.8V5l-8-3zm0 2.3l5.5 2.1v4.8c0 3.9-2.4 7.4-5.5 8.5-3.1-1.1-5.5-4.6-5.5-8.5V6.4L12 4.3z'
    );
    svg.appendChild(path);
    return svg;
  }

  private createClockSvg(): SVGSVGElement {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'hud-icon');
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    circle.setAttribute('fill', '#ffb000');
    circle.setAttribute(
      'd',
      'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm-1 3v6l5 3 1-1.7-4-2.3V7h-2z'
    );
    svg.appendChild(circle);
    return svg;
  }

  private createBulletSvg(): SVGSVGElement {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'hud-icon');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill', '#ffb000');
    path.setAttribute(
      'd',
      'M7 21V9c0-3 2-6 3-7 1 1 3 4 3 7v12H7zm9 0V11c0-2.2 1.2-4.4 2-5.5.8 1.1 2 3.3 2 5.5v10h-4z'
    );
    svg.appendChild(path);
    return svg;
  }
}
