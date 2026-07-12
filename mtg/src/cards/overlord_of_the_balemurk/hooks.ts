/** Bespoke hooks for overlord_of_the_balemurk — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameState } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                dredge: {
                    on: ['PERMANENT_ENTERED', 'DECLARE_ATTACKERS'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (action.type === 'PERMANENT_ENTERED' && (action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (action.type === 'DECLARE_ATTACKERS' && !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        // Window offset by 4·index (spec §4.1a): sibling dredge
                        // firings off ONE event (two Balemurks attacking) must mill
                        // DISTINCT top-four windows, not the same four (which would
                        // fizzle the second mill). Mirrors Abhorrent Oculus's 2·index.
                        const top = (state.fields.deck[controller] || []).slice(4 * index, 4 * index + 4);
                        return [
                            ...top.map(c => moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: controller })),
                            ...postChoice(state, choiceTemplateId('overlord_of_the_balemurk', 'reclaim'), controller, {}, index),
                        ];
                    },
                },
                impend: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self as MtgCardInstance) !== 'impending') return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'time', operation: 'set', value: 5 })];
                    },
                },
                tick: {
                    on: 'END_STEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const t = (self.counters?.time as number | undefined) ?? 0;
                        return t > 0 ? [modifyEntityCounter({ entityId: self.id, counterKey: 'time', operation: 'add', value: -1 })] : [];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                reclaim: {
                    name: 'Overlord of the Balemurk: return a non-Avatar creature or planeswalker from your graveyard? (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { card } or { card: null }.';
                        const card = (state.fields.graveyard[chooserId] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in your graveyard.`;
                        const b = getCardBehavior(getMtgDsl(), card);
                        const ok = (b.types.includes('creature') && !(b.subtypes ?? []).includes('Avatar')) || b.types.includes('planeswalker');
                        return ok ? true : `'${card.name}' is not a non-Avatar creature or planeswalker card.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        if (!t) return [];
                        const card = (state.fields.graveyard[chooserId] || []).find(c => c.id === t);
                        return card ? [moveEntity({ entityId: t, toField: 'hand', toPlayerId: chooserId })] : [];
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                impending_shell: {
                    modifyTypes: (types: string[], _s: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance) =>
                        ((target.counters?.time as number | undefined) ?? 0) > 0 ? types.filter(t => t !== 'creature') : types,
                },
            };
