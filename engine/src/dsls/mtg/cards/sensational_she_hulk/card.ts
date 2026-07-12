import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { anyTargetAnswer, declineTriggerTargets, expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

export const sensational_she_hulk = {
            id: 'sensational_she_hulk', name: 'The Sensational She-Hulk', types: ['creature'],
            text: "Reach, trample. Your opponents can't cast spells during your turn. Whenever a creature you control is dealt damage, you may have She-Hulk deal that much damage to any target. Only once each turn.",
            colors: ['G', 'W'], supertypes: ['Legendary'], subtypes: ['Gamma', 'Hero'], power: 6, toughness: 6, reach: true, trample: true,
            prohibitCast: (state, casterId, _card) => {
                const owner = state.players.find(p =>
                    (state.fields.battlefield[p] || []).some(c => c.entityId === 'sensational_she_hulk'));
                if (!owner || casterId === owner) return null;
                return state.turnState.activePlayerId === owner
                    ? "She-Hulk: opponents can't cast spells during her controller's turn." : null;
            },
            triggers: {
                // "Whenever a creature you control is dealt damage ... Only once
                // each turn." coalesceBatch (CR 603.2a) collapses one simultaneous
                // damage batch (two blocked attackers hit at once) to a single
                // firing; the `activations_gamma` latch caps it across separate
                // batches in the turn. A snapshot-read latch alone double-fired
                // within a batch (both siblings saw the latch unset).
                gamma_smash: {
                    on: 'DAMAGE_DEALT',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (self.counters?.activations_gamma) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        // The first damage in the batch dealt to a creature you
                        // control fixes the amount (CR: controller would order, we
                        // take the first — the once-per-turn cap makes it moot).
                        let amount: number | undefined;
                        for (const a of batch) {
                            const p = a.payload as { targetId?: string; amount?: number } | undefined;
                            if (!p?.targetId) continue;
                            const victim = (state.fields.battlefield[controller] || []).find(c => c.id === p.targetId);
                            if (victim && isCreatureNow(state, victim)) { amount = p.amount as number; break; }
                        }
                        if (amount === undefined) return [];
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'activations_gamma', operation: 'set', value: 1 }),
                            ...mintAbilityOnStack(state, abilityTemplateId('sensational_she_hulk', 'gamma_blast'), self.id, controller, [], index, { targetsPending: true, amount }),
                            ...postChoice(state, choiceTemplateId('sensational_she_hulk', 'smash'), controller, {}, index),
                        ];
                    },
                },
            },
            abilities: {
                gamma_blast: {
                    name: 'The Sensational She-Hulk: return that much damage to the chosen target',
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t || !anyTargetAnswer(state, t)) return [];
                        return [{ type: 'DAMAGE_TARGET', payload: { targetId: t, amount: instance.counters!.amount as number, sourceId: instance.counters?.source } }];
                    },
                },
            },
            choices: {
                smash: {
                    targeted: true,
                    name: 'She-Hulk: return that much damage to any target? (or decline)',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        return anyTargetAnswer(state, t) ? true : `'${t}' is not a legal target.`;
                    },
                    resolveChoice: (state, _choice, answer, _chooserId) => {
                        const t = (answer as { target?: string | null }).target;
                        // Declined: the would-be ability leaves the stack.
                        if (!t) return declineTriggerTargets(state, abilityTemplateId('sensational_she_hulk', 'gamma_blast'));
                        return stampTriggerTargets(state, abilityTemplateId('sensational_she_hulk', 'gamma_blast'), [t]);
                    },
                },
            },
        } satisfies MtgCardDef;
