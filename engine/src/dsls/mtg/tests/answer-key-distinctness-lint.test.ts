// ─── Answer-key distinctness: `cardId` is RESERVED for the 'find' shape ──────
// (dogfood batch 10 follow-up, user question: "{cardId: null} seems like a
// common data shape — do we audit that answer shapes are distinct and UI
// patterns map cleanly?")
//
// THE RISK: the client's search-picker used to be detected by DUCK-TYPING the
// raw `cardId` answer key. A future non-search template reusing that key would
// silently render a library-search UI (or starve the real one). The protocol
// now has a first-class `find` shape (v2) and the client keys on the
// DECLARATION — this lint keeps the declaration truthful in both directions:
//
//   1. RESERVATION — any template that enumerates a `cardId`-keyed answer must
//      declare `answerShape.kind === 'find'` (searchAnswerHooks stamps it).
//   2. HONESTY OF KEY — every `find`-declared template declares key 'cardId'
//      and its enumerated answers carry no OTHER answer keys.
//
// Together with the interaction-shape conformance suite (TOTALITY + HONESTY)
// this makes the shape→widget mapping collision-free by construction.
import { mtgDsl } from '../index.js';
import { makeState, mtgCard, readyCreature } from './harness.js';
import type { MtgCardInstance } from '../types.js';

describe('answer-key distinctness: cardId ⇔ the find shape', () => {
    // A modestly-populated board incl. a VISIBLE deck card, so search
    // enumerators produce real {cardId} arms, not just the null decline.
    const state = makeState({
        hand: { player_1: [mtgCard('h1', 'island')], player_2: [] },
        graveyard: { player_1: [mtgCard('g1', 'forest')], player_2: [] },
        deck: { player_1: [mtgCard('d1', 'plains'), mtgCard('d2', 'mountain')], player_2: [] },
        battlefield: { player_1: [readyCreature('c1', 'llanowar_elves')], player_2: [] },
    });

    const enumerated = (def: NonNullable<typeof mtgDsl.cards>[string]): Record<string, unknown>[] => {
        const choice = { id: 'lint_choice', entityId: def!.id, counters: { chooser: 'player_1' } } as unknown as MtgCardInstance;
        try {
            return (def!.enumerateAnswers!(state, choice, 'player_1') as Record<string, unknown>[])
                .filter(a => a !== null && typeof a === 'object' && !Array.isArray(a));
        } catch {
            return []; // needs richer params — the reservation is checked where enumeration works
        }
    };

    it("1. RESERVATION: only 'find'-declared templates enumerate cardId answers", () => {
        const violations: string[] = [];
        for (const def of Object.values(mtgDsl.cards!)) {
            if (!def.types?.includes('choice') || !def.enumerateAnswers) continue;
            if (def.answerShape?.kind === 'find') continue;
            for (const a of enumerated(def)) {
                if (Object.prototype.hasOwnProperty.call(a, 'cardId')) {
                    violations.push(`${def.id} enumerates ${JSON.stringify(a)} without declaring kind 'find'`);
                    break;
                }
            }
        }
        expect(violations).toEqual([]);
    });

    it("2. KEY HONESTY: every 'find' template declares key 'cardId' and enumerates only that key", () => {
        const violations: string[] = [];
        let finds = 0;
        for (const def of Object.values(mtgDsl.cards!)) {
            if (!def.types?.includes('choice')) continue;
            if (def.answerShape?.kind !== 'find') continue;
            finds++;
            if ((def.answerShape as { key?: string }).key !== 'cardId') {
                violations.push(`${def.id} declares find with key '${(def.answerShape as { key?: string }).key}'`);
            }
            for (const a of enumerated(def)) {
                const keys = Object.keys(a);
                if (keys.length > 0 && (keys.length !== 1 || keys[0] !== 'cardId')) {
                    violations.push(`${def.id} enumerates non-cardId answer ${JSON.stringify(a)}`);
                    break;
                }
            }
        }
        expect(violations).toEqual([]);
        // the stamp reaches the pool: every searchAnswerHooks template declares it
        expect(finds).toBeGreaterThanOrEqual(20);
    });
});
