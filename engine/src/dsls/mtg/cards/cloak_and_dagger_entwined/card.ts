import { concealEntity, findEntity, getCardBehavior, modifyEntityCounter, revealEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, isCreatureNow, postChoice, targetingRestrictionError } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Cloak and Dagger — the dual-zone jail: the ETB choice offers a
         *  nonland card from the opponent's hand OR one of their creatures;
         *  `jailedFrom` records the zone so release returns hand-cards to
         *  hand and creatures to the battlefield. */
export const cloak_and_dagger_entwined = {
            id: 'cloak_and_dagger_entwined', name: 'Cloak and Dagger, Entwined', types: ['creature'], manaCost: '1WB',
            text: 'Deathtouch, lifelink\nWhen Cloak and Dagger enter, choose target opponent and up to one target creature they control. They reveal their hand. You may exile a nonland card from their hand or the chosen creature until Cloak and Dagger leave the battlefield.',
            supertypes: ['Legendary'], subtypes: ['Human', 'Hero'], colors: ['W', 'B'], power: 2, toughness: 2,
            deathtouch: true, lifelink: true,
            triggers: {
                entwine: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const opp = state.players.find(p => p !== controller);
                        if (!opp) return [];
                        return [
                            ...(state.fields.hand[opp] || []).map(c => revealEntity({ entityIds: [c.id], toPlayers: [controller] })),
                            ...postChoice(state, choiceTemplateId('cloak_and_dagger_entwined', 'exile'), controller, { victim: opp, jailer: self.id }, index),
                        ];
                    },
                },
                release: {
                    on: 'LEFT_BATTLEFIELD',
                    looksBack: true,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const actions: GameAction[] = [];
                        for (const p of state.players) {
                            for (const card of state.fields.exile[p] || []) {
                                if (card.counters?.jailedBy !== self.id) continue;
                                const from = card.counters?.jailedFrom as string | undefined;
                                actions.push(modifyEntityCounter({ entityId: card.id, counterKey: 'jailedBy', operation: 'set', value: '' }));
                                if (from === 'battlefield') {
                                    actions.push(...enterBattlefield(state, card, p));
                                } else {
                                    actions.push(moveEntity({ entityId: card.id, toField: 'hand', toPlayerId: (card.owner as string | undefined) ?? p }));
                                }
                            }
                        }
                        return actions;
                    },
                },
            },
            choices: {
                exile: {
                    name: 'Cloak and Dagger: exile a nonland card from their hand, or a creature they control',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const a = answer as { card?: unknown; creature?: unknown };
                        const victim = choice.counters!.victim as string;
                        if ((a?.card === null || a?.card === undefined) && (a?.creature === null || a?.creature === undefined)) return true; // "may"
                        if (typeof a.card === 'string') {
                            const card = (state.fields.hand[victim] || []).find(c => c.id === a.card);
                            if (!card) return `'${a.card}' is not in their hand.`;
                            return !getCardBehavior(getMtgDsl(), card).types.includes('land') ? true : `'${card.name}' is a land.`;
                        }
                        if (typeof a.creature === 'string') {
                            const perm = (state.fields.battlefield[victim] || []).find(c => c.id === a.creature);
                            if (!perm || !isCreatureNow(state, perm)) return `'${a.creature}' is not a creature they control.`;
                            // Oracle: "up to one TARGET creature they control" — the
                            // creature must be a legal target (hexproof/shroud/
                            // protection from Cloak and Dagger's {W}{B} colors).
                            return targetingRestrictionError(state, [a.creature], chooserId, ['W', 'B']) ?? true;
                        }
                        return 'Answer must be { card }, { creature }, or { card: null }.';
                    },
                    resolveChoice: (state, choice, answer) => {
                        const a = answer as { card?: string | null; creature?: string | null };
                        const victim = choice.counters!.victim as string;
                        const jailer = choice.counters!.jailer as string;
                        const seize = (id: string, from: 'hand' | 'battlefield'): GameAction[] => [
                            moveEntity({ entityId: id, toField: 'exile', toPlayerId: victim }),
                            modifyEntityCounter({ entityId: id, counterKey: 'jailedBy', operation: 'set', value: jailer }),
                            modifyEntityCounter({ entityId: id, counterKey: 'jailedFrom', operation: 'set', value: from }),
                        ];
                        // Retract the whole-hand reveal this choice's post granted —
                        // the un-taken cards (and a creature-mode pick, which never
                        // touches the hand) stay in the victim's (private) hand, so
                        // leaving them revealed is a standing leak.
                        const seen = (state.fields.hand[victim] || []).map(c => c.id);
                        const conceal: GameAction[] = seen.length ? [concealEntity({ entityIds: seen })] : [];
                        if (a.card && (state.fields.hand[victim] || []).some(c => c.id === a.card)) return [...conceal, ...seize(a.card, 'hand')];
                        if (a.creature && (state.fields.battlefield[victim] || []).some(c => c.id === a.creature)) return [...conceal, ...seize(a.creature, 'battlefield')];
                        return conceal;
                    },
                },
            },
        } satisfies MtgCardDef;
