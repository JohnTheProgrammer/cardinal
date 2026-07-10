import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const moloid_token = {
            id: 'moloid_token', name: 'Moloid', types: ['creature'], isToken: true,
            text: 'Whenever this token attacks, you may mill a card.',
            colors: ['G'], subtypes: ['Minion'], power: 1, toughness: 1,
            triggers: {
                delve: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('moloid_token', 'grind'), controller, {}, index);
                    },
                },
            },
            choices: {
                grind: {
                    name: 'Moloid: you may mill a card',
                    validateAnswer: (_s, _c, answer) =>
                        typeof (answer as { mill?: unknown })?.mill === 'boolean' ? true : 'Answer must be { mill: boolean }.',
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        if (!(answer as { mill: boolean }).mill) return [];
                        const top = (state.fields.deck[chooserId] || [])[0];
                        return top ? [moveEntity({ entityId: top.id, toField: 'graveyard', toPlayerId: (top.owner as string | undefined) ?? chooserId })] : [];
                    },
                },
            },
        } satisfies MtgCardDef;
