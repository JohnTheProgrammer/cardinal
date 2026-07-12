/** Bespoke hooks for animate_dead — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { reanimateAndAttach } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) =>
                reanimateAndAttach(state, instance.id, controllerId, targets[0]!);

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                animate_penalty: {
                    aura: true,
                    matchTarget: (state, source, target) => {
                        const src = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id);
                        return (src?.entity as MtgCardInstance | undefined)?.counters?.attachedTo === target.id;
                    },
                    calculatePower: (base) => base - 1, // −1/−0
                },
            };
