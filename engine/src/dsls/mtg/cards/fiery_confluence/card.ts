import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenModeTargets, chosenModes, currentTypes, destroyPermanent, isCreatureNow } from '../../utils.js';

/**
         * Fiery Confluence — {2}{R}{R} Sorcery: "Choose three. You may choose the
         * same mode more than once. • deals 1 damage to each creature. • deals 2
         * damage to each opponent. • Destroy target artifact." The damage picks
         * aggregate per victim (N×1 to each creature, N×2 to each opponent) —
         * one DAMAGE_TARGET per victim, sidestepping the sibling-collision trap;
         * destroy runs per-selection.
         */
export const fiery_confluence = {
            id: 'fiery_confluence', name: 'Fiery Confluence', types: ['sorcery'], manaCost: '2RR',
            text: 'Choose three. You may choose the same mode more than once.\n• Fiery Confluence deals 1 damage to each creature.\n• Fiery Confluence deals 2 damage to each opponent.\n• Destroy target artifact.',
            modal: {
                count: 3,
                options: {
                    burn_creatures: { name: 'Fiery Confluence deals 1 damage to each creature' },
                    burn_opponents: { name: 'Fiery Confluence deals 2 damage to each opponent' },
                    destroy_artifact: { name: 'Destroy target artifact', targeted: true },
                },
            },
            validateModal: (state, _card, _casterId, modes, modeTargets) => {
                for (let i = 0; i < modes.length; i++) {
                    if (modes[i] !== 'destroy_artifact') continue;
                    const t = modeTargets[i];
                    const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
                    if (!loc || loc.fieldName !== 'battlefield' || !currentTypes(state, loc.entity as MtgCardInstance).includes('artifact')) {
                        return `Destroy mode: '${t}' is not an artifact on the battlefield.`;
                    }
                }
                return true;
            },
            validateTargets: (state, targets) => {
                for (const t of targets) {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    if (!loc || loc.fieldName !== 'battlefield' || !currentTypes(state, loc.entity as MtgCardInstance).includes('artifact')) {
                        return `'${t}' is not an artifact.`;
                    }
                }
                return true;
            },
            resolveEffect: (state, instance, controllerId) => {
                const modes = chosenModes(instance);
                const mt = chosenModeTargets(instance);
                const actions: GameAction[] = [];
                const burnC = modes.filter(m => m === 'burn_creatures').length;
                if (burnC > 0) {
                    for (const p of state.players) {
                        for (const perm of state.fields.battlefield[p] || []) {
                            if (isCreatureNow(state, perm)) {
                                actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: perm.id, amount: burnC, sourceId: instance.id } });
                            }
                        }
                    }
                }
                const burnO = modes.filter(m => m === 'burn_opponents').length;
                if (burnO > 0) {
                    for (const p of state.players) {
                        if (p !== controllerId) {
                            actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: p, amount: 2 * burnO, sourceId: instance.id } });
                        }
                    }
                }
                for (let i = 0; i < modes.length; i++) {
                    if (modes[i] !== 'destroy_artifact') continue;
                    if (mt[i]) actions.push(...destroyPermanent(state, mt[i]!));
                }
                return actions;
            },
        } satisfies MtgCardDef;
