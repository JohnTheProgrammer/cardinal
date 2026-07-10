import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { postChoice, putWithHasteAndDoom } from '../../utils.js';

export const through_the_breach = {
            id: 'through_the_breach', name: 'Through the Breach', types: ['instant'], manaCost: '4R',
            subtypes: ['Arcane'],
            text: 'You may put a creature card from your hand onto the battlefield. That creature gains haste. Sacrifice that creature at the beginning of the next end step. (Splice onto Arcane is vacuous in this pool — no other Arcane spells exist.)',
            resolveEffect: (state, instance, controllerId, _targets) =>
                (state.fields.hand[controllerId] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
                    ? postChoice(state, choiceTemplateId('through_the_breach', 'pick'), controllerId, {}, instance.id)
                    : [],
            choices: {
                pick: {
                    name: 'Through the Breach: choose a creature card from your hand (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { card: <hand creature id> } or { card: null }.';
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        return card && getCardBehavior(getMtgDsl(), card).types.includes('creature')
                            ? true : `'${t}' is not a creature card in your hand.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        if (!t) return [];
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        return card ? putWithHasteAndDoom(state, card, chooserId, 'through_the_breach') : [];
                    },
                },
            },
            modifiers: {
                rush_haste: { grantKeywords: ['haste'], untilEndOfTurn: true },
            },
            triggers: {
                doom: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, _index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: self.id, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            },
        } satisfies MtgCardDef;
