import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { enterBattlefield, postChoice } from '../../utils.js';

export const show_and_tell = {
            id: 'show_and_tell', name: 'Show and Tell', types: ['sorcery'], manaCost: '2U',
            text: 'Each player may put an artifact, creature, enchantment, or land card from their hand onto the battlefield.',
            resolveEffect: (state, instance, _controllerId, _targets) =>
                state.players.flatMap(p =>
                    (state.fields.hand[p] || []).some(c => {
                        const b = getCardBehavior(getMtgDsl(), c);
                        return ['artifact', 'creature', 'enchantment', 'land'].some(t => b.types.includes(t));
                    })
                        ? postChoice(state, choiceTemplateId('show_and_tell', 'reveal'), p, {}, `${instance.id}_${p}`)
                        : []),
            choices: {
                reveal: {
                    name: 'Show and Tell: put an artifact, creature, enchantment, or land from your hand onto the battlefield? (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { card: <hand card id> } or { card: null }.';
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in your hand.`;
                        const b = getCardBehavior(getMtgDsl(), card);
                        return ['artifact', 'creature', 'enchantment', 'land'].some(x => b.types.includes(x))
                            ? true : `'${card.name}' is not a permanent card.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        if (!t) return [];
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        return card ? enterBattlefield(state, card, chooserId) : [];
                    },
                },
            },
        } satisfies MtgCardDef;
