// ─── GA art: the adapter's ArtLibrary instance ────────────────────────────────
// GA assets are FULL card renders (assets/<id>.jpg — see the engine's
// fetch-ga-art.mjs); we register them as the full tier and leave the crop
// tier empty, so gaFace uses the render whole with a procedural fallback.

import { ArtLibrary } from '../../runtime/artLibrary';

export const gaArt = new ArtLibrary(
  {},
  ArtLibrary.keyed(
    import.meta.glob('@assets/grand-archive/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
  )
);
