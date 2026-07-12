/** Bespoke hooks for inti_seneschal — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, impulseExile, postChoice, registerModifier } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                rally: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        if (((action.payload?.attackerIds as string[] | undefined) ?? []).length === 0) return [];
                        return postChoice(state, choiceTemplateId('inti_seneschal', 'pump'), controller, {}, index);
                    },
                },
                // "Whenever you discard ONE OR MORE cards, exile THE TOP card"
                // (fixed output — CR 603.2a): coalesce so a multi-card discard
                // exiles one card, not one per card. Fires if any discard in the
                // batch was the controller's.
                surge: {
                    on: 'DISCARD_CARD',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        if (!batch.some(a => a.payload?.playerId === controller)) return [];
                        const top = (state.fields.deck[controller] || [])[0];
                        return top ? impulseExile(state, top.id, controller) : [];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                pump: {
                    name: 'Inti: discard a card to pump a target attacker (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = answer as { discard?: unknown; target?: unknown };
                        if (a.discard === null || a.discard === undefined) return true; // decline
                        if (typeof a.discard !== 'string' || !(state.fields.hand[chooserId] || []).some(c => c.id === a.discard)) {
                            return `'${String(a.discard)}' is not a card in your hand.`;
                        }
                        if (typeof a.target !== 'string') return 'Discarding requires a target attacking creature.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, a.target);
                        return loc && loc.fieldName === 'battlefield' && (loc.entity as MtgCardInstance).counters?.attacking
                            ? true : `'${a.target}' is not an attacking creature.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const a = answer as { discard?: string | null; target?: string };
                        if (!a.discard || !a.target) return [];
                        return [
                            { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: a.discard } },
                            modifyEntityCounter({ entityId: a.target, counterKey: 'plus1', operation: 'add', value: 1 }),
                            ...registerModifier(state, { key: 'inti_trample', sourceTemplateId: 'inti_seneschal', sourceInstanceId: a.target, targetId: a.target }),
                        ];
                    },
                },
            };
