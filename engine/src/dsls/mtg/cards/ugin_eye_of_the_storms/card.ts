import { concealEntity, findEntity, getCardBehavior, modifyEntityCounter, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { addFloatingMana, cardColors, declineTriggerTargets, enumerateIdSubsets, expireSourceNotOnBattlefield, gainLife, postLibrarySearch, postUginColoredExile, stampTriggerTargets } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Ugin, Eye of the Storms — colorless planeswalker. Two exile
         *  abilities ("when you cast this spell" — a CAST_SPELL rider gated on
         *  `exileColoredOnCast`; and "whenever you cast a colorless spell" — a
         *  battlefield SPELL_CAST trigger) share ONE declinable targeted trigger
         *  (`postUginColoredExile` → `exile_colored` ability + `aim` choice,
         *  She-Hulk shape). +2 gain 3 life & draw; 0 add {C}{C}{C}; −11 tutor
         *  any number of colorless nonland cards → exile → free-cast this turn. */
export const ugin_eye_of_the_storms = {
            id: 'ugin_eye_of_the_storms', name: 'Ugin, Eye of the Storms', types: ['planeswalker'], manaCost: '7',
            text: "When you cast this spell, exile up to one target permanent that's one or more colors.\nWhenever you cast a colorless spell, exile up to one target permanent that's one or more colors.\n+2: You gain 3 life and draw a card.\n0: Add {C}{C}{C}.\n−11: Search your library for any number of colorless nonland cards, exile them, then shuffle. Until end of turn, you may cast those cards without paying their mana costs.",
            colors: [],
            supertypes: ['Legendary'], subtypes: ['Ugin'], loyalty: 7,
            exileColoredOnCast: true,
            triggers: {
                // "Whenever you cast a colorless spell, exile up to one target
                // permanent that's one or more colors." Gated to the controller
                // + a colorless cast; shares the exile helper with the cast rider.
                colorless_cast: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const original = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!original) return [];
                        if (cardColors(getCardBehavior(getMtgDsl(), original)).length !== 0) return []; // only colorless spells
                        return postUginColoredExile(state, 'ugin_eye_of_the_storms', self.id, controller, index);
                    },
                },
            },
            abilities: {
                insight: {
                    name: 'Ugin +2: gain 3 life and draw a card', loyaltyCost: 2,
                    resolveEffect: (state, _instance, controllerId, _targets) => [
                        ...gainLife(state, controllerId, 3),
                        { type: 'DRAW_CARD', payload: { playerId: controllerId } },
                    ],
                },
                colorless_mana: {
                    name: 'Ugin 0: add {C}{C}{C}', loyaltyCost: 0,
                    resolveEffect: (_state, _instance, controllerId, _targets) => [
                        addFloatingMana(controllerId, 'CCC'),
                    ],
                },
                ultimate: {
                    name: 'Ugin −11: tutor colorless nonland cards → exile → free cast this turn', loyaltyCost: -11,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        postLibrarySearch(state, choiceTemplateId('ugin_eye_of_the_storms', 'tutor'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
                },
                // The stacked exile ability, shared by both cast triggers. Reads
                // its target back from counters (stamped by the aim choice) and
                // re-checks battlefield residency + "one or more colors".
                exile_colored: {
                    name: "Ugin, Eye of the Storms: exile the chosen permanent that's one or more colors",
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        if (cardColors(getCardBehavior(getMtgDsl(), perm)).length === 0) return []; // fizzled: now colorless
                        return [moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
            },
            choices: {
                aim: {
                    targeted: true,
                    name: "Ugin: exile up to one target permanent that's one or more colors? (or decline)",
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true; // "up to one" — decline
                        if (typeof t !== 'string') return 'Answer must be { target: <permanent id> } or { target: null }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not a permanent on the battlefield.`;
                        if (cardColors(getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance)).length === 0) {
                            return `'${t}' is colorless — Ugin exiles a permanent that's one or more colors.`;
                        }
                        return true;
                    },
                    resolveChoice: (state, _choice, answer, _chooserId) => {
                        const t = (answer as { target?: string | null }).target;
                        // declined: the would-be ability leaves the stack
                        if (!t) return declineTriggerTargets(state, abilityTemplateId('ugin_eye_of_the_storms', 'exile_colored'));
                        return stampTriggerTargets(state, abilityTemplateId('ugin_eye_of_the_storms', 'exile_colored'), [t]);
                    },
                },
                // "Search your library for ANY NUMBER of colorless nonland cards"
                // — a multi-select search. Not enumerated (a power set, like the
                // Spree/Confluence combos). Empty selection is always legal
                // (choose zero / fail to find), satisfying the totality law.
                tutor: {
                    name: 'Ugin −11: choose any number of colorless nonland cards to exile (castable for {0} this turn)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const ids = (answer as { cardIds?: unknown })?.cardIds;
                        if (!Array.isArray(ids)) return 'Answer must be { cardIds: string[] } (may be empty).';
                        const deck = state.fields.deck[chooserId] || [];
                        const seen = new Set<string>();
                        for (const id of ids) {
                            if (typeof id !== 'string') return 'Each cardId must be a string.';
                            if (seen.has(id)) return `Duplicate card '${id}'.`;
                            seen.add(id);
                            const card = deck.find(c => c.id === id);
                            if (!card) return `'${id}' is not in your library.`;
                            const b = getCardBehavior(getMtgDsl(), card);
                            if (b.types.includes('land')) return `'${card.name}' is a land.`;
                            if (cardColors(b).length !== 0) return `'${card.name}' is not colorless.`;
                        }
                        return true;
                    },
                    // `{cardIds: [any number of colorless nonland library ids]}` — an
                    // id-array the generic soup never brews (not even the empty
                    // selection this choice always allows). The whole library is
                    // revealed to the searcher (postLibrarySearch), so enumerate a
                    // bounded slice of subsets of the eligible cards; the client
                    // composes the full power set.
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const eligible = (state.fields.deck[chooserId] || [])
                            .filter(c => {
                                const b = getCardBehavior(getMtgDsl(), c);
                                return !b.types.includes('land') && cardColors(b).length === 0;
                            })
                            .map(c => c.id);
                        return enumerateIdSubsets(eligible, 0, eligible.length).map(cardIds => ({ cardIds }));
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const ids = (answer as { cardIds: string[] }).cardIds;
                        const deck = state.fields.deck[chooserId] || [];
                        const actions: GameAction[] = [];
                        for (const id of ids) {
                            if (!deck.some(c => c.id === id)) continue;
                            actions.push(
                                moveEntity({ entityId: id, toField: 'exile', toPlayerId: chooserId }),
                                // Free-cast grant (the impulse/IMPULSE_TOP_OF_LIBRARY
                                // shape): castable for {0} until end of turn.
                                modifyEntityCounter({ entityId: id, counterKey: 'impulsePlayableBy', operation: 'set', value: chooserId }),
                                modifyEntityCounter({ entityId: id, counterKey: 'grantedCastCost', operation: 'set', value: '0' }),
                                modifyEntityCounter({ entityId: id, counterKey: 'grantedCastMethod', operation: 'set', value: 'granted' }),
                                modifyEntityCounter({ entityId: id, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
                            );
                        }
                        // "then shuffle": conceal the library the searcher saw
                        // (the exiled cards left it) and shuffle it.
                        const exiled = new Set(ids);
                        const concealIds = deck.map(c => c.id).filter(cid => !exiled.has(cid));
                        if (concealIds.length > 0) actions.push(concealEntity({ entityIds: concealIds }));
                        actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId }));
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
