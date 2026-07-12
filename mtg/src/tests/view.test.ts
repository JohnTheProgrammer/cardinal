import { createGameState, settleState, dispatch, playerView, playerDelta, engineActionRegistry, revealEntity, concealEntity, removeEntity, addModifier, validateDsl, visibleToAll, visibleToOwner, visibleToNone } from '@cardinal/engine/engine/index.js';
import { mtgDsl, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef } from '../index.js';
import { GameState, GameDefinition } from '@cardinal/engine/engine/types.js';

type MState = GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>;

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** A real settled game: p1 runs Islands, p2 runs Mountains — so any 'mountain'
 *  template id appearing in p1's view is, by construction, a leak. */
function newGame(seed = 'view-a') {
    const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(
        mtgDsl, seed, 2,
        { player_1: { decks: { main: Array(20).fill('island') } }, player_2: { decks: { main: Array(20).fill('mountain') } } },
    );
    let s = settleState(mtgDsl, raw).state;
    // Answer the opening mulligan choices (both keep) — every ordinary action
    // is frozen until they clear.
    for (let i = 0; s.fields.pending_choices[0]?.entityId === 'mulligan'; i++) {
        if (i > 10) throw new Error('mulligan choices did not clear');
        const c = s.fields.pending_choices[0]!;
        const res = dispatch(mtgDsl, s, {
            type: 'SUBMIT_CHOICE', playerId: c.counters!.chooser as string,
            payload: { choiceId: c.id, answer: { keep: true, bottom: [] } },
        });
        if (res.error) throw new Error(`keep: ${res.error}`);
        s = res.state;
    }
    return s;
}

const act = (state: MState, type: string, playerId: string, payload?: Record<string, unknown>) =>
    dispatch(mtgDsl, state, { type, playerId, ...(payload ? { payload } : {}) });

/** Run an engine action's reducer directly (engine actions are queue-internal;
 *  reducers are pure functions, so unit-testing them needs no dispatch). */
const runEngine = (state: MState, action: { type: string; payload: Record<string, unknown> }): MState =>
    engineActionRegistry[action.type]!(state, action, mtgDsl as GameDefinition<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, () => {}) as MState;

const isStub = (e: unknown) =>
    (e as { hidden?: boolean }).hidden === true && (e as { id: string }).id === '';

// ─── playerView: static field visibility ─────────────────────────────────────

