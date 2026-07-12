/** Bespoke hooks for harvester_of_misery — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, registerModifier, targetCreature } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const channel: NonNullable<MtgCardDef['channel']> = {
                cost: '1B',
                name: 'Harvester of Misery: target creature gets -2/-2',
                validateTargets: targetCreature('a creature'),
                resolveEffect: (state, instance, _c, targets) =>
                    registerModifier(state, { key: 'misery_wither', sourceTemplateId: 'harvester_of_misery', sourceInstanceId: instance.id, targetId: targets[0]! }),
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                misery_wither: {
                    calculatePower: (b: number) => b - 2, calculateToughness: (b: number) => b - 2, untilEndOfTurn: true,
                },
            };
