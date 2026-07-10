import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';
import { domainOf } from '../shared/builders.js';

/** Territorial Kavu — domain star/star (layer-7a CDA counting basic
         *  land types among your lands, Cathar-count precedent) + a modal
         *  attack trigger (loot, or exile up to one card from a graveyard). */
export const territorial_kavu = {
            id: 'territorial_kavu', name: 'Territorial Kavu', types: ['creature'], manaCost: 'RG',
            text: "Domain — Territorial Kavu's power and toughness are each equal to the number of basic land types among lands you control. Whenever this creature attacks, choose one — • Discard a card. If you do, draw a card. • Exile up to one target card from a graveyard.",
            subtypes: ['Kavu'], colors: ['R', 'G'], power: 0, toughness: 0,
            staticAbilities: ['kavu_domain'],
            modifiers: {
                kavu_domain: {
                    layer: '7a',
                    calculatePower: (_base, state, target) => domainOf(state, target),
                    calculateToughness: (_base, state, target) => domainOf(state, target),
                },
            },
            triggers: {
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
            },
            choices: {
                marauder: {
                    name: 'Territorial Kavu attacks: choose one — discard then draw, or exile a card from a graveyard',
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
            },
        } satisfies MtgCardDef;
