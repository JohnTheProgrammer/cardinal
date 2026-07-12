// ─── Interaction-shape conformance (engine builtin games) ────────────────────
// TOTALITY + HONESTY over the HS/GA choice-template registries — the shared
// suite body lives in src/conformance/interaction-shapes-suite.ts and is also
// instantiated by @cardinal/mtg over the cube (mtg/src/tests/). See the suite
// file for the laws.

import { interactionShapeConformanceSuite } from '../conformance/interaction-shapes-suite.js';
import { hearthstoneHarness, grandArchiveHarness } from '../conformance/games.js';
import { hearthstoneDsl } from '../dsls/hearthstone/index.js';
import { grandArchiveDsl } from '../dsls/grand-archive/index.js';

interactionShapeConformanceSuite([
    {
        game: 'hearthstone', dsl: hearthstoneDsl,
        matches: Array.from({ length: 3 }, (_, m) => ({ harness: hearthstoneHarness(), seed: `hs-m${m}` })),
    },
    {
        game: 'grand-archive', dsl: grandArchiveDsl,
        matches: Array.from({ length: 3 }, (_, m) => ({ harness: grandArchiveHarness(), seed: `ga-m${m}` })),
    },
]);
