import { addEffect, findEntity, generateRandom, modifyEntityCounter, removeEffect } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { cardContinuation, currentTypes, expireSourceNotOnBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Crabomination — {4}{B}{B} 5/5 Crab Demon with Emerge from artifact
         *  {5}{B}{B}. Emerge is an `alternateCosts` entry whose generic is
         *  discounted, in `computeCastCost`'s emerge special-case, by the mana
         *  value of the artifact named in `payload.payment.sacrifice[0]` — the
         *  `sacrifice` cost component performs the actual sacrifice. The ETB
         *  makes the sole opponent (2-player: "target opponent" auto-resolves,
         *  the hand-jail/Grief precedent) exile the TOP of their library plus a
         *  RANDOM graveyard card and a RANDOM hand card (seeded generateRandom),
         *  all into the caster's exile with a ONE-shot free-cast grant. The
         *  `crab_latch` delayed trigger strips the grant from the other two the
         *  instant one is cast (faithful "cast A spell"). */
export const crabomination = {
            id: 'crabomination', name: 'Crabomination', types: ['creature'], manaCost: '4BB',
            text: 'Emerge from artifact {5}{B}{B} (You may cast this spell by sacrificing an artifact and paying the emerge cost reduced by that artifact\'s mana value.)\nWhen this creature enters, target opponent exiles the top card of their library, a card at random from their graveyard, and a card at random from their hand. You may cast a spell from among cards exiled this way without paying its mana cost.',
            subtypes: ['Crab', 'Demon'], colors: ['B'], power: 5, toughness: 5,
            alternateCosts: {
                emerge: {
                    name: 'Emerge from artifact {5}{B}{B}',
                    available: (state, _card, casterId) =>
                        (state.fields.battlefield[casterId] || []).some(c => currentTypes(state, c).includes('artifact'))
                            ? true : 'Emerge requires an artifact to sacrifice.',
                    cost: { mana: '5BB', sacrifice: { type: 'artifact', count: 1 } },
                },
            },
            triggers: {
                emerge_etb: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // "target opponent" — 2-player, so the sole opponent auto-resolves.
                        const opp = state.players.find(p => p !== controller);
                        if (!opp) return [];
                        const gyN = (state.fields.graveyard[opp] || []).length;
                        const handN = (state.fields.hand[opp] || []).length;
                        const deckN = (state.fields.deck[opp] || []).length;
                        if (gyN === 0 && handN === 0 && deckN === 0) return [];
                        // The roll follow-up lives ON this card as the `exile`
                        // continuation, reached through the generic
                        // CARD_CONTINUATION trampoline (GENERATE_RANDOM.then
                        // dispatches by registered action TYPE — the trampoline
                        // keeps this card-specific follow-up off the core registry).
                        const base = cardContinuation('crabomination', 'exile', { opp, controller, crab: self.id });
                        // No random zone → exile the top of library only (no roll).
                        if (gyN === 0 && handN === 0) return [base];
                        // Two rolls: [0] indexes the graveyard, [1] the hand — each
                        // taken `% zone.length` by the `exile` continuation
                        // (the DISCARD_AT_RANDOM / IMPULSE_RANDOM_GRAVEYARD convention).
                        return [generateRandom({
                            spec: { mode: 'int', min: 0, max: Math.max(0, Math.max(gyN, handN) - 1) },
                            count: 2,
                            then: base,
                        })];
                    },
                },
                // Delayed single-cast latch (dynamicOnly — registered by the
                // `exile` continuation, anchored on this instance): when a spell
                // sharing this instance's `freeCastGroup` is cast, the OTHER
                // exiled cards lose their free-cast grant (grantedCastTurn → -1
                // makes grantedCastActive false), enforcing "cast A spell".
                crab_latch: {
                    on: 'SPELL_CAST',
                    dynamicOnly: true,
                    handle: (state, self, action, _index) => {
                        const row = (state.effects ?? []).find(e => e.key === 'crab_latch' && e.sourceInstanceId === self.id);
                        if (!row) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        if (!castId) return [];
                        const cast = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, castId)?.entity as MtgCardInstance | undefined;
                        if ((cast?.counters?.freeCastGroup as string | undefined) !== self.id) return [];
                        const actions: GameAction[] = [removeEffect({ instanceId: row.instanceId })];
                        for (const pl of state.players) {
                            for (const c of state.fields.exile[pl] || []) {
                                if ((c.counters?.freeCastGroup as string | undefined) !== self.id || c.id === castId) continue;
                                actions.push(
                                    modifyEntityCounter({ entityId: c.id, counterKey: 'grantedCastTurn', operation: 'set', value: -1 }),
                                    modifyEntityCounter({ entityId: c.id, counterKey: 'freeCastGroup', operation: 'set', value: '' }),
                                );
                            }
                        }
                        return actions;
                    },
                },
            },
            continuations: {
                // The ETB roll follow-up (was the core CRABOMINATION_EXILE
                // action). Reached via CARD_CONTINUATION once GENERATE_RANDOM
                // delivers the two rolls on `payload._random`: [0] indexes the
                // opponent's graveyard, [1] their hand (each `% zone.length`);
                // the top of library is deterministic. All three move to the
                // CONTROLLER's exile carrying the {0} free-cast grant
                // (grantedCastCost '0' / method 'granted' / this turn) — so the
                // CASTER, not the cards' owner, may cast one for free (the
                // granted-cast exile branch of locateCastableCard reads the
                // partition owner as beneficiary); a stamped `freeCastGroup` ties
                // the three together for the single-cast latch. Lands carry NO
                // impulse-PLAY permission (this grants casting a spell, not
                // playing a land). Installs the `crab_latch` delayed trigger that
                // strips the free-cast from the siblings once one is cast.
                exile: (state, action) => {
                    const p = action.payload as { opp: string; controller: string; crab: string; _random?: number | number[] };
                    const rolls = Array.isArray(p._random) ? p._random : (p._random !== undefined ? [p._random] : []);
                    const deck = state.fields.deck[p.opp] || [];
                    const gy = state.fields.graveyard[p.opp] || [];
                    const hand = state.fields.hand[p.opp] || [];
                    const picked: string[] = [];
                    if (deck.length > 0) picked.push(deck[0]!.id);
                    if (gy.length > 0) picked.push(gy[(rolls[0] ?? 0) % gy.length]!.id);
                    if (hand.length > 0) picked.push(hand[(rolls[1] ?? 0) % hand.length]!.id);
                    if (picked.length === 0) return [];
                    const actions: GameAction[] = [];
                    for (const id of picked) {
                        actions.push(
                            modifyEntityCounter({ entityId: id, counterKey: 'grantedCastCost', operation: 'set', value: '0' }),
                            modifyEntityCounter({ entityId: id, counterKey: 'grantedCastMethod', operation: 'set', value: 'granted' }),
                            modifyEntityCounter({ entityId: id, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
                            modifyEntityCounter({ entityId: id, counterKey: 'freeCastGroup', operation: 'set', value: p.crab }),
                            moveEntity({ entityId: id, toField: 'exile', toPlayerId: p.controller }),
                        );
                    }
                    // The single-cast latch: a delayed SPELL_CAST trigger anchored
                    // on this instance clears the free-cast from the OTHER group
                    // members the moment one is cast (see the crab_latch def).
                    actions.push(addEffect({ effect: {
                        instanceId: `crab_latch_${p.crab}`,
                        sourceInstanceId: p.crab, sourceTemplateId: 'crabomination',
                        kind: 'trigger', key: 'crab_latch', order: 0,
                    } }));
                    return actions;
                },
            },
        } satisfies MtgCardDef;
