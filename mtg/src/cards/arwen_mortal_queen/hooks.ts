/** Bespoke hooks for arwen_mortal_queen — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, registerModifier } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                coronation: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'indestructibleCounter', operation: 'set', value: 1 })];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };
