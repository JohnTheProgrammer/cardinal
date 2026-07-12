/** Bespoke hooks for abandoned_air_temple — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';

export const entersTappedIf: NonNullable<MtgCardDef['entersTappedIf']> = (state, controllerId) =>
                !(state.fields.battlefield[controllerId] || []).some(c =>
                    (getCardBehavior(getMtgDsl(), c).supertypes ?? []).includes('Basic'));

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                inspire: {
                    name: 'Abandoned Air Temple: +1/+1 counter on each of your creatures',
                    manaCost: '3W', tapCost: true,
                    resolveEffect: (state, instance, _c, _targets) => {
                        const controller = instance.counters!.controller as string;
                        return (state.fields.battlefield[controller] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
                            .map(c => modifyEntityCounter({ entityId: c.id, counterKey: 'plus1', operation: 'add', value: 1 }));
                    },
                },
            };
