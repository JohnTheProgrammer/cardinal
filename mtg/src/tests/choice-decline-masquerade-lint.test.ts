// ─── Decline-masquerade law (dogfood batch 3, 3rd live instance of the class) ─
// THE DISEASE: "missing key ⇒ decline" validators accept answers whose keys
// they never read. The generic soup brews id-bearing candidates ({card: id},
// {keep: id}, …), so the seat's offer list filled with pseudo-answers that all
// resolved as DECLINES — every conformance axis stayed green (each offer
// dispatches; a satisfiable arm exists) while the client rendered fake
// clickable "targets" whose pick silently declined. Bit live THREE times:
// cycling_search ("legal choice gave no card"), phantasmal_image ("it just
// dies" — decline → 0/0 → SBA), Tishana-style phantom target lists. A static
// probe found 63 templates carrying the pattern.
//
// THE LAW (offer-level, template-agnostic): an ENUMERATED answer that names a
// real entity and validates must NOT resolve identically to the accepted {}
// no-op baseline. Enforced at the chokepoint (genericChoiceAnswers' masquerade
// filter — index.ts) for every soup-fallback template at once; this test
// asserts the law over EVERY choice template's enumeration (authored ones
// included) in a synthetic state, so a future soup edit or a masquerading
// authored enumerator goes red here.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mtgDsl } from '../index.js';
import { makeState, mtgCard, readyCreature } from './harness.js';
import type { MtgCardInstance } from '../types.js';

/** ALL of a card dir's definition sources, concatenated — card.ts, or the
 *  JSON card-data layer's card.json + hooks.ts (see cardData.ts). Source-shape
 *  lints MUST read through this so JSON-migrated cards stay under lint
 *  coverage (a bare card.ts read would silently skip them). */
function readCardSources(cardsDir: string, id: string): string {
    return ['card.ts', 'card.json', 'hooks.ts']
        .map((f) => join(cardsDir, id, f))
        .filter((p) => existsSync(p))
        .map((p) => readFileSync(p, 'utf8'))
        .join('\n');
}

