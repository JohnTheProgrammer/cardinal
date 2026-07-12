/** Bespoke hooks for sandstorm_salvager — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, mintCreatureTokens, registerModifier } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                forge: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return mintCreatureTokens(state, 'golem_3_3_token', controller, 1, { uniq: index });
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                rally: {
                    name: 'Sandstorm Salvager: +1/+1 on each creature token you control (they gain trample)',
                    manaCost: '2', tapCost: true,
                    resolveEffect: (state, _instance, controllerId) => {
                        const tokens = (state.fields.battlefield[controllerId] || [])
                            .filter(c => (c.isToken || getCardBehavior(getMtgDsl(), c).isToken) && isCreatureNow(state, c));
                        const actions: GameAction[] = [];
                        for (const t of tokens) {
                            actions.push(modifyEntityCounter({ entityId: t.id, counterKey: 'plus1', operation: 'add', value: 1 }));
                            actions.push(...registerModifier(state, { key: 'salvage_trample', sourceTemplateId: 'sandstorm_salvager', sourceInstanceId: t.id, targetId: t.id }));
                        }
                        return actions;
                    },
                },
            };
