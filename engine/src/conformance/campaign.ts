// ─── Seat-fuzz campaign: run many matches, aggregate the census ──────────────
// Drives N seeded matches per game through the seat-blind fuzzer and folds the
// per-match results into one census: violations by class (each with a complete
// {game,seed,step,offer} repro pointer), the shape census (distinct offer
// fingerprints with counts + examples), and MTG cube card-coverage. The same
// aggregate powers both the fast jest baseline and the long standalone script.

import { runMatch, type MatchResult, type Violation, type ShapeEntry, type ViolationClass, type RunOptions } from '../simulation/seat-fuzzer.js';
import { mtgHarness, hearthstoneHarness, grandArchiveHarness } from './games.js';

export type { ViolationClass, Violation, ShapeEntry } from '../simulation/seat-fuzzer.js';

const VIOLATION_CLASSES: ViolationClass[] = ['STALL', 'PARITY', 'VISIBILITY', 'JSON', 'CRASH'];
/** How many full-repro violation examples to retain per class per game. */
const SAMPLE_CAP = 25;

export interface CampaignSpec {
    stepCap: number;
    probeAll?: boolean;
    mtg: { deckSlices: number; matchesPerSlice: number };
    hearthstone: { matches: number };
    grandArchive: { matches: number };
    /** Per-match tap, called with each finished MatchResult + the harness meta
     *  needed to rebuild its session (the repro-harvest writer plugs in here). */
    onMatch?: (result: MatchResult, meta: { mtgDeckIndex?: number }) => void;
}

export interface CoverageStats {
    appeared: number;
    exercised: number;
    pct: number;
    exercisedSample: string[];
    unexercisedSample: string[];
}

export interface GameCensus {
    game: string;
    matches: number;
    terminal: number;
    hitStepCap: number;
    stopped: number;
    stepStats: { min: number; max: number; mean: number };
    winners: Record<string, number>;
    violationCounts: Record<ViolationClass, number>;
    violationSamples: Violation[];
    shapes: ShapeEntry[];
    coverage: CoverageStats;
    submittedTypes: string[];
}

export interface Census {
    generatedAt: string;
    spec: CampaignSpec;
    totalViolations: Record<ViolationClass, number>;
    games: GameCensus[];
}

const zeroCounts = (): Record<ViolationClass, number> =>
    Object.fromEntries(VIOLATION_CLASSES.map(c => [c, 0])) as Record<ViolationClass, number>;

function aggregate(game: string, results: MatchResult[]): GameCensus {
    const violationCounts = zeroCounts();
    const violationSamples: Violation[] = [];
    const sampleByClass = zeroCounts();
    const shapes = new Map<string, ShapeEntry>();
    const winners: Record<string, number> = {};
    const appeared = new Set<string>();
    const exercised = new Set<string>();
    const submittedTypes = new Set<string>();
    let terminal = 0, hitStepCap = 0, stopped = 0;
    const stepCounts: number[] = [];

    for (const r of results) {
        for (const v of r.violations) {
            violationCounts[v.class]++;
            if (sampleByClass[v.class] < SAMPLE_CAP) { violationSamples.push(v); sampleByClass[v.class]++; }
        }
        for (const [fp, entry] of r.shapes) {
            const cur = shapes.get(fp);
            if (cur) cur.count += entry.count;
            else shapes.set(fp, { ...entry });
        }
        if (r.terminal) terminal++;
        if (r.hitStepCap) hitStepCap++;
        if (r.stopped) stopped++;
        if (r.winner) winners[r.winner] = (winners[r.winner] ?? 0) + 1;
        stepCounts.push(r.steps);
        for (const t of r.appeared) appeared.add(t);
        for (const t of r.exercised.keys()) exercised.add(t);
        for (const t of r.submittedTypes) submittedTypes.add(t);
    }

    // Coverage: exercised ∩ appeared (only count cards that were in a deck).
    const exercisedInDecks = [...exercised].filter(t => appeared.has(t)).sort();
    const unexercised = [...appeared].filter(t => !exercised.has(t)).sort();
    const coverage: CoverageStats = {
        appeared: appeared.size,
        exercised: exercisedInDecks.length,
        pct: appeared.size ? Math.round((exercisedInDecks.length / appeared.size) * 1000) / 10 : 0,
        exercisedSample: exercisedInDecks.slice(0, 40),
        unexercisedSample: unexercised.slice(0, 40),
    };

    const min = stepCounts.length ? Math.min(...stepCounts) : 0;
    const max = stepCounts.length ? Math.max(...stepCounts) : 0;
    const mean = stepCounts.length ? Math.round(stepCounts.reduce((a, b) => a + b, 0) / stepCounts.length) : 0;

    return {
        game, matches: results.length, terminal, hitStepCap, stopped,
        stepStats: { min, max, mean }, winners,
        violationCounts, violationSamples,
        shapes: [...shapes.values()].sort((a, b) => b.count - a.count),
        coverage, submittedTypes: [...submittedTypes].sort(),
    };
}

/** Run a whole campaign and return the folded census. Deterministic in the
 *  spec: seeds are derived, not random. */
