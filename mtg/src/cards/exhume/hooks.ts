/** Bespoke hooks for exhume — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { enterBattlefield, postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _controllerId, _targets) =>
                state.players.flatMap(p =>
                    (state.fields.graveyard[p] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
                        ? postChoice(state, choiceTemplateId('exhume', 'raise'), p, {}, `${instance.id}_${p}`)
                        : []);

export const choices: NonNullable<MtgCardDef['choices']> = {
                raise: {
                    name: 'Exhume: put a creature card from your graveyard onto the battlefield',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (typeof t !== 'string') return 'Answer must be { card: <graveyard creature card id> }.';
                        const card = (state.fields.graveyard[chooserId] || []).find(c => c.id === t);
                        if (!card || !getCardBehavior(getMtgDsl(), card).types.includes('creature')) {
                            return `'${t}' is not a creature card in your graveyard.`;
                        }
                        return true;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const card = (state.fields.graveyard[chooserId] || []).find(c => c.id === (answer as { card: string }).card);
                        return card ? enterBattlefield(state, card, chooserId) : [];
                    },
                },
            };
