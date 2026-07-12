/** Bespoke hooks for soul_guide_lantern — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                cleanse: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const anyCard = state.players.some(p => (state.fields.graveyard[p] || []).length > 0);
                        if (!anyCard) return [];
                        return postChoice(state, choiceTemplateId('soul_guide_lantern', 'exile'), controller, {}, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                exile: {
                    name: 'Soul-Guide Lantern: exile which card from a graveyard?',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (typeof t !== 'string') return 'Answer must be { card: <graveyard card id> }.';
                        return state.players.some(p => (state.fields.graveyard[p] || []).some(c => c.id === t))
                            ? true : `'${t}' is not in a graveyard.`;
                    },
                    resolveChoice: (state, _choice, answer) => {
                        const t = (answer as { card: string }).card;
                        for (const p of state.players) {
                            const card = (state.fields.graveyard[p] || []).find(c => c.id === t);
                            if (card) return [moveEntity({ entityId: t, toField: 'exile', toPlayerId: (card.owner as string | undefined) ?? p })];
                        }
                        return [];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                purge: {
                    name: 'Soul-Guide Lantern: exile each opponent\'s graveyard', tapCost: true, sacrificeSourceCost: true,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        state.players.filter(p => p !== controllerId).flatMap(p =>
                            (state.fields.graveyard[p] || []).map(c => moveEntity({ entityId: c.id, toField: 'exile', toPlayerId: (c.owner as string | undefined) ?? p }))),
                },
                cantrip: {
                    name: 'Soul-Guide Lantern: draw a card', manaCost: '1', tapCost: true, sacrificeSourceCost: true,
                    resolveEffect: (_state, instance, _c, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: instance.counters!.controller as string } },
                    ],
                },
            };
