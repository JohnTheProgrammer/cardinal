/** Bespoke hooks for emeritus_of_ideation — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                study: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        if ((state.fields.graveyard[controller] || []).length < 8) return [];
                        return postChoice(state, choiceTemplateId('emeritus_of_ideation', 'reprepare'), controller, { source: self.id }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                reprepare: {
                    name: 'Emeritus of Ideation: exile eight cards from your graveyard to become prepared?',
                    enumerateAnswers: booleanAnswers('exile'),
                    validateAnswer: (_s, _c, answer) =>
                        typeof (answer as { exile?: unknown })?.exile === 'boolean' ? true : 'Answer must be { exile: boolean }.',
                    resolveChoice: (state, choice, answer, chooserId) => {
                        if (!(answer as { exile: boolean }).exile) return [];
                        const gy = state.fields.graveyard[chooserId] || [];
                        if (gy.length < 8) return [];
                        return [
                            ...gy.slice(0, 8).map(c => moveEntity({ entityId: c.id, toField: 'exile', toPlayerId: chooserId })),
                            modifyEntityCounter({ entityId: choice.counters!.source as string, counterKey: 'prepared', operation: 'set', value: true }),
                        ];
                    },
                },
            };

export const spellFace: NonNullable<MtgCardDef['spellFace']> = {
                name: 'Ancestral Recall', types: ['instant'], manaCost: 'U',
                text: 'Target player draws three cards.',
                validateTargets: (state, targets) =>
                    targets.length === 1 && state.players.includes(targets[0]!)
                        ? true : 'Ancestral Recall requires one target player.',
                resolveEffect: (_state, _instance, _controllerId, targets) =>
                    [{ type: 'DRAW_CARD', payload: { playerId: targets[0]!, count: 3 } }],
            };