describe('playerView — static field visibility', () => {
    it("shows your own hand, stubs the opponent's (count preserved, no ids)", () => {
        const s = newGame();
        const v1 = playerView(mtgDsl, s, 'player_1');

        expect(v1.fields.hand.player_1).toHaveLength(7);
        expect(v1.fields.hand.player_1!.every(c => c.entityId === 'island')).toBe(true);

        expect(v1.fields.hand.player_2).toHaveLength(7); // hand SIZE is public
        expect(v1.fields.hand.player_2!.every(isStub)).toBe(true);
    });

    it('hides the library from its OWNER too — you know your decklist, not your deck order', () => {
        const s = newGame();
        const v1 = playerView(mtgDsl, s, 'player_1');
        expect(v1.fields.deck.player_1).toHaveLength(13);
        expect(v1.fields.deck.player_1!.every(isStub)).toBe(true);
        expect(v1.fields.deck.player_2!.every(isStub)).toBe(true);
    });

    it('public zones pass through untouched (battlefield, stack, graveyard)', () => {
        let s = newGame();
        // p1 plays a land so a public zone has content.
        for (let i = 0; s.turnState.phaseId !== 'main1'; i++) {
            const res = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (res.error) throw new Error(`priority walk: ${res.error}`);
            if (i > 100) throw new Error('priority walk did not reach main1');
            s = res.state;
        }
        const landId = s.fields.hand.player_1![0]!.id;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: landId }).state;

        const v2 = playerView(mtgDsl, s, 'player_2'); // the OPPONENT sees it
        expect(v2.fields.battlefield.player_1!.some(c => c.id === landId && c.entityId === 'island')).toBe(true);
    });

    it('strips seed and nonce — the master leak', () => {
        const s = newGame();
        const v = playerView(mtgDsl, s, 'player_1') as unknown as Record<string, unknown>;
        expect('seed' in v).toBe(false);
        expect('nonce' in v).toBe(false);
        // Setup input never rides the state (onSetup gets it as an argument),
        // so turnState carries nothing to strip.
        expect('setupConfig' in (v.turnState as Record<string, unknown>)).toBe(false);
        expect(v.viewerId).toBe('player_1');

        // A view of the RAW pre-settle state (fully set up, clock not
        // started) must not leak the opponent's decklist either — hydrated
        // decks sit in hidden fields and stub normally.
        const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(
            mtgDsl, 'view-raw', 2,
            { player_1: { decks: { main: Array(20).fill('island') } }, player_2: { decks: { main: Array(20).fill('mountain') } } },
        );
        const rawView = playerView(mtgDsl, raw, 'player_1') as unknown as Record<string, unknown>;
        expect(JSON.stringify(rawView)).not.toContain('mountain');
    });

    it("PROPERTY: no hidden template id survives anywhere in the opponent's serialized view", () => {
        // p2's cards are all Mountains and none are public yet, so the string
        // 'mountain' in p1's view — fields, counters, effects, anywhere — is a leak.
        const s = newGame();
        const serialized = JSON.stringify(playerView(mtgDsl, s, 'player_1'));
        expect(serialized).not.toContain('mountain');
        // And the view is not over-redacted: p1's own cards are present.
        expect(serialized).toContain('island');
    });
});

// ─── The reveals store (REVEAL_ENTITY / CONCEAL_ENTITY) ─────────────────────

describe('reveals — punching exceptions into field visibility', () => {
    it('positional reveal: top of a library becomes visible to the named viewer ONLY', () => {
        let s = newGame();
        s = runEngine(s, revealEntity({
            field: 'deck', fieldPlayerId: 'player_2', index: 0, amount: 1, toPlayers: ['player_1'],
        }) as { type: string; payload: Record<string, unknown> });

        const topId = s.fields.deck.player_2![0]!.id;
        const v1 = playerView(mtgDsl, s, 'player_1');
        expect(v1.fields.deck.player_2![0]!.id).toBe(topId);      // p1 sees the real card
        expect(v1.fields.deck.player_2![0]!.entityId).toBe('mountain');
        expect(isStub(v1.fields.deck.player_2![1])).toBe(true);   // …and only that card

        // The OWNER was not granted sight — their own library stays hidden.
        const v2 = playerView(mtgDsl, s, 'player_2');
        expect(v2.fields.deck.player_2!.every(isStub)).toBe(true);
    });

    it("'all' reveals to every player; CONCEAL_ENTITY retracts; REMOVE_ENTITY sweeps", () => {
        let s = newGame();
        const topId = s.fields.deck.player_2![0]!.id;
        s = runEngine(s, revealEntity({ entityIds: [topId], toPlayers: 'all' }) as never);

        expect(playerView(mtgDsl, s, 'player_1').fields.deck.player_2![0]!.id).toBe(topId);
        expect(playerView(mtgDsl, s, 'player_2').fields.deck.player_2![0]!.id).toBe(topId);

        const concealed = runEngine(s, concealEntity({ entityIds: [topId] }) as never);
        expect(playerView(mtgDsl, concealed, 'player_1').fields.deck.player_2!.every(isStub)).toBe(true);
        expect(concealed.reveals).toHaveLength(0);

        // Alternative path: the entity ceases to exist → its reveal goes with it.
        const removed = runEngine(s, removeEntity({ entityId: topId }) as never);
        expect(removed.reveals).toHaveLength(0);
    });

    it('duplicate reveals are not double-recorded; empty ranges are no-ops', () => {
        let s = newGame();
        const reveal = revealEntity({ field: 'deck', fieldPlayerId: 'player_2', toPlayers: ['player_1'] });
        s = runEngine(s, reveal as never);
        s = runEngine(s, reveal as never);
        expect(s.reveals).toHaveLength(1);

        const before = s;
        s = runEngine(s, revealEntity({ field: 'deck', fieldPlayerId: 'player_2', index: 99, toPlayers: 'all' }) as never);
        expect(s).toBe(before); // nothing at index 99 → same state back
    });

    it("a reveal addressed to someone else is itself hidden from the viewer's reveals list", () => {
        let s = newGame();
        const topId = s.fields.deck.player_2![0]!.id;
        s = runEngine(s, revealEntity({ entityIds: [topId], toPlayers: ['player_1'] }) as never);
        expect(playerView(mtgDsl, s, 'player_1').reveals).toHaveLength(1);
        expect(playerView(mtgDsl, s, 'player_2').reveals).toHaveLength(0);
    });
});

