import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { addFloatingMana, expireSourceNotOnBattlefield, gainLife, mintAbilityOnStack } from '../../utils.js';
import { landfallTrigger } from '../shared/builders.js';

/** Omnath, Locus of Creation — Scythecat's per-turn resolution
         *  ordinal driving three escalating landfall arms. */
export const omnath_locus_of_creation = {
            id: 'omnath_locus_of_creation', name: 'Omnath, Locus of Creation', types: ['creature'], manaCost: 'RGWU',
            text: "When Omnath enters, draw a card.\nLandfall — Whenever a land you control enters, you gain 4 life if this is the first time this ability has resolved this turn. If it's the second time, add {R}{G}{W}{U}. If it's the third time, Omnath deals 4 damage to each opponent and each planeswalker you don't control.",
            supertypes: ['Legendary'], subtypes: ['Elemental'], colors: ['R', 'G', 'W', 'U'], power: 4, toughness: 4,
            triggers: {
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
            },
            abilities: {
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
            },
        } satisfies MtgCardDef;
