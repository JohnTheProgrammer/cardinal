// ─── MTG repro-regression: every harvested fixture stays dead ────────────────
// @cardinal/mtg twin of the engine's repro-regression suite: replays every
// fixture harvested into mtg/src/tests/fixtures/repro/ with all per-step
// invariants live. The harvest/replay MACHINERY falsification tests live
// engine-side (repro-regression.test.ts there); this suite owns the MTG
// fixtures. An empty directory is the healthy state.

import { loadFixtures, replayFixture } from '@cardinal/engine/conformance/repro-harvest.js';
import { mtgHarnessFor, MTG_REPRO_FIXTURE_DIR } from '../conformance.js';

describe('MTG repro-regression — harvested fuzz findings replay clean', () => {
    const fixtures = loadFixtures(MTG_REPRO_FIXTURE_DIR);

    it(`replays every harvested fixture (${fixtures.length} checked in)`, () => {
        const failures: { file: string; violations: unknown[]; stopReason?: string }[] = [];
        for (const { file, fixture } of fixtures) {
            const replay = replayFixture(fixture, mtgHarnessFor);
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
});