// ─── Effect rows can leak hidden identities ──────────────────────────────────

describe('playerView — effects whose source is hidden are omitted', () => {
    it("an effect sourced from a hidden-zone card doesn't reach the opponent's view", () => {
        let s = newGame();
        const hiddenCard = s.fields.hand.player_2![0]!; // p2's hand: hidden from p1
        s = runEngine(s, addModifier({
            modifier: {
                instanceId: 'leaky_effect',
                sourceInstanceId: hiddenCard.id,
                sourceTemplateId: 'mountain', // names the hidden card's identity
                modifierKey: 'x',
                layer: 0,
            },
        }) as never);

        // (Filter to the leaky row — a real game also carries the always-visible
        // standing crown-steal rule seeded at setup, which is not what's tested.)
        const leaky = (es?: typeof s.effects) => (es ?? []).filter(e => e.instanceId === 'leaky_effect');
        expect(leaky(playerView(mtgDsl, s, 'player_1').effects)).toHaveLength(0);  // omitted for p1
        expect(leaky(playerView(mtgDsl, s, 'player_2').effects)).toHaveLength(1);  // the owner sees it
    });
});

// ─── Scry integration: "look at the top card" is a reveal-to-self ────────────

describe('scry through the visibility layer (Opt)', () => {
    it('while the choice is pending the chooser sees the top card, the opponent never does', () => {
        // Hand-build: p1 has Opt and U floating; a known two-card library.
        let s = newGame('view-scry');
        for (let i = 0; s.turnState.phaseId !== 'main1'; i++) {
            const res = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (res.error) throw new Error(`priority walk: ${res.error}`);
            if (i > 100) throw new Error('priority walk did not reach main1');
            s = res.state;
        }
        const landId = s.fields.hand.player_1![0]!.id;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: landId }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: landId }).state;
        // Splice Opt into p1's hand via a real engine placement.
        s = runEngine(s, {
            type: 'PLACE_ENTITY',
            payload: { entity: { id: 'opt1', entityId: 'opt', name: 'Opt', type: 'instant', manaCost: 'U' }, toField: 'hand', toPlayerId: 'player_1' },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt1' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Opt resolves → reveal + choice

        const topId = s.fields.deck.player_1![0]!.id;
        expect(s.fields.pending_choices).toHaveLength(1);

        const chooserView = playerView(mtgDsl, s, 'player_1');
        expect(chooserView.fields.deck.player_1![0]!.id).toBe(topId);        // the look, realized
        expect(isStub(chooserView.fields.deck.player_1![1])).toBe(true);     // top card ONLY
        const opponentView = playerView(mtgDsl, s, 'player_2');
        expect(opponentView.fields.deck.player_1!.every(isStub)).toBe(true); // opponent sees nothing

        // Decision made → the reveal is retracted; the library goes fully dark again.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: true } }).state;
        expect(s.reveals).toHaveLength(0);
        expect(playerView(mtgDsl, s, 'player_1').fields.deck.player_1!.every(isStub)).toBe(true);
    });
});

