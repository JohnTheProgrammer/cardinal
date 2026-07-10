import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { enterBattlefield, postChoice } from '../../utils.js';

export const exhume = {
            id: 'exhume', name: 'Exhume', types: ['sorcery'], manaCost: '1B',
            text: 'Each player puts a creature card from their graveyard onto the battlefield.',
            resolveEffect: (state, instance, _controllerId, _targets) =>
                state.players.flatMap(p =>
                    (state.fields.graveyard[p] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
                        ? postChoice(state, choiceTemplateId('exhume', 'raise'), p, {}, `${instance.id}_${p}`)
                        : []),
            choices: {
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
            },
        } satisfies MtgCardDef;
