/** Bespoke hooks for kaito_bane_of_nightmares — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter, revealEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { mintEmblem, postChoice, targetCreature } from '../../utils.js';
import { surveil_bin } from '../surveil_bin/card.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                kaito_creature: {
                    aura: true, layer: '7b',
                    modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
                    modifySubtypes: (subtypes) => subtypes.includes('Ninja') ? subtypes : [...subtypes, 'Ninja'],
                    calculatePower: () => 3,
                    calculateToughness: () => 4,
                    grantKeywords: ['hexproof'],
                    // The whole CDA is gated here (Krang rule: no live-type reads —
                    // only the active player and the loyalty counter): Kaito's own
                    // turn, loyalty ≥ 1. Off-condition → a plain planeswalker.
                    matchTarget: (state, source, target) => {
                        if (target.id !== source.id) return false;
                        const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        if (!ctrl || state.turnState.activePlayerId !== ctrl) return false;
                        return ((target.counters?.loyalty as number | undefined) ?? 0) >= 1;
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                emblem: {
                    name: 'Kaito +1: Ninja anthem emblem',
                    loyaltyCost: 1,
                    resolveEffect: (state, _instance, controllerId) =>
                        mintEmblem(state, controllerId, 'kaito_emblem'),
                },
                surveil_draw: {
                    name: 'Kaito 0: surveil 2, then draw per opponent who lost life',
                    loyaltyCost: 0,
                    resolveEffect: (state, instance, controllerId) => {
                        const draw = state.players.filter(p => p !== controllerId
                            && (state.counters.life_lost_this_turn[p] ?? 0) > 0).length;
                        const n = Math.min(2, (state.fields.deck[controllerId] || []).length);
                        if (n === 0) {
                            return draw > 0 ? [{ type: 'DRAW_CARD', payload: { playerId: controllerId, count: draw } }] : [];
                        }
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: n, toPlayers: [controllerId] }),
                            ...postChoice(state, choiceTemplateId('kaito_bane_of_nightmares', 'surveil'), controllerId, { n, draw }, instance.id),
                        ];
                    },
                },
                tap_stun: {
                    name: 'Kaito −2: tap and double-stun a creature',
                    loyaltyCost: -2,
                    validateTargets: targetCreature('target creature'),
                    resolveEffect: (state, _instance, _controllerId, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [
                            modifyEntityCounter({ entityId: targets[0]!, counterKey: 'tapped', operation: 'set', value: true }),
                            modifyEntityCounter({ entityId: targets[0]!, counterKey: 'stun', operation: 'add', value: 2 }),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                // Surveil 2 with the "then draw" rider. The surveil itself reuses
                // the shared surveil_bin partition logic (single source of truth —
                // delegated, not copied). The draw is folded into the continuation
                // because it MUST follow the surveil (it reads the post-surveil top
                // of library; order matters). We can't post surveil_bin directly —
                // it carries no draw rider and is out of this card's edit scope — so
                // this thin wrapper appends the draw on top of its resolution. Keyed
                // 'surveil' (not 'surveil_draw') — the ability already owns that key
                // and abilities/choices share the lift namespace.
                surveil: {
                    name: 'Kaito: surveil 2 (bin some, order the rest on top), then draw',
                    validateAnswer: (state, choice, answer, chooserId) =>
                        surveil_bin.validateAnswer(state, choice, answer, chooserId),
                    // Delegate the partition enumeration to the shared surveil_bin def
                    // (single source of truth — the draw rider is folded in at resolve).
                    enumerateAnswers: (state, choice, chooserId) =>
                        surveil_bin.enumerateAnswers!(state, choice, chooserId),
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const draw = (choice.counters!.draw as number) ?? 0;
                        return [
                            ...surveil_bin.resolveChoice(state, choice, answer, chooserId),
                            ...(draw > 0 ? [{ type: 'DRAW_CARD', payload: { playerId: chooserId, count: draw } } as GameAction] : []),
                        ];
                    },
                },
            };