// ─── Function-valued visibility: beyond public/owner/hidden ──────────────────

describe('visibility is a player-list function, not an enum', () => {
    it('Hanabi hands: everyone sees a hand EXCEPT its owner (inexpressible as an enum)', () => {
        const hanabiDsl = {
            ...mtgDsl,
            fields: mtgDsl.fields.map(f => f.id === 'hand'
                ? { ...f, visibility: (players: string[], ownerId: string | null) => players.filter(p => p !== ownerId) }
                : f),
        };
        const s = newGame();
        const v1 = playerView(hanabiDsl, s, 'player_1');
        expect(v1.fields.hand.player_1!.every(isStub)).toBe(true);                    // own hand: hidden
        expect(v1.fields.hand.player_2!.every(c => c.entityId === 'mountain')).toBe(true); // opponent's: visible
    });

    it('the canonical helpers behave as named', () => {
        const players = ['a', 'b', 'c'];
        expect(visibleToAll(players, 'a')).toEqual(players);
        expect(visibleToOwner(players, 'b')).toEqual(['b']);
        expect(visibleToOwner(players, null)).toEqual([]); // global field: no owner, nobody
        expect(visibleToNone(players, 'a')).toEqual([]);
    });
});

// ─── playerDelta: the journal, projected per viewer ──────────────────────────

