// ─── Targeting arrow (game-agnostic) ─────────────────────────────────────────
// Curved bezier with animated chevrons and an arrowhead, drawn each frame
// between a source anchor and the pointer.

import { Container, Graphics, Ticker } from 'pixi.js';
import { COLORS } from '../theme';

export class TargetingArrow extends Container {
  private g: Graphics;
  private from = { x: 0, y: 0 };
  private to = { x: 0, y: 0 };
  private phase = 0;
  private ticker: Ticker;
  private tick = (t: Ticker) => {
    this.phase = (this.phase + t.deltaMS / 900) % 1;
    if (this.visible) this.redraw();
  };

  constructor(ticker: Ticker) {
    super();
    this.ticker = ticker;
    this.g = new Graphics();
    this.addChild(this.g);
    this.visible = false;
    this.eventMode = 'none';
    ticker.add(this.tick);
  }

  /** Ticker listeners outlive destroyed display objects unless removed —
   *  a restarted match must not leave the old arrow animating a corpse. */
  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    this.ticker.remove(this.tick);
    super.destroy(options);
  }

  show(fromX: number, fromY: number): void {
    this.from = { x: fromX, y: fromY };
    this.to = { x: fromX, y: fromY };
    this.visible = true;
  }

  aim(x: number, y: number): void {
    this.to = { x, y };
  }

  hide(): void {
    this.visible = false;
    this.g.clear();
  }

  private redraw(): void {
    const g = this.g;
    g.clear();
    const { from, to } = this;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 12) return;

    // control point bows the curve upward (toward -y), scaled by distance
    const mx = from.x + dx * 0.5;
    const my = from.y + dy * 0.5 - Math.min(150, dist * 0.35);

    const q = (t: number) => ({
      x: (1 - t) * (1 - t) * from.x + 2 * (1 - t) * t * mx + t * t * to.x,
      y: (1 - t) * (1 - t) * from.y + 2 * (1 - t) * t * my + t * t * to.y,
    });

    // base curve: layered strokes for a soft-edged beam
    const steps = 24;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= steps; i++) pts.push(q(i / steps));
    for (const [width, alpha] of [
      [14, 0.15],
      [8, 0.3],
      [3.5, 0.85],
    ] as const) {
      g.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) g.lineTo(p.x, p.y);
      g.stroke({ width, color: COLORS.targetGlow, alpha, cap: 'round', join: 'round' });
    }

    // marching chevrons
    const chevrons = Math.max(2, Math.floor(dist / 70));
    for (let i = 0; i < chevrons; i++) {
      const t = ((i + this.phase) / chevrons) * 0.92;
      if (t < 0.06) continue;
      const p = q(t);
      const p2 = q(Math.min(1, t + 0.02));
      const a = Math.atan2(p2.y - p.y, p2.x - p.x);
      const s = 9;
      g.moveTo(p.x - Math.cos(a - 0.5) * s, p.y - Math.sin(a - 0.5) * s);
      g.lineTo(p.x, p.y);
      g.lineTo(p.x - Math.cos(a + 0.5) * s, p.y - Math.sin(a + 0.5) * s);
      g.stroke({ width: 3.5, color: 0xffd0c0, alpha: 0.9, cap: 'round', join: 'round' });
    }

    // arrowhead
    const tip = q(1);
    const before = q(0.94);
    const a = Math.atan2(tip.y - before.y, tip.x - before.x);
    const s = 20;
    g.poly([
      tip.x + Math.cos(a) * 8, tip.y + Math.sin(a) * 8,
      tip.x - Math.cos(a - 0.55) * s, tip.y - Math.sin(a - 0.55) * s,
      tip.x - Math.cos(a) * s * 0.45, tip.y - Math.sin(a) * s * 0.45,
      tip.x - Math.cos(a + 0.55) * s, tip.y - Math.sin(a + 0.55) * s,
    ]).fill({ color: COLORS.targetGlow });
    g.circle(from.x, from.y, 7).fill({ color: COLORS.targetGlow, alpha: 0.9 });
  }
}
