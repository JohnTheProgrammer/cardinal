/** Bespoke hooks for smugglers_copter — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice, registerModifier } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                crew: {
                    name: "Crew 1", costComponents: { tapCreatures: { totalPower: 1 } },
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters!.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? registerModifier(state, { key: 'crewed', sourceTemplateId: 'smugglers_copter', sourceInstanceId: source, targetId: source })
                            : [];
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                crewed: { untilEndOfTurn: true, modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'] },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                looter: {
                    on: ['DECLARE_ATTACKERS', 'DECLARE_BLOCKERS'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const attackers = (action.payload?.attackerIds as string[] | undefined) ?? [];
                        const blocks = (action.payload?.blocks as { blockerId: string }[] | undefined) ?? [];
                        if (!attackers.includes(self.id) && !blocks.some(b => b.blockerId === self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || (state.fields.deck[controller] || []).length === 0) return [];
                        return postChoice(state, choiceTemplateId('smugglers_copter', 'loot'), controller, {}, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                loot: {
                    name: "Smuggler's Copter: draw a card? (then discard one)",
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = answer as { draw?: unknown; discard?: unknown };
                        if (a.draw === false) return true;
                        if (a.draw !== true) return 'Answer must be { draw: false } or { draw: true, discard: <hand card id after draw — name any current hand card or the drawn one> }.';
                        return true;
                    },
                    // Draw-then-discard needs the drawn card visible before the
                    // discard pick: two-step — this choice draws, then posts the
                    // shared discard pick.
                    resolveChoice: (state, choice, answer, chooserId) => {
                        if (!(answer as { draw: boolean }).draw) return [];
                        return [
                            { type: 'DRAW_CARD', payload: { playerId: chooserId } },
                            ...postChoice(state, choiceTemplateId('smugglers_copter', 'stash'), chooserId, {}, choice.id),
                        ];
                    },
                },
                stash: {
                    name: "Smuggler's Copter: discard a card",
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { discard?: unknown })?.discard;
                        if ((state.fields.hand[chooserId] || []).length === 0) return t === null || t === undefined ? true : 'Hand is empty.';
                        return typeof t === 'string' && (state.fields.hand[chooserId] || []).some(c => c.id === t)
                            ? true : 'Answer must be { discard: <hand card id> }.';
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => {
                        const t = (answer as { discard?: string | null }).discard;
                        return t ? [{ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: t } } as GameAction] : [];
                    },
                },
            };
