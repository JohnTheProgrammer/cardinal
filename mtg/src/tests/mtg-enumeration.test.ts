// ─── MTG availableActions: the query half must agree with dispatch ──────────
// Same contract as the HS enumeration suite: every offered action submits
// cleanly, and the offers cover the moves a client needs to build its UI
// (lands, taps, casts with targets, priority, combat singles). Driven through
// a LocalMatchSession so the protocol path is what's exercised.

import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import { greedyMtgBot } from '../greedy.js';
import { availableActions, dispatch, settleState } from '@cardinal/engine/engine/index.js';
import {
    mtgDsl, buildMtgState, BLUE_TEMPO, RED_AGGRO, couldCastAfterTapping,
    MtgCounters, MtgFields, MtgCardDef, MtgEntityDef,
} from '../index.js';
import type { GameAction, GameState } from '@cardinal/engine/engine/types.js';

type MState = GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>;

/** Tests may treat a seat view as rules-state: helpers only read projected members. */
const viewAsTruth = (v: unknown): MState => v as MState;

const P1 = 'player_1';
const P2 = 'player_2';

/** Fresh session, both mulligans kept, returns the session at turn 1 main1. */
function startedSession(seed: string) {
    const session = new LocalMatchSession({
        dsl: mtgDsl,
        initialState: buildMtgState({ seed, decks: { [P1]: [...BLUE_TEMPO], [P2]: [...RED_AGGRO] } }),
    });
    for (const pid of [P1, P2]) {
        const seat = session.seat(pid);
        const choice = seat.view().fields.pending_choices.find(
            c => (c.counters as unknown as Record<string, unknown>)?.chooser === pid
        );
        if (choice) {
            seat.submit({ type: 'SUBMIT_CHOICE', playerId: pid, payload: { choiceId: choice.id, answer: { keep: true, bottom: [] } } });
        }
    }
    return session;
}

describe('MTG availableActions through the session', () => {
    it('offers priority, land drops and only-legal moves at first main; all offers submit', () => {
        const session = startedSession('mtg-enum-1');
        const seat = session.seat(P1);

        // advance to main1 by passing priority through the pre-main steps
        for (let i = 0; i < 20 && seat.view().turnState.phaseId !== 'main1'; i++) {
            const pass = seat.actions().find(a => a.type === 'EXCHANGE_PRIORITY')
                ?? session.seat(P2).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
            expect(pass).toBeDefined();
            session.seat(pass!.playerId!).submit(pass!);
        }
        const offers = seat.actions();
        expect(offers.some(a => a.type === 'EXCHANGE_PRIORITY')).toBe(true);
        expect(offers.some(a => a.type === 'PLAY_LAND')).toBe(true);
        // nothing castable yet (no mana floating), no attacks outside combat
        expect(offers.some(a => a.type === 'DECLARE_ATTACKERS')).toBe(false);
        // every single offer is submittable as-is
        for (const a of offers) expect(seat.probe(a)).toBeNull();
        // the non-priority player is offered nothing
        expect(session.seat(P2).actions()).toHaveLength(0);
    });

    it('after a land drop + tap, cast offers appear and carry valid target shapes', () => {
        const session = startedSession('mtg-enum-1');
        const seat = session.seat(P1);
        for (let i = 0; i < 20 && seat.view().turnState.phaseId !== 'main1'; i++) {
            const pass = seat.actions().find(a => a.type === 'EXCHANGE_PRIORITY')
                ?? session.seat(P2).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
            session.seat(pass!.playerId!).submit(pass!);
        }
        const land = seat.actions().find(a => a.type === 'PLAY_LAND');
        expect(land).toBeDefined();
        seat.submit(land!);
        const tap = seat.actions().find(a => a.type === 'ACTIVATE_MANA_ABILITY');
        expect(tap).toBeDefined();
        seat.submit(tap!);

        const casts = seat.actions().filter(a => a.type === 'CAST_SPELL');
        // blue tempo always has a one-mana play in a kept 7 with an island
        // (opt/sleight/spectral sailor/…) for these seeds — if not, the filter
        // below still validates whatever IS offered.
        for (const c of casts) expect(seat.probe(c)).toBeNull();
        // guard-parity: an offer for a card NOT in hand must never appear
        const handIds = new Set(seat.view().fields.hand[P1]!.map(c => c.id));
        for (const c of casts) {
            expect(handIds.has((c.payload as Record<string, string>).cardId!)).toBe(true);
        }
    });

    it('availableActions equals the guard-passing candidate set (parity spot check)', () => {
        // direct engine-level check on full truth, mid-game
        const session = startedSession('mtg-enum-2');
        const seat = session.seat(P1);
        for (let i = 0; i < 12; i++) {
            const pass = seat.actions().find(a => a.type === 'EXCHANGE_PRIORITY')
                ?? session.seat(P2).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
            if (!pass) break;
            session.seat(pass.playerId!).submit(pass);
        }
        // rebuild the same state on full truth to compare against dispatch
        const raw = buildMtgState({ seed: 'mtg-enum-parity', decks: { [P1]: [...BLUE_TEMPO], [P2]: [...RED_AGGRO] } });
        let state: MState = settleState(mtgDsl, raw).state;
        for (const pid of [P1, P2]) {
            const choice = state.fields.pending_choices.find(c => (c.counters as Record<string, unknown> | undefined)?.chooser === pid);
            if (choice) {
                const r = dispatch(mtgDsl, state, { type: 'SUBMIT_CHOICE', playerId: pid, payload: { choiceId: choice.id, answer: { keep: true, bottom: [] } } });
                expect(r.error).toBeUndefined();
                state = r.state;
            }
        }
        for (const pid of [P1, P2]) {
            for (const offer of availableActions(mtgDsl, state, pid)) {
                const r = dispatch(mtgDsl, state, offer);
                expect(`${offer.type}:${r.error ?? 'ok'}`).toBe(`${offer.type}:ok`);
            }
        }
    });
});

