// ─── Procedural card art ─────────────────────────────────────────────────────
// Every card gets a unique, deterministic painterly portrait derived from its
// template id — dark fantasy abstract art: layered hue fields, shards, swirls
// and light motes. Cached per (id, w, h).

import { Texture } from 'pixi.js';
import { rngFor } from './prng';
import { makeCanvas } from './draw';

const cache = new Map<string, Texture>();

function hsl(h: number, s: number, l: number, a = 1): string {
  return `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`;
}

export type ArtMotif = 'minion' | 'spell' | 'weapon' | 'hero' | 'power';

export function artTexture(id: string, motif: ArtMotif, w = 256, h = 256): Texture {
  const key = `${id}:${motif}:${w}:${h}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const rnd = rngFor(`art:${id}`);
  const [c, ctx] = makeCanvas(w, h);

  const baseHue = rnd() * 360;
  const accentHue = baseHue + 120 + rnd() * 120;

  // ── deep background field
  const bg = ctx.createLinearGradient(0, 0, w * (0.3 + rnd() * 0.7), h);
  bg.addColorStop(0, hsl(baseHue, 45, 16));
  bg.addColorStop(1, hsl(baseHue + 40, 55, 7));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // atmospheric glow pocket
  const gx = w * (0.25 + rnd() * 0.5);
  const gy = h * (0.2 + rnd() * 0.45);
  const glow = ctx.createRadialGradient(gx, gy, 4, gx, gy, w * (0.45 + rnd() * 0.3));
  glow.addColorStop(0, hsl(accentHue, 85, 62, 0.85));
  glow.addColorStop(0.4, hsl(accentHue, 75, 40, 0.35));
  glow.addColorStop(1, hsl(accentHue, 75, 30, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // ── motif layers
  ctx.globalCompositeOperation = 'lighter';
  if (motif === 'spell' || motif === 'power') {
    // arcane swirls
    for (let i = 0; i < 5; i++) {
      const cx = w * (0.2 + rnd() * 0.6);
      const cy = h * (0.2 + rnd() * 0.6);
      const r0 = 10 + rnd() * 30;
      ctx.strokeStyle = hsl(accentHue + rnd() * 40, 90, 60 + rnd() * 25, 0.10 + rnd() * 0.22);
      ctx.lineWidth = 2 + rnd() * 7;
      ctx.beginPath();
      const turns = 2 + rnd() * 3;
      for (let a = 0; a < Math.PI * 2 * turns; a += 0.12) {
        const r = r0 + a * (3 + rnd() * 3);
        const x = cx + Math.cos(a + rnd() * 0.08) * r;
        const y = cy + Math.sin(a) * r * (0.6 + rnd() * 0.5);
        if (a === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (motif === 'weapon') {
    // crossed blade streaks
    for (let i = 0; i < 4; i++) {
      const x0 = rnd() * w;
      const y0 = rnd() * h * 0.4;
      const x1 = rnd() * w;
      const y1 = h * (0.6 + rnd() * 0.4);
      const grad = ctx.createLinearGradient(x0, y0, x1, y1);
      grad.addColorStop(0, hsl(40 + rnd() * 20, 30, 85, 0));
      grad.addColorStop(0.5, hsl(45, 45, 80, 0.5));
      grad.addColorStop(1, hsl(30, 40, 60, 0));
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3 + rnd() * 6;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
  } else {
    // creature/hero: hulking silhouette of overlapping blobs
    ctx.globalCompositeOperation = 'source-over';
    const cx = w / 2 + (rnd() - 0.5) * w * 0.2;
    const cy = h * 0.62;
    ctx.fillStyle = hsl(baseHue + 180, 25, 6, 0.85);
    for (let i = 0; i < 7; i++) {
      const bx = cx + (rnd() - 0.5) * w * 0.5;
      const by = cy - rnd() * h * 0.42;
      const br = w * (0.08 + rnd() * 0.16);
      ctx.beginPath();
      ctx.ellipse(bx, by, br, br * (0.7 + rnd() * 0.6), rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    // glowing eyes
    ctx.globalCompositeOperation = 'lighter';
    const ey = cy - h * (0.25 + rnd() * 0.15);
    const ex = cx - w * 0.06 - rnd() * w * 0.04;
    const eyeR = 2.5 + rnd() * 3;
    for (const x of [ex, cx + (cx - ex)]) {
      const eg = ctx.createRadialGradient(x, ey, 0, x, ey, eyeR * 5);
      eg.addColorStop(0, hsl(accentHue, 100, 75, 0.95));
      eg.addColorStop(0.3, hsl(accentHue, 100, 60, 0.5));
      eg.addColorStop(1, hsl(accentHue, 100, 50, 0));
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.arc(x, ey, eyeR * 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ── shards of light
  for (let i = 0; i < 9; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    ctx.fillStyle = hsl(accentHue + rnd() * 60 - 30, 90, 70, 0.05 + rnd() * 0.12);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 70, y + (rnd() - 0.5) * 70);
    ctx.lineTo(x + (rnd() - 0.5) * 70, y + (rnd() - 0.5) * 70);
    ctx.closePath();
    ctx.fill();
  }

  // light motes
  for (let i = 0; i < 24; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = 0.5 + rnd() * 2.2;
    ctx.fillStyle = hsl(accentHue, 95, 75 + rnd() * 20, 0.15 + rnd() * 0.5);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // ── vignette
  ctx.globalCompositeOperation = 'source-over';
  const vg = ctx.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, h * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  const tex = Texture.from(c);
  cache.set(key, tex);
  return tex;
}
