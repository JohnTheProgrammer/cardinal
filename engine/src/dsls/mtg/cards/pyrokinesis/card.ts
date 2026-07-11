import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { isCreatureNow } from '../../utils.js';

export const pyrokinesis = {
            id: 'pyrokinesis', name: 'Pyrokinesis', types: ['instant'], manaCost: '4RR',
            targetArity: { max: 'any' }, // "any number of targets" — client composes the multi-target cast
            text: "You may exile a red card from your hand rather than pay this spell's mana cost. Pyrokinesis deals 4 damage divided as you choose among any number of target creatures.",
            damageDivision: { total: 4, among: 'creatures' },
            independentTargets: true, // divided damage — a dead target loses only its portion (CR 608.2c)
            alternateCosts: {
                pitch: { name: 'Exile a red card from your hand', cost: { exileFromHand: { colors: ['R'], count: 1 } } },
            },
            validateTargets: (state, targets) => {
                if (targets.length < 1) return 'Requires at least one target creature.';
                if (new Set(targets).size !== targets.length) return 'Duplicate targets.';
                for (const t of targets) {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) {
                        return `'${t}' is not a creature on the battlefield.`;
                    }
                }
                return true;
            },
            resolveEffect: (state, instance, _c, _targets) => {
                const division = instance.counters?.division
                    ? JSON.parse(instance.counters.division as string) as Record<string, number> : {};
                return Object.entries(division).flatMap(([t, amount]) => {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    if (!loc || loc.fieldName !== 'battlefield') return [];
                    return [{ type: 'DAMAGE_TARGET', payload: { targetId: t, amount, sourceId: instance.id } } as GameAction];
                });
            },
        } satisfies MtgCardDef;
