/** Bespoke hooks for starting_town — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

            // "Your first, second, or third turn of the game": playerTurnCounts
            // tracks turns THIS player has already completed (incremented at
            // their turn's end), so it reads correctly regardless of turn order
            // or extra turns — unlike a global-turnNumber parity guess, which
            // breaks the moment either player takes an extra turn.
export const entersTappedIf: NonNullable<MtgCardDef['entersTappedIf']> = (state, controllerId) =>
                (state.turnState.playerTurnCounts[controllerId] ?? 0) >= 3;
