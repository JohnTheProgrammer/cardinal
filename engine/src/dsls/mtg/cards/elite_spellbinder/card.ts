import { concealEntity, findEntity, getCardBehavior, modifyEntityCounter, revealEntity } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const elite_spellbinder = {
            id: 'elite_spellbinder', name: 'Elite Spellbinder', types: ['creature'], manaCost: '2W',
            text: "Flying. When this creature enters, look at target opponent's hand. You may exile a nonland card from it. For as long as that card remains exiled, its owner may play it. A spell cast this way costs {2} more to cast.",
            subtypes: ['Human', 'Cleric'], power: 3, toughness: 1, flying: true,
            triggers: {
                bind: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const opp = state.players.find(p => p !== controller)!;
                        if ((state.fields.hand[opp] || []).length === 0) return [];
                        return [
                            ...(state.fields.hand[opp] || []).map(c => revealEntity({ entityIds: [c.id], toPlayers: [controller] })),
                            ...postChoice(state, choiceTemplateId('elite_spellbinder', 'bind_pick'), controller, { victim: opp }, index),
                        ];
                    },
                },
            },
            choices: {
                bind_pick: {
                    name: 'Elite Spellbinder: exile a nonland card? (they may play it for {2} more)',
                    validateAnswer: (state, choice, answer, _chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true; // "may"
                        if (typeof t !== 'string') return 'Answer must be { card } or { card: null }.';
                        const victim = choice.counters!.victim as string;
                        const card = (state.fields.hand[victim] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in their hand.`;
                        return !getCardBehavior(getMtgDsl(), card).types.includes('land')
                            ? true : `'${card.name}' is a land.`;
                    },
                    resolveChoice: (state, choice, answer, _chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        const victim = choice.counters!.victim as string;
                        // Retract the whole-hand reveal this choice's post granted —
                        // the un-taken cards stay in the victim's (private) hand, so
                        // leaving them revealed is a standing leak; the exiled card
                        // is separately (and publicly, on purpose) re-revealed below.
                        const seen = (state.fields.hand[victim] || []).map(c => c.id);
                        const actions = seen.length ? [concealEntity({ entityIds: seen })] : [];
                        if (!t) return actions;
                        return [
                            ...actions,
                            revealEntity({ entityIds: [t], toPlayers: 'all' }),
                            moveEntity({ entityId: t, toField: 'exile', toPlayerId: victim }),
                            // Exile is public by default, so the move above already
                            // makes it visible to everyone — retract the now-moot
                            // reveals-store record (a no-op for visibility, tidy for
                            // the reveals store).
                            concealEntity({ entityIds: [t] }),
                            // "Its owner may play it" — a standing grant (no
                            // turn bound), taxed {2} via the costPenalty stamp.
                            modifyEntityCounter({ entityId: t, counterKey: 'impulsePlayableBy', operation: 'set', value: victim }),
                            modifyEntityCounter({ entityId: t, counterKey: 'impulseTurn', operation: 'set', value: 9999 }),
                            modifyEntityCounter({ entityId: t, counterKey: 'costPenalty', operation: 'set', value: 2 }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
