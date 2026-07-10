import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, registerModifier } from '../../utils.js';

/**
         * Arwen, Mortal Queen — {1}{G}{W} 2/2 Legendary Elf Noble. Enters with an
         * indestructible KEYWORD COUNTER (now numeric-capable: hasKeyword folds a
         * positive `<keyword>Counter` count, so removeSourceCounter can spend it).
         * Ability: {1}, remove that counter → another target creature gains
         * indestructible until EOT + a +1/+1 and a lifelink counter, and Arwen
         * gets a +1/+1 and a lifelink counter too.
         */
export const arwen_mortal_queen = {
            id: 'arwen_mortal_queen', name: 'Arwen, Mortal Queen', types: ['creature'], manaCost: '1GW',
            text: 'Arwen enters with an indestructible counter on it.\n{1}, Remove an indestructible counter from Arwen: Another target creature gains indestructible until end of turn. Put a +1/+1 counter and a lifelink counter on that creature and a +1/+1 counter and a lifelink counter on Arwen.',
            supertypes: ['Legendary'], colors: ['G', 'W'], subtypes: ['Elf', 'Noble'], power: 2, toughness: 2,
            triggers: {
                coronation: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'indestructibleCounter', operation: 'set', value: 1 })];
                    },
                },
            },
            abilities: {
                bestow_grace: {
                    name: 'Arwen: another target creature gains indestructible + a +1/+1 and lifelink counter (Arwen gets them too)',
                    manaCost: '1',
                    costComponents: { removeSourceCounter: { counterKey: 'indestructibleCounter', count: 1 } },
                    validateTargets: (state, targets, _casterId, self) => {
                        if (targets.length !== 1) return 'Requires one target creature.';
                        const t = targets[0]!;
                        if (t === self?.sourceId) return 'Arwen must target ANOTHER creature.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not another creature on the battlefield.`;
                    },
                    resolveEffect: (state, instance, _c, targets) => {
                        const arwen = instance.counters?.source as string;
                        const t = targets[0];
                        if (!t || !findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)) return []; // target gone → fizzle
                        return [
                            ...registerModifier(state, { key: 'arwen_shield', sourceTemplateId: 'arwen_mortal_queen', sourceInstanceId: arwen, targetId: t }),
                            modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 1 }),
                            modifyEntityCounter({ entityId: t, counterKey: 'lifelinkCounter', operation: 'add', value: 1 }),
                            modifyEntityCounter({ entityId: arwen, counterKey: 'plus1', operation: 'add', value: 1 }),
                            modifyEntityCounter({ entityId: arwen, counterKey: 'lifelinkCounter', operation: 'add', value: 1 }),
                        ];
                    },
                },
            },
            modifiers: {
                arwen_shield: { grantKeywords: ['indestructible'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
