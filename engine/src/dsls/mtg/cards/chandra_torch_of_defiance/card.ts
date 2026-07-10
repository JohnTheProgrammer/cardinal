import { concealEntity, modifyEntityCounter, revealEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { addFloatingMana, mintEmblem, postChoice, targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const chandra_torch_of_defiance = {
            id: 'chandra_torch_of_defiance', name: 'Chandra, Torch of Defiance', types: ['planeswalker'], manaCost: '2RR',
            text: "+1: Exile the top card of your library. You may cast that card. If you don't, Chandra deals 2 damage to each opponent. +1: Add {R}{R}. −3: Chandra deals 4 damage to target creature. −7: You get an emblem with \"Whenever you cast a spell, this emblem deals 5 damage to any target.\"",
            supertypes: ['Legendary'], subtypes: ['Chandra'], loyalty: 4,
            abilities: {
                spark: {
                    name: 'Chandra +1: exile the top card — cast it now, or she burns', loyaltyCost: 1,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const top = (state.fields.deck[controllerId] || [])[0];
                        if (!top) return [];
                        return [
                            revealEntity({ entityIds: [top.id], toPlayers: 'all' }),
                            moveEntity({ entityId: top.id, toField: 'exile', toPlayerId: controllerId }),
                            // Exile is public by default, so the move above already
                            // makes it visible to everyone — retract the now-moot
                            // reveals-store record instead of leaving a stale entry
                            // (a no-op for visibility, tidy for the reveals store).
                            concealEntity({ entityIds: [top.id] }),
                            // Impulse stamps make it locatable from exile at
                            // its printed cost; the castWindow stamp scopes
                            // the cast to THIS resolution (the cast-window
                            // pattern — decline retracts the impulse grant).
                            modifyEntityCounter({ entityId: top.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controllerId }),
                            modifyEntityCounter({ entityId: top.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                            modifyEntityCounter({ entityId: top.id, counterKey: 'castWindow', operation: 'set', value: state.turnState.turnNumber }),
                            ...postChoice(state, choiceTemplateId('chandra_torch_of_defiance', 'spark_window'), controllerId, { card: top.id, source: instance.counters!.source as string }, instance.id),
                        ];
                    },
                },
                stoke: {
                    name: 'Chandra +1: add {R}{R}', loyaltyCost: 1,
                    resolveEffect: (_state, _instance, controllerId, _targets) => [
                        addFloatingMana(controllerId, 'RR'),
                    ],
                },
                scorch: {
                    name: 'Chandra −3: 4 damage to a creature', loyaltyCost: -3,
                    validateTargets: targetCreature('a creature on the battlefield'),
                    resolveEffect: (_state, instance, _c, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 4, sourceId: instance.counters?.source } },
                    ],
                },
                ignite: {
                    name: 'Chandra −7: the pyre emblem', loyaltyCost: -7,
                    resolveEffect: (state, _instance, controllerId, _targets) =>
                        mintEmblem(state, controllerId, 'chandra_emblem'),
                },
            },
            choices: {
                spark_window: {
                    name: "Chandra: cast the exiled card now? (decline: 2 damage to each opponent)",
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const a = answer as { cast?: Record<string, unknown> | null };
                        if (a.cast === null || a.cast === undefined) return true; // take the burn
                        if (typeof a.cast !== 'object' || Array.isArray(a.cast)) {
                            return 'Answer must be { cast: <full CAST_SPELL payload> } or { cast: null }.';
                        }
                        if (a.cast.cardId !== choice.counters!.card) return `cast.cardId must be '${choice.counters!.card}'.`;
                        const guard = getMtgDsl().gameActions!.CAST_SPELL!.guard!;
                        return guard(state, { type: 'CAST_SPELL', playerId: chooserId, payload: { ...a.cast, window: true } }, { origin: 'internal' });
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const a = answer as { cast?: Record<string, unknown> | null };
                        if (a.cast) {
                            return [{ type: 'CAST_SPELL', playerId: chooserId, payload: { ...a.cast, window: true } } as GameAction];
                        }
                        // "If you don't, Chandra deals 2 damage to each
                        // opponent" — and the impulse grant is retracted.
                        const cardId = choice.counters!.card as string;
                        return [
                            modifyEntityCounter({ entityId: cardId, counterKey: 'impulsePlayableBy', operation: 'set', value: '' }),
                            ...state.players.filter(p => p !== chooserId).map(p =>
                                ({ type: 'DAMAGE_TARGET', payload: { targetId: p, amount: 2, sourceId: choice.counters!.source } }) as GameAction),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