describe('playerDelta — per-viewer delta filtering', () => {
    it('setup delta: hydration is unlogged, so no decklist reaches ANY seat (even unredacted)', () => {
        const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(
            mtgDsl, 'pd-a', 2,
            { player_1: { decks: { main: Array(20).fill('island') } }, player_2: { decks: { main: Array(20).fill('mountain') } } },
        );
        const { delta } = settleState(mtgDsl, raw);

        // onSetup (hydrate/shuffle/deal) is a pure unlogged transform — the
        // raw settle journal itself names no card identities. Decklist
        // knowledge belongs to whoever submitted the deck, not the journal.
        expect(delta.some(a => a.type === 'GAME_SETUP')).toBe(true);
        expect(JSON.stringify(delta)).not.toContain('island');
        expect(JSON.stringify(delta)).not.toContain('mountain');

        // And the per-seat projection stays index-preserving.
        const d1 = playerDelta(mtgDsl, raw, delta, 'player_1');
        expect(d1).toHaveLength(delta.length); // meta cross-references stay valid
    });

    it("a draw: the drawer's delta names the card, the opponent's sees only a card move", () => {
        // Walk priority passes until a dispatch's delta contains p2's draw.
        let s = newGame('pd-draw');
        let drawResult: ReturnType<typeof act> | undefined;
        for (let i = 0; i < 100 && !drawResult; i++) {
            // Declaring attackers/blockers is a turn-based action, not a priority
            // pass — answer the (empty) declaration so priority can flow.
            const decl = s.fields.pending_choices[0];
            const res = decl && (decl.entityId === 'declare_attackers' || decl.entityId === 'declare_blockers')
                ? act(s, 'SUBMIT_CHOICE', decl.counters!.chooser as string,
                    { answer: decl.entityId === 'declare_attackers' ? { attackerIds: [] } : { blocks: [] } })
                : act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (res.error) throw new Error(res.error);
            if (res.delta.some(a => a.type === 'DRAW_CARD')) drawResult = res;
            s = res.state;
        }
        const { previousState, delta } = drawResult!;
        const i = delta.findIndex(a => a.type === 'MOVE_ENTITY' && (a.payload as { toField: string }).toField === 'hand');
        const trueId = (delta[i]!.payload as { entityId: string }).entityId;

        const ownerDelta = playerDelta(mtgDsl, previousState, delta, 'player_2');
        const oppDelta = playerDelta(mtgDsl, previousState, delta, 'player_1');
        // Mid-batch visibility flip: the card is in a hidden deck when the move
        // fires, but the destination hand is owner-visible — the owner may see it.
        expect((ownerDelta[i]!.payload as { entityId: string }).entityId).toBe(trueId);
        expect((oppDelta[i]!.payload as { entityId: string }).entityId).toBe('');
        expect(oppDelta[i]!.type).toBe('MOVE_ENTITY'); // the traffic itself stays public
        expect(JSON.stringify(oppDelta)).not.toContain(trueId); // …and the id appears nowhere else
    });

    it('casting is public: the hand→stack move keeps its id for the opponent', () => {
        let s = newGame('pd-cast');
        for (let i = 0; s.turnState.phaseId !== 'main1'; i++) {
            const res = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (res.error) throw new Error(`priority walk: ${res.error}`);
            if (i > 100) throw new Error('priority walk did not reach main1');
            s = res.state;
        }
        const landId = s.fields.hand.player_1![0]!.id;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: landId }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: landId }).state;
        s = runEngine(s, {
            type: 'PLACE_ENTITY',
            payload: { entity: { id: 'opt1', entityId: 'opt', name: 'Opt', type: 'instant', manaCost: 'U' }, toField: 'hand', toPlayerId: 'player_1' },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt1' });

        const oppDelta = playerDelta(mtgDsl, cast.previousState, cast.delta, 'player_2');
        const mv = oppDelta.find(a => a.type === 'MOVE_ENTITY' && (a.payload as { toField: string }).toField === 'stack')!;
        expect((mv.payload as { entityId: string }).entityId).toBe('opt1'); // destination is public
    });

    it("scry: the chooser's delta shows the card going under; the opponent's shows only that one did", () => {
        // Same flow as the scry view test, capturing the SUBMIT_CHOICE dispatch.
        let s = newGame('pd-scry');
        for (let i = 0; s.turnState.phaseId !== 'main1'; i++) {
            const res = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (res.error) throw new Error(`priority walk: ${res.error}`);
            if (i > 100) throw new Error('priority walk did not reach main1');
            s = res.state;
        }
        const landId = s.fields.hand.player_1![0]!.id;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: landId }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: landId }).state;
        s = runEngine(s, {
            type: 'PLACE_ENTITY',
            payload: { entity: { id: 'opt1', entityId: 'opt', name: 'Opt', type: 'instant', manaCost: 'U' }, toField: 'hand', toPlayerId: 'player_1' },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt1' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;

        const resolve = act(s, 'EXCHANGE_PRIORITY', 'player_2'); // Opt resolves → reveal + choice
        const topId = resolve.state.fields.deck.player_1![0]!.id;
        // The reveal action itself is announced to the opponent (you can see
        // someone scry at a table) — but names no ids (positional form).
        const oppResolveDelta = playerDelta(mtgDsl, resolve.previousState, resolve.delta, 'player_2');
        expect(oppResolveDelta.some(a => a.type === 'REVEAL_ENTITY')).toBe(true);
        expect(JSON.stringify(oppResolveDelta)).not.toContain(topId);

        const submit = act(resolve.state, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: true } });
        const j = submit.delta.findIndex(a => a.type === 'MOVE_ENTITY' && (a.payload as { toField: string }).toField === 'deck');

        const chooserDelta = playerDelta(mtgDsl, submit.previousState, submit.delta, 'player_1');
        const oppDelta = playerDelta(mtgDsl, submit.previousState, submit.delta, 'player_2');
        // The chooser watched that card go under: the reveal is still live at
        // the move's moment (conceal comes after), so their delta keeps the id.
        expect((chooserDelta[j]!.payload as { entityId: string }).entityId).toBe(topId);
        // The opponent sees a card move deck→deck — a scry-to-bottom, faceless.
        expect((oppDelta[j]!.payload as { entityId: string }).entityId).toBe('');
        expect(JSON.stringify(oppDelta)).not.toContain(topId);
    });
});

