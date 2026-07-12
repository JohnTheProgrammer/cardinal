// ─── Seat-playability fuzz: the fast baseline / ratchet ──────────────────────
// Engine-side member of the Affordance-Completeness suite (client members in
// client/e2e/; naming vocabulary in client/CLAUDE.md).
//
// Drives a SMALL seeded seat-blind campaign (see src/conformance) through
// LocalMatchSession seat handles ONLY and enforces the Playability Law at the
// SEAT boundary — the surface the browser client actually consumes (redacted
// playerView + JSON-round-tripped availableActions + enumerated choice
// answers). The engine's other suites verify the DISPATCH contract on full
// truth; this one verifies what a seat can see and do.
//
// Invariant classes (each collected as a structured repro, never a throw):
//   STALL       no seat has any offer while the game is live.
//   PARITY      an offered action's dispatch (probe) rejects it.
//   VISIBILITY  an offer/answer names an id unresolvable in the offering seat's
//               own redacted view (empty ids and player/entity/hero/stack/choice
//               pseudo-ids are handled — see idResolvable). Includes the generic
//               DECISION-INFORMATION invariant: any entity id a pending choice DOES
//               name in its PARAMS must RESOLVE in the chooser's own view — the
//               "surveiled card invisible" class. Resolvability, NOT face visibility
//               (a face-down shell that resolves passes). Never fires for a game that
//               names no ids. A template may DECLARE an opt-out (`blindIds` on its
//               def) — those are skipped and REPORTED (see the exemptions test),
//               never silently passed.
//   JSON        seat traffic that isn't JSON-idempotent (wire() should prevent).
//   CRASH       reading the boundary or submitting threw.
//
// RATCHET: PARITY/VISIBILITY/JSON/CRASH are HARD ZEROES — the seat contract must
// be leak-free and every offer must dispatch. STALL is now ALSO a hard zero: the
// enumeration-driven stalls the seat-fuzzer surfaced have been closed by authoring
// `enumerateAnswers` on the choices whose answer shape the generic candidate soup
// can't brew — MTG's `{discard: string[]}` combination family (`cleanup_discard`,
// `faithless_looting_toss`, `frantic_search`) and its `{division: {id:amount}}`
// family (`fury_divide`, `fire_covenant`), plus GA's `prismatic_edge_fire` (re-
// keyed from the unenumerable `targetId` to the house `target`). These were real
// seat-contract gaps the dispatch tests miss because their harness hand-builds the
// answer (src/dsls/mtg/tests/harness.ts). Assertions are `<=` so a further FIX
// keeps the suite green; a NEW stall (higher count) fails — lower the baseline in
// the same commit as any fix. Determinism: the spec derives all seeds, so these
// numbers are reproducible.

import { runCampaign, type CampaignSpec, type Census, type ViolationClass } from '../conformance/campaign.js';
import { harvestFixture } from '../conformance/repro-harvest.js';
import { hearthstoneHarness, grandArchiveHarness } from '../conformance/games.js';
import { hearthstoneDsl } from '../dsls/hearthstone/index.js';
import { grandArchiveDsl } from '../dsls/grand-archive/index.js';

/** The declared DECISION-INFORMATION opt-outs across every game: choice templates
 *  whose def carries a `blindIds` justification (they legitimately pose a decision
 *  over ids the chooser cannot see). The seat-fuzzer SKIPS these in its params-id
 *  VISIBILITY check; this list surfaces them so an exemption is never silent. */
function declaredBlindChoices(): { game: string; id: string; reason: string }[] {
    const out: { game: string; id: string; reason: string }[] = [];
    for (const [game, dsl] of [['hearthstone', hearthstoneDsl], ['grand-archive', grandArchiveDsl]] as const) {
        for (const def of Object.values((dsl as { cards?: Record<string, any> }).cards ?? {})) {
            const t: unknown = def.types ?? (def.type ? [def.type] : []);
            const isChoice = Array.isArray(t) ? t.includes('choice') : t === 'choice';
            if (isChoice && typeof def.blindIds === 'string' && def.blindIds.length > 0) {
                out.push({ game, id: def.id, reason: def.blindIds });
            }
        }
    }
    return out;
}