export function runCampaign(spec: CampaignSpec): Census {
    const opts: RunOptions = { stepCap: spec.stepCap, ...(spec.probeAll !== undefined ? { probeAll: spec.probeAll } : {}) };
    const games: GameCensus[] = [];

    // MTG — sweep the cube across `deckSlices` different coverage decks.
    const mtgResults: MatchResult[] = [];
    for (let slice = 0; slice < spec.mtg.deckSlices; slice++) {
        const h = mtgHarness(slice);
        for (let m = 0; m < spec.mtg.matchesPerSlice; m++) {
            const r = runMatch(h, `mtg-s${slice}-m${m}`, opts);
            spec.onMatch?.(r, { mtgDeckIndex: slice });
            mtgResults.push(r);
        }
    }
    games.push(aggregate('mtg', mtgResults));

    // Hearthstone
    const hsH = hearthstoneHarness();
    const hsResults: MatchResult[] = [];
    for (let m = 0; m < spec.hearthstone.matches; m++) {
        const r = runMatch(hsH, `hs-m${m}`, opts);
        spec.onMatch?.(r, {});
        hsResults.push(r);
    }
    games.push(aggregate('hearthstone', hsResults));

    // Grand Archive
    const gaH = grandArchiveHarness();
    const gaResults: MatchResult[] = [];
    for (let m = 0; m < spec.grandArchive.matches; m++) {
        const r = runMatch(gaH, `ga-m${m}`, opts);
        spec.onMatch?.(r, {});
        gaResults.push(r);
    }
    games.push(aggregate('grand-archive', gaResults));

    const totalViolations = zeroCounts();
    for (const g of games) for (const c of VIOLATION_CLASSES) totalViolations[c] += g.violationCounts[c];

    return { generatedAt: new Date().toISOString(), spec, totalViolations, games };
}

/** Total violations of one class across the whole campaign (ratchet input). */
export function totalOf(census: Census, cls: ViolationClass): number {
    return census.totalViolations[cls];
}

// ─── Human-readable markdown report ──────────────────────────────────────────

function shapeExampleId(e: ShapeEntry): string {
    return e.example.templateId ? ` (e.g. ${e.example.templateId})` : '';
}

export function renderMarkdown(census: Census): string {
    const L: string[] = [];
    L.push('# Seat-Playability Fuzz Census');
    L.push('');
    L.push(`Generated: ${census.generatedAt}`);
    L.push('');
    L.push(`Step cap: ${census.spec.stepCap} · probeAll: ${census.spec.probeAll ?? true}`);
    L.push('');

    L.push('## Violations by class (whole campaign)');
    L.push('');
    L.push('| class | total |');
    L.push('| --- | --- |');
    for (const [cls, n] of Object.entries(census.totalViolations)) L.push(`| ${cls} | ${n} |`);
    L.push('');

    for (const g of census.games) {
        L.push(`## ${g.game}`);
        L.push('');
        L.push(`Matches: ${g.matches} · terminal: ${g.terminal} · hit step cap: ${g.hitStepCap} · stopped early: ${g.stopped}`);
        L.push(`Steps: min ${g.stepStats.min}, mean ${g.stepStats.mean}, max ${g.stepStats.max}`);
        L.push(`Winners: ${Object.entries(g.winners).map(([w, n]) => `${w}×${n}`).join(', ') || '—'}`);
        L.push('');
        L.push('Violations: ' + Object.entries(g.violationCounts).map(([c, n]) => `${c}=${n}`).join(', '));
        L.push('');

        if (g.violationSamples.length) {
            L.push('### Violation repro samples');
            L.push('');
            for (const v of g.violationSamples.slice(0, 15)) {
                const offer = v.offer ? ` · offer: \`${JSON.stringify(v.offer)}\`` : '';
                L.push(`- **${v.class}** seed=\`${v.seed}\` step=${v.step}${v.seat ? ` seat=${v.seat}` : ''} — ${v.detail}${offer}`);
            }
            L.push('');
        }

        L.push('### Card coverage');
        L.push('');
        L.push(`Appeared in decks: ${g.coverage.appeared} · exercised (cast/activated): ${g.coverage.exercised} (${g.coverage.pct}%)`);
        if (g.coverage.exercisedSample.length) L.push(`Exercised sample: ${g.coverage.exercisedSample.slice(0, 25).join(', ')}`);
        if (g.coverage.unexercisedSample.length) L.push(`Never exercised (sample): ${g.coverage.unexercisedSample.slice(0, 25).join(', ')}`);
        L.push('');

        L.push(`### Shape census — ${g.shapes.length} distinct offer/answer shapes`);
        L.push('');
        L.push('| count | action type | shape | example |');
        L.push('| ---: | --- | --- | --- |');
        for (const e of g.shapes.slice(0, 40)) {
            L.push(`| ${e.count} | ${e.actionType} | \`${e.shape}\` |${shapeExampleId(e)} |`);
        }
        L.push('');
    }
    return L.join('\n');
}

/** JSON-serializable census (Maps/Sets already flattened by aggregate). */
export function toJson(census: Census): string {
    return JSON.stringify(census, null, 2);
}
