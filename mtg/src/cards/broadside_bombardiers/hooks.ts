/** Bespoke hooks for broadside_bombardiers — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlayer } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                boast: {
                    name: 'Boast — sacrifice another creature or artifact: 2 + its mana value to any target',
                    costComponents: { sacrifice: { typeAnyOf: ['creature', 'artifact'], count: 1, other: true } },
                    oncePerTurn: true,
                    activationCondition: (state, source) =>
                        (source.counters?.attackedOnTurn as number | undefined) === state.turnState.turnNumber
                            ? true : 'Boast: this creature has not attacked this turn.',
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (state, instance, controllerId, targets) => {
                        // The sacrificed permanent is in a graveyard by now —
                        // its mana value stamped at activation.
                        void state; void controllerId;
                        const mv = (instance.counters?.sacrificedMv as number | undefined) ?? 0;
                        return [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 2 + mv, sourceId: instance.counters?.source } }];
                    },
                },
            };