describe('enumerated choice answers never masquerade as picks while resolving as declines', () => {
    it('pool-wide: no id-bearing enumerated answer resolves identically to the {} baseline', () => {
        // A modestly-populated board so id-bearing soup candidates exist.
        const state = makeState({
            hand: { player_1: [mtgCard('h1', 'island')], player_2: [mtgCard('h2', 'mountain')] },
            graveyard: { player_1: [mtgCard('g1', 'forest')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'plains')], player_2: [] },
            battlefield: { player_1: [readyCreature('c1', 'llanowar_elves')], player_2: [] },
        });
        const violations: string[] = [];
        for (const def of Object.values(mtgDsl.cards!)) {
            if (!def.types?.includes('choice')) continue;
            if (!def.enumerateAnswers || !def.validateAnswer || !def.resolveChoice) continue;
            const choice = { id: 'lint_choice', entityId: def.id, counters: { chooser: 'player_1' } } as unknown as MtgCardInstance;
            let baseline: string | null = null;
            try {
                baseline = def.validateAnswer(state, choice, {}, 'player_1') === true
                    ? JSON.stringify(def.resolveChoice(state, choice, {}, 'player_1') ?? [])
                    : null;
            } catch { continue; } // needs real params — unverifiable synthetically
            if (baseline === null) continue; // strict validator — no no-op to masquerade as
            let answers: unknown[] = [];
            try { answers = def.enumerateAnswers(state, choice, 'player_1'); } catch { continue; }
            // A template is DISEASED when it offers meaningful-looking answers
            // and NONE of them escapes the {} baseline — the seat literally
            // cannot express a real pick (cycling/phantasmal pre-fix shape). A
            // single baseline-equal answer among working ones is a state
            // artifact (Endurance aimed at an empty graveyard), not a bug —
            // and the runtime masquerade filter already drops those arms.
            let meaningful = 0;
            let escaping = 0;
            for (const a of answers) {
                const rec = a as Record<string, unknown>;
                // Empty arrays are DECLINE-shaped ({untap: []} — pick none):
                // resolving like the {} baseline is correct, not masquerade.
                if (!Object.values(rec).some(v => v !== null && v !== undefined && typeof v !== 'boolean'
                    && !(Array.isArray(v) && v.length === 0))) continue;
                try {
                    if (def.validateAnswer(state, choice, a, 'player_1') !== true) continue;
                } catch { continue; }
                meaningful++;
                try {
                    const resolved = JSON.stringify(def.resolveChoice(state, choice, a, 'player_1') ?? []);
                    if (resolved !== baseline) escaping++;
                } catch {
                    // A THROWING resolution cannot be a silent-decline masquerade —
                    // the {} baseline resolved cleanly, so a throw is maximally
                    // different. (The stamp-family templates now throw in this
                    // synthetic state, which lacks their paired stack mint —
                    // batch 9 C's loud-stamp hardening.)
                    escaping++;
                }
            }
            if (meaningful > 0 && escaping === 0) violations.push(def.id);
        }
        expect(violations).toEqual([]);
    });

    it('every multi-target validateTargets declares targetArity (class lock, G2)', () => {
        // A validator that accepts/requires >1 target without a targetArity
        // declaration is UNDRIVABLE from the client (offers are singles; the
        // client stages what the arity stamp tells it — no stamp = one target,
        // guard rejects the rest). Pest Infestation shipped this way; the
        // ability axis (Goblin Welder) had it too. Source-shape lint: a
        // multi-target bound near validateTargets ⇒ the file must declare
        // targetArity (card- or ability-level — same file either way).
        const cardsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'cards');
        const MULTI_BOUND = /targets\.length\s*(!==\s*[2-9]|>\s*[1-9]|<\s*[3-9]|>=\s*2|<=\s*[2-9])/;
        const problems: string[] = [];
        for (const dir of readdirSync(cardsDir, { withFileTypes: true })) {
            if (!dir.isDirectory()) continue;
            const src = readCardSources(cardsDir, dir.name);
            if (!src.includes('validateTargets')) continue;
            if (!MULTI_BOUND.test(src)) continue;
            if (src.includes('targetArity')) continue;
            problems.push(dir.name);
        }
        expect(problems).toEqual([]);
    });

    it('POOL SWEEP: every soup template offers at least one VALIDATED answer (in-state totality)', () => {
        // The census (2026-07-11) counted 156/239 templates on the soup. Hand-
        // authoring them all is audit-upkeep; instead the soup's derived offers
        // are held to the laws mechanically. This axis: in a rich synthetic
        // state, every soup template must yield >=1 answer its OWN validator
        // accepts — a template the soup cannot express AT ALL in a normal
        // board is a stall waiting for its first playtest. (Whole-template
        // masquerade + junk arms are the sibling tests; STALL-at-seat is the
        // fuzzer's; this closes the static gap between them.)
        const state = makeState({
            hand: { player_1: [mtgCard('h1', 'island'), mtgCard('h2', 'shock')], player_2: [mtgCard('h3', 'mountain')] },
            graveyard: { player_1: [mtgCard('g1', 'forest'), readyCreature('gc1', 'llanowar_elves'), mtgCard('gi1', 'shock'), mtgCard('sw1', 'sword_of_the_meek'), mtgCard('mod1', 'master_of_death'), mtgCard('sq1', 'squee_goblin_nabob'), mtgCard('vv1', 'vengevine')], player_2: [mtgCard('g2', 'plains')] },
            deck: { player_1: [mtgCard('d1', 'plains'), mtgCard('d2', 'island')], player_2: [mtgCard('d3', 'swamp')] },
            battlefield: { player_1: [readyCreature('c1', 'llanowar_elves'), mtgCard('a1', 'chrome_mox'), mtgCard('l1', 'mountain')], player_2: [readyCreature('c2', 'grizzly_bears')] },
        });
        // Parameterized templates (task #6 sweep, pass 1): correct synthetic
        // params per each poster's contract, so the totality check exercises
        // the REAL template instead of skipping it.
        const SWEEP_PARAMS: Record<string, Record<string, unknown>> = {
            aangs_iceberg_scry: { n: 2 },
            palantir_of_orthanc_scry: { n: 2, source: 'a1' },
            ponder_arrange: { n: 2 },
            preordain_scry: { n: 2 },
            senseis_divining_top_arrange: { n: 2 },
            shelldock_isle_stash: { ids: 'd1,d2', isle: 'a1' },
            councils_judgment_vote: { votes: '{}' },
            guardian_scalelord_raise: { x: 2 },
            karn_scion_of_urza_judge: { ids: 'd1,d2', owner: 'player_2' },
            thieving_skydiver_steal: { thief: 'c1', x: 2 },
            snapcaster_mage_grant: {},
            stormchasers_talent_recall: {},
            badgermole_cub_earthbend: {},
        };
        // PARAM-DEPENDENT templates (reviewed 2026-07-11): their validators
        // reject everything without real params (scry's n, cascade's exiled
        // pile, legend_rule's duplicate ids, votes' candidates …), so the
        // paramless synthetic choice can't exercise them. RATCHET: this list
        // may only SHRINK — parameterize entries here (give the test real
        // params) or author enumerateAnswers; a NEW soup template must pass
        // outright or be reviewed into this table. The dynamic seat fuzzer
        // still covers these in real games (STALL hard zero).
        const NEEDS_PARAMS = new Set([ 'aangs_iceberg_scry', 'badgermole_cub_earthbend', 'guardian_scalelord_raise',
            'karn_scion_of_urza_judge',
            'palantir_of_orthanc_scry', 'ponder_arrange', 'preordain_scry',
            'senseis_divining_top_arrange', 'shelldock_isle_stash',
            'snapcaster_mage_grant', 'stormchasers_talent_recall', 'thieving_skydiver_steal',
        ]);
        const unanswerable: string[] = [];
        for (const def of Object.values(mtgDsl.cards!)) {
            if (!def.types?.includes('choice')) continue;
            if (!(def.enumerateAnswers as { soup?: boolean } | undefined)?.soup) continue;
            if (!def.validateAnswer) continue;
            if (NEEDS_PARAMS.has(def.id) && !(def.id in SWEEP_PARAMS)) continue;
            const choice = { id: 'sweep_choice', entityId: def.id, counters: { chooser: 'player_1', ...(SWEEP_PARAMS[def.id] ?? {}) } } as unknown as MtgCardInstance;
            let answers: unknown[] = [];
            try { answers = def.enumerateAnswers!(state, choice, 'player_1'); } catch { continue; } // needs real params — the fuzzer covers it dynamically
            let anyValid = false;
            for (const a of answers) {
                try { if (def.validateAnswer(state, choice, a as Record<string, unknown>, 'player_1') === true) { anyValid = true; break; } } catch { /* param-dependent */ }
            }
            if (!anyValid && answers.length > 0) unanswerable.push(def.id);
        }
        expect(unanswerable).toEqual([]);
    });

    it('every enter-as-copy card carries the full as-enters machinery (class lock)', () => {
        // The Phantasmal Image fixes must hold for EVERY becomeCopyOf user
        // (user directive, dogfood batch 3 — Metamorph shipped with both bugs):
        // (a) `asEntersDecision` so SBAs skip the shell mid-choice (CR 614.13),
        // (b) every resolveChoice arm must stamp `asEntersResolved` to re-arm
        //     the SBA (checked textually: the stamp key must appear in the
        //     card's source alongside becomeCopyOf).
        const cardsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'cards');
        const problems: string[] = [];
        for (const dir of readdirSync(cardsDir, { withFileTypes: true })) {
            if (!dir.isDirectory()) continue;
            const src = readCardSources(cardsDir, dir.name);
            if (!src.includes('becomeCopyOf')) continue;
            const def = mtgDsl.cards![dir.name];
            if (!def?.asEntersDecision) problems.push(`${dir.name}: becomeCopyOf without asEntersDecision`);
            if (!src.includes('asEntersResolved')) problems.push(`${dir.name}: becomeCopyOf without an asEntersResolved stamp`);
        }
        expect(problems).toEqual([]);
    });
});

