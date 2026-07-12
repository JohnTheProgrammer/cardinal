// ─── Interaction-shape conformance (MTG) ─────────────────────────────────────
// TOTALITY + HONESTY over the cube's choice-template registry — instantiates
// the engine's shared suite (conformance/interaction-shapes-suite.js) over the
// MTG coverage-deck harness, same seeds as the pre-split campaign.

import { interactionShapeConformanceSuite } from '@cardinal/engine/conformance/interaction-shapes-suite.js';
import { mtgHarness } from '../conformance.js';
import { mtgDsl } from '../index.js';

interactionShapeConformanceSuite([
    {
        game: 'mtg', dsl: mtgDsl,
        matches: Array.from({ length: 3 }, (_, slice) => ({
            harness: mtgHarness(slice), seed: `mtg-s${slice}-m0`, meta: { mtgDeckIndex: slice },
        })),
    },
]);
