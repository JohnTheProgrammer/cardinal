import { addEffect, findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const teferi_time_raveler = {
            id: 'teferi_time_raveler', name: 'Teferi, Time Raveler', types: ['planeswalker'], manaCost: '1WU',
            text: 'Each opponent can cast spells only any time they could cast a sorcery. +1: Until your next turn, you may cast sorcery spells as though they had flash. −3: Return up to one target artifact, creature, or enchantment to its owner\'s hand. Draw a card.',
            supertypes: ['Legendary'], subtypes: ['Teferi'], loyalty: 4,
            prohibitCast: (state, casterId, _card) => {
                const teferiOwner = state.players.find(p =>
                    (state.fields.battlefield[p] || []).some(c => c.entityId === 'teferi_time_raveler'));
                if (!teferiOwner || casterId === teferiOwner) return null;
                const sorceryLegal = casterId === state.turnState.activePlayerId
                    && (state.turnState.phaseId === 'main1' || state.turnState.phaseId === 'main2')
                    && state.fields.stack.length === 0;
                return sorceryLegal ? null
                    : 'Teferi, Time Raveler: you can cast spells only when you could cast a sorcery.';
            },
            abilities: {
                hasten: {
                    name: 'Teferi +1: your sorceries have flash until your next turn', loyaltyCost: 1,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const { base: seq, bump } = mintFromSeq(state);
                        return [bump, addEffect({ effect: {
                            instanceId: `sorcflash_${controllerId}_${seq}`,
                            sourceInstanceId: instance.counters!.source as string,
                            sourceTemplateId: 'teferi_time_raveler',
                            kind: 'permission', key: 'sorceries_flash', order: 0,
                            targetId: controllerId,
                            counters: { expiresAfterTurn: state.turnState.turnNumber + 1 },
                        } })];
                    },
                },
                bounce_read: {
                    name: 'Teferi −3: bounce (up to one) and draw', loyaltyCost: -3,
                    validateTargets: (state, targets) => {
                        if (targets.length === 0) return true;
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        if (!loc || loc.fieldName !== 'battlefield') return 'Up to one target artifact, creature, or enchantment.';
                        const t = currentTypes(state, loc.entity as MtgCardInstance);
                        return t.includes('artifact') || t.includes('creature') || t.includes('enchantment')
                            ? true : 'Up to one target artifact, creature, or enchantment.';
                    },
                    resolveEffect: (state, instance, _c, targets) => {
                        const actions: GameAction[] = [];
                        if (targets[0]) {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]);
                            if (loc && loc.fieldName === 'battlefield') {
                                const perm = loc.entity as MtgCardInstance;
                                actions.push(moveEntity({ entityId: perm.id, toField: 'hand', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }));
                            }
                        }
                        actions.push({ type: 'DRAW_CARD', payload: { playerId: instance.counters!.controller as string } });
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
