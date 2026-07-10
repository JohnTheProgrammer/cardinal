// ─── Art resolution: real crops when present, procedural otherwise ──────────
// The HS adapter's ArtLibrary instance. Globs must be literal (Vite), so the
// adapter owns them and the shared runtime does the rest. Public surface is
// unchanged: preloadArt / artSprite / fullCardTexture / hasRealArt / warmTextures.

import type { Container, RenderTexture, Sprite, Texture } from 'pixi.js';
import { ArtLibrary } from '../../runtime/artLibrary';
import type { ArtMotif } from '../../core/art';

const library = new ArtLibrary(
  ArtLibrary.keyed(
    import.meta.glob('@assets/hearthstone/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
  ),
  ArtLibrary.keyed(
    import.meta.glob('@assets/hearthstone/full/*.{png,jpg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
  )
);

export async function preloadArt(): Promise<void> {
  await library.preload();
}

export function warmTextures(renderer: { render: (opts: { container: Container; target: RenderTexture }) => void }): void {
  library.warm(renderer);
}

export function artSprite(key: string, motif: ArtMotif, w: number, h: number): Sprite {
  return library.artSprite(key, motif, w, h);
}

export function hasRealArt(key: string): boolean {
  return library.hasCrop(key);
}

export function fullCardTexture(key: string): Texture | undefined {
  return library.fullCard(key);
}
