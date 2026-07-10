import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, registerModifier, targetCreature } from '../../utils.js';

export const harvester_of_misery = {
            id: 'harvester_of_misery', name: 'Harvester of Misery', types: ['creature'], manaCost: '3BB',
            text: 'Menace. When this creature enters, other creatures get -2/-2 until end of turn. {1}{B}, Discard this card: Target creature gets -2/-2 until end of turn.',
            subtypes: ['Spirit'], power: 5, toughness: 4, menace: true,
            triggers: {
                wither: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const actions: GameAction[] = [];
                        for (const p of state.players) {
                            for (const c of state.fields.battlefield[p] || []) {
                                if (c.id !== self.id && isCreatureNow(state, c)) {
                                    actions.push(...registerModifier(state, { key: 'misery_wither', sourceTemplateId: 'harvester_of_misery', sourceInstanceId: self.id, targetId: c.id }));
                                }
                            }
                        }
                        return actions;
                    },
                },
            },
            channel: {
                cost: '1B',
                name: 'Harvester of Misery: target creature gets -2/-2',
                validateTargets: targetCreature('a creature'),
                resolveEffect: (state, instance, _c, targets) =>
                    registerModifier(state, { key: 'misery_wither', sourceTemplateId: 'harvester_of_misery', sourceInstanceId: instance.id, targetId: targets[0]! }),
            },
            modifiers: {
                misery_wither: {
                    calculatePower: (b: number) => b - 2, calculateToughness: (b: number) => b - 2, untilEndOfTurn: true,
                },
            },
        } satisfies MtgCardDef;
