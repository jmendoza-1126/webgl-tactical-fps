import { NavGraph } from './ai/NavGraph';
import type { TacticalDirector } from './ai/TacticalDirector';
import { SoundEngine } from './audio/SoundEngine';
import { preloadCharacterModels } from './characters/CharacterRig';
import { InputManager } from './engine/InputManager';
import { ObjectPools } from './engine/ObjectPools';
import { WorldPhysics } from './engine/Physics';
import { EngineRenderer } from './engine/Renderer';
import { MatchManager } from './game/MatchManager';
import { BuyMenu } from './hud/BuyMenu';
import { HudOverlay } from './hud/HudOverlay';
import { Scoreboard } from './hud/Scoreboard';
import { buildSunyardMap } from './map/SunyardMap';
import {
  createSunyardRadarCanvas,
  createSunyardRadarCanvasFromScene,
} from './textures/RadarRenderer';
import { createDesertSkybox } from './textures/SkyboxGenerator';
import type { MapBuildResult } from './types/map';

declare global {
  interface Window {
    __SANDBOX__?: {
      match: MatchManager;
      renderer: EngineRenderer;
      director: TacticalDirector;
      navGraph: NavGraph;
      setPose: (x: number, y: number, z: number, yaw: number, pitch?: number) => void;
      setDumbRunner: (enabled: boolean) => void;
      selectWeapon: (id: 'r47' | 't16' | 'sr338' | 'h50' | 'p45' | 'p9') => void;
    };
  }
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement | null;
  const root = document.getElementById('game-root');
  if (!canvas || !root) {
    throw new Error('Missing #webgl-canvas or #game-root');
  }

  const loadingBadge = document.createElement('div');
  loadingBadge.textContent = 'Loading SUNYARD & Sandline Tactical...';
  loadingBadge.style.cssText = [
    'position:absolute',
    'top:50%',
    'left:50%',
    'transform:translate(-50%,-50%)',
    'padding:10px 18px',
    'background:rgba(12,16,20,0.86)',
    'border:1px solid rgba(255,176,0,0.55)',
    'border-radius:2px',
    'color:#ffb000',
    'font-family:Tahoma,Trebuchet MS,Segoe UI,sans-serif',
    'font-size:13px',
    'font-weight:700',
    'letter-spacing:0.6px',
    'pointer-events:none',
    'z-index:50',
  ].join(';');
  root.appendChild(loadingBadge);

  const engineRenderer = new EngineRenderer(canvas);
  const input = new InputManager(canvas);
  const pools = new ObjectPools(engineRenderer.worldScene);
  const sound = new SoundEngine();

  // Build Skybox + Sunyard map & character models
  engineRenderer.worldScene.background = createDesertSkybox();
  let map: MapBuildResult;
  try {
    [map] = await Promise.all([
      buildSunyardMap(engineRenderer.maxAnisotropy),
      preloadCharacterModels(engineRenderer.maxAnisotropy),
    ]);
  } finally {
    loadingBadge.remove();
  }
  engineRenderer.worldScene.add(map.group);

  const physics = new WorldPhysics(map.colliders, map.ramps, map.group);
  const navGraph = new NavGraph();
  (navGraph as { snapToPhysics?: (p: WorldPhysics) => void }).snapToPhysics?.(physics);
  const match = new MatchManager(
    engineRenderer,
    input,
    pools,
    map,
    physics,
    navGraph,
    sound
  );

  // Sandline Tactical HUD, Radar, Buy Menu & Scoreboard
  let radarCanvas: HTMLCanvasElement;
  try {
    radarCanvas = createSunyardRadarCanvasFromScene(
      map.group,
      map.bounds,
      engineRenderer.renderer
    );
  } catch {
    radarCanvas = createSunyardRadarCanvas(map.bounds);
  }

  const hud = new HudOverlay({
    root,
    radarCanvas,
    radarBounds: map.bounds,
  });
  const buyMenu = new BuyMenu({
    root,
    callbacks: {
      onPurchase: (item) => match.handleBuyItem(item),
      onSelectTeam: (choice) => match.handleSelectTeam(choice),
      onClose: () => match.closeMenus(),
    },
  });
  const scoreboard = new Scoreboard({ root });

  // Instant-join audio unlock on first pointer or key interaction
  const unlockAudio = (): void => {
    sound.unlock();
  };
  window.addEventListener('pointerdown', unlockAudio, { once: true });
  window.addEventListener('keydown', unlockAudio, { once: true });

  if (import.meta.env.DEV) {
    // Expose lightweight debug hook for automated sightline & weapon verification
    window.__SANDBOX__ = {
      match,
      renderer: engineRenderer,
      director: match.getDirector(),
      navGraph,
      setPose: (x, y, z, yaw, pitch = 0) => match.setPlayerCameraPose(x, y, z, yaw, pitch),
      setDumbRunner: (enabled) => match.setDumbRunnerMode(enabled),
      selectWeapon: (id) => {
        // Give weapon directly for instant visual inspection if needed
        const p = (match as unknown as { player: { weapons: { giveWeapon: (w: string) => void } } }).player;
        p.weapons.giveWeapon(id);
        (match as unknown as { syncPlayerViewmodel: () => void }).syncPlayerViewmodel();
      },
    };

    const params = new URLSearchParams(window.location.search);
    const navDebug = params.get('navdebug') === '1';
    const stressMode = params.get('stress') === '1';
    if (navDebug) {
      match.setNavDebugVisible(true);
    }
    if (stressMode) {
      match.setDumbRunnerMode(true);
    }

    const inspectPreset = params.get('inspect');
    if (inspectPreset) {
      match.applyInspectPreset(inspectPreset);
    } else if (navDebug) {
      match.setPlayerCameraPose(2, 11.5, 16, 0.08, -0.52);
    }
  }

  let lastTime = performance.now();
  let fpsAccum = 0;
  let fpsFrames = 0;
  let currentFps = 60;
  let lastDrawCalls = map.drawCallCount;

  function frame(now: number): void {
    const dt = (now - lastTime) / 1000;
    lastTime = now;

    if (document.hidden) {
      requestAnimationFrame(frame);
      return;
    }

    fpsAccum += dt;
    fpsFrames += 1;
    if (fpsAccum >= 0.4) {
      currentFps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    match.update(dt, currentFps, lastDrawCalls);
    lastDrawCalls = engineRenderer.renderFrame(match.isViewmodelVisible());

    hud.update(match.hudState, now);
    hud.setRadioMessages(match.getRadioMessages());
    hud.setRadioMenu(match.getRadioMenuMode());
    if (import.meta.env.DEV) {
      const pPos = match.getPlayerFeetPosition();
      hud.setDebugCoords(match.isNavDebugVisible(), pPos.x, pPos.y, pPos.z);
      const toast = match.consumeDebugToast();
      if (toast) hud.showToast(toast);
    }
    buyMenu.update(match.hudState);
    scoreboard.update(match.hudState);

    input.endFrame();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

bootstrap().catch((err: unknown) => {
  console.error('Failed to bootstrap Sandline Tactical — SUNYARD:', err);
});
