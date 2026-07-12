/** Bespoke hooks for force_of_negation — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                pitch: {
                    name: 'Exile a blue card from your hand',
                    available: (state, _card, casterId) =>
                        state.turnState.activePlayerId !== casterId
                            ? true : "Force of Negation's pitch cost is only available on an opponent's turn.",
                    cost: { exileFromHand: { colors: ['U'], count: 1 } },
                },
            };

            // "Countered this way" = countered by Force of Negation at all —
            // both casting methods exile.
export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (_state, _i, _c, targets) => [
                { type: 'SPELL_COUNTERED', payload: { targetId: targets[0]!, toZone: 'exile' } },
            ];
