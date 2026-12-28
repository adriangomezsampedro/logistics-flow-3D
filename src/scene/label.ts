import * as THREE from 'three';

const WIDTH = 512;
const HEIGHT = 96;

export interface LabelStyle {
  color: string;
  background: string;
}

/** Text that always faces the camera. It is redrawn only when the text changes. */
export class Label {
  readonly sprite: THREE.Sprite;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private readonly style: LabelStyle;
  private readonly height: number;
  private text: string | null = null;

  /** `height` is in scene units. */
  constructor(style: LabelStyle, height: number) {
    this.style = style;
    this.height = height;
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.texture, depthTest: false, transparent: true }),
    );
    this.sprite.renderOrder = 1;
    this.fit(Infinity);
  }

  /** Enlarges the label on small screens, so that it can still be read. */
  fit(pixelsPerUnit: number): void {
    const height = this.height * Math.min(1.5, Math.max(1, 21 / (this.height * pixelsPerUnit)));
    this.sprite.scale.set((height * WIDTH) / HEIGHT, height, 1);
    this.sprite.updateMatrix();
  }

  set(text: string): void {
    if (text === this.text) return;
    this.text = text;
    const context = this.canvas.getContext('2d')!;
    context.clearRect(0, 0, WIDTH, HEIGHT);
    let size = 60;
    const font = () => `600 ${size}px system-ui, sans-serif`;
    context.font = font();
    const available = WIDTH - 48;
    const measured = context.measureText(text).width;
    if (measured > available) {
      size *= available / measured;
      context.font = font();
    }
    const width = Math.min(measured, available) + 40;
    context.fillStyle = this.style.background;
    context.beginPath();
    context.roundRect((WIDTH - width) / 2, 4, width, HEIGHT - 8, 14);
    context.fill();
    context.fillStyle = this.style.color;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, WIDTH / 2, HEIGHT / 2 + 4);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.sprite.material.dispose();
  }
}
