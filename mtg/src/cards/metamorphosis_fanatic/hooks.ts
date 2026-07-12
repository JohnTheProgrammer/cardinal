/** Bespoke hooks for metamorphosis_fanatic — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, postChoice } from '../../utils.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                miracle: {
                    name: 'Miracle {1}{B}',
                    available: (state, card) => (card.counters?.castWindow as number | undefined) === state.turnState.turnNumber
                        ? true : 'Miracle is only available when its trigger resolves.',
                    cost: { mana: '1B' },
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                raise: {
                    on: 'PERMANENT_ENTERED',
                    handle: (state, self, action) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const hasCorpse = (state.fields.graveyard[controller] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'));
                        if (!hasCorpse) return []; // "up to one" — nothing to return, no choice
                        return postChoice(state, choiceTemplateId('metamorphosis_fanatic', 'raise'), controller, {}, self.id);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                raise: {
                    name: 'Metamorphosis Fanatic: return a creature card from your graveyard with a lifelink counter? (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = answer as { decline?: boolean; card?: unknown };
                        if (a.decline === true) return true;
                        if (typeof a.card !== 'string') return 'Answer { card: <your graveyard creature id> } or { decline: true }.';
                        const c = (state.fields.graveyard[chooserId] || []).find(x => x.id === a.card);
                        return c && getCardBehavior(getMtgDsl(), c).types.includes('creature') ? true : `'${a.card}' is not a creature card in your graveyard.`;
                    },
                    enumerateAnswers: (state, choice) => {
                        const ch = choice.counters?.chooser as string;
                        return [{ decline: true },
                            ...(state.fields.graveyard[ch] || []).filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature')).map(c => ({ card: c.id }))];
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const a = answer as { decline?: boolean; card?: string };
                        if (a.decline === true || !a.card) return [];
                        const card = (state.fields.graveyard[chooserId] || []).find(x => x.id === a.card);
                        if (!card) return [];
                        return [
                            ...enterBattlefield(state, card, chooserId),
                            modifyEntityCounter({ entityId: card.id, counterKey: 'lifelinkCounter', operation: 'set', value: true }),
                        ];
                    },
                },
            };
