import * as THREE from 'three';

export class EngineRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly worldScene: THREE.Scene;
  public readonly worldCamera: THREE.PerspectiveCamera;
  public readonly viewmodelScene: THREE.Scene;
  public readonly viewmodelCamera: THREE.PerspectiveCamera;
  public readonly maxAnisotropy: number;

  private baseWorldFov = 78;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
    });

    // Strict performance budget: cap DPR <= 1.25, disable runtime shadow maps
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;

    this.maxAnisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());

    this.worldScene = new THREE.Scene();
    // Subtle warm desert distance haze that preserves crisp contrast
    this.worldScene.fog = new THREE.FogExp2(0xc7b99e, 0.0042);

    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.worldCamera = new THREE.PerspectiveCamera(this.baseWorldFov, aspect, 0.08, 260);
    this.worldCamera.rotation.order = 'YXZ';

    // Lightweight directional + hemisphere lighting for dynamic entities (characters, pickups)
    const hemi = new THREE.HemisphereLight(0xffecc9, 0x6b5a47, 1.15);
    this.worldScene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.1);
    sun.position.set(-48, 76, -34);
    this.worldScene.add(sun);

    // Separate depth-cleared scene for first-person viewmodel so weapons never clip into walls
    this.viewmodelScene = new THREE.Scene();
    this.viewmodelCamera = new THREE.PerspectiveCamera(62, aspect, 0.01, 4.0);

    const vmHemi = new THREE.HemisphereLight(0xfff2dc, 0x5c4f42, 1.35);
    this.viewmodelScene.add(vmHemi);

    const vmSun = new THREE.DirectionalLight(0xfff5e4, 1.25);
    vmSun.position.set(-2.5, 4.0, 2.0);
    this.viewmodelScene.add(vmSun);

    window.addEventListener('resize', this.handleResize);
  }

  public setWorldFov(fov: number): void {
    if (Math.abs(this.worldCamera.fov - fov) > 0.05) {
      this.worldCamera.fov = fov;
      this.worldCamera.updateProjectionMatrix();
    }
  }

  public getBaseFov(): number {
    return this.baseWorldFov;
  }

  public renderFrame(showViewmodel: boolean): number {
    this.renderer.info.reset();
    this.renderer.clear(true, true, false);
    this.renderer.render(this.worldScene, this.worldCamera);

    if (showViewmodel) {
      this.renderer.clearDepth();
      this.renderer.render(this.viewmodelScene, this.viewmodelCamera);
    }

    return this.renderer.info.render.calls;
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    const aspect = w / h;
    this.worldCamera.aspect = aspect;
    this.worldCamera.updateProjectionMatrix();
    this.viewmodelCamera.aspect = aspect;
    this.viewmodelCamera.updateProjectionMatrix();
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }
}
