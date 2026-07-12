/** Bespoke hooks for fiery_confluence — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenModeTargets, chosenModes, currentTypes, destroyPermanent, isCreatureNow } from '../../utils.js';

export const validateModal: NonNullable<MtgCardDef['validateModal']> = (state, _card, _casterId, modes, modeTargets) => {
                for (let i = 0; i < modes.length; i++) {
                    if (modes[i] !== 'destroy_artifact') continue;
                    const t = modeTargets[i];
                    const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
                    if (!loc || loc.fieldName !== 'battlefield' || !currentTypes(state, loc.entity as MtgCardInstance).includes('artifact')) {
                        return `Destroy mode: '${t}' is not an artifact on the battlefield.`;
                    }
                }
                return true;
            };

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                for (const t of targets) {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    if (!loc || loc.fieldName !== 'battlefield' || !currentTypes(state, loc.entity as MtgCardInstance).includes('artifact')) {
                        return `'${t}' is not an artifact.`;
                    }
                }
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId) => {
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
            };
