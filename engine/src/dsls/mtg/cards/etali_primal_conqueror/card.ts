import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, stampGrantedCast, transformTo } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Etali, Primal Conqueror — front face. ETB: EACH player exiles from
         *  the top of their library until a nonland (the Black Widow deck-walk,
         *  generalized over `state.players`); every stopping nonland is stamped
         *  free-to-cast BY ETALI'S CONTROLLER (grantedCastCost:'0' + method
         *  'granted' + this-turn window + impulsePlayableBy=controller, so
         *  locateCastableCard's cross-owner exile branch names the controller as
         *  beneficiary). Transform ability = Concealing Curtains' shape at
         *  {9}{G/P} (the 'g' phyrexian pip), sorcery-speed only. */
export const etali_primal_conqueror = {
            id: 'etali_primal_conqueror', name: 'Etali, Primal Conqueror', types: ['creature'], manaCost: '5RR',
            text: 'Trample\nWhen Etali enters, each player exiles cards from the top of their library until they exile a nonland card. You may cast any number of spells from among the nonland cards exiled this way without paying their mana costs.\n{9}{G/P}: Transform Etali. Activate only as a sorcery.',
            supertypes: ['Legendary'], subtypes: ['Elder', 'Dinosaur'], colors: ['R'], power: 7, toughness: 7, trample: true,
            triggers: {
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
            },
            abilities: {
                ascend: {
                    name: 'Etali: transform', manaCost: '9g', sorceryOnly: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        transformTo(state, instance.counters!.source as string, 'etali_primal_sickness'),
                },
            },
        } satisfies MtgCardDef;