// ─── Batch 9 G: free-activation lint ─────────────────────────────────────────
// An `abilities:` entry with NO cost of any kind and no explicit
// `activated: false` is almost always a trigger-minted helper leaking into the
// activatable offers (Emrakul's shuffle_home: one click = free graveyard
// shuffle). Cost-free abilities must DECLARE themselves player-activatable by
// carrying a cost marker or opt out with `activated: false`.
describe('free-activation lint (batch 9 G)', () => {
    it('every cost-free ability is explicitly non-activated (or carries a cost)', () => {
        const COST_KEYS = ['manaCost', 'tapCost', 'sacrificeSourceCost', 'loyaltyCost',
            'costComponents', 'returnSourceToHandCost',
            'lifeCost', 'discardCost', 'exileFromGraveyardCost', 'sacrificeCost', 'exertCost'];
        const offenders: string[] = [];
        for (const def of Object.values(mtgDsl.cards ?? {})) {
            for (const [key, ab] of Object.entries((def as unknown as { abilities?: Record<string, Record<string, unknown>> }).abilities ?? {})) {
                if (ab.activated === false) continue;
                if (COST_KEYS.some(k => ab[k] !== undefined && ab[k] !== false)) continue;
                if (ab.activationCondition !== undefined) continue; // gated another way — reviewed case
                offenders.push(`${(def as { id: string }).id}.${key}`);
            }
        }
        expect(offenders).toEqual([]);
    });
});

// ─── Scanner-coverage guard ──────────────────────────────────────────────────
// Source-shape lints in this repo must read cards through readCardSources so
// the JSON card-data migration can't silently drop cards from lint coverage.
// This guard proves the reader sees EVERY card dir — TS-defined and
// JSON-defined alike — so a `continue`-on-missing-card.ts bug can't return.
describe('card-source scanner coverage', () => {
    it('readCardSources yields definition text for every card dir', () => {
        const cardsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'cards');
        const empty: string[] = [];
        for (const dir of readdirSync(cardsDir, { withFileTypes: true })) {
            if (!dir.isDirectory() || dir.name === 'shared') continue;
            // Unfinished ingest drafts (card.draft.json only) are unregistered
            // by design — nothing to lint until a human finishes them.
            if (existsSync(join(cardsDir, dir.name, 'card.draft.json'))
                && readCardSources(cardsDir, dir.name).trim().length === 0) continue;
            if (readCardSources(cardsDir, dir.name).trim().length === 0) empty.push(dir.name);
        }
        expect(empty).toEqual([]);
    });
});
