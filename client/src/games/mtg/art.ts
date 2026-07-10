// ─── MTG art: the adapter's ArtLibrary instance ──────────────────────────────
// Globs must be literal for Vite; everything else is the shared runtime.

import { ArtLibrary } from '../../runtime/artLibrary';

export const mtgArt = new ArtLibrary(
  ArtLibrary.keyed(
    import.meta.glob('@assets/mtg/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
  ),
  ArtLibrary.keyed(
    import.meta.glob('@assets/mtg/full/*.{png,jpg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
  )
);
