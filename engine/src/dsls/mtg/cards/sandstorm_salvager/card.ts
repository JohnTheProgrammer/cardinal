import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, mintCreatureTokens, registerModifier } from '../../utils.js';

export const sandstorm_salvager = {
            id: 'sandstorm_salvager', name: 'Sandstorm Salvager', types: ['creature'], manaCost: '2G',
            text: 'When this creature enters, create a 3/3 colorless Golem artifact creature token. {2}, {T}: Put a +1/+1 counter on each creature token you control. They gain trample until end of turn.',
            subtypes: ['Human', 'Artificer'], power: 1, toughness: 1,
            triggers: {
                forge: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return mintCreatureTokens(state, 'golem_3_3_token', controller, 1, { uniq: index });
                    },
                },
            },
            abilities: {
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
            },
            modifiers: { salvage_trample: { grantKeywords: ['trample'], untilEndOfTurn: true } },
        } satisfies MtgCardDef;
