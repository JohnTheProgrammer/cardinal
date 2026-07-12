/** Bespoke hooks for omnath_locus_of_creation — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { addFloatingMana, expireSourceNotOnBattlefield, gainLife, mintAbilityOnStack } from '../../utils.js';
import { landfallTrigger } from '../shared/builders.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                arrival: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? [{ type: 'DRAW_CARD', payload: { playerId: controller } }] : [];
                    },
                },
                landfall: landfallTrigger((state, self, controller, _landId, index) =>
                    mintAbilityOnStack(state, abilityTemplateId('omnath_locus_of_creation', 'flow'), self.id, controller, [], index)),
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                flow: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const src = instance.counters?.source as string;
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        const omnath = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, src)?.entity as MtgCardInstance | undefined;
                        const turn = state.turnState.turnNumber;
                        const n = ((omnath?.counters?.landfall_turn as number | undefined) === turn
                            ? ((omnath?.counters?.landfall_n as number | undefined) ?? 0) : 0) + 1;
                        const actions: GameAction[] = omnath ? [
                            modifyEntityCounter({ entityId: src, counterKey: 'landfall_turn', operation: 'set', value: turn }),
                            modifyEntityCounter({ entityId: src, counterKey: 'landfall_n', operation: 'set', value: n }),
                        ] : [];
                        if (n === 1) actions.push(...gainLife(state, controller, 4));
                        else if (n === 2) {
                            actions.push(addFloatingMana(controller, 'RGWU'));
                        } else if (n === 3) {
                            for (const opp of state.players.filter(p => p !== controller)) {
                                actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: opp, amount: 4, sourceId: src } });
                            }
                            for (const p of state.players) {
                                if (p === controller) continue;
                                for (const perm of state.fields.battlefield[p] || []) {
                                    if (getCardBehavior(getMtgDsl(), perm).types.includes('planeswalker')) {
                                        actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: perm.id, amount: 4, sourceId: src } });
                                    }
                                }
                            }
                        }
                        return actions;
                    },
                },
            };
