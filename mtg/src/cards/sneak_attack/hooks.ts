/** Bespoke hooks for sneak_attack — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { postChoice, putWithHasteAndDoom } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                sneak: {
                    name: 'Sneak Attack: put a creature from hand onto the battlefield (hasty, doomed)', manaCost: 'R',
                    resolveEffect: (state, instance, _c, _targets) =>
                        postChoice(state, choiceTemplateId('sneak_attack', 'pick'),
                            instance.counters!.controller as string, {}, instance.id),
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                pick: {
                    name: 'Sneak Attack: choose a creature card from your hand (or decline)',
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
                        return card ? putWithHasteAndDoom(state, card, chooserId, 'sneak_attack') : [];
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
