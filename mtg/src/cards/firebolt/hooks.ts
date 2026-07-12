/** Bespoke hooks for firebolt — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                flashback: {
                    name: 'Flashback {4}{R}', cost: { mana: '4R' },
                    available: (state, card) =>
                        findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id)?.fieldName === 'graveyard'
                            ? true : 'Flashback casts from the graveyard.',
                },
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (_s, instance, _c, targets) => [
                { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 2, sourceId: instance.id } },
            ];