// Small + capped so the suite stays fast. 3 matches per game. probeAll:false keeps it quick — PARITY is
// still checked on every realized move, and because PARITY is currently zero the
// driver's trajectory (hence STALL/shape/coverage) is identical to probeAll:true
// (mtg-enumeration-soundness.test already probes ALL offers on full truth). The
// long script (scripts/seat-fuzz.mjs) runs probeAll:true over a wide campaign.
const SPEC: CampaignSpec = {
    stepCap: 500,
    probeAll: false,
    // Engine builtin games only — @cardinal/mtg runs its own campaign twin
    // (mtg/src/tests/seat-playability.fuzz.test.ts) over the cube coverage
    // decks, with its own STALL baseline and card-coverage assertions.
    matches: [
        ...Array.from({ length: 3 }, (_, m) => ({ harness: hearthstoneHarness(), seed: `hs-m${m}` })),
        ...Array.from({ length: 3 }, (_, m) => ({ harness: grandArchiveHarness(), seed: `ga-m${m}` })),
    ],
    // REPRO-HARVEST (deferred-strengthening item 3): a violating match is
    // auto-serialized — transcript + violations + harness meta — into
    // src/tests/fixtures/repro/, where repro-regression.test.ts replays it
    // forever. Commit the fixture together with the fix; the harvest path is
    // printed with the red run.
    onMatch: (r, meta) => {
        const file = harvestFixture(r, meta);
        // eslint-disable-next-line no-console
        if (file) console.error(`repro-harvest: violating match serialized → ${file}`);
    },
};

// KNOWN-violation baseline for SPEC (ratchet — see header). Regenerate via
// `npx tsx scripts/seat-fuzz.mjs --step-cap 500 --fast --mtg-slices 3
//  --mtg-matches 1 --hs-matches 3 --ga-matches 3` and read totalViolations.STALL.
const STALL_BASELINE = 0; // enumeration stalls closed — the seat boundary is stall-free

describe('seat-playability fuzz — the Playability Law at the seat boundary', () => {
    let census: Census;
    beforeAll(() => { census = runCampaign(SPEC); });

    it('never leaks or mis-offers: PARITY/VISIBILITY/JSON/CRASH are zero', () => {
        const hard: ViolationClass[] = ['PARITY', 'VISIBILITY', 'JSON', 'CRASH'];
        for (const cls of hard) {
            // Full repro pointers on failure — {game,seed,step,offer,detail}.
            const offenders = census.games.flatMap(g => g.violationSamples.filter(v => v.class === cls));
            expect({ cls, count: census.totalViolations[cls], offenders }).toEqual({ cls, count: 0, offenders: [] });
        }
    });

    it('STALL count holds at or below the known baseline (ratchet)', () => {
        expect(census.totalViolations.STALL).toBeLessThanOrEqual(STALL_BASELINE);
    });

    it('the driver actually developed the board (real games, not instant losses)', () => {
        // Each game submitted more than just passes — coverage/shape data is real.
        for (const g of census.games) {
            expect(g.matches).toBeGreaterThan(0);
            expect(g.submittedTypes.length).toBeGreaterThan(1);
        }
        // HS reaches terminal cleanly (no priority-pass loops); it is the leak-free
        // reference path.
        const hs = census.games.find(g => g.game === 'hearthstone')!;
        expect(hs.terminal).toBeGreaterThan(0);
    });

    it('produced a shape census for every game', () => {
        for (const g of census.games) expect(g.shapes.length).toBeGreaterThan(0);
    });

    // DECISION-INFORMATION opt-outs are DECLARED (a `blindIds` justification on the
    // choice def), never silent: the params-id VISIBILITY check skips them, and this
    // test REPORTS them (count + game/id/reason) so review can grep + audit. No
    // template needs the hatch today; a non-empty list here is a finding to justify,
    // not a pass. (Bound generously so a future justified exception doesn't wall the
    // suite — lower it if the count is meant to stay zero.)
    it('reports every declared DECISION-INFORMATION opt-out (blindIds); none exist today', () => {
        const exemptions = declaredBlindChoices();
        if (exemptions.length > 0) {
            // eslint-disable-next-line no-console
            console.warn('DECISION-INFORMATION opt-outs (blindIds):\n'
                + exemptions.map(e => `  · ${e.game}/${e.id} — ${e.reason}`).join('\n'));
        }
        expect(exemptions).toEqual([]);
    });
});
