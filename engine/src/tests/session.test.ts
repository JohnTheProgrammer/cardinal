// ─── LocalMatchSession: the protocol boundary, tested from a seat's chair ────
// A seat must only ever receive playerView/playerDelta output, JSON-clean.
// These tests sit where a remote client would and check what crosses.

import { LocalMatchSession } from '../session/index.js';
import type { SeatEvent, SeatUpdate } from '../session/index.js';
import { greedyHearthstoneBot } from '../simulation/greedy.js';
import {
    buildHearthstoneState,
    HSCounters, HSFields, HSCardDef, HSEntityDef,
    hearthstoneDsl,
} from '../dsls/hearthstone/index.js';
import { MAGE_DECK, PALADIN_DECK } from '../dsls/hearthstone/decks.js';
import {
    buildGrandArchiveState, validateGrandArchiveDeck, grandArchiveDsl,
    LORRAINE_STARTER, RAI_STARTER,
    GACounters, GAFields, GACardDef, GAEntityDef,
} from '../dsls/grand-archive/index.js';

type Ev = SeatEvent<HSCounters, HSFields, HSCardDef, HSEntityDef>;
type Up = SeatUpdate<HSCounters, HSFields, HSCardDef, HSEntityDef>;

const P1 = 'player_1';
const P2 = 'player_2';

function makeSession(opts?: { bot?: boolean; seed?: string }) {
    return new LocalMatchSession({
        dsl: hearthstoneDsl,
        initialState: buildHearthstoneState({
            seed: opts?.seed ?? 'session-test-1',
            decks: { [P1]: MAGE_DECK, [P2]: PALADIN_DECK },
            heroPowers: { [P1]: 'fireblast', [P2]: 'reinforce' },
        }),
        bots: opts?.bot ? { [P2]: greedyHearthstoneBot } : {},
    });
}

const updates = (evs: Ev[]): Up[] => evs.filter((e): e is Up => e.kind === 'update');

describe('LocalMatchSession — redaction at the boundary', () => {
    it('a seat view hides the entropy source and the opponent hand, keeps counts', () => {
        const session = makeSession();
        const view = session.seat(P1).view();

        expect((view as Record<string, unknown>).seed).toBeUndefined();
        expect((view as Record<string, unknown>).nonce).toBeUndefined();
        expect(view.viewerId).toBe(P1);

        // own hand: real cards; opponent hand: count-preserving stubs
        expect(view.fields.hand[P1]!.length).toBeGreaterThan(0);
        expect(view.fields.hand[P1]!.every(c => c.entityId !== '')).toBe(true);
        expect(view.fields.hand[P2]!.length).toBeGreaterThan(0);
        expect(view.fields.hand[P2]!.every(c => (c as unknown as { hidden?: boolean }).hidden === true)).toBe(true);

        // decks: nobody sees contents, sizes stay public
        expect(view.fields.deck[P1]!.every(c => (c as unknown as { hidden?: boolean }).hidden === true)).toBe(true);
        expect(view.fields.deck[P1]!.length).toBeGreaterThan(0);
    });

    it('every event is JSON-clean (functions never cross the wire)', () => {
        const session = makeSession();
        const seat = session.seat(P1);
        const view = seat.view();
        // hydrated instances carry def behavior in truth; a seat's copy must not
        const anyFunctions = (v: unknown): boolean => {
            if (typeof v === 'function') return true;
            if (v && typeof v === 'object') return Object.values(v).some(anyFunctions);
            return false;
        };
        expect(anyFunctions(view)).toBe(false);
    });

    it('probe answers legality without changing state', () => {
        const session = makeSession();
        const seat = session.seat(P1);
        const before = JSON.stringify(seat.view());
        expect(seat.probe({ type: 'HEARTHSTONE_END_TURN', playerId: P1 })).not.toBeNull(); // mulligan freeze
        expect(JSON.stringify(seat.view())).toBe(before);
    });

    it('a rejected submit errors ONLY the submitting seat and changes nothing', () => {
        const session = makeSession();
        const p1Events: Ev[] = [];
        const p2Events: Ev[] = [];
        session.seat(P1).onEvent(e => p1Events.push(e));
        session.seat(P2).onEvent(e => p2Events.push(e));

        session.seat(P1).submit({ type: 'PLAY_CARD', playerId: P1, payload: { cardId: 'nope' } });
        expect(p1Events).toHaveLength(1);
        expect(p1Events[0]!.kind).toBe('error');
        expect(p2Events).toHaveLength(0);
    });
});

