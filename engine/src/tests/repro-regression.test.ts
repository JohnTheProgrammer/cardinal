// ─── Repro-regression: every harvested fixture stays dead ────────────────────
// (Deferred-strengthening item 3, the consumer half.) The seat-fuzz suite
// auto-serializes any violating match into src/tests/fixtures/repro/ (see
// repro-harvest.ts). This test replays each checked-in fixture's root-action
// transcript through the seat boundary with EVERY per-step invariant live
// (VISIBILITY, PARITY, JSON, STALL, decision-information) and asserts the run
// is clean — so a bug found while fuzzing or playing, once fixed, can never
// quietly return. Zero manual authoring: commit the auto-written fixture with
// the fix and this suite owns it forever.
//
// An empty fixture directory is the healthy state (all findings fixed and
// their fixtures replaying clean, or no findings yet harvested).

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runMatch } from '../simulation/seat-fuzzer.js';
import { hearthstoneHarness } from '../conformance/games.js';
import { harvestFixture, loadFixtures, replayFixture, type ReproFixture } from '../conformance/repro-harvest.js';

describe('repro-regression — harvested fuzz findings replay clean', () => {
    const fixtures = loadFixtures();

    it(`replays every harvested fixture (${fixtures.length} checked in)`, () => {
        const failures: { file: string; violations: unknown[]; stopReason?: string }[] = [];
        for (const { file, fixture } of fixtures) {
            const replay = replayFixture(fixture);
            if (replay.violations.length > 0 || replay.stopped) {
                failures.push({
                    file,
                    violations: replay.violations,
                    ...(replay.stopReason !== undefined ? { stopReason: replay.stopReason } : {}),
                });
            }
        }
        expect(failures).toEqual([]);
    });

    // FALSIFICATION of the loop itself — without these, an empty directory (or
    // a script mode that silently skipped divergent actions) would make the
    // test above vacuously green forever.

    it('harvest round-trips: a violating result writes a fixture that loads and replays', () => {
        const live = runMatch(hearthstoneHarness(), 'harvest-roundtrip', { stepCap: 60, probeAll: false });
        expect(live.violations).toEqual([]); // healthy source (violations have their own suites)
        // Doctor a violation in so the writer engages (it refuses clean results).
        const doctored = {
            ...live,
            violations: [{ class: 'STALL' as const, game: live.game, seed: live.seed, step: live.steps, detail: 'synthetic (harvest round-trip test)' }],
        };
        const dir = mkdtempSync(join(tmpdir(), 'repro-harvest-'));
        try {
            expect(harvestFixture(live, { dir })).toBeNull(); // clean → no file
            const file = harvestFixture(doctored, { dir });
            expect(file).not.toBeNull();
            const loaded = loadFixtures(dir);
            expect(loaded).toHaveLength(1);
            const replay = replayFixture(loaded[0]!.fixture);
            // The synthetic violation names no real bug, so the transcript replays clean.
            expect(replay.violations).toEqual([]);
            expect(replay.steps).toBe(live.steps);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('a divergent transcript is CAUGHT, not silently skipped', () => {
        const live = runMatch(hearthstoneHarness(), 'harvest-diverge', { stepCap: 40, probeAll: false });
        expect(live.transcript.length).toBeGreaterThan(5);
        // Corrupt one recorded action into something never offered: the replay
        // must record a violation (PARITY), proving a regressed bug whose state
        // diverges from the transcript cannot replay green.
        const corrupt: ReproFixture = {
            game: live.game, seed: live.seed, harness: {},
            run: { stepCap: 41, probeAll: false },
            violations: [],
            transcript: live.transcript.map((t, i) => i !== 3 ? t : {
                seat: t.seat,
                action: { type: 'PLAY_CARD', playerId: t.seat, payload: { cardId: 'no_such_card' } },
            }),
        };
        const replay = replayFixture(corrupt);
        expect(replay.violations.length).toBeGreaterThan(0);
        expect(replay.violations.some(v => v.class === 'PARITY')).toBe(true);
    });
});
