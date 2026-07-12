// ─── Replay gate: determinism at the seat boundary (shared suite body) ───────
// (Deferred-strengthening item 1.) Same initial state + same root actions ⇒
// the same trajectory, byte for byte: play a seeded seat-blind fuzz match,
// record its root-action transcript, rebuild the session from scratch, replay
// the transcript (RunOptions.script), and assert every seat's final redacted
// view is byte-identical. Each workspace instantiates this over ITS harnesses
// (engine: HS+GA; @cardinal/mtg: the cube harness) so the invariant follows a
// game to whichever workspace owns it.

import { runMatch, type GameHarness } from '../simulation/seat-fuzzer.js';

export function replayGateSuite(harnesses: GameHarness[], stepCap = 400): void {
    describe('replay gate — same transcript, byte-identical seat outcome', () => {
        for (const harness of harnesses) {
            it(`${harness.game}: a fuzz match replayed from its transcript reproduces every final view`, () => {
                const seed = `replay-gate-${harness.game}`;
                const live = runMatch(harness, seed, { stepCap, probeAll: false });
                // The gate needs a healthy source run (violations have their own suites).
                expect(live.violations).toEqual([]);
                expect(live.transcript.length).toBeGreaterThan(10);

                const replay = runMatch(harness, seed, {
                    stepCap, probeAll: false, script: live.transcript,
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
}