describe('LocalMatchSession — bot seats and full flow', () => {
    it('the bot answers its mulligan at construction; the human choice stays open', () => {
        const session = makeSession({ bot: true });
        const view = session.seat(P1).view();
        const pending = view.fields.pending_choices;
        expect(pending).toHaveLength(1);
        expect((pending[0]!.counters as unknown as Record<string, unknown>).chooser).toBe(P1);
    });

    it('answering the human mulligan starts the game and lets the bot act when its turn comes', () => {
        const session = makeSession({ bot: true });
        const seat = session.seat(P1);
        const events: Ev[] = [];
        seat.onEvent(e => events.push(e));

        const choice = seat.view().fields.pending_choices[0]!;
        seat.submit({ type: 'SUBMIT_CHOICE', playerId: P1, payload: { choiceId: choice.id, answer: { replace: [] } } });

        const ups = updates(events);
        expect(ups.length).toBeGreaterThan(0);
        const last = ups[ups.length - 1]!.view;
        // game clock started, player_1 (first player) to move
        expect(last.turnState.phaseId).toBe('main');
        expect(last.turnState.activePlayerId).toBe(P1);

        // end the turn: the bot must play its whole turn and hand it back
        seat.submit({ type: 'HEARTHSTONE_END_TURN', playerId: P1 });
        const after = updates(events);
        const finalView = after[after.length - 1]!.view;
        expect(finalView.turnState.activePlayerId).toBe(P1);
        expect(finalView.turnState.turnNumber).toBe(2);
        // the bot's moves arrived as separate updates with bot-caused roots
        expect(after.some(u => u.cause.playerId === P2)).toBe(true);
    });

    it('scrubs the bot draw in the human delta but keeps the journal shape', () => {
        const session = makeSession({ bot: true });
        const seat = session.seat(P1);
        const events: Ev[] = [];
        seat.onEvent(e => events.push(e));

        const choice = seat.view().fields.pending_choices[0]!;
        seat.submit({ type: 'SUBMIT_CHOICE', playerId: P1, payload: { choiceId: choice.id, answer: { replace: [] } } });
        seat.submit({ type: 'HEARTHSTONE_END_TURN', playerId: P1 });

        // the bot's start-of-turn draw: a MOVE_ENTITY into ITS hand must be
        // blanked for us (entityId '') — traffic public, identity private
        const botUpdates = updates(events).filter(u => u.cause.playerId === P2 || u.cause.type === 'HEARTHSTONE_END_TURN');
        const draws = botUpdates
            .flatMap(u => u.delta)
            .filter(a => a.type === 'MOVE_ENTITY' && (a.payload as Record<string, unknown>).toField === 'hand'
                && (a.payload as Record<string, unknown>).toPlayerId === P2);
        expect(draws.length).toBeGreaterThan(0);
        expect(draws.every(a => (a.payload as Record<string, unknown>).entityId === '')).toBe(true);
    });

    it('every update carries the seat\'s legal actions; a frozen seat gets only its choice', () => {
        const session = makeSession({ bot: true });
        const seat = session.seat(P1);

        // during the mulligan freeze: our only move is answering our choice
        const opening = seat.actions();
        expect(opening.length).toBeGreaterThan(0);
        expect(opening.every(a => a.type === 'SUBMIT_CHOICE')).toBe(true);

        const events: Ev[] = [];
        seat.onEvent(e => events.push(e));
        const choice = seat.view().fields.pending_choices[0]!;
        seat.submit({ type: 'SUBMIT_CHOICE', playerId: P1, payload: { choiceId: choice.id, answer: { replace: [] } } });

        const ups = updates(events);
        const last = ups[ups.length - 1]!;
        // our turn: end-turn must be offered; every offered action is submittable
        expect(last.actions.some(a => a.type === 'HEARTHSTONE_END_TURN')).toBe(true);
        for (const a of last.actions.slice(0, 10)) {
            expect(seat.probe(a)).toBeNull();
        }

        // hand the turn over: while the bot's turn resolves, our mid-burst
        // updates offer nothing; the final one (turn back to us) offers moves
        seat.submit({ type: 'HEARTHSTONE_END_TURN', playerId: P1 });
        const after = updates(events);
        const midBurst = after.filter(u => u.cause.playerId === P2 && u.view.turnState.activePlayerId === P2);
        expect(midBurst.every(u => u.actions.length === 0)).toBe(true);
        expect(after[after.length - 1]!.actions.length).toBeGreaterThan(0);
    });

    it('plays a full bot-vs-bot game to a terminal state through the session', () => {
        const session = new LocalMatchSession({
            dsl: hearthstoneDsl,
            initialState: buildHearthstoneState({
                seed: 'session-botoff-1',
                decks: { [P1]: MAGE_DECK, [P2]: PALADIN_DECK },
                heroPowers: { [P1]: 'fireblast', [P2]: 'reinforce' },
            }),
            bots: { [P1]: greedyHearthstoneBot, [P2]: greedyHearthstoneBot },
            maxBotActions: 2000,
        });
        const view = session.seat(P1).view();
        expect(view.counters.game_over).toBe(true);
        expect([P1, P2]).toContain(view.counters.winner);
    });
});

