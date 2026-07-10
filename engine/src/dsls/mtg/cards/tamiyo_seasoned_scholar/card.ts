import { addEffect, addModifier, findEntity, getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { mintFromSeq } from '../../../shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { cardColors, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const tamiyo_seasoned_scholar = {
            id: 'tamiyo_seasoned_scholar', name: 'Tamiyo, Seasoned Scholar', types: ['planeswalker'],
            text: '+2: Until your next turn, attackers against you get -1/-0. −3: Return target instant or sorcery card from your graveyard to your hand. If it\'s a green card, add one mana of any color. −7: Draw cards equal to half your library, rounded up. You get an emblem with "You have no maximum hand size."',
            supertypes: ['Legendary'], subtypes: ['Tamiyo'], loyalty: 2,
            abilities: {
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
            },
            triggers: {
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
            },
            modifiers: {
                deterred: { calculatePower: (b) => b - 1 },
            },
        } satisfies MtgCardDef;
