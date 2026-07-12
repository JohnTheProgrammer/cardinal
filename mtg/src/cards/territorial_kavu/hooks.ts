/** Bespoke hooks for territorial_kavu — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';
import { domainOf } from '../shared/builders.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                kavu_domain: {
                    layer: '7a',
                    calculatePower: (_base, state, target) => domainOf(state, target),
                    calculateToughness: (_base, state, target) => domainOf(state, target),
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                marauder: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        return postChoice(state, choiceTemplateId('territorial_kavu', 'marauder'), controller, {}, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                marauder: {
                    name: 'Territorial Kavu attacks: choose one — discard then draw, or exile a card from a graveyard',
                    // Authored enumeration (batch-5 pool sweep, task #6): the
                    // answer key is not soup-brewable — the choice was latent-
                    // unanswerable at the seat until enumerated here.
                    enumerateAnswers: (state, _choice, chooser) => {
                        const out: unknown[] = [];
                        for (const c of state.fields.hand[chooser] || []) out.push({ mode: 'loot', discard: c.id });
                        if ((state.fields.hand[chooser] || []).length === 0) out.push({ mode: 'loot' });
                        out.push({ mode: 'exile' }); // "up to one" — may exile none
                        for (const pid of state.players) {
                            for (const c of state.fields.graveyard[pid] || []) out.push({ mode: 'exile', card: c.id });
                        }
                        return out;
                    },
                    validateAnswer: (state, _choice, answer, chooser) => {
                        const a = answer as { mode?: unknown; discard?: unknown; card?: unknown };
                        if (a?.mode === 'loot') {
                            const hand = state.fields.hand[chooser] || [];
                            if (hand.length === 0) return a.discard == null ? true : 'No cards to discard.';
                            return typeof a.discard === 'string' && hand.some(c => c.id === a.discard)
                                ? true : 'Loot mode needs { mode:"loot", discard:<a hand card id> }.';
                        }
                        if (a?.mode === 'exile') {
                            if (a.card == null) return true; // "up to one" — may exile none
                            return typeof a.card === 'string'
                                && state.players.some(p => (state.fields.graveyard[p] || []).some(c => c.id === a.card))
                                ? true : `'${String(a.card)}' is not a card in a graveyard.`;
                        }
                        return 'Answer must be { mode:"loot", discard } or { mode:"exile", card }.';
                    },
                    resolveChoice: (state, _choice, answer, chooser) => {
                        const a = answer as { mode: string; discard?: string | null; card?: string | null };
                        if (a.mode === 'loot') {
                            return a.discard && (state.fields.hand[chooser] || []).some(c => c.id === a.discard)
                                ? [
                                    { type: 'DISCARD_CARD', payload: { playerId: chooser, cardId: a.discard } },
                                    { type: 'DRAW_CARD', payload: { playerId: chooser } },
                                ]
                                : [];
                        }
                        if (a.card) {
                            const owner = state.players.find(p => (state.fields.graveyard[p] || []).some(c => c.id === a.card));
                            if (owner) return [moveEntity({ entityId: a.card, toField: 'exile', toPlayerId: owner })];
                        }
                        return [];
                    },
                },
            };
