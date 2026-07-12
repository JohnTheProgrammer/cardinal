/** Bespoke hooks for caustic_bronco — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, findEntity, getCardBehavior, modifyEntityCounter, revealEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, manaValue, mintAbilityOnStack } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                // Saddle = Crew's twin: a sorcery-speed tapCreatures ability, but
                // instead of animating it stamps a self-expiring `saddledTurn`
                // (the impulse pattern — read == turnNumber, no cleanup sweep).
                saddle: {
                    name: 'Saddle 3', sorceryOnly: true, costComponents: { tapCreatures: { totalPower: 3 } },
                    resolveEffect: (state, instance, _c, _t) => {
                        const source = instance.counters!.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? [modifyEntityCounter({ entityId: source, counterKey: 'saddledTurn', operation: 'set', value: state.turnState.turnNumber })]
                            : [];
                    },
                },
                // The attack trigger's resolution (minted on the stack per firing).
                // Reading the library top HERE — at resolution — is load-bearing:
                // two Broncos attacking are two firings in one settle pass, so
                // computing the reveal in the trigger `handle` (fire time) would
                // make both read the SAME top (the simultaneity law, spec §4.1a).
                // Minting one stack ability apiece lets each read the live top in
                // turn → two distinct cards revealed.
                charge: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const top = (state.fields.deck[controllerId] || [])[0];
                        if (!top) return [];
                        const mv = manaValue(getCardBehavior(getMtgDsl(), top));
                        const source = instance.counters?.source as string | undefined;
                        const srcInst = source
                            ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.entity as MtgCardInstance | undefined
                            : undefined;
                        const saddled = (srcInst?.counters?.saddledTurn as number | undefined) === state.turnState.turnNumber;
                        const actions: GameAction[] = [
                            revealEntity({ entityIds: [top.id], toPlayers: 'all' }),
                            moveEntity({ entityId: top.id, toField: 'hand', toPlayerId: controllerId }),
                            // The public reveal is momentary — the card then sits
                            // in (private) hand, so retract it or it stays known
                            // to every player forever (a standing leak).
                            concealEntity({ entityIds: [top.id] }),
                        ];
                        if (mv > 0) {
                            if (saddled) {
                                for (const opp of state.players.filter(p => p !== controllerId)) {
                                    actions.push(modifyCounter({ counterId: 'health', playerId: opp, operation: 'add', value: -mv }));
                                }
                            } else {
                                actions.push(modifyCounter({ counterId: 'health', playerId: controllerId, operation: 'add', value: -mv }));
                            }
                        }
                        return actions;
                    },
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                charge: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        // Defer the reveal to resolution — one stack ability per firing.
                        return mintAbilityOnStack(state, abilityTemplateId('caustic_bronco', 'charge'), self.id, controller, [], index);
                    },
                },
            };
