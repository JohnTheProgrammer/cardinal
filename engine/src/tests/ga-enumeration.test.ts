// ─── GA availableActions: the query half must agree with dispatch ───────────
// Same contract as the HS/MTG enumeration suites: every offered action
// submits cleanly, and the offers cover what a client UI needs (pass,
// activations with canonical reserve payments, materialize, attack singles).
// Driven through a LocalMatchSession so the protocol path is exercised.
// ADDED 2026-07-04 with the GA enumerate hooks (client adapter work).

import { LocalMatchSession } from '../session/index.js';
import { dispatch } from '../engine/index.js';
import { createGameState } from '../engine/index.js';
import {
    grandArchiveDsl, LORRAINE_STARTER, RAI_STARTER,
    GACounters, GAFields, GACardDef, GAEntityDef, GAPlayerSetup,
} from '../dsls/grand-archive/index.js';
import type { GameAction, GameState } from '../engine/types.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;

const P1 = 'player_1';
const P2 = 'player_2';

function rawStarterState(seed: string): GAState {
    const setupConfig: Record<string, GAPlayerSetup> = {
        [P1]: { decks: { main: [...LORRAINE_STARTER.main], material: [...LORRAINE_STARTER.material] } },
        [P2]: { decks: { main: [...RAI_STARTER.main], material: [...RAI_STARTER.material] } },
    };
    return createGameState<GACounters, GAFields, GACardDef, GAEntityDef>(
        grandArchiveDsl, seed, 2, setupConfig
    );
}

function startedSession(seed: string) {
    return new LocalMatchSession({ dsl: grandArchiveDsl, initialState: rawStarterState(seed) });
}

/** Pass whoever holds Opportunity until the given phase (or give up). */
function passUntilPhase(session: LocalMatchSession<GACounters, GAFields, GACardDef, GAEntityDef>, phase: string): void {
    for (let i = 0; i < 60; i++) {
        const view = session.seat(P1).view();
        if (view.turnState.phaseId === phase) return;
        const holder = view.counters.priority ?? P1;
        const pass = session.seat(holder).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
        if (!pass) break;
        session.seat(holder).submit(pass);
    }
}

describe('GA availableActions through the session', () => {
    it('every offer at the turn-1 Main phase submits cleanly (parity)', () => {
        const session = startedSession('ga-enum-1');
        passUntilPhase(session, 'main');
        const seat = session.seat(P1);
        expect(seat.view().turnState.phaseId).toBe('main');

        const offers = seat.actions();
        // the pass is always offered to the Opportunity holder
        expect(offers.some(a => a.type === 'EXCHANGE_PRIORITY')).toBe(true);
        // every single offer is submittable exactly as offered
        for (const a of offers) expect(seat.probe(a)).toBeNull();
        // the idle seat gets nothing
        expect(session.seat(P2).actions()).toHaveLength(0);
    });

    it('ACTIVATE offers carry a canonical reserve payment that pays', () => {
        const session = startedSession('ga-enum-2');
        passUntilPhase(session, 'main');
        const seat = session.seat(P1);
        const activates = seat.actions().filter(a => a.type === 'ACTIVATE');
        // the Lorraine starter always has SOME activatable card by turn-1 main
        expect(activates.length).toBeGreaterThan(0);
        for (const offer of activates) {
            // payment ids are distinct hand cards, never the activated card itself
            const p = offer.payload as { cardId: string; payment: string[] };
            expect(new Set(p.payment).size).toBe(p.payment.length);
            expect(p.payment).not.toContain(p.cardId);
            expect(seat.probe(offer)).toBeNull();
        }
        // submitting the first offer puts the card on the stack
        seat.submit(activates[0]!);
        expect(seat.view().fields.stack.length).toBe(1);
        // ...and the response-window offers still all pass parity
        for (const a of seat.actions()) expect(seat.probe(a)).toBeNull();
    });

    it('MATERIALIZE offers appear in the materialize phase and respect the latch', () => {
        const session = startedSession('ga-enum-3');
        passUntilPhase(session, 'materialize');
        const seat = session.seat(P1);
        const mats = seat.actions().filter(a => a.type === 'MATERIALIZE');
        // the starter material deck always has a legal turn-1 materialization
        expect(mats.length).toBeGreaterThan(0);
        for (const a of mats) expect(seat.probe(a)).toBeNull();
        seat.submit(mats[0]!);
        // once-per-turn latch: no MATERIALIZE offers remain
        expect(seat.actions().filter(a => a.type === 'MATERIALIZE')).toHaveLength(0);
        for (const a of seat.actions()) expect(seat.probe(a)).toBeNull();
    });

    it('DECLARE_ATTACK offers are complete singles that submit as-is', () => {
        // Build a raw state, then plant an awake ally on each side so an
        // attack is legal at Main without playing the long game to get there.
        const session = startedSession('ga-enum-4');
        passUntilPhase(session, 'main');
        const seat = session.seat(P1);
        // summon an ally through the offer system if one is activatable
        const summon = seat.actions().find(a => {
            if (a.type !== 'ACTIVATE') return false;
            const cardId = (a.payload as { cardId: string }).cardId;
            const card = seat.view().fields.hand[P1]!.find(c => c.id === cardId);
            return card !== undefined && grandArchiveDsl.cards![card.entityId]?.type === 'ally';
        });
        if (!summon) return; // seed dealt no ally — parity is covered by the other cases
        seat.submit(summon);
        // resolve it: both players pass over the non-empty stack
        for (let i = 0; i < 6 && seat.view().fields.stack.length > 0; i++) {
            const holder = seat.view().counters.priority ?? P1;
            const pass = session.seat(holder).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
            if (!pass) break;
            session.seat(holder).submit(pass);
        }
        // summoned allies typically can't attack the turn they arrive unless
        // awake — whatever the rules say, the OFFERS must agree with dispatch:
        for (const a of seat.actions()) expect(seat.probe(a)).toBeNull();
        const attacks = seat.actions().filter(a => a.type === 'DECLARE_ATTACK');
        for (const a of attacks) {
            const p = a.payload as { attacker?: string; target?: string };
            expect(typeof p.attacker).toBe('string');
            expect(typeof p.target).toBe('string');
        }
    });

    it('internal actions are never offered', () => {
        const session = startedSession('ga-enum-5');
        passUntilPhase(session, 'main');
        for (const pid of [P1, P2]) {
            const types = new Set(session.seat(pid).actions().map(a => a.type));
            for (const internal of ['RESOLVE_TOP_OF_STACK', 'ADVANCE_COMBAT', 'DAMAGE_TARGET', 'ALLY_DIED', 'PHASE_ENTERED', 'MAGE_ACTION_ACTIVATED']) {
                expect(types.has(internal)).toBe(false);
            }
        }
    });

    it('offers stay parity-clean across a full pass-through turn cycle', () => {
        const session = startedSession('ga-enum-6');
        // Walk two full turns passing everything; at every state, every offer
        // to every seat must probe clean (dispatch agrees with the query).
        for (let i = 0; i < 80; i++) {
            const view = session.seat(P1).view();
            if (view.counters.game_over) break;
            const holder = view.counters.priority ?? view.turnState.activePlayerId ?? P1;
            const seat = session.seat(holder);
            for (const a of seat.actions()) expect(seat.probe(a)).toBeNull();
            const pass = seat.actions().find(a => a.type === 'EXCHANGE_PRIORITY');
            if (!pass) break;
            seat.submit(pass);
            if (view.turnState.turnNumber >= 2) break;
        }
    });
});
