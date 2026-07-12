/** Bespoke hooks for flash — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, planAndPay, postChoice, reduceGeneric } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) =>
                (state.fields.hand[controllerId] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
                    ? postChoice(state, choiceTemplateId('flash', 'sneak'), controllerId, {}, instance.id)
                    : [];

export const choices: NonNullable<MtgCardDef['choices']> = {
                sneak: {
                    name: 'Flash: put a creature from your hand onto the battlefield?',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true; // "may"
                        if (typeof t !== 'string') return 'Answer must be { card } or { card: null }.';
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        return card && getCardBehavior(getMtgDsl(), card).types.includes('creature')
                            ? true : `'${t}' is not a creature card in your hand.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        if (!t) return [];
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        if (!card) return [];
                        const cost = reduceGeneric(getCardBehavior(getMtgDsl(), card).manaCost ?? '', 2);
                        return [
                            ...enterBattlefield(state, card, chooserId),
                            ...postChoice(state, choiceTemplateId('flash', 'keep'), chooserId, { creature: t, cost }, t),
                        ];
                    },
                },
                keep: {
                    name: "Flash: pay the creature's cost minus {2}, or sacrifice it",
                    validateAnswer: (state, choice, answer, chooserId) => {
                        if (typeof (answer as { pay?: unknown })?.pay !== 'boolean') return 'Answer must be { pay: boolean }.';
                        if ((answer as { pay: boolean }).pay) {
                            const cost = choice.counters!.cost as string;
                            if (planAndPay(state, chooserId, cost) === null) {
                                return `Cannot pay {${cost}} (floating + untapped sources).`;
                            }
                        }
                        return true;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        if ((answer as { pay: boolean }).pay) {
                            return planAndPay(state, chooserId, choice.counters!.cost as string)!;
                        }
                        const t = choice.counters!.creature as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: t, toZone: 'graveyard', controllerId: chooserId, permanentType: 'creature' } }];
                    },
                },
            };
