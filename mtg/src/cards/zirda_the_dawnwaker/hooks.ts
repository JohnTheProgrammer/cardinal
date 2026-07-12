/** Bespoke hooks for zirda_the_dawnwaker — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier, targetCreature } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                rouse: {
                    name: "Zirda: target creature can't block this turn", manaCost: '1', tapCost: true,
                    validateTargets: targetCreature('a creature on the battlefield'),
                    resolveEffect: (state, _i, _c, targets) =>
                        targets[0] && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0])
                            ? registerModifier(state, { key: 'drowsy', sourceTemplateId: 'zirda_the_dawnwaker', sourceInstanceId: targets[0], targetId: targets[0] })
                            : [],
                },
            };
