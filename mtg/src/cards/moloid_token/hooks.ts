/** Bespoke hooks for moloid_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };
