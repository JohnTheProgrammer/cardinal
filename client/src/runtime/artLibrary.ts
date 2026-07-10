// ─── Art library (game-agnostic) ─────────────────────────────────────────────
// Each game adapter owns its Vite globs (glob patterns must be literals) and
// hands the resulting url maps here. The library preloads, GPU-warms, and
// resolves two asset tiers per key with a procedural fallback:
//   crops  — art for LIVE entities the client re-renders stats around
//   fulls  — finished card renders used as-is for static presentations
//
// Preload is SCOPED (dogfood: load-time): a cube can ship 600+ cards / 100 MB
// of art, but a match only ever shows the ~2 decks in play. `preload({ keys })`
// decodes + GPU-warms only those keys; everything else (tokens, cards outside
// the deck scope, or a whole cube in the deck builder) is fetched LAZILY on
// first use via `ensure()`, which re-renders through `onLazyLoaded` once the
// texture arrives. Passing no keys keeps the old "load everything" behaviour.

import { Assets, Container, RenderTexture, Sprite, Texture } from 'pixi.js';
import { artTexture, type ArtMotif } from '../core/art';

export class ArtLibrary {
  private cropUrls: Record<string, string>;
  private fullUrls: Record<string, string>;
  private crops = new Map<string, Texture>();
  private fulls = new Map<string, Texture>();
  // Dedup for lazy loads: a key is in-flight (don't re-fetch) or has failed
  // (procedural forever — don't retry every render). Tier-qualified because a
  // key can have a crop but no full, or vice-versa.
  private inFlight = new Set<string>();
  private failed = new Set<string>();
  private renderer?: { render: (opts: { container: Container; target: RenderTexture }) => void };

  /** Called after a lazily-fetched texture lands so the client can re-render
   *  the (now upgradable) card. Set by the match controller. */
  onLazyLoaded?: () => void;

  /** Strip glob paths down to `<basename-without-extension>` keys. */
  static keyed(globbed: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [path, url] of Object.entries(globbed)) {
      out[path.split('/').pop()!.replace(/\.(jpg|png|webp)$/, '')] = url;
    }
    return out;
  }

  constructor(cropUrlsByKey: Record<string, string>, fullUrlsByKey: Record<string, string>) {
    this.cropUrls = cropUrlsByKey;
    this.fullUrls = fullUrlsByKey;
  }

  /** Load assets up front. With `opts.keys`, only those keys' crops + fulls are
   *  decoded (the rest lazy-load on demand); without it, EVERYTHING loads —
   *  keep that path for the deck builder / pool preview where any card shows. */
  async preload(opts?: { keys?: Iterable<string> }): Promise<void> {
    const want = opts?.keys ? new Set(opts.keys) : null;
    const pick = (urls: Record<string, string>): [string, string][] =>
      Object.entries(urls).filter(([key]) => !want || want.has(key));
    await Promise.all([
      ...pick(this.cropUrls).map(([key, url]) => this.load(url, this.crops, key)),
      ...pick(this.fullUrls).map(([key, url]) => this.load(url, this.fulls, key)),
    ]);
  }

  private async load(url: string, into: Map<string, Texture>, key: string): Promise<boolean> {
    try {
      into.set(key, await Assets.load<Texture>(url));
      return true;
    } catch {
      return false; // procedural fallback covers it
    }
  }

  /** Push every loaded texture onto the GPU now (first-draw hitches are real).
   *  Retains the renderer so lazily-loaded textures can be warmed too. */
  warm(renderer: { render: (opts: { container: Container; target: RenderTexture }) => void }): void {
    this.renderer = renderer;
    this.warmTextures(renderer, [...this.crops.values(), ...this.fulls.values()]);
  }

  private warmTextures(
    renderer: { render: (opts: { container: Container; target: RenderTexture }) => void },
    textures: Texture[],
  ): void {
    if (textures.length === 0) return;
    const grid = new Container();
    textures.forEach((tex, i) => {
      const s = new Sprite(tex);
      s.scale.set(0.01);
      s.position.set((i % 8) * 4, Math.floor(i / 8) * 4);
      grid.addChild(s);
    });
    const target = RenderTexture.create({ width: 64, height: 64 });
    renderer.render({ container: grid, target });
    grid.destroy({ children: true });
    target.destroy(true);
  }

  /** Fetch a key's crop + full on demand (if an asset exists and isn't already
   *  loaded/loading/failed), warm them, and signal a re-render. Fire-and-forget:
   *  callers get procedural/undefined now and the real art on the next render. */
  private ensure(key: string): void {
    const tiers: [string, Record<string, string>, Map<string, Texture>][] = [
      [`crop:${key}`, this.cropUrls, this.crops],
      [`full:${key}`, this.fullUrls, this.fulls],
    ];
    for (const [tag, urls, into] of tiers) {
      const url = urls[key];
      if (!url || into.has(key) || this.inFlight.has(tag) || this.failed.has(tag)) continue;
      this.inFlight.add(tag);
      void this.load(url, into, key).then(ok => {
        this.inFlight.delete(tag);
        if (!ok) { this.failed.add(tag); return; }
        if (this.renderer) this.warmTextures(this.renderer, [into.get(key)!]);
        this.onLazyLoaded?.();
      });
    }
  }

  /** Center-anchored crop sprite cover-fitted to w×h (procedural if missing). */
  artSprite(key: string, motif: ArtMotif, w: number, h: number): Sprite {
    const loaded = this.crops.get(key);
    if (!loaded) this.ensure(key); // fetch the real crop for next render
    const tex = loaded ?? artTexture(key, motif);
    const sprite = new Sprite(tex);
    sprite.anchor.set(0.5);
    sprite.scale.set(Math.max(w / tex.width, h / tex.height));
    return sprite;
  }

  hasCrop(key: string): boolean {
    return this.crops.has(key);
  }

  /** The finished full-card render, if the assets ship one (lazy-fetched if it
   *  wasn't in the preload scope — undefined now, real texture next render). */
  fullCard(key: string): Texture | undefined {
    const loaded = this.fulls.get(key);
    if (!loaded) this.ensure(key);
    return loaded;
  }
}
