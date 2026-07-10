import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { targetCreatureOrPlayer } from '../../utils.js';

export const firebolt = {
            id: 'firebolt', name: 'Firebolt', types: ['sorcery'], manaCost: 'R',
            text: 'Firebolt deals 2 damage to any target. Flashback {4}{R}',
            graveyardCasting: { method: 'flashback', destination: 'exile' },
            alternateCosts: {
                flashback: {
                    name: 'Flashback {4}{R}', cost: { mana: '4R' },
                    available: (state, card) =>
                        findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id)?.fieldName === 'graveyard'
                            ? true : 'Flashback casts from the graveyard.',
                },
            },
            validateTargets: targetCreatureOrPlayer,
            resolveEffect: (_s, instance, _c, targets) => [
                { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 2, sourceId: instance.id } },
            ],
        } satisfies MtgCardDef;