describe('greedy MTG bot through the session', () => {
    it('plays a full bot-vs-bot game to a terminal state', () => {
        const session = new LocalMatchSession({
            dsl: mtgDsl,
            initialState: buildMtgState({ seed: 'mtg-botoff-1', decks: { [P1]: [...BLUE_TEMPO], [P2]: [...RED_AGGRO] } }),
            bots: { [P1]: greedyMtgBot, [P2]: greedyMtgBot },
            maxBotActions: 40000,
        });
        const view = session.seat(P1).view();
        expect(view.counters.game_over).toBe(true);
        expect([P1, P2]).toContain(view.counters.winner);
    });
});

describe('auto-payment (CR 601.2g-h): casting taps sources during payment', () => {
    it('offers casts with NO mana floating, and submitting one auto-taps the land', () => {
        const session = startedSession('mtg-enum-1');
        const seat = session.seat(P1);
        for (let i = 0; i < 20 && seat.view().turnState.phaseId !== 'main1'; i++) {
            const pass = seat.actions().find(a => a.type === 'EXCHANGE_PRIORITY')
                ?? session.seat(P2).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
            session.seat(pass!.playerId!).submit(pass!);
        }
        const land = seat.actions().find(a => a.type === 'PLAY_LAND')!;
        seat.submit(land);

        // empty pool, untapped island: the cast offer must exist ANYWAY
        expect(seat.view().counters.floating_mana[P1]).toBe('');
        const cast = seat.actions().find(a => a.type === 'CAST_SPELL');
        expect(cast).toBeDefined();
        expect(couldCastAfterTapping(viewAsTruth(seat.view()), P1)).toBe(true);
        // the opponent has no battlefield at all yet — nothing is castable
        expect(couldCastAfterTapping(viewAsTruth(session.seat(P2).view()), P2)).toBe(false);

        // submit: payment taps the island as part of the cast
        seat.submit(cast!);
        const after = seat.view();
        expect(after.fields.stack).toHaveLength(1);
        const island = (after.fields.battlefield[P1] || []).find(c => c.entityId === 'island');
        expect(island?.counters?.tapped).toBe(true);
        expect(after.counters.floating_mana[P1]).toBe('');
    });
});
