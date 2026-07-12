/** Bespoke hooks for tamiyo_seasoned_scholar — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, addModifier, findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { cardColors, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                discourage: {
                    name: 'Tamiyo +2: attackers against you get -1/-0 until your next turn', loyaltyCost: 2,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const source = instance.counters!.source as string;
                        const { base: seq, bump } = mintFromSeq(state);
                        // "Until your next turn": stamp expiresAfterTurn so the
                        // end-of-turn cleanup sweep retires the trigger row after
                        // the intervening turn (mirrors The One Ring's shelter).
                        // addTrigger drops counters, so add the trigger-kind row
                        // directly via addEffect to carry the expiry stamp.
                        return [bump, addEffect({ effect: {
                            instanceId: `discourage_${source}_${seq}`,
                            sourceInstanceId: source, sourceTemplateId: 'tamiyo_seasoned_scholar',
                            kind: 'trigger', key: 'discourage', order: 0,
                            counters: { expiresAfterTurn: state.turnState.turnNumber + 1 },
                        } })];
                    },
                },
                recall: {
                    name: 'Tamiyo −3: return an instant or sorcery to hand', loyaltyCost: -3,
                    validateTargets: (state, targets, casterId) => {
                        const card = targets.length === 1 ? (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]) : undefined;
                        if (!card) return 'Target an instant or sorcery in your graveyard.';
                        const b = getCardBehavior(getMtgDsl(), card);
                        return b.types.includes('instant') || b.types.includes('sorcery')
                            ? true : `'${card.name}' is not an instant or sorcery.`;
                    },
                    resolveEffect: (state, _instance, controllerId, targets) => {
                        const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === targets[0]);
                        if (!card) return [];
                        const actions: GameAction[] = [moveEntity({ entityId: card.id, toField: 'hand', toPlayerId: controllerId })];
                        if (cardColors(getCardBehavior(getMtgDsl(), card)).includes('G')) {
                            actions.push(...postChoice(state, choiceTemplateId('the_legend_of_roku', 'attune'), controllerId, {}, card.id));
                        }
                        return actions;
                    },
                },
                revelation: {
                    name: 'Tamiyo −7: draw half your library + the no-max-hand emblem', loyaltyCost: -7,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const n = Math.ceil((state.fields.deck[controllerId] || []).length / 2);
                        const { base: seq, bump } = mintFromSeq(state);
                        // The emblem: a PERMANENT player-anchored permission
                        // row (alwaysLiveAnchors; no expiry) — the cleanup
                        // step's hand-size check honors it.
                        const emblem: GameAction[] = [bump, addEffect({ effect: {
                            instanceId: `no_max_hand_${controllerId}_${seq}`,
                            sourceInstanceId: instance.counters!.source as string,
                            sourceTemplateId: 'tamiyo_seasoned_scholar',
                            kind: 'permission', key: 'no_max_hand', order: 0,
                            targetId: controllerId,
                        } })];
                        return n > 0
                            ? [...emblem, { type: 'DRAW_CARD', payload: { playerId: controllerId, ...(n > 1 ? { count: n } : {}) } }]
                            : emblem;
                    },
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                discourage: {
                    on: 'DECLARE_ATTACKERS',
                    dynamicOnly: true,
                    handle: (state, self, action, _index) => {
                        const walkerLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        const me = walkerLoc?.playerId;
                        if (!me || action.playerId === me) return [];
                        const attackers = (action.payload?.attackerIds as string[] | undefined) ?? [];
                        if (attackers.length === 0) return [];
                        const { base: seq, bump } = mintFromSeq(state, attackers.length);
                        return [bump, ...attackers.map((a, i) => addModifier({ modifier: {
                            instanceId: `deter_${a}_${seq + i}`,
                            sourceInstanceId: self.id, sourceTemplateId: 'tamiyo_seasoned_scholar',
                            modifierKey: 'deterred', layer: 0, targetId: a,
                            counters: { untilEndOfTurn: true },
                        } }))];
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                deterred: { calculatePower: (b) => b - 1 },
            };
