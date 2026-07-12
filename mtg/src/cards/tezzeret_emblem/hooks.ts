/** Bespoke hooks for tezzeret_emblem — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { isCreatureNow, postChoice, registerModifier } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                animus: {
                    on: 'COMBAT_BEGAN',
                    handle: (state, self, action, index) => {
                        const owner = (self as MtgCardInstance).owner as string | undefined;
                        if (!owner || action.payload?.playerId !== owner) return [];
                        if (!(state.fields.battlefield[owner] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('artifact'))) return [];
                        return postChoice(state, choiceTemplateId('tezzeret_emblem', 'aim'), owner, {}, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                aim: {
                    name: 'Tezzeret emblem: three +1/+1 counters on which artifact you control?',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <artifact you control> }.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        return perm && getCardBehavior(getMtgDsl(), perm).types.includes('artifact')
                            ? true : `'${t}' is not an artifact you control.`;
                    },
                    resolveChoice: (state, _choice, answer, _chooserId) => {
                        const t = (answer as { target: string }).target;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const actions: GameAction[] = [
                            modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 3 }),
                        ];
                        if (!isCreatureNow(state, loc.entity as MtgCardInstance)) {
                            actions.push(...registerModifier(state, { key: 'roboticize', sourceTemplateId: 'tezzeret_emblem', sourceInstanceId: t, targetId: t }));
                        }
                        return actions;
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                roboticize: {
                    modifyTypes: (types: string[]) => types.includes('creature') ? types : [...types, 'creature'],
                    modifySubtypes: (subtypes: string[]) => subtypes.includes('Robot') ? subtypes : ['Robot', ...subtypes],
                    calculatePower: () => 0,
                    calculateToughness: () => 0,
                },
            };