// ─── Grand Archive hosted through the same session contract ──────────────────
// GA is hosted exactly like HS/MTG: buildGrandArchiveState → LocalMatchSession
// (the host settles the raw state itself). GA has no mulligan, so after settle
// the first player already holds Opportunity at Main.

type GaEv = SeatEvent<GACounters, GAFields, GACardDef, GAEntityDef>;

function makeGaSession(seed = 'ga-session-1') {
    return new LocalMatchSession({
        dsl: grandArchiveDsl,
        initialState: buildGrandArchiveState({
            seed,
            decks: { [P1]: LORRAINE_STARTER, [P2]: RAI_STARTER },
        }),
    });
}

describe('LocalMatchSession — Grand Archive at the boundary', () => {
    it('both seats get a redacted view: no entropy, opponent hand as stubs, own hand real', () => {
        const session = makeGaSession();

        for (const [me, opp] of [[P1, P2], [P2, P1]] as const) {
            const view = session.seat(me).view();
            expect((view as Record<string, unknown>).seed).toBeUndefined();
            expect((view as Record<string, unknown>).nonce).toBeUndefined();
            expect(view.viewerId).toBe(me);

            // own hand: seven real cards (the level-0 spirit's opening draw)
            expect(view.fields.hand[me]!.length).toBe(7);
            expect(view.fields.hand[me]!.every(c => c.entityId !== '')).toBe(true);
            // opponent hand: count-preserving stubs, identity hidden
            expect(view.fields.hand[opp]!.length).toBe(7);
            expect(view.fields.hand[opp]!.every(c => (c as unknown as { hidden?: boolean }).hidden === true)).toBe(true);

            // main deck: nobody sees contents either way, sizes public
            expect(view.fields.main_deck[opp]!.every(c => (c as unknown as { hidden?: boolean }).hidden === true)).toBe(true);
            expect(view.fields.main_deck[me]!.length).toBeGreaterThan(0);
        }
    });

    it('every event is JSON-clean (no functions cross the wire)', () => {
        const session = makeGaSession();
        const view = session.seat(P1).view();
        const anyFunctions = (v: unknown): boolean => {
            if (typeof v === 'function') return true;
            if (v && typeof v === 'object') return Object.values(v).some(anyFunctions);
            return false;
        };
        expect(anyFunctions(view)).toBe(false);
    });

    it('a legal first action (pass Opportunity) dispatches cleanly and updates both seats', () => {
        const session = makeGaSession();
        const seat = session.seat(P1);
        // GA opens with player_1 at Main holding Opportunity — no mulligan gate.
        const view = seat.view();
        expect(view.turnState.activePlayerId).toBe(P1);
        expect(view.counters.priority).toBe(P1);

        const pass = seat.actions().find(a => a.type === 'EXCHANGE_PRIORITY');
        expect(pass).toBeDefined();
        expect(seat.probe(pass!)).toBeNull(); // legal, and probe leaves state untouched

        const p1Events: GaEv[] = [];
        const p2Events: GaEv[] = [];
        session.seat(P1).onEvent(e => p1Events.push(e));
        session.seat(P2).onEvent(e => p2Events.push(e));
        seat.submit(pass!);

        // both seats saw the update, neither saw an error
        expect(p1Events.some(e => e.kind === 'update')).toBe(true);
        expect(p2Events.some(e => e.kind === 'update')).toBe(true);
        expect([...p1Events, ...p2Events].every(e => e.kind !== 'error')).toBe(true);
    });

    it('a rejected submit errors ONLY the submitting seat and changes nothing', () => {
        const session = makeGaSession();
        const before = JSON.stringify(session.seat(P1).view());
        const p1Events: GaEv[] = [];
        const p2Events: GaEv[] = [];
        session.seat(P1).onEvent(e => p1Events.push(e));
        session.seat(P2).onEvent(e => p2Events.push(e));

        session.seat(P1).submit({ type: 'ACTIVATE', playerId: P1, payload: { cardId: 'nope' } });
        expect(p1Events).toHaveLength(1);
        expect(p1Events[0]!.kind).toBe('error');
        expect(p2Events).toHaveLength(0);
        expect(JSON.stringify(session.seat(P1).view())).toBe(before);
    });
});

