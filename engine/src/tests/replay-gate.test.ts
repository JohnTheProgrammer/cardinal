// ─── Replay gate: determinism at the seat boundary ───────────────────────────
// (Deferred-strengthening item 1.) The whole engine rests on replayability:
// same initial state + same root actions ⇒ the same trajectory, byte for byte.
// The golden canaries lock three SPECIFIC trajectories; this gate generalizes
// the invariant to ARBITRARY sessions: play a seeded seat-blind fuzz match per
// game, record its root-action transcript, rebuild the session from scratch,
// replay the transcript (RunOptions.script), and assert every seat's final
// redacted view — the complete client-visible outcome — is byte-identical.
//
// Any nondeterminism regression (ambient randomness, iteration-order leaks,
// hidden Date/Math.random, non-idempotent settle) breaks this immediately.
// The same script mechanism powers takeback rewinds and the repro-harvest
// fixtures, so this gate also proves THAT spine stays sound.

import { runMatch } from '../simulation/seat-fuzzer.js';
import { allHarnesses } from '../conformance/games.js';

const STEP_CAP = 400;

describe('replay gate — same transcript, byte-identical seat outcome', () => {
    for (const harness of allHarnesses()) {
        it(`${harness.game}: a fuzz match replayed from its transcript reproduces every final view`, () => {
            const seed = `replay-gate-${harness.game}`;
            const live = runMatch(harness, seed, { stepCap: STEP_CAP, probeAll: false });
            // The gate needs a healthy source run (violations have their own suites).
            expect(live.violations).toEqual([]);
            expect(live.transcript.length).toBeGreaterThan(10);

            const replay = runMatch(harness, seed, {
                stepCap: STEP_CAP, probeAll: false, script: live.transcript,
            });
            expect(replay.violations).toEqual([]);
            expect(replay.steps).toBe(live.steps);
            expect(replay.terminal).toBe(live.terminal);
            expect(Object.keys(replay.finalViews).sort()).toEqual(Object.keys(live.finalViews).sort());
            for (const [seat, view] of Object.entries(live.finalViews)) {
                expect(replay.finalViews[seat]).toBe(view); // byte-identical JSON
            }
        });
    }
});
