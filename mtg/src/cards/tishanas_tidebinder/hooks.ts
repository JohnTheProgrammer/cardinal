/** Bespoke hooks for tishanas_tidebinder — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter, removeEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

 // Flash
export const triggers: NonNullable<MtgCardDef['triggers']> = {
                clamp: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('tishanas_tidebinder', 'aim'), controller, { binder: self.id }, index);
                    },
                },
                unclamp: {
                    on: 'LEFT_BATTLEFIELD',
                    looksBack: true,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const silenced = (self as MtgCardInstance).counters?.silenced as string | undefined;
                        if (!silenced) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, silenced);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [modifyEntityCounter({ entityId: silenced, counterKey: 'abilitiesLost', operation: 'set', value: false })];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                aim: {
                    name: "Tishana's Tidebinder: counter up to one activated or triggered ability",
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true; // up to one
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        const obj = state.fields.stack.find(c => c.id === t);
                        return obj && getCardBehavior(getMtgDsl(), obj).types.includes('ability')
                            ? true : `'${t}' is not an ability on the stack.`;
                    },
                    resolveChoice: (state, choice, answer) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return [];
                        const obj = state.fields.stack.find(c => c.id === t);
                        if (!obj) return [];
                        const actions: GameAction[] = [removeEntity({ entityId: t })];
                        const srcId = obj.counters?.source as string | undefined;
                        const srcLoc = srcId ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, srcId) : null;
                        if (srcLoc && srcLoc.fieldName === 'battlefield') {
                            const types = getCardBehavior(getMtgDsl(), srcLoc.entity as MtgCardInstance).types;
                            if (types.includes('artifact') || types.includes('creature') || types.includes('planeswalker')) {
                                actions.push(modifyEntityCounter({ entityId: srcId!, counterKey: 'abilitiesLost', operation: 'set', value: true }));
                                actions.push(modifyEntityCounter({ entityId: choice.counters!.binder as string, counterKey: 'silenced', operation: 'set', value: srcId! }));
                            }
                        }
                        return actions;
                    },
                },
            };
