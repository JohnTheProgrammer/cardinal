/** Bespoke hooks for through_the_breach — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { postChoice, putWithHasteAndDoom } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) =>
                (state.fields.hand[controllerId] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
                    ? postChoice(state, choiceTemplateId('through_the_breach', 'pick'), controllerId, {}, instance.id)
                    : [];

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                doom: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, _index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: self.id, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            };
