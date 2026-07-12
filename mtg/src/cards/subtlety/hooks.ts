/** Bespoke hooks for subtlety — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice } from '../../utils.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                deflect: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const anySpell = state.fields.stack.some(c => {
                            const types = getCardBehavior(getMtgDsl(), c).types;
                            return (types.includes('creature') || types.includes('planeswalker')) && c.counters?.targetsPending !== true;
                        });
                        if (!anySpell) return [];
                        return postChoice(state, choiceTemplateId('subtlety', 'aim'), controller, {}, index);
                    },
                },
                evoke_sac: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self) !== 'evoke') return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('subtlety', 'sacrifice'), self.id, controller, [], index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                aim: {
                    name: 'Subtlety: choose up to one target creature or planeswalker spell',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true; // up to one
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        const spell = state.fields.stack.find(c => c.id === t);
                        if (!spell) return `'${t}' is not on the stack.`;
                        const types = getCardBehavior(getMtgDsl(), spell).types;
                        return (types.includes('creature') || types.includes('planeswalker'))
                            ? true : `'${spell.name}' is not a creature or planeswalker spell.`;
                    },
                    resolveChoice: (state, _choice, answer, _chooserId) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return [];
                        const spell = state.fields.stack.find(c => c.id === t);
                        if (!spell) return [];
                        const owner = (spell.owner as string | undefined) ?? (spell.counters?.controller as string);
                        return postChoice(state, choiceTemplateId('subtlety', 'tuck'), owner, { spell: t }, t);
                    },
                },
                tuck: {
                    name: 'Subtlety: put your spell on the top or bottom of your library',
                    // Authored enumeration (batch-5 pool sweep, task #6): the answer
                    // key is not soup-brewable — latent-unanswerable until enumerated.
                    enumerateAnswers: (state) =>
                        [{ target: null }, ...state.fields.stack.map(c => ({ target: c.id }))],
                    validateAnswer: (_state, _choice, answer) => {
                        const w = (answer as { where?: unknown })?.where;
                        return w === 'top' || w === 'bottom' ? true : "Answer must be { where: 'top' | 'bottom' }.";
                    },
                    resolveChoice: (state, choice, answer) => {
                        const t = choice.counters!.spell as string;
                        if (!state.fields.stack.some(c => c.id === t)) return [];
                        const top = (answer as { where: string }).where === 'top';
                        return [{ type: 'SPELL_COUNTERED', payload: { targetId: t, toZone: 'deck', ...(top ? { toIndex: 0 } : {}) } }];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                sacrifice: {
                    activated: false,
                    name: 'Evoke: sacrifice this creature',
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: source, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            };