// ─── Definition validation ───────────────────────────────────────────────────

describe('visibility validation', () => {
    it('rejects a non-function visibility (the enum-era string)', () => {
        const bad = {
            ...mtgDsl,
            fields: [...mtgDsl.fields, { id: 'oops', name: 'Oops', isOrdered: true, perPlayer: false, visibility: 'owner' as never }],
        };
        expect(() => validateDsl(bad as typeof mtgDsl)).toThrow(/must be a function/i);
    });

    it('rejects an owner-scoped rule on a global field (nobody would ever see it)', () => {
        const bad = {
            ...mtgDsl,
            fields: [...mtgDsl.fields, { id: 'oops2', name: 'Oops2', isOrdered: true, perPlayer: false, visibility: visibleToOwner }],
        };
        expect(() => validateDsl(bad as typeof mtgDsl)).toThrow(/owner-scoped but the field is not perPlayer/i);
    });
});

// ─── playerView: presentation layers (capability C — engine-generic) ─────────
// A synthetic DSL with a presentationLayers hook proves the engine's layer
// projection is game-agnostic: it ships the active layer to every viewer and
// withholds hidden layers, with ZERO knowledge of "face down" or "2/2".

describe('playerView — presentation layers (capability C)', () => {
    const layDsl = {
        counters: [],
        fields: [{ id: 'zone', name: 'Zone', isOrdered: false, perPlayer: false }],
        phases: {}, turns: {}, gameActions: {},
        presentationLayers: (_state: unknown, entity: { counters?: { hidden?: boolean } }) => {
            if (entity.counters?.hidden !== true) return undefined; // ordinary → project as today
            return [
                { tag: 'active', snapshot: { entityId: 'shell', label: 'public-shell' } },
                { tag: 'base', visibility: ['p1'], snapshot: { entityId: 'secret_card', label: 'SECRET-IDENTITY' } },
            ];
        },
    } as unknown as GameDefinition<Record<string, never>, { zone: unknown[] }, { id: string }, { id: string }>;

    const st = {
        players: ['p1', 'p2'],
        counters: {},
        fields: { zone: [
            { id: 'h', entityId: 'secret_card', counters: { hidden: true } },
            { id: 'o', entityId: 'plain_card' },
        ] },
        turnState: { activePlayerId: 'p1', turnId: null, phaseId: null, turnNumber: 1, playerTurnCounts: {} },
        seed: 's', nonce: 0,
    } as unknown as GameState<Record<string, never>, { zone: unknown[] }, { id: string }, { id: string }>;

    it('ships the active shell to EVERY viewer and withholds the base layer from non-owners', () => {
        const opp = (playerView(layDsl, st, 'p2').fields.zone as any[]).find(e => e.id === 'h');
        expect(opp.entityId).toBe('shell');                       // real identity replaced by the shell
        expect(JSON.stringify(opp)).not.toContain('secret_card'); // NOTHING identifies the hidden card
        expect(JSON.stringify(opp)).not.toContain('SECRET-IDENTITY');
        expect(opp.layers).toHaveLength(1);
        expect(opp.layers[0].tag).toBe('active');

        const own = (playerView(layDsl, st, 'p1').fields.zone as any[]).find(e => e.id === 'h');
        expect(own.entityId).toBe('shell');                       // active is viewer-INDEPENDENT
        expect(own.layers).toHaveLength(2);                       // active + base
        expect(own.layers.find((l: any) => l.tag === 'base').snapshot.entityId).toBe('secret_card');
    });

    it('projects an entity WITHOUT layers exactly as before (full passthrough)', () => {
        const opp = (playerView(layDsl, st, 'p2').fields.zone as any[]).find(e => e.id === 'o');
        expect(opp.entityId).toBe('plain_card');
        expect(opp.layers).toBeUndefined();
    });
});
