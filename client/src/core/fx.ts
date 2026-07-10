// ─── FX layer: transient juice (splats, bursts, shakes, banners) ─────────────
// Everything here is fire-and-forget: spawn, self-animate, self-remove.

import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import { glowTexture, sparkTexture, starPoints } from './draw';
import { animate, animateProps, easings, wait } from './tween';
import { COLORS, FONT_NUMBER, FONT_DISPLAY, STAGE_W, STAGE_H } from '../theme';
import { rngFor } from './prng';

export class FxLayer extends Container {
  private shakeTarget: Container;

  constructor(shakeTarget: Container) {
    super();
    this.shakeTarget = shakeTarget;
    this.eventMode = 'none';
  }

  /** Red (or green/gray) burst star with a big number. */
  splat(x: number, y: number, amount: number, kind: 'damage' | 'heal' | 'armor' = 'damage'): void {
    const color = kind === 'damage' ? COLORS.damage : kind === 'heal' ? COLORS.heal : COLORS.armorGray;
    const c = new Container();
    c.position.set(x, y);
    const rnd = rngFor(`splat${x},${y},${amount}`);

    const burst = new Graphics();
    burst.poly(starPoints(9, 52, 30, 0.35, rnd)).fill({ color });
    burst.poly(starPoints(9, 44, 24, 0.3, rnd)).fill({ color: 0xffffff, alpha: 0.12 });
    burst.rotation = rnd() * Math.PI;
    c.addChild(burst);

    const label = new Text({
      text: kind === 'heal' ? `+${amount}` : `${amount}`,
      style: new TextStyle({
        fontFamily: FONT_NUMBER,
        fontSize: 46,
        fontWeight: '900',
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 7, join: 'round' },
      }),
    });
    label.anchor.set(0.5);
    c.addChild(label);

    this.addChild(c);
    c.scale.set(0.2);
    animate({ duration: 240, ease: easings.backOut }, t => c.scale.set(0.2 + t * 0.85));
    animate({ duration: 900, ease: easings.quadIn, delay: 420 }, t => {
      c.alpha = 1 - t;
      c.y = y - t * 26;
    }).then(() => c.destroy());
  }

  /** Radial particle burst. */
  burst(x: number, y: number, color: number, opts?: { count?: number; speed?: number; size?: number; gravity?: number }): void {
    const { count = 18, speed = 240, size = 20, gravity = 240 } = opts ?? {};
    const tex = sparkTexture(color);
    for (let i = 0; i < count; i++) {
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.85);
      const vx = Math.cos(a) * v;
      const vy = Math.sin(a) * v;
      const sc = (size / 32) * (0.5 + Math.random());
      s.position.set(x, y);
      s.scale.set(sc);
      this.addChild(s);
      const life = 450 + Math.random() * 450;
      animate({ duration: life, ease: easings.linear }, t => {
        const tt = (t * life) / 1000;
        s.x = x + vx * tt;
        s.y = y + vy * tt + 0.5 * gravity * tt * tt;
        s.alpha = 1 - t;
        s.scale.set(sc * (1 - t * 0.6));
      }).then(() => s.destroy());
    }
  }

  /** Soft expanding glow ring (heals, buffs, summons). */
  ring(x: number, y: number, color: number, radius = 90): void {
    const g = new Sprite(glowTexture(color));
    g.anchor.set(0.5);
    g.blendMode = 'add';
    g.position.set(x, y);
    this.addChild(g);
    animate({ duration: 520, ease: easings.quadOut }, t => {
      g.scale.set((radius / 128) * (0.3 + t));
      g.alpha = 0.9 * (1 - t);
    }).then(() => g.destroy());
  }

  /** Golden shield-shatter (Divine Shield pop). */
  shieldPop(x: number, y: number): void {
    this.ring(x, y, COLORS.shieldGold, 130);
    this.burst(x, y, COLORS.shieldGold, { count: 26, speed: 320, size: 16, gravity: 420 });
  }

  /** Frost flash + lingering crystals. */
  frost(x: number, y: number): void {
    this.ring(x, y, COLORS.frost, 110);
    this.burst(x, y, COLORS.frost, { count: 14, speed: 130, size: 14, gravity: 40 });
  }

  /** Dust when something lands on the board. */
  impactDust(x: number, y: number): void {
    const tex = sparkTexture(0x9a8f78);
    for (let i = 0; i < 10; i++) {
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      const a = Math.PI + Math.random() * Math.PI; // sideways/up
      const v = 90 + Math.random() * 130;
      s.position.set(x + (Math.random() - 0.5) * 40, y + 30);
      s.alpha = 0.55;
      const sc = 0.5 + Math.random() * 0.9;
      s.scale.set(sc);
      this.addChild(s);
      const vx = Math.cos(a) * v * (Math.random() < 0.5 ? 1 : -1);
      animate({ duration: 500 + Math.random() * 250, ease: easings.quadOut }, t => {
        s.x += (vx / 400) * 6;
        s.y -= (60 * (1 - t)) / 30;
        s.alpha = 0.55 * (1 - t);
        s.scale.set(sc * (1 + t * 0.8));
      }).then(() => s.destroy());
    }
  }

  /** Camera shake, scaled by severity. */
  shake(strength = 8, duration = 320): void {
    const target = this.shakeTarget;
    const ox = target.x;
    const oy = target.y;
    animate({ duration, ease: easings.linear }, t => {
      const damp = (1 - t) * strength;
      target.x = ox + (Math.random() - 0.5) * 2 * damp;
      target.y = oy + (Math.random() - 0.5) * 2 * damp;
    }).then(() => {
      target.x = ox;
      target.y = oy;
    });
  }

  /** Full-width turn banner. */
  async banner(text: string, color: number = COLORS.gold): Promise<void> {
    const c = new Container();
    c.position.set(STAGE_W / 2, STAGE_H / 2 - 40);

    const beam = new Sprite(glowTexture(color));
    beam.anchor.set(0.5);
    beam.scale.set(6, 1.1);
    beam.alpha = 0.5;
    beam.blendMode = 'add';
    c.addChild(beam);

    const bar = new Graphics();
    bar.rect(-STAGE_W / 2, -46, STAGE_W, 92).fill({ color: 0x000000, alpha: 0.55 });
    bar.rect(-STAGE_W / 2, -48, STAGE_W, 2).fill({ color, alpha: 0.8 });
    bar.rect(-STAGE_W / 2, 46, STAGE_W, 2).fill({ color, alpha: 0.8 });
    c.addChildAt(bar, 0);

    const label = new Text({
      text,
      style: new TextStyle({
        fontFamily: FONT_DISPLAY,
        fontSize: 54,
        fontWeight: 'bold',
        fill: color,
        letterSpacing: 14,
        stroke: { color: 0x140e02, width: 4 },
        dropShadow: { color: 0x000000, blur: 8, distance: 0, alpha: 0.8 },
      }),
    });
    label.anchor.set(0.5);
    c.addChild(label);

    this.addChild(c);
    c.alpha = 0;
    label.scale.set(1.6);
    await Promise.all([
      animateProps(c, { alpha: 1 }, { duration: 200 }),
      animate({ duration: 340, ease: easings.cubicOut }, t => label.scale.set(1.6 - 0.6 * t)),
    ]);
    await wait(650);
    await animateProps(c, { alpha: 0 }, { duration: 260 });
    c.destroy();
  }
}
