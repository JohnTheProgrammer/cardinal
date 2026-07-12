/** Bespoke hooks for echo_of_eons — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                flashback: {
                    name: 'Flashback {2}{U}', cost: { mana: '2U' },
                    available: (state, card) =>
                        findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id)?.fieldName === 'graveyard'
                            ? true : 'Flashback casts from the graveyard.',
                },
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state) => state.players.flatMap(pid => [
                ...[...(state.fields.hand[pid] || []), ...(state.fields.graveyard[pid] || [])].map(c =>
                    moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: pid })),
                shuffleFieldAction({ field: 'deck', playerId: pid }),
                { type: 'DRAW_CARD', payload: { playerId: pid, count: 7 } } as GameAction,
            ]);
