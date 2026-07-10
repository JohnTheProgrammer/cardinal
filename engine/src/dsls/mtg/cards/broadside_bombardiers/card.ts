import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlayer } from '../../utils.js';

/** Broadside Bombardiers — boast: gated on the new attackedOnTurn
         *  stamp + once-per-turn; the sacrifice uses typeAnyOf + other. */
export const broadside_bombardiers = {
            id: 'broadside_bombardiers', name: 'Broadside Bombardiers', types: ['creature'], manaCost: '2R',
            text: 'Menace, haste\nBoast — Sacrifice another creature or artifact: This creature deals damage equal to 2 plus the sacrificed permanent\'s mana value to any target. (Activate only if this creature attacked this turn and only once each turn.)',
            subtypes: ['Goblin', 'Pirate'], power: 2, toughness: 2, menace: true, haste: true,
            abilities: {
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
            },
        } satisfies MtgCardDef;
