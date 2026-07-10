// ─── Performance runtime: measurement + adaptive quality ────────────────────
// Native-feel on weak hardware means (a) you can SEE frame health at a
// glance, and (b) the renderer sheds resolution before it drops frames.
// Both are game-agnostic and live in the runtime layer.

import { Application, Container, Graphics, Text, TextStyle, Ticker } from 'pixi.js';

const HUD_W = 208;

/**
 * Frame-health overlay. Toggle with the backquote (`) key; start visible with
 * ?perf=1. Shows FPS, average/worst frame time over the last second, the
 * count of long frames (>25ms), and the renderer's current resolution.
 */
export class PerfHud extends Container {
  private samples: number[] = [];
  private readout: Text;
  private bars: Graphics;
  private app: Application;
  private acc = 0;
  private tick = (t: Ticker): void => {
    this.samples.push(t.elapsedMS);
    if (this.samples.length > 240) this.samples.splice(0, this.samples.length - 240);
    this.acc += t.elapsedMS;
    if (this.acc >= 250 && this.visible) {
      this.acc = 0;
      this.redraw();
    }
  };

  constructor(app: Application) {
    super();
    this.app = app;
    this.eventMode = 'none';
    this.zIndex = 10_000;

    const bg = new Graphics();
    bg.roundRect(0, 0, HUD_W, 92, 8).fill({ color: 0x000000, alpha: 0.72 });
    this.addChild(bg);

    this.readout = new Text({
      text: '',
      style: new TextStyle({ fontFamily: 'monospace', fontSize: 12, fill: 0x9fe8a0, lineHeight: 15 }),
    });
    this.readout.position.set(8, 6);
    this.addChild(this.readout);

    this.bars = new Graphics();
    this.bars.position.set(8, 66);
    this.addChild(this.bars);

    this.visible = false;
    app.ticker.add(this.tick);

    window.addEventListener('keydown', this.keyHandler);
  }

  private keyHandler = (e: KeyboardEvent): void => {
    if (e.key === '`') this.visible = !this.visible;
  };

  private redraw(): void {
    const s = this.samples;
    if (s.length === 0) return;
    const window1s = s.slice(-Math.min(s.length, 120));
    const avg = window1s.reduce((a, b) => a + b, 0) / window1s.length;
    const worst = Math.max(...window1s);
    const longFrames = window1s.filter(ms => ms > 25).length;
    this.readout.text =
      `fps ${(1000 / avg).toFixed(0)}   frame ${avg.toFixed(1)}ms  worst ${worst.toFixed(0)}ms\n` +
      `long(>25ms) ${longFrames}/${window1s.length}\n` +
      `res ×${this.app.renderer.resolution.toFixed(2)}  ${this.app.screen.width}×${this.app.screen.height}`;

    // last-60-frame sparkline, 16.7ms == green line height
    const g = this.bars;
    g.clear();
    const recent = s.slice(-60);
    recent.forEach((ms, i) => {
      const h = Math.min(20, (ms / 33.3) * 20);
      const color = ms > 25 ? 0xe05548 : ms > 17.5 ? 0xe0b148 : 0x57d654;
      g.rect(i * 3.2, 20 - h, 2.4, h).fill({ color });
    });
    g.moveTo(0, 20 - (16.7 / 33.3) * 20).lineTo(60 * 3.2, 20 - (16.7 / 33.3) * 20).stroke({ width: 1, color: 0xffffff, alpha: 0.25 });
  }

  destroyHud(): void {
    window.removeEventListener('keydown', this.keyHandler);
    this.app.ticker.remove(this.tick);
    this.destroy({ children: true });
  }
}

/**
 * Dynamic resolution: watches real frame times and steps the render
 * resolution down when the GPU can't keep up (and back up when it can).
 * Resolution is the single biggest fill-rate lever on weak hardware, and a
 * lower-res frame every 16ms feels far better than a crisp one every 45ms.
 */
export class AdaptiveResolution {
  private app: Application;
  private readonly min: number;
  private readonly maxFn: () => number;
  private window: number[] = [];
  private cooldown = 0;
  private enabled = true;

  private tick = (t: Ticker): void => {
    if (!this.enabled) return;
    this.window.push(t.elapsedMS);
    this.cooldown -= t.elapsedMS;
    if (this.window.length < 120) return; // judge ~2s at a time
    const sorted = [...this.window].sort((a, b) => a - b);
    const p75 = sorted[Math.floor(sorted.length * 0.75)];
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    this.window = [];
    if (this.cooldown > 0) return;
    const res = this.app.renderer.resolution;
    const max = this.maxFn();
    if (p75 > 20 && res > this.min) {
      this.apply(Math.max(this.min, res - 0.25));
    } else if (p95 < 12 && res < max) {
      this.apply(Math.min(max, res + 0.25));
    } else if (res > max) {
      this.apply(max); // window shrank — the crisp target dropped
    }
  };

  constructor(app: Application, opts?: { min?: number; max?: number; maxFn?: () => number; fixed?: number }) {
    this.app = app;
    this.min = opts?.min ?? 1;
    const fallbackMax = opts?.max ?? Math.min(window.devicePixelRatio || 1, 2);
    this.maxFn = opts?.maxFn ?? (() => fallbackMax);
    if (opts?.fixed !== undefined) {
      // explicit ?res= override wins; no adaptation
      this.enabled = false;
      this.apply(opts.fixed);
      return;
    }
    app.ticker.add(this.tick);
  }

  private apply(res: number): void {
    this.app.renderer.resolution = res;
    this.app.resize();
    this.cooldown = 4000; // let it settle before judging again
  }
}
