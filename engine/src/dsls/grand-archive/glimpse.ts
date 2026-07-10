import { GameState, GameAction } from '../../engine/types.js';
import { revealEntity, concealEntity } from '../../engine/index.js';
import { moveEntity } from './writes.js';
import { postChoice } from '../shared.js';
import { GACounters, GAFields, GACardDef, GAEntityDef } from './types.js';
import { getGrandArchiveDsl } from './dsl-ref.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;

// ─── Glimpse (GA's scry) ────────────────────────────────────────────────────────
//
// "Glimpse N": look at the top N cards of your deck, then put them back on top OR
// (if the effect allows) on the bottom, in any order. Idle Thoughts is the top-only
// form (look at 4, reorder on top); Scry the Skies is Glimpse LV + a draw into
// memory. The arrangement is a decision made on information revealed MID-RESOLUTION
// (the identity of the top cards), so — unlike a spell's target — it can't ride the
// activation payload; it is a PENDING CHOICE posted when the effect resolves. The
// deck is hidden even from its owner, so the "look" is a reveal-to-self, retracted
// when the choice resolves (view/visibility only — the engine enforces the reorder
// on full state regardless).

/** Post a Glimpse of the top `count` cards for `controllerId`. `allowBottom` gates
 *  bottom placement (Idle Thoughts = top-only); `drawToMemory` appends Scry the
 *  Skies' "draw a card into your memory" AFTER the arrangement. A glimpse of 0 (LV 0)
 *  or an empty deck is vacuous — no choice, just the trailing draw if any. `uniq`
 *  (the resolving card's instance id) mints the pending choice's id. */
export function glimpse(
    state: GAState,
    controllerId: string,
    count: number,
    opts: { allowBottom: boolean; drawToMemory?: boolean; uniq: string },
): GameAction[] {
    const drawMemory: GameAction[] = opts.drawToMemory
        ? [{ type: 'DRAW_CARD', payload: { playerId: controllerId, toField: 'memory' } }]
        : [];
    const deck = state.fields.main_deck[controllerId] ?? [];
    const n = Math.min(count, deck.length);
    if (n <= 0) return drawMemory; // nothing to look at — go straight to the draw (if any)

    const cards = deck.slice(0, n).map(c => c.id);
    return [
        // The look = reveal the top n to the chooser only (the deck is otherwise
        // hidden even from its owner); concealed again in resolveChoice.
        revealEntity({ field: 'main_deck', fieldPlayerId: controllerId, index: 0, amount: n, toPlayers: [controllerId] }),
        ...postChoice(getGrandArchiveDsl(), state, 'glimpse', controllerId, {
            cards: JSON.stringify(cards),
            allowBottom: opts.allowBottom,
            drawToMemory: opts.drawToMemory === true,
        }, opts.uniq),
    ];
}

/** The Glimpse arrangement choice. `top`/`bottom` (each listed top-to-bottom) must
 *  partition the looked-at cards. Reorder is applied serially: bottom cards are
 *  appended in order, then top cards are prepended in reverse so `top[0]` lands at
 *  index 0 — leaving [top…, unchanged middle…, bottom…]. Totality: putting every
 *  card back on top in its current order (top = all, bottom = none) is always a
 *  legal answer, so the choice can never deadlock. */
export const glimpseChoices: Record<string, GACardDef> = {
    glimpse: {
        id: 'glimpse',
        name: 'Glimpse — arrange the cards you looked at (top and/or bottom)',
        type: 'choice',
        // ENUMERATE (2026-07-05, bot deadlock fix — the generic candidate soup
        // can't produce {top, bottom} splits): identity order, reversed order,
        // and all-to-bottom when allowed. The client's drag-arrange composes
        // anything fancier; validateAnswer stays the authority.
        enumerateAnswers: (_state, choice) => {
            const cards = JSON.parse(choice.counters!.cards as string) as string[];
            const allowBottom = choice.counters!.allowBottom === true;
            const out: unknown[] = [{ top: cards, bottom: [] as string[] }];
            if (cards.length > 1) out.push({ top: [...cards].reverse(), bottom: [] as string[] });
            if (allowBottom) out.push({ top: [] as string[], bottom: cards });
            return out;
        },
        validateAnswer: (_state, choice, answer) => {
            const cards = JSON.parse(choice.counters!.cards as string) as string[];
            const allowBottom = choice.counters!.allowBottom === true;
            const a = answer as { top?: unknown; bottom?: unknown } | undefined;
            const top = a?.top, bottom = a?.bottom;
            if (!Array.isArray(top) || !Array.isArray(bottom)) {
                return 'Answer must be { top: string[], bottom: string[] }.';
            }
            if (!allowBottom && bottom.length > 0) {
                return 'These cards must all be put back on top (no bottom placement allowed).';
            }
            const combined = [...top, ...bottom] as string[];
            if (combined.length !== cards.length) {
                return `The arrangement must place all ${cards.length} looked-at card(s) exactly once.`;
            }
            if (new Set(combined).size !== combined.length) {
                return 'A card cannot be placed in more than one position.';
            }
            const looked = new Set(cards);
            for (const id of combined) {
                if (!looked.has(id)) return `'${id}' was not among the cards you looked at.`;
            }
            return true;
        },
        resolveChoice: (_state, choice, answer, chooserId) => {
            const cards = JSON.parse(choice.counters!.cards as string) as string[];
            const drawToMemory = choice.counters!.drawToMemory === true;
            const { top, bottom } = answer as { top: string[]; bottom: string[] };
            const actions: GameAction[] = [];
            // Bottom first (append, top-to-bottom order); then top (prepend in reverse
            // so the first-listed top card ends at index 0). The untouched middle of
            // the deck ends up between them.
            for (const id of bottom) {
                actions.push(moveEntity({ entityId: id, toField: 'main_deck', toPlayerId: chooserId }));
            }
            for (const id of [...top].reverse()) {
                actions.push(moveEntity({ entityId: id, toField: 'main_deck', toPlayerId: chooserId, index: 0 }));
            }
            actions.push(concealEntity({ entityIds: cards })); // the look is over
            if (drawToMemory) {
                actions.push({ type: 'DRAW_CARD', payload: { playerId: chooserId, toField: 'memory' } });
            }
            return actions;
        },
    },
};
