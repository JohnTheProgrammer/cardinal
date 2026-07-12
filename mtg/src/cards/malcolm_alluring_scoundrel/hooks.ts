/** Bespoke hooks for malcolm_alluring_scoundrel — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice, stampGrantedCast } from '../../utils.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

 // Flash
export const triggers: NonNullable<MtgCardDef['triggers']> = {
                serenade: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (action.payload?.sourceId !== self.id || action.payload?.combat !== true) return [];
                        if (!state.players.includes(action.payload?.targetId as string)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('malcolm_alluring_scoundrel', 'verse'), self.id, controller, [], index);
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                verse: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const src = instance.counters?.source as string;
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, src);
                        return [
                            ...(loc && loc.fieldName === 'battlefield'
                                ? [modifyEntityCounter({ entityId: src, counterKey: 'chorus', operation: 'add', value: 1 })] : []),
                            { type: 'DRAW_CARD', payload: { playerId: controller } },
                            ...postChoice(state, choiceTemplateId('malcolm_alluring_scoundrel', 'toss'), controller, { malcolm: src }, instance.id),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                toss: {
                    name: 'Malcolm: discard a card (free cast at four chorus counters)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) {
                            return (state.fields.hand[chooserId] || []).length === 0 ? true : 'You must discard a card.';
                        }
                        if (typeof t !== 'string') return 'Answer must be { card: <hand card id> }.';
                        return (state.fields.hand[chooserId] || []).some(c => c.id === t) ? true : `'${t}' is not in your hand.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        if (!t) return [];
                        const malcolm = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, choice.counters!.malcolm as string);
                        // The counter just added lands before this resolution —
                        // read the live total.
                        const chorus = ((malcolm?.entity as MtgCardInstance | undefined)?.counters?.chorus as number | undefined) ?? 0;
                        return [
                            { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: t } },
                            ...(chorus >= 4 ? stampGrantedCast(t, '0', state.turnState.turnNumber) : []),
                        ];
                    },
                },
            };
