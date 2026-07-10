import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { exileAndReturnTransformed, postChoice } from '../../utils.js';

export const jace_vryns_prodigy = {
            id: 'jace_vryns_prodigy', name: "Jace, Vryn's Prodigy", types: ['creature'], manaCost: '1U',
            text: '{T}: Draw a card, then discard a card. If there are five or more cards in your graveyard, exile Jace, then return him transformed. // Jace, Telepath Unbound.',
            supertypes: ['Legendary'], subtypes: ['Human', 'Wizard'], power: 0, toughness: 2,
            abilities: {
                study: {
                    name: 'Jace: loot (and maybe ascend)', tapCost: true,
                    resolveEffect: (state, instance, controllerId, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: controllerId } },
                        ...postChoice(state, choiceTemplateId('jace_vryns_prodigy', 'toss'), controllerId, { jace: instance.counters!.source as string }, instance.id),
                    ],
                },
            },
            choices: {
                toss: {
                    name: 'Jace: discard a card',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { discard?: unknown })?.discard;
                        if ((state.fields.hand[chooserId] || []).length === 0) return t == null ? true : 'Hand is empty.';
                        return typeof t === 'string' && (state.fields.hand[chooserId] || []).some(c => c.id === t)
                            ? true : 'Answer must be { discard: <hand card id> }.';
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { discard?: string | null }).discard;
                        const actions: GameAction[] = t
                            ? [{ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: t } }] : [];
                        // "If five or more cards in your graveyard" — checked
                        // after the discard lands (this snapshot + the discard).
                        const jaceId = choice.counters!.jace as string;
                        const gyAfter = (state.fields.graveyard[chooserId] || []).length + (t ? 1 : 0);
                        if (gyAfter >= 5 && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, jaceId)?.fieldName === 'battlefield') {
                            actions.push(...exileAndReturnTransformed(state, jaceId, 'jace_telepath_unbound', chooserId));
                        }
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
