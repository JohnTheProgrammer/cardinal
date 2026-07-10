import { concealEntity, findEntity, modifyEntityCounter, revealEntity, setEntityVisibility, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice, stampGrantedCast } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Shelldock Isle — hideaway 4 (dig-style pick, face-down exile
         *  visible only to the controller via a per-entity `visibility`
         *  override, rest bottomed random) + a gated free-play grant via the
         *  cascade-style granted-cast stamps. */
export const shelldock_isle = {
            id: 'shelldock_isle', name: 'Shelldock Isle', types: ['land'], entersTapped: true,
            text: 'Hideaway 4\nThis land enters tapped.\n{T}: Add {U}.\n{U}, {T}: You may play the exiled card without paying its mana cost if a library has twenty or fewer cards in it.',
            manaAbilities: { u: { produces: 'U' } },
            triggers: {
                hideaway: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const top = (state.fields.deck[controller] || []).slice(0, 4);
                        if (top.length === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: top.length, toPlayers: [controller] }),
                            ...postChoice(state, choiceTemplateId('shelldock_isle', 'stash'), controller, { ids: top.map(c => c.id).join(','), isle: self.id }, index),
                        ];
                    },
                },
            },
            choices: {
                stash: {
                    name: 'Hideaway: exile which card face down? (rest to the bottom, random order)',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (typeof t !== 'string') return 'Answer must be { card: <one of the looked-at ids> }.';
                        const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                        if (!ids.includes(t)) return `'${t}' was not among the looked-at cards.`;
                        return (state.fields.deck[chooserId] || []).some(c => c.id === t) ? true : `'${t}' is no longer in your library.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                        const picked = (answer as { card: string }).card;
                        const isle = choice.counters!.isle as string;
                        const actions: GameAction[] = [];
                        const bottomed: string[] = [];
                        for (const id of ids) {
                            if (!(state.fields.deck[chooserId] || []).some(c => c.id === id)) continue;
                            if (id === picked) {
                                // Exile FACE DOWN, visible only to the controller.
                                // Set the override FIRST (while still hidden in the
                                // library), so the move into public exile leaks no
                                // identity; unveil reveals it, CAST clears it.
                                actions.push(setEntityVisibility({ entityId: id, visibility: [chooserId] }));
                                actions.push(moveEntity({ entityId: id, toField: 'exile', toPlayerId: chooserId }));
                                actions.push(modifyEntityCounter({ entityId: id, counterKey: 'hideawayBy', operation: 'set', value: isle }));
                            } else {
                                actions.push(moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId }));
                                bottomed.push(id);
                            }
                        }
                        if (bottomed.length > 1) actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId, entityIds: bottomed }));
                        // Retract the dig-time reveal: the bottomed cards are hidden
                        // on the library again (the picked card's own override now
                        // governs its face-down state).
                        actions.push(concealEntity({ entityIds: ids }));
                        return actions;
                    },
                },
            },
            abilities: {
                unveil: {
                    name: 'Shelldock Isle: play the hidden card for free (a library must have ≤20 cards)',
                    manaCost: 'U', tapCost: true,
                    activationCondition: (state, source) => {
                        if (!state.players.some(p => (state.fields.deck[p] || []).length <= 20)) {
                            return 'No library has twenty or fewer cards.';
                        }
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        return controller && (state.fields.exile[controller] || []).some(c => c.counters?.hideawayBy === source.id)
                            ? true : 'No card is hidden under this Shelldock Isle.';
                    },
                    resolveEffect: (state, instance, _c, _targets) => {
                        const isle = instance.counters?.source as string;
                        const controller = instance.counters?.controller as string;
                        const hidden = (state.fields.exile[controller] || []).find(c => c.counters?.hideawayBy === isle);
                        if (!hidden) return [];
                        return [
                            revealEntity({ entityIds: [hidden.id], toPlayers: 'all' }),
                            ...stampGrantedCast(hidden.id, '0', state.turnState.turnNumber),
                            modifyEntityCounter({ entityId: hidden.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controller }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
