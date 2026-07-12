/** Bespoke hooks for pentad_prism — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';
import { enterBattlefield } from '../../utils.js';

export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (state, instance, controllerId, _targets) => {
                const charges = (instance.counters?.colorsSpent as number | undefined) ?? 0;
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    ...(charges > 0
                        ? [modifyEntityCounter({ entityId: instance.id, counterKey: 'charge', operation: 'set', value: charges })]
                        : []),
                ];
            };
