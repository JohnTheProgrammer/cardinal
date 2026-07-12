/** Bespoke hooks for hired_claw — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { currentSubtypes, expireSourceNotOnBattlefield, mintAbilityOnStack } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                lizard_raid: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        // "you attack" — only when the controller is the attacker.
                        if (!controller || action.playerId !== controller) return [];
                        const attackerIds = (action.payload?.attackerIds as string[] | undefined) ?? [];
                        // "with one or more Lizards" — ≥1 attacking creature you
                        // control has the Lizard subtype (LIVE, per the Krang rule).
                        const attackedWithLizard = attackerIds.some(id => {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id);
                            return !!loc && loc.playerId === controller
                                && currentSubtypes(state, loc.entity as MtgCardInstance).includes('Lizard');
                        });
                        if (!attackedWithLizard) return [];
                        const opponent = state.players.find(p => p !== controller);
                        if (!opponent) return [];
                        // "target opponent" — one opponent in 2-player, so the
                        // target is forced; mint respondable on the stack.
                        return mintAbilityOnStack(state,
                            abilityTemplateId('hired_claw', 'lizard_zap'),
                            self.id, controller, [opponent], index);
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                // The attack trigger's stack object (mint-only): "this creature
                // deals 1 damage to target opponent." Re-validates at resolution
                // (CR 608.2b); source stays Hired Claw (its damage).
                lizard_zap: {
                    activated: false,
                    name: 'Hired Claw: deal 1 damage to target opponent',
                    validateTargets: (state, targets, casterId) => {
                        const t = targets[0];
                        if (typeof t !== 'string' || !state.players.includes(t) || t === casterId) {
                            return 'Hired Claw must target an opponent.';
                        }
                        return true;
                    },
                    resolveEffect: (_state, instance, _controller, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0], amount: 1, sourceId: instance.counters?.source } },
                    ],
                },
                pump: {
                    name: 'Hired Claw: +1/+1 counter',
                    text: '{1}{R}: Put a +1/+1 counter on this creature. Activate only if an opponent lost life this turn and only once each turn.',
                    manaCost: '1R',
                    oncePerTurn: true,
                    // "Activate only if an opponent lost life this turn."
                    activationCondition: (state, _source, controllerId) =>
                        state.players.some(p => p !== controllerId
                            && ((state.counters.life_lost_this_turn[p] as number | undefined) ?? 0) > 0)
                            ? true
                            : 'No opponent has lost life this turn.',
                    resolveEffect: (state, instance, _controllerId) => {
                        const sourceId = instance.counters?.source as string | undefined;
                        if (!sourceId || !findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, sourceId)) return [];
                        // "Put a +1/+1 counter on this creature" — the `plus1`
                        // instance counter (layer 7d, read by calculate P/T).
                        return [modifyEntityCounter({ entityId: sourceId, counterKey: 'plus1', operation: 'add', value: 1 })];
                    },
                },
            };
