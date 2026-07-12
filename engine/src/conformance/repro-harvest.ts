// ─── Repro-harvest: fuzz findings become permanent regression fixtures ───────
// (Deferred-strengthening item 3.) When a seat-fuzz match records violations,
// `harvestFixture` serializes the complete repro — game, seed, harness meta,
// run options, the violation list, and the POLICY-INDEPENDENT root-action
// transcript — into a JSON fixture. `repro-regression.test.ts` replays every
// checked-in fixture through the seat boundary (RunOptions.script — all the
// per-step invariants still run) and asserts the violation stays dead, so a
// bug found while fuzzing/playing becomes a locked test with zero manual
// authoring: commit the auto-written fixture together with the fix.
//
// The transcript, not the seed, is the repro spine: a seed-only repro decays
// the moment the driver's selection policy changes; replaying the exact
// actions does not.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GameAction } from '../engine/types.js';
import { runMatch, type GameHarness, type MatchResult, type Violation } from '../simulation/seat-fuzzer.js';
import { grandArchiveHarness, hearthstoneHarness } from './games.js';

export interface ReproFixture {
    game: string;
    seed: string;
    /** Everything needed to rebuild the exact session — opaque harness meta a
     *  game's HarnessResolver understands (MTG stores `{ mtgDeckIndex }`, the
     *  coverage-deck window). */
    harness: Record<string, unknown>;
    run: { stepCap: number; probeAll: boolean };
    /** What the original run recorded — context for the human reading the file. */
    violations: Violation[];
    /** The root-action transcript up to (and excluding) the failure. */
    transcript: { seat: string; action: GameAction }[];
}

/** Rebuilds the harness a fixture was recorded against. Each workspace passes
 *  its own resolver to replayFixture — the engine resolves its builtin games
 *  (engineHarnessFor); @cardinal/mtg resolves 'mtg'. */
export type HarnessResolver = (fixture: ReproFixture) => GameHarness;

/** The engine's builtin games. Game workspaces layer theirs on top. */
export const engineHarnessFor: HarnessResolver = (fixture) => {
    switch (fixture.game) {
        case 'hearthstone': return hearthstoneHarness();
        case 'grand-archive': return grandArchiveHarness();
        default: throw new Error(`repro fixture names game '${fixture.game}' — pass the owning workspace's HarnessResolver`);
    }
};

/** Where harvested fixtures live, relative to the jest cwd (`engine/`). */
export const REPRO_FIXTURE_DIR = 'src/tests/fixtures/repro';

/** Serialize a violating match into a fixture file. Returns the path, or null
 *  when the match was clean (nothing to harvest). Deterministic filename
 *  (game + seed) so repeated red runs overwrite instead of littering. */
export function harvestFixture(
    result: MatchResult,
    meta: { dir?: string; harness?: Record<string, unknown> } = {},
): string | null {
    if (result.violations.length === 0) return null;
    const dir = meta.dir ?? REPRO_FIXTURE_DIR;
    const fixture: ReproFixture = {
        game: result.game,
        seed: result.seed,
        harness: meta.harness ?? {},
        run: { stepCap: Math.max(result.steps + 1, 1), probeAll: false },
        violations: result.violations,
        transcript: result.transcript,
    };
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${result.game}-${result.seed}.json`);
    writeFileSync(file, JSON.stringify(fixture, null, 2) + '\n');
    return file;
}

/** Every checked-in fixture (empty when the suite has no open harvests). */
export function loadFixtures(dir: string = REPRO_FIXTURE_DIR): { file: string; fixture: ReproFixture }[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
        .filter(f => f.endsWith('.json'))
        .sort()
        .map(f => ({ file: f, fixture: JSON.parse(readFileSync(join(dir, f), 'utf8')) as ReproFixture }));
}

/** Replay a fixture's transcript through the seat boundary with every per-step
 *  invariant live. A fixed bug replays clean; a regression records violations. */
export function replayFixture(fixture: ReproFixture, resolve: HarnessResolver = engineHarnessFor): MatchResult {
    return runMatch(resolve(fixture), fixture.seed, {
        stepCap: fixture.run.stepCap,
        probeAll: fixture.run.probeAll,
        script: fixture.transcript,
    });
}
