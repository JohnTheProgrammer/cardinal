/** Bespoke hooks for etali_primal_conqueror — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, stampGrantedCast, transformTo } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                primal_bounty: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const acts: GameAction[] = [];
                        for (const pid of state.players) {
                            const lib = state.fields.deck[pid] || [];
                            // Walk from the top, exiling up to (and including) the
                            // first nonland card.
                            const exileIds: string[] = [];
                            let nonland: string | undefined;
                            for (const c of lib) {
                                exileIds.push(c.id);
                                if (!getCardBehavior(getMtgDsl(), c).types.includes('land')) { nonland = c.id; break; }
                            }
                            if (nonland) {
                                // Stamp the {0} free-cast permission on the stopping
                                // card BEFORE the move (the counters travel with it),
                                // naming Etali's controller as the one who may cast.
                                acts.push(
                                    ...stampGrantedCast(nonland, '0', state.turnState.turnNumber),
                                    modifyEntityCounter({ entityId: nonland, counterKey: 'impulsePlayableBy', operation: 'set', value: controller }),
                                );
                            }
                            for (const id of exileIds) {
                                acts.push(moveEntity({ entityId: id, toField: 'exile', toPlayerId: pid }));
                            }
                        }
                        return acts;
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                ascend: {
                    name: 'Etali: transform', manaCost: '9g', sorceryOnly: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        transformTo(state, instance.counters!.source as string, 'etali_primal_sickness'),
                },
            };
