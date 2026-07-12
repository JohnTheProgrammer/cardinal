/** Bespoke hooks for generous_plunderer — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, currentTypes, expireSourceNotOnBattlefield, mintCreatureTokens, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                upkeep_loot: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        return postChoice(state, choiceTemplateId('generous_plunderer', 'stash'), controller, {}, index);
                    },
                },
                raid: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const defender = state.players.find(p => p !== controller);
                        if (!defender) return [];
                        const arts = (state.fields.battlefield[defender] || []).filter(c => currentTypes(state, c).includes('artifact')).length;
                        if (arts === 0) return [];
                        return [{ type: 'DAMAGE_TARGET', payload: { targetId: defender, amount: arts, sourceId: self.id } }];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                stash: {
                    name: 'Generous Plunderer: create a Treasure? (an opponent then gets a tapped Treasure)',
                    validateAnswer: (_s, _c, answer) =>
                        typeof (answer as { make?: unknown })?.make === 'boolean' ? true : 'Answer must be { make: boolean }.',
                    enumerateAnswers: booleanAnswers('make'),
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        if (!(answer as { make: boolean }).make) return [];
                        const opp = state.players.find(p => p !== chooserId);
                        return [
                            ...mintCreatureTokens(state, 'treasure_token', chooserId, 1),
                            ...(opp ? mintCreatureTokens(state, 'treasure_token', opp, 1, { enterCounters: { tapped: true } }) : []),
                        ];
                    },
                },
            };
