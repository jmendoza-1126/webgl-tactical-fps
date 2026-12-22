export class InputManager {
  public pointerLocked = false;
  public sensitivity = 0.0021;

  private keysDown = new Set<string>();
  private keysJustPressed = new Set<string>();
  private mouseButtons = new Set<number>();
  private mouseJustPressed = new Set<number>();
  private lookDX = 0;
  private lookDY = 0;
  private canvas: HTMLCanvasElement;
  private lockSuspended = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  public setLockSuspended(suspended: boolean): void {
    this.lockSuspended = suspended;
    if (suspended && document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
  }

  public requestPointerLock(): void {
    if (this.lockSuspended) return;
    if (document.pointerLockElement !== this.canvas) {
      try {
        const res = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {
            // Browser automation or user gesture restriction fallback
          });
        }
      } catch {
        // Ignore pointer lock rejection
      }
    }
  }

  public isDown(code: string): boolean {
    return this.keysDown.has(code);
  }

  public wasPressed(code: string): boolean {
    return this.keysJustPressed.has(code);
  }

  public isMouseDown(button: number): boolean {
    return this.mouseButtons.has(button);
  }

  public wasMousePressed(button: number): boolean {
    return this.mouseJustPressed.has(button);
  }

  public consumeLookDelta(out: { dx: number; dy: number }): void {
    out.dx = this.lookDX * this.sensitivity;
    out.dy = this.lookDY * this.sensitivity;
    this.lookDX = 0;
    this.lookDY = 0;
  }

  public endFrame(): void {
    this.keysJustPressed.clear();
    this.mouseJustPressed.clear();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Tab' || e.code === 'Space') {
      e.preventDefault();
    }
    if (!this.keysDown.has(e.code)) {
      this.keysJustPressed.add(e.code);
    }
    this.keysDown.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.pointerLocked && !this.mouseButtons.has(0)) return;
    if (this.pointerLocked) {
      this.lookDX += e.movementX;
      this.lookDY += e.movementY;
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.mouseButtons.has(e.button)) {
      this.mouseJustPressed.add(e.button);
    }
    this.mouseButtons.add(e.button);

    if (!this.lockSuspended && !this.pointerLocked && e.target === this.canvas) {
      this.requestPointerLock();
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    this.mouseButtons.delete(e.button);
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onBlur = (): void => {
    this.keysDown.clear();
    this.mouseButtons.clear();
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    if (!this.pointerLocked) {
      this.lookDX = 0;
      this.lookDY = 0;
    }
  };

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }
}
