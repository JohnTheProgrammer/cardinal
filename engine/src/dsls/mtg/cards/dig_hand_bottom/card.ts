import { concealEntity } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';
import { enumerateIdCombinations } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Shared "look at top M, put `take` into hand, the rest on the bottom
         *  in a CHOSEN order" (Stock Up, Flow State). counters: ids (top-M,
         *  comma-joined), take (how many to hand). Answer:
         *  { hand: [take ids], bottom: [remaining ids, top-of-bottom first] }. */
export const dig_hand_bottom = {
            id: 'dig_hand_bottom', name: 'Dig: take some to hand, bottom the rest in order', types: ['choice'],
            validateAnswer: (state, choice, answer, chooserId) => {
                const a = answer as { hand?: unknown; bottom?: unknown };
                const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                const take = Math.min(choice.counters!.take as number, ids.length);
                if (!Array.isArray(a.hand) || !Array.isArray(a.bottom)) return 'Answer must be { hand: [...], bottom: [...] }.';
                const hand = a.hand as unknown[]; const bottom = a.bottom as unknown[];
                if (hand.some(x => typeof x !== 'string') || bottom.some(x => typeof x !== 'string')) return 'Ids must be strings.';
                if (hand.length !== take) return `Put exactly ${take} card(s) into your hand.`;
                const all = [...hand, ...bottom] as string[];
                if (all.length !== ids.length || new Set(all).size !== ids.length || !all.every(id => ids.includes(id))) {
                    return 'hand + bottom must be exactly the revealed cards, each once.';
                }
                if (!all.every(id => (state.fields.deck[chooserId] || []).some(c => c.id === id))) return 'A revealed card is no longer in your library.';
                return true;
            },
            // `{hand: [take ids], bottom: [rest]}` partitions the revealed top-M — an
            // id-array pair the generic soup never brews. Enumerate: each `take`-sized
            // hand combination pairs with its complement (index order) as `bottom`.
            enumerateAnswers: (state, choice, chooserId) => {
                const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                const take = Math.min(choice.counters!.take as number, ids.length);
                const out: unknown[] = [];
                for (const hand of enumerateIdCombinations(ids, take)) {
                    const inHand = new Set(hand);
                    out.push({ hand, bottom: ids.filter(id => !inHand.has(id)) });
                    if (out.length >= 50) break;
                }
                return out;
            },
            resolveChoice: (_state, _choice, answer, chooserId) => {
                const a = answer as { hand: string[]; bottom: string[] };
                return [
                    ...a.hand.map(id => moveEntity({ entityId: id, toField: 'hand', toPlayerId: chooserId })),
                    // Append to the bottom in the chosen order (each append lands last).
                    ...a.bottom.map(id => moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId })),
                    // Retract the dig-time reveal for the whole revealed set — `hand`
                    // is the chooser's own (redundant but tidy), `bottom` stays on the
                    // (private) library and an un-concealed reveal there is a
                    // standing leak.
                    ...(a.hand.length || a.bottom.length ? [concealEntity({ entityIds: [...a.hand, ...a.bottom] })] : []),
                ];
            },
        } satisfies MtgCardDef;
