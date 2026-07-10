// ─── Procedural texture helpers (canvas 2D → Pixi textures) ─────────────────
// No external art assets anywhere in the client: every glow, gradient and
// portrait is generated at runtime and cached.

import { Texture } from 'pixi.js';

const cache = new Map<string, Texture>();

export function cssColor(color: number, alpha = 1): string {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  return `rgba(${r},${g},${b},${alpha})`;
}

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** Soft radial glow disc — the workhorse for glows, auras and light. */
export function glowTexture(color: number, size = 256, hardness = 0.12): Texture {
  const key = `glow:${color}:${size}:${hardness}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.02, size / 2, size / 2, size / 2);
  g.addColorStop(0, cssColor(color, 1));
  g.addColorStop(hardness, cssColor(color, 0.55));
  g.addColorStop(0.55, cssColor(color, 0.16));
  g.addColorStop(1, cssColor(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = Texture.from(c);
  cache.set(key, tex);
  return tex;
}

/** Small bright particle dot. */
export function sparkTexture(color: number, size = 32): Texture {
  const key = `spark:${color}:${size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, cssColor(color, 0.9));
  g.addColorStop(1, cssColor(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = Texture.from(c);
  cache.set(key, tex);
  return tex;
}

/** Vertical linear gradient texture (stretched by sprites). */
export function gradientTexture(
  stops: [number, number, number?][],
  w = 32,
  h = 256,
  horizontal = false
): Texture {
  const key = `grad:${JSON.stringify(stops)}:${w}:${h}:${horizontal}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, ctx] = makeCanvas(w, h);
  const g = horizontal ? ctx.createLinearGradient(0, 0, w, 0) : ctx.createLinearGradient(0, 0, 0, h);
  for (const [offset, color, alpha] of stops) g.addColorStop(offset, cssColor(color, alpha ?? 1));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const tex = Texture.from(c);
  cache.set(key, tex);
  return tex;
}

/** Subtle monochrome noise, tiled over surfaces for texture. */
export function noiseTexture(size = 128, alpha = 0.05): Texture {
  const key = `noise:${size}:${alpha}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(Math.random() * 255);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = Math.floor(alpha * 255 * Math.random());
  }
  ctx.putImageData(img, 0, 0);
  const tex = Texture.from(c);
  cache.set(key, tex);
  return tex;
}

/** Star/burst polygon points (for damage splats), centered on 0,0. */
export function starPoints(spikes: number, outer: number, inner: number, jitter = 0, rand?: () => number): number[] {
  const pts: number[] = [];
  const rnd = rand ?? Math.random;
  for (let i = 0; i < spikes * 2; i++) {
    const r = (i % 2 === 0 ? outer : inner) * (1 + (jitter ? (rnd() - 0.5) * jitter : 0));
    const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return pts;
}
