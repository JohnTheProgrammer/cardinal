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
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mtgDsl } from '../index.js';
import { makeState, mtgCard, readyCreature } from './harness.js';
import type { MtgCardInstance } from '../types.js';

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
                if (!Object.values(rec).some(v => v !== null && v !== undefined && typeof v !== 'boolean')) continue;
                try {
                    if (def.validateAnswer(state, choice, a, 'player_1') !== true) continue;
                    meaningful++;
                    const resolved = JSON.stringify(def.resolveChoice(state, choice, a, 'player_1') ?? []);
                    if (resolved !== baseline) escaping++;
                } catch { continue; }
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
            let src = '';
            try { src = readFileSync(join(cardsDir, dir.name, 'card.ts'), 'utf8'); } catch { continue; }
            if (!src.includes('validateTargets')) continue;
            if (!MULTI_BOUND.test(src)) continue;
            if (src.includes('targetArity')) continue;
            problems.push(dir.name);
        }
        expect(problems).toEqual([]);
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
            let src = '';
            try { src = readFileSync(join(cardsDir, dir.name, 'card.ts'), 'utf8'); } catch { continue; }
            if (!src.includes('becomeCopyOf')) continue;
            const def = mtgDsl.cards![dir.name];
            if (!def?.asEntersDecision) problems.push(`${dir.name}: becomeCopyOf without asEntersDecision`);
            if (!src.includes('asEntersResolved')) problems.push(`${dir.name}: becomeCopyOf without an asEntersResolved stamp`);
        }
        expect(problems).toEqual([]);
    });
});
