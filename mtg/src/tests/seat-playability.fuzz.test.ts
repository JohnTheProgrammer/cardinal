// ─── MTG seat-playability fuzz — the Playability Law over the cube ───────────
// @cardinal/mtg twin of the engine's seat-playability suite (see that file's
// header for the invariant classes and the ratchet discipline). Sweeps three
// cube coverage-deck slices per run so repeated campaigns exercise different
// cards; STALL is a hard zero here exactly as engine-side.

import { runCampaign, type CampaignSpec, type Census, type ViolationClass } from '@cardinal/engine/conformance/campaign.js';
import { harvestFixture } from '@cardinal/engine/conformance/repro-harvest.js';
import { mtgHarness, MTG_REPRO_FIXTURE_DIR } from '../conformance.js';
import { mtgDsl } from '../index.js';

/** Declared DECISION-INFORMATION opt-outs (blindIds) — reported, never silent. */
function declaredBlindChoices(): { id: string; reason: string }[] {
    const out: { id: string; reason: string }[] = [];
    for (const def of Object.values((mtgDsl as { cards?: Record<string, any> }).cards ?? {})) {
        const t: unknown = def.types ?? (def.type ? [def.type] : []);
        const isChoice = Array.isArray(t) ? t.includes('choice') : t === 'choice';
        if (isChoice && typeof def.blindIds === 'string' && def.blindIds.length > 0) {
            out.push({ id: def.id, reason: def.blindIds });
        }
    }
    return out;
}

const SPEC: CampaignSpec = {
    stepCap: 500,
    probeAll: false,
    // Same seeds as the pre-split engine campaign (mtg-s{slice}-m0) so the
    // census stays comparable across the workspace move.
    matches: Array.from({ length: 3 }, (_, slice) => ({
        harness: mtgHarness(slice),
        seed: `mtg-s${slice}-m0`,
        meta: { mtgDeckIndex: slice },
    })),
    onMatch: (r, meta) => {
        const file = harvestFixture(r, { dir: MTG_REPRO_FIXTURE_DIR, harness: meta });
        // eslint-disable-next-line no-console
        if (file) console.error(`repro-harvest: violating match serialized → ${file}`);
    },
};

const STALL_BASELINE = 0; // enumeration stalls closed — the seat boundary is stall-free

describe('MTG seat-playability fuzz — the Playability Law at the seat boundary', () => {
    let census: Census;
    beforeAll(() => { census = runCampaign(SPEC); });

    it('never leaks or mis-offers: PARITY/VISIBILITY/JSON/CRASH are zero', () => {
        const hard: ViolationClass[] = ['PARITY', 'VISIBILITY', 'JSON', 'CRASH'];
        for (const cls of hard) {
            const offenders = census.games.flatMap(g => g.violationSamples.filter(v => v.class === cls));
            expect({ cls, count: census.totalViolations[cls], offenders }).toEqual({ cls, count: 0, offenders: [] });
        }
    });

    it('STALL count holds at or below the known baseline (ratchet)', () => {
        expect(census.totalViolations.STALL).toBeLessThanOrEqual(STALL_BASELINE);
    });

    it('the driver actually developed the board and swept the cube', () => {
        const mtg = census.games.find(g => g.game === 'mtg')!;
        expect(mtg.matches).toBe(3);
        expect(mtg.submittedTypes.length).toBeGreaterThan(1);
        expect(mtg.shapes.length).toBeGreaterThan(0);
        expect(mtg.coverage.appeared).toBeGreaterThan(0);
        expect(mtg.coverage.exercised).toBeGreaterThan(0);
    });

    it('reports every declared DECISION-INFORMATION opt-out (blindIds); none exist today', () => {
        const exemptions = declaredBlindChoices();
        if (exemptions.length > 0) {
            // eslint-disable-next-line no-console
            console.warn('DECISION-INFORMATION opt-outs (blindIds):\n'
                + exemptions.map(e => `  · mtg/${e.id} — ${e.reason}`).join('\n'));
        }
        expect(exemptions).toEqual([]);
    });
});