describe('Grand Archive deck legality (validateGrandArchiveDeck)', () => {
    it('both builtin starter decks pass', () => {
        expect(validateGrandArchiveDeck({ main: LORRAINE_STARTER.main, material: LORRAINE_STARTER.material })).toBe(true);
        expect(validateGrandArchiveDeck({ main: RAI_STARTER.main, material: RAI_STARTER.material })).toBe(true);
    });

    it('buildGrandArchiveState({validateDecks:true}) accepts the builtins', () => {
        expect(() => buildGrandArchiveState({
            seed: 'ga-legal',
            decks: { [P1]: LORRAINE_STARTER, [P2]: RAI_STARTER },
            validateDecks: true,
        })).not.toThrow();
    });

    it('rejects an oversized material deck with a clear message', () => {
        const bloated = { ...LORRAINE_STARTER, material: [...LORRAINE_STARTER.material, 'bauble_of_abundance'] };
        const verdict = validateGrandArchiveDeck({ main: bloated.main, material: bloated.material });
        expect(verdict).not.toBe(true);
        expect(verdict as string).toMatch(/Material deck.*maximum is 12/);
    });

    it('rejects a duplicate-heavy main deck (>4 copies) with a clear message', () => {
        // 60-card main that respects size but stacks 5 copies of one card.
        const dupHeavy = [...Array(5).fill('fireball'), ...RAI_STARTER.main.filter(c => c !== 'fireball')];
        const padded = dupHeavy.length >= 60 ? dupHeavy : [...dupHeavy, ...Array(60 - dupHeavy.length).fill('careful_study')];
        const verdict = validateGrandArchiveDeck({ main: padded, material: RAI_STARTER.material });
        expect(verdict).not.toBe(true);
        expect(verdict as string).toMatch(/copies of .* maximum is 4/);
    });

    it('rejects a material deck with no level-0 champion', () => {
        // Drop the level-0 spirit; the rest can\'t be seated as a starting champion.
        const noSpirit = LORRAINE_STARTER.material.filter(id => id !== 'spirit_of_wind');
        const verdict = validateGrandArchiveDeck({ main: LORRAINE_STARTER.main, material: noSpirit });
        expect(verdict).not.toBe(true);
        expect(verdict as string).toMatch(/exactly one level-0 champion/);
    });

    it('rejects an ally placed in the material deck (wrong zone type)', () => {
        const wrongZone = [...LORRAINE_STARTER.material.slice(0, 11), 'banner_knight'];
        const verdict = validateGrandArchiveDeck({ main: LORRAINE_STARTER.main, material: wrongZone });
        expect(verdict).not.toBe(true);
        expect(verdict as string).toMatch(/cannot be included/);
    });
});
