import { dispatch, getCardBehavior, createGameState, settleState, availableActions } from '../engine/index.js';
import {
    grandArchiveDsl, createGrandArchiveGame,
    validateReservePayment, payReserve, validateMemoryPayment,
    championLevel, championOf, calculatePower, calculateAllyLife, effectiveAllyLife, hasFloatingMemory, effectiveReserveCost, interceptAllies, effectiveWeaponPower,
    LORRAINE_STARTER, RAI_STARTER,
    GACounters, GAFields, GACardDef, GAEntityDef, GACardInstance,
} from '../dsls/grand-archive/index.js';
import { GameState, GameAction } from '../engine/types.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;

/** Dispatch a GA action, asserting it wasn't rejected, and return the new state. */
function ok(state: GAState, action: GameAction): GAState {
    const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, state, action);
    expect(r.error).toBeUndefined();
    return r.state;
}

/** A mutable deep copy of a settled state for synthetic test setup. JSON round-trip
 *  (not structuredClone) so it also strips the DSL's trigger/modifier *functions*
 *  off hydrated card instances — those are always looked up from the DSL by
 *  templateId, never off the instance, so the copy dispatches identically. Lets a
 *  test hand-build a scenario without walking the real action sequence to reach it. */
function cloneState(state: GAState): GAState {
    return JSON.parse(JSON.stringify(state));
}

/** A real-starter game cloned into player_1's Materialize phase, holding
 *  Opportunity, with `memoryCards` hand cards moved into memory. Synthetic
 *  because the materialize phase isn't reachable until a player's second turn. */
function atMaterialize(memoryCards = 0): GAState {
    const { state } = testGame({
        seed: 'mat-seed',
        decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER },
    });
    const s: GAState = cloneState(state);
    s.turnState.phaseId = 'materialize';
    s.turnState.activePlayerId = 'player_1';
    s.counters.priority = 'player_1';
    s.counters.consecutive_passes = 0;
    s.counters.materialized_this_turn.player_1 = false;
    if (memoryCards > 0) {
        s.fields.memory.player_1 = s.fields.hand.player_1!.splice(0, memoryCards);
    }
    return s;
}

const matId = (s: GAState, entityId: string): string =>
    s.fields.material_deck.player_1!.find(c => c.entityId === entityId)!.id;
const onField = (s: GAState, pid: string, entityId: string): GACardInstance | undefined =>
    s.fields.field[pid]!.find(c => c.entityId === entityId);

/** A material deck (level-0 champion first) + a main deck of `n` generic bodies. */
function deck(champion: string, mainCard: string, n: number) {
    return { material: [champion], main: Array.from({ length: n }, () => mainCard) };
}

/** Fixture game with EVERY element activated (synthetic lineage stubs).
 *  These tests predate the element-legality rule (2026-07-05) and exercise
 *  card mechanics, not element gating — the rule has its own tests and the
 *  starter-deck goldens cover it end-to-end. */
let elementStubs = true; // one negative test needs a stub-free opponent
function testGame(opts: Parameters<typeof createGrandArchiveGame>[0]): ReturnType<typeof createGrandArchiveGame> {
    const setupConfig: Record<string, { decks: Record<string, string[]> }> = {};
    for (const [pid, d] of Object.entries(opts.decks)) {
        setupConfig[pid] = { decks: { main: d.main, material: d.material } };
    }
    const raw = createGameState<GACounters, GAFields, GACardDef, GAEntityDef>(
        grandArchiveDsl, opts.seed, Object.keys(opts.decks).length, setupConfig);
    const ELEMENT_STUBS = ['spirit_of_wind', 'spirit_of_fire', 'lorraine_crux_knight', 'rai_storm_seer'];
    for (const pid of elementStubs ? raw.players : []) {
        for (const tid of ELEMENT_STUBS) {
            (raw.fields.lineage[pid] as unknown as object[]).push({
                id: `elem_stub_${pid}_${tid}`, entityId: tid, owner: pid, counters: {},
            });
        }
    }
    return settleState(grandArchiveDsl, raw);
}

/** Pass whole rounds until `pred` holds (no combat/choice pending), error-checked. */
function until(state: GAState, pred: (s: GAState) => boolean, max = 40): GAState {
    let s = state;
    for (let i = 0; i < max && !pred(s) && !s.counters.game_over; i++) {
        const r = passRound(s);
        expect(r.error).toBeUndefined();
        s = r.state;
    }
    return s;
}

/** Passes Opportunity for both players once (active then non-active), returning
 *  the settled state. Bounded / error-checked by the caller. */
function passRound(state: GAState): { state: GAState; error: string | undefined } {
    const active = state.turnState.activePlayerId!;
    const other = active === 'player_1' ? 'player_2' : 'player_1';
    const r1 = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, state, { type: 'EXCHANGE_PRIORITY', playerId: active });
    if (r1.error) return { state, error: r1.error };
    const r2 = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, r1.state, { type: 'EXCHANGE_PRIORITY', playerId: other });
    return { state: r2.state, error: r2.error };
}

describe('Grand Archive — Wave 0 setup', () => {
    it('seats the level-0 champion on the field and deals the opening seven', () => {
        const { state } = createGrandArchiveGame({
            seed: 'ga-seed',
            decks: {
                player_1: deck('spirit_of_wind', 'blitz_mage', 20),
                player_2: deck('spirit_of_fire', 'library_witch', 20),
            },
        });

        for (const [pid, champ] of [['player_1', 'spirit_of_wind'], ['player_2', 'spirit_of_fire']] as const) {
            const field = state.fields.field[pid]!;
            expect(field).toHaveLength(1);
            expect(field[0]!.entityId).toBe(champ);
            // Champion starts undamaged, awake, with an enlighten pool of 0.
            expect(field[0]!.counters).toEqual({ damage: 0, enlighten: 0, rested: false });
            // The champion's "On Enter: draw seven" is the opening hand.
            expect(state.fields.hand[pid]).toHaveLength(7);
            // 20 main - 7 opening = 13 left in the library.
            expect(state.fields.main_deck[pid]).toHaveLength(13);
            // Only the champion was in the material deck; it's now on the field.
            expect(state.fields.material_deck[pid]).toHaveLength(0);
            expect(state.counters.materialized_this_turn[pid]).toBe(false);
        }

        // No mulligan: the game begins immediately at player 1's Main phase.
        expect(state.turnState.phaseId).toBe('main');
        expect(state.turnState.activePlayerId).toBe('player_1');
        expect(state.counters.game_over).toBe(false);
    });

    it('is deterministic for a fixed seed', () => {
        const decks = {
            player_1: deck('spirit_of_wind', 'blitz_mage', 20),
            player_2: deck('spirit_of_fire', 'library_witch', 20),
        };
        const a = testGame({ seed: 'same', decks });
        const b = testGame({ seed: 'same', decks });
        expect(a.delta).toEqual(b.delta);
        expect(a.state.fields.main_deck).toEqual(b.state.fields.main_deck);
    });

    it('first-turn skips are driven by resolveTurn/startPhaseId, not a first_turn definition', () => {
        // There is intentionally no `first_turn` turn — the skip is a startPhaseId
        // on the standard turn (resolveTurn). Verify all three cases end-to-end.
        const { state } = testGame({
            seed: 'ft-seed',
            decks: {
                player_1: deck('spirit_of_wind', 'blitz_mage', 30),
                player_2: deck('spirit_of_fire', 'library_witch', 30),
            },
        });
        // Player 1's first turn begins at Main (skipped Wake Up → Draw).
        expect(state.turnState.activePlayerId).toBe('player_1');
        expect(state.turnState.phaseId).toBe('main');
        expect(grandArchiveDsl.turns.first_turn).toBeUndefined(); // no such definition

        // Player 2's first turn begins at Draw (skipped Wake Up → Recollection).
        const p2 = until(state, s => s.turnState.activePlayerId === 'player_2');
        expect(p2.turnState.phaseId).toBe('draw');
        expect(p2.turnState.turnId).toBe('standard_turn');

        // Player 1's SECOND turn is a full standard turn, beginning at Wake Up.
        const p1again = until(p2, s => s.turnState.activePlayerId === 'player_1' && s.turnState.playerTurnCounts.player_1 === 1);
        expect(p1again.turnState.phaseId).toBe('wake_up');
    });
});

describe('Grand Archive — Wave 0 reserve payment', () => {
    // A hand of four distinct cards for player_1 to pay reserve costs from.
    function handState(): GAState {
        const { state } = testGame({
            seed: 'pay-seed',
            decks: {
                player_1: deck('spirit_of_wind', 'blitz_mage', 20),
                player_2: deck('spirit_of_fire', 'library_witch', 20),
            },
        });
        return state;
    }

    it('accepts a correctly-sized payment of distinct hand cards', () => {
        const state = handState();
        const hand = state.fields.hand.player_1!;
        const pay = [hand[0]!.id, hand[1]!.id];
        expect(validateReservePayment(state, 'player_1', pay, 2)).toBe(true);
        // payReserve moves exactly those cards hand→memory.
        const moves = payReserve('player_1', pay);
        expect(moves).toHaveLength(2);
        expect(moves.every(m => m.payload?.toField === 'memory' && m.payload?.toPlayerId === 'player_1')).toBe(true);
    });

    it('rejects wrong count, duplicates, off-hand cards, and self-payment', () => {
        const state = handState();
        const hand = state.fields.hand.player_1!;
        // Wrong count (cost 2, one card).
        expect(validateReservePayment(state, 'player_1', [hand[0]!.id], 2)).toContain('Reserve cost is 2');
        // Duplicate card used twice.
        expect(validateReservePayment(state, 'player_1', [hand[0]!.id, hand[0]!.id], 2)).toContain('more than once');
        // A card not in hand (opponent's champion on the field).
        const foreign = state.fields.field.player_2![0]!.id;
        expect(validateReservePayment(state, 'player_1', [foreign], 1)).toContain('not in');
        // A card cannot pay for itself.
        expect(validateReservePayment(state, 'player_1', [hand[0]!.id], 1, hand[0]!.id)).toContain('own reserve cost');
        // Cost 0 needs no payment array.
        expect(validateReservePayment(state, 'player_1', undefined, 0)).toBe(true);
    });
});

describe('Grand Archive — Wave 0 materialize', () => {
    it('materializes a memory-cost-0 regalia and enforces the 1/turn latch', () => {
        const s0 = atMaterialize();
        const before = s0.fields.material_deck.player_1!.length;
        const s1 = ok(s0, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: matId(s0, 'bauble_of_abundance') } });

        expect(onField(s1, 'player_1', 'bauble_of_abundance')).toBeDefined();
        expect(s1.fields.material_deck.player_1).toHaveLength(before - 1);
        expect(s1.counters.materialized_this_turn.player_1).toBe(true);
        // Memory cost 0 → nothing banished.
        expect(s1.fields.banish.player_1).toHaveLength(0);

        // A second materialize this turn is rejected by the latch.
        const r2 = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s1,
            { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: matId(s1, 'life_essence_amulet') } });
        expect(r2.error).toContain('already materialized');
    });

    it('pays a memory-cost-1 weapon by banishing one random memory card', () => {
        const s0 = atMaterialize(2); // two cards in memory to banish from
        const s1 = ok(s0, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: matId(s0, 'warriors_longsword') } });

        const longsword = onField(s1, 'player_1', 'warriors_longsword');
        expect(longsword).toBeDefined();
        // Weapon seeds its durability counter (Warrior's Longsword DUR 2).
        expect(longsword!.counters?.durability).toBe(2);
        // Exactly one random card left memory for banishment.
        expect(s1.fields.memory.player_1).toHaveLength(1);
        expect(s1.fields.banish.player_1).toHaveLength(1);
    });

    it('levels the champion, carrying damage and enlighten onto the new level', () => {
        const s0 = atMaterialize(1);
        // Wound and enlighten the level-0 spirit before leveling.
        const spirit = onField(s0, 'player_1', 'spirit_of_wind')!;
        spirit.counters!.damage = 3;
        spirit.counters!.enlighten = 2;
        spirit.counters!.rested = true;

        const s1 = ok(s0, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: matId(s0, 'lorraine_wandering_warrior') } });

        // The new champion is on the field; the spirit tucked into the lineage.
        const lorraine = onField(s1, 'player_1', 'lorraine_wandering_warrior');
        expect(lorraine).toBeDefined();
        expect(onField(s1, 'player_1', 'spirit_of_wind')).toBeUndefined();
        expect(s1.fields.lineage.player_1!.some(c => c.entityId === 'spirit_of_wind')).toBe(true);
        // Damage / enlighten / rested carried across (life 20 stays static on the def).
        expect(lorraine!.counters?.damage).toBe(3);
        expect(lorraine!.counters?.enlighten).toBe(2);
        expect(lorraine!.counters?.rested).toBe(true);
        expect(s1.fields.memory.player_1).toHaveLength(0); // the one memory card was banished
    });

    it('re-anchors foreign champion effects across a level-up (batched: two effects, one materialize)', () => {
        const s0 = atMaterialize(1);
        const spirit = onField(s0, 'player_1', 'spirit_of_wind')!;
        // Two FOREIGN, instance-anchored effects on the champion — a granted +POWER
        // (modifier, targeted) and a delayed discard (trigger) — the exact kind a
        // level-up used to silently drop when the old instance moved to lineage.
        s0.effects = [
            ...(s0.effects ?? []),
            { instanceId: 'ghost_test', sourceInstanceId: spirit.id, sourceTemplateId: 'ghost_strike_focus', kind: 'modifier', key: 'temp_power', order: 0, targetId: spirit.id },
            { instanceId: 'arcane_disp_player_1', sourceInstanceId: spirit.id, sourceTemplateId: 'arcane_disposition_delay', kind: 'trigger', key: 'discard_hand', order: 0 },
        ];

        const s1 = ok(s0, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: matId(s0, 'lorraine_wandering_warrior') } });
        const lorraine = onField(s1, 'player_1', 'lorraine_wandering_warrior')!;

        // Both survived the settle (not swept as dangling), now on the NEW instance.
        const mod = s1.effects!.find(e => e.sourceTemplateId === 'ghost_strike_focus');
        const trig = s1.effects!.find(e => e.sourceTemplateId === 'arcane_disposition_delay');
        expect(mod).toBeDefined();
        expect(mod!.sourceInstanceId).toBe(lorraine.id);
        expect(mod!.targetId).toBe(lorraine.id); // the targeted buff follows the champion
        expect(trig).toBeDefined();
        expect(trig!.sourceInstanceId).toBe(lorraine.id);
        expect(trig!.instanceId).toBe('arcane_disp_player_1'); // id preserved (its self-removal reconstructs it)
        // Neither foreign effect still points at the levelled-away spirit.
        expect(s1.effects!.some(e =>
            (e.sourceTemplateId === 'ghost_strike_focus' || e.sourceTemplateId === 'arcane_disposition_delay')
            && (e.sourceInstanceId === spirit.id || e.targetId === spirit.id))).toBe(false);
    });

    it('rejects skipping a level and rejects unaffordable memory costs', () => {
        // Level 2 directly on a level-0 spirit — not exactly one level up.
        const skip = atMaterialize(2);
        const rSkip = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, skip,
            { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: matId(skip, 'lorraine_blademaster') } });
        expect(rSkip.error).toContain('one level above');

        // Memory cost 1 with an empty memory zone is unaffordable.
        const broke = atMaterialize(0);
        const rBroke = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, broke,
            { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: matId(broke, 'warriors_longsword') } });
        expect(rBroke.error).toContain('memory holds only 0');
    });
});

describe('Grand Archive — Wave 0 Effects Stack', () => {
    const card = (id: string, entityId: string, owner: string): GACardInstance =>
        ({ id, entityId, owner } as GACardInstance);

    /** A real-starter game (already at player_1's Main phase, holding Opportunity)
     *  with each player's hand replaced by controlled cards. */
    function stackState(p1Hand: GACardInstance[], p2Hand: GACardInstance[]): GAState {
        const { state } = testGame({
            seed: 'stk-seed',
            decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER },
        });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = p1Hand;
        s.fields.hand.player_2 = p2Hand;
        return s;
    }

    const pass = (s: GAState, pid: string) => ok(s, { type: 'EXCHANGE_PRIORITY', playerId: pid });

    it('summons an ally through the stack, paying its reserve cost into memory', () => {
        const s0 = stackState(
            [card('a', 'swift_recruit', 'player_1'), card('f1', 'blitz_mage', 'player_1'), card('f2', 'library_witch', 'player_1')],
            [card('x', 'arcane_sight', 'player_2')],
        );
        // Activate the ally (reserve 2), paying two hand cards into memory.
        const s1 = ok(s0, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'a', payment: ['f1', 'f2'] } });
        expect(s1.fields.stack.map(c => c.id)).toEqual(['a']);
        expect(s1.fields.memory.player_1!.map(c => c.id).sort()).toEqual(['f1', 'f2']);
        expect(s1.fields.hand.player_1).toHaveLength(0);
        // Both pass over the non-empty stack → the ally resolves onto the field awake.
        const s2 = pass(pass(s1, 'player_1'), 'player_2');
        const ally = onField(s2, 'player_1', 'swift_recruit');
        expect(ally).toBeDefined();
        expect(ally!.counters?.rested).toBe(false);
        expect(ally!.counters?.damage).toBe(0);
        expect(s2.fields.stack).toHaveLength(0);
    });

    it('resolves the stack LIFO — a FAST response resolves before the ally it answered', () => {
        const s0 = stackState(
            [card('a', 'swift_recruit', 'player_1'), card('f1', 'blitz_mage', 'player_1'), card('f2', 'library_witch', 'player_1')],
            [card('b', 'arcane_sight', 'player_2')], // FAST, reserve 0
        );
        let s = ok(s0, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'a', payment: ['f1', 'f2'] } });
        s = pass(s, 'player_1'); // player_1 passes Opportunity to player_2
        // player_2 responds with a FAST action on top of the ally.
        s = ok(s, { type: 'ACTIVATE', playerId: 'player_2', payload: { cardId: 'b', payment: [] } });
        expect(s.fields.stack.map(c => c.id)).toEqual(['a', 'b']); // b is on top

        // Both pass → the TOP (b, the response) resolves first, leaving the ally.
        s = pass(pass(s, 'player_2'), 'player_1');
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'b')).toBe(true);
        expect(s.fields.stack.map(c => c.id)).toEqual(['a']);
        expect(onField(s, 'player_1', 'swift_recruit')).toBeUndefined(); // ally not yet resolved

        // Both pass again → the ally resolves onto the field.
        s = pass(pass(s, 'player_1'), 'player_2');
        expect(onField(s, 'player_1', 'swift_recruit')).toBeDefined();
        expect(s.fields.stack).toHaveLength(0);
    });

    it('gates speed and card type', () => {
        const s0 = stackState(
            [
                card('a', 'swift_recruit', 'player_1'), card('f1', 'blitz_mage', 'player_1'), card('f2', 'library_witch', 'player_1'),
                card('a2', 'honorable_vanguard', 'player_1'), card('reg', 'warriors_longsword', 'player_1'),
            ],
            [],
        );
        // Regalia materialize (from the material deck) — they can't be activated onto the stack.
        const rReg = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s0,
            { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'reg', payment: ['f1', 'f2'] } });
        expect(rReg.error).toContain("can't be activated");

        // Activate a slow ally; now the stack is occupied.
        const s1 = ok(s0, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'a', payment: ['f1', 'f2'] } });
        // A second SLOW ally can't be activated while the stack is non-empty.
        const rSlow = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s1,
            { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'a2', payment: [] } });
        expect(rSlow.error).toContain('empty');
    });
});

describe('Grand Archive — Wave 0 combat', () => {
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const pass = (s: GAState, pid: string) => ok(s, { type: 'EXCHANGE_PRIORITY', playerId: pid });
    const submit = (s: GAState, pid: string, answer: unknown) => ok(s, { type: 'SUBMIT_CHOICE', playerId: pid, payload: { answer } });
    const find = (s: GAState, pid: string, id: string) => s.fields.field[pid]!.find(u => u.id === id);

    /** A game at player_1's Main phase with controlled field contents. */
    function combatState(p1Field: GACardInstance[], p2Field: GACardInstance[]): GAState {
        const { state } = testGame({
            seed: 'cbt-seed',
            decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER },
        });
        const s: GAState = cloneState(state);
        s.fields.field.player_1 = p1Field;
        s.fields.field.player_2 = p2Field;
        s.fields.hand.player_1 = [];
        s.fields.hand.player_2 = [];
        return s;
    }

    /** Declare an attack and drive the whole combat to completion, declining any
     *  intercept/retaliation choice — for turn-lifecycle tests that only care that
     *  combat opens and closes cleanly. Bounded and error-checked. */
    function attackAndResolve(state: GAState, actor: string, attackerId: string, targetId: string): GAState {
        let s = ok(state, { type: 'DECLARE_ATTACK', playerId: actor, payload: { attacker: attackerId, target: targetId } });
        for (let i = 0; i < 20 && s.fields.combat.length > 0 && !s.counters.game_over; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice) {
                const chooser = choice.counters!.chooser as string;
                s = submit(s, chooser, choice.entityId === 'intercept' ? { redirect: false } : { retaliators: [] });
                continue;
            }
            const active = s.turnState.activePlayerId!;
            s = pass(s, active);
            if (s.fields.combat.length === 0) break;
            s = pass(s, active === 'player_1' ? 'player_2' : 'player_1');
        }
        if (s.fields.combat.length > 0) throw new Error('combat did not resolve');
        return s;
    }

    /** Pass whole rounds until `predicate` holds (no combat/choice pending between
     *  turns), bounded and error-checked. */
    function drive(state: GAState, predicate: (s: GAState) => boolean, max = 60): GAState {
        let s = state;
        for (let i = 0; i < max && !predicate(s) && !s.counters.game_over; i++) {
            const active = s.turnState.activePlayerId!;
            s = pass(s, active);
            s = pass(s, active === 'player_1' ? 'player_2' : 'player_1');
        }
        return s;
    }

    it('an ally attack rests the attacker and damages an undefended champion', () => {
        const s0 = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 }), unit('atk', 'blitz_mage', 'player_1')], // POW 3
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })],
        );
        let s = ok(s0, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'atk', target: 'c2' } });
        expect(s.fields.combat).toHaveLength(1);
        expect(find(s, 'player_1', 'atk')!.counters?.rested).toBe(true);
        expect(s.fields.pending_choices).toHaveLength(0); // no Intercept ally

        // Both pass the response window; no eligible retaliators → straight to damage.
        s = pass(pass(s, 'player_1'), 'player_2');
        expect(s.fields.combat).toHaveLength(0); // combat ended, back to Main
        expect(find(s, 'player_2', 'c2')!.counters?.damage).toBe(3);
    });

    it('retaliation deals damage simultaneously — a mutual kill (batched)', () => {
        const s0 = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 }), unit('A', 'blitz_mage', 'player_1')],   // POW 3, LIFE 1
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 }), unit('D', 'esteemed_knight', 'player_2')], // POW 2, LIFE 3
        );
        let s = ok(s0, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'A', target: 'D' } });
        // Response window passes → the defender is asked to choose retaliators.
        s = pass(pass(s, 'player_1'), 'player_2');
        expect(s.fields.pending_choices).toHaveLength(1);
        s = submit(s, 'player_2', { retaliators: ['D'] });
        // Post-retaliation window passes → the simultaneous damage batch lands.
        s = pass(pass(s, 'player_1'), 'player_2');

        // A took 2 (LIFE 1) and D took 3 (LIFE 3): both computed against one snapshot,
        // so both die even though each killed the other.
        expect(find(s, 'player_1', 'A')).toBeUndefined();
        expect(find(s, 'player_2', 'D')).toBeUndefined();
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'A')).toBe(true);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'D')).toBe(true);
        expect(s.fields.combat).toHaveLength(0);
    });

    it('Intercept redirects a champion attack onto the intercepting ally', () => {
        const s0 = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 }), unit('A', 'blitz_mage', 'player_1')], // POW 3
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 }), unit('SR', 'swift_recruit', 'player_2')], // Intercept, LIFE 2
        );
        let s = ok(s0, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'A', target: 'c2' } });
        // Attacking the champion offers the defender the Intercept redirect.
        expect(s.fields.pending_choices).toHaveLength(1);
        s = submit(s, 'player_2', { redirect: true, allyId: 'SR' });
        // Windows pass; the defender declines to retaliate.
        s = pass(pass(s, 'player_1'), 'player_2');
        s = submit(s, 'player_2', { retaliators: [] });
        s = pass(pass(s, 'player_1'), 'player_2');

        // The champion is untouched; the intercepting ally took the 3 and died.
        expect(find(s, 'player_2', 'c2')!.counters?.damage).toBe(0);
        expect(find(s, 'player_2', 'SR')).toBeUndefined();
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'SR')).toBe(true);
    });

    it('the End phase clears ally damage but preserves champion damage', () => {
        const s0 = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0, damage: 5 }), unit('ally', 'crusader_of_aesa', 'player_1', { damage: 2 })], // LIFE 4, survives
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })],
        );
        // player_1's first turn is Main → End: one pass round reaches the End phase.
        const s1 = pass(pass(s0, 'player_1'), 'player_2');
        expect(s1.turnState.phaseId).toBe('end');
        expect(find(s1, 'player_1', 'ally')!.counters?.damage).toBe(0);   // ally damage cleared
        expect(find(s1, 'player_1', 'c1')!.counters?.damage).toBe(5);     // champion damage preserved
    });

    it('a champion attacks via an attack card resolved into its intent, then spends it', () => {
        const s0 = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })], // just the champion
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })],
        );
        // player_1 holds an attack card (Opening Cut, POW 1, res 1) + a payment card.
        s0.fields.hand.player_1 = [unit('atk', 'opening_cut', 'player_1'), unit('f1', 'blitz_mage', 'player_1')];

        // Activate the attack card onto the stack; it resolves into the champion's intent.
        let s = ok(s0, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'atk', payment: ['f1'] } });
        expect(s.fields.stack.map(c => c.id)).toEqual(['atk']);
        s = pass(pass(s, 'player_1'), 'player_2');
        expect(s.fields.intent.player_1!.map(c => c.id)).toEqual(['atk']); // in intent, not graveyard
        expect(s.fields.stack).toHaveLength(0);

        // The champion can now attack, dealing its intent power (1); it rests to attack.
        s = ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'c1', target: 'c2' } });
        expect(find(s, 'player_1', 'c1')!.counters?.rested).toBe(true);
        s = pass(pass(s, 'player_1'), 'player_2');
        expect(find(s, 'player_2', 'c2')!.counters?.damage).toBe(1);
        // The attack card is spent to the graveyard; intent is empty again.
        expect(s.fields.intent.player_1).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'atk')).toBe(true);
    });

    it('a champion with an empty intent cannot attack', () => {
        const s0 = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })],
        );
        const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s0,
            { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'c1', target: 'c2' } });
        expect(r.error).toContain('intent');
    });

    it('only chosen retaliators rest and deal damage — the rest are untouched', () => {
        const s0 = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 }), unit('A', 'crusader_of_aesa', 'player_1')], // POW 2, LIFE 4
            [
                unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 }),
                unit('D', 'esteemed_knight', 'player_2'),   // POW 2, LIFE 3 — retaliates
                unit('G', 'crusader_of_aesa', 'player_2'),  // POW 2, LIFE 4 — does NOT retaliate
            ],
        );
        let s = ok(s0, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'A', target: 'D' } });
        s = pass(pass(s, 'player_1'), 'player_2'); // → retaliation choice
        expect(s.fields.pending_choices).toHaveLength(1);
        s = submit(s, 'player_2', { retaliators: ['D'] }); // retaliate with D only
        s = pass(pass(s, 'player_1'), 'player_2'); // → damage batch

        // Only D retaliated: A took exactly D's 2 (not 4), proving G dealt nothing.
        expect(find(s, 'player_1', 'A')!.counters?.damage).toBe(2);
        expect(find(s, 'player_2', 'D')!.counters?.damage).toBe(2);   // A's hit
        expect(find(s, 'player_2', 'D')!.counters?.rested).toBe(true); // retaliating rests it
        // The non-retaliating G: not rested, and undamaged (it dealt/took nothing).
        expect(find(s, 'player_2', 'G')!.counters?.rested).toBe(false);
        expect(find(s, 'player_2', 'G')!.counters?.damage).toBe(0);
    });

    it('declining retaliation leaves every defender awake and deals no damage back', () => {
        const s0 = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 }), unit('A', 'crusader_of_aesa', 'player_1')], // POW 2, LIFE 4
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 }), unit('D', 'esteemed_knight', 'player_2')],   // POW 2, LIFE 3
        );
        let s = ok(s0, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'A', target: 'D' } });
        s = pass(pass(s, 'player_1'), 'player_2');
        s = submit(s, 'player_2', { retaliators: [] }); // decline
        s = pass(pass(s, 'player_1'), 'player_2');

        // The attacker took no damage back; the defender stays awake.
        expect(find(s, 'player_1', 'A')!.counters?.damage).toBe(0);
        expect(find(s, 'player_2', 'D')!.counters?.damage).toBe(2);   // still took A's hit
        expect(find(s, 'player_2', 'D')!.counters?.rested).toBe(false);
    });

    it('one combat resolves back to Main, and the turn then completes normally', () => {
        let s = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 }), unit('A', 'blitz_mage', 'player_1')],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })],
        );
        s = attackAndResolve(s, 'player_1', 'A', 'c2');
        // Combat closed and we are back in Main with the turn player holding Opportunity.
        expect(s.fields.combat).toHaveLength(0);
        expect(s.turnState.phaseId).toBe('main');
        expect(s.counters.priority).toBe('player_1');
        expect(find(s, 'player_2', 'c2')!.counters?.damage).toBe(3);

        // The turn advances normally afterward: passing hands off to player 2.
        s = drive(s, st => st.turnState.activePlayerId === 'player_2');
        expect(s.turnState.activePlayerId).toBe('player_2');
        expect(s.turnState.playerTurnCounts.player_1).toBe(1);
        expect(s.counters.game_over).toBe(false);
    });

    it('three combats in one turn each resolve back to Main, then the turn ends', () => {
        let s = combatState(
            [
                unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 }),
                unit('A', 'blitz_mage', 'player_1'),        // POW 3
                unit('B', 'esteemed_knight', 'player_1'),   // POW 2
                unit('C', 'crusader_of_aesa', 'player_1'),  // POW 2
            ],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })],
        );
        s = attackAndResolve(s, 'player_1', 'A', 'c2');
        s = attackAndResolve(s, 'player_1', 'B', 'c2');
        s = attackAndResolve(s, 'player_1', 'C', 'c2');

        // Each attacker rested; damage accumulated on the champion across all three.
        expect(find(s, 'player_1', 'A')!.counters?.rested).toBe(true);
        expect(find(s, 'player_1', 'B')!.counters?.rested).toBe(true);
        expect(find(s, 'player_1', 'C')!.counters?.rested).toBe(true);
        expect(find(s, 'player_2', 'c2')!.counters?.damage).toBe(7);
        expect(s.fields.combat).toHaveLength(0);
        expect(s.turnState.phaseId).toBe('main');

        // The turn still resolves cleanly after three combat entries.
        s = drive(s, st => st.turnState.activePlayerId === 'player_2');
        expect(s.turnState.activePlayerId).toBe('player_2');
        expect(s.turnState.playerTurnCounts.player_1).toBe(1);
    });

    it('combat on both sides across a full turn rotation — attackers re-wake, champion damage persists', () => {
        let s = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 }), unit('A', 'blitz_mage', 'player_1')],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 }), unit('E', 'blitz_mage', 'player_2')],
        );
        // player_1 attacks player_2's champion.
        s = attackAndResolve(s, 'player_1', 'A', 'c2');
        expect(find(s, 'player_2', 'c2')!.counters?.damage).toBe(3);
        expect(find(s, 'player_1', 'A')!.counters?.rested).toBe(true);

        // Advance to player_2's Main; player_2 attacks player_1's champion.
        s = drive(s, st => st.turnState.activePlayerId === 'player_2' && st.turnState.phaseId === 'main');
        s = attackAndResolve(s, 'player_2', 'E', 'c1');
        expect(find(s, 'player_1', 'c1')!.counters?.damage).toBe(3);

        // Advance to player_1's SECOND turn Main (through their Wake Up phase).
        s = drive(s, st => st.turnState.activePlayerId === 'player_1' && st.turnState.phaseId === 'main');
        expect(s.turnState.playerTurnCounts.player_1).toBe(1);
        // The attacker re-woke at Wake Up; champion damage on both sides survived the rotation.
        expect(find(s, 'player_1', 'A')!.counters?.rested).toBe(false);
        expect(find(s, 'player_1', 'c1')!.counters?.damage).toBe(3);
        expect(find(s, 'player_2', 'c2')!.counters?.damage).toBe(3);
    });
});

describe('Grand Archive — Wave 0 loss conditions', () => {
    it('a player whose champion takes lethal damage loses (SBA)', () => {
        const { state } = testGame({
            seed: 'ga-seed',
            decks: {
                player_1: deck('spirit_of_wind', 'blitz_mage', 20),
                player_2: deck('spirit_of_fire', 'library_witch', 20),
            },
        });

        // Synthetically mark 15 damage on player 1's champion (life 15). No damage
        // action exists yet (Wave 0 combat/payment are later tasks), so drive the
        // SBA directly: clone the frozen state, wound the champion, then settle.
        const wounded: GAState = cloneState(state);
        wounded.fields.field.player_1![0]!.counters!.damage = 15;

        const { state: settled, error } = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(
            grandArchiveDsl, wounded, { type: 'EXCHANGE_PRIORITY', playerId: 'player_1' });
        expect(error).toBeUndefined();
        expect(settled.counters.game_over).toBe(true);
        expect(settled.counters.winner).toBe('player_2');
    });

    it('a player who must draw from an empty deck loses (deck-out via the draw phase)', () => {
        // player_2's main deck is exactly the opening seven, so its library is
        // empty when its first Draw phase fires — the real draw path, not synthetic.
        const { state: initial } = testGame({
            seed: 'ga-seed',
            decks: {
                player_1: deck('spirit_of_wind', 'blitz_mage', 40),
                player_2: deck('spirit_of_fire', 'library_witch', 7),
            },
        });
        expect(initial.fields.main_deck.player_2).toHaveLength(0);

        let state = initial;
        for (let i = 0; i < 20 && !state.counters.game_over; i++) {
            const { state: next, error } = passRound(state);
            expect(error).toBeUndefined();
            state = next;
        }

        expect(state.counters.game_over).toBe(true);
        expect(state.counters.winner).toBe('player_1');
        expect(state.counters.decked.player_2).toBe(true);
    });
});

describe('Grand Archive — Wave 1a triggers / modifiers / floating memory', () => {
    const card = (id: string, entityId: string, owner = 'player_1'): GACardInstance =>
        ({ id, entityId, owner } as GACardInstance);
    const pass = (s: GAState, pid: string) => ok(s, { type: 'EXCHANGE_PRIORITY', playerId: pid });
    const onEffects = (s: GAState, key: string) => (s.effects ?? []).filter(e => e.key === key);

    /** Fresh starter game (player_1's Main, holding Opportunity) with hands replaced. */
    function gameWithHands(p1: GACardInstance[], p2: GACardInstance[] = []): GAState {
        const { state } = testGame({
            seed: 'w1a-seed',
            decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER },
        });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = p1;
        s.fields.hand.player_2 = p2;
        return s;
    }

    /** Summon a slow ally from player_1's hand through the stack — activate, then
     *  both players pass over it — so its declared triggers/modifiers REGISTER on
     *  entering the field (the code path a synthetic field injection would skip). */
    function summon(s: GAState, cardId: string, payment: string[]): GAState {
        const activated = ok(s, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId, payment } });
        return pass(pass(activated, 'player_1'), 'player_2');
    }

    /** Clone the state, set every `entityId` ally on player_1's field to lethal
     *  damage, then settle (a pass) so the death SBA + On-Death triggers run. The
     *  triggers MINT onto the Effects Stack; call resolveStack to resolve them. */
    function killAll(s: GAState, entityId: string): GAState {
        const w: GAState = cloneState(s);
        for (const u of w.fields.field.player_1!) {
            if (u.entityId === entityId) u.counters!.damage = getCardBehavior(grandArchiveDsl, u).life!;
        }
        return pass(w, 'player_1');
    }

    /** Pass whole rounds until the Effects Stack is empty (resolving any minted
     *  triggered abilities one-at-a-time). Bounded + error-checked. */
    function resolveStack(s: GAState): GAState {
        let st = s;
        for (let i = 0; i < 12 && st.fields.stack.length > 0 && !st.counters.game_over; i++) {
            const r = passRound(st);
            expect(r.error).toBeUndefined();
            st = r.state;
        }
        return st;
    }

    it('On Death: two Library Witches (one per side) dying in one batch each draw (batched)', () => {
        // Two sources, one death event-batch, on OPPOSITE sides — each mints an
        // On-Death ability onto the Effects Stack and draws from its own deck.
        let s = gameWithHands([card('w1', 'library_witch'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage')]);
        s = summon(s, 'w1', ['p1', 'p2']); // player_1's witch, trigger registered via the summon path

        // player_2 can't summon a slow ally on player_1's turn, so seat its witch +
        // register its On-Death trigger directly (the effect the summon would add).
        const staged: GAState = cloneState(s);
        staged.fields.field.player_2!.push({ id: 'w2', entityId: 'library_witch', owner: 'player_2', counters: { rested: false, damage: 0 } } as unknown as GACardInstance);
        staged.effects = [
            ...(staged.effects ?? []),
            { instanceId: 'on_death_w2', sourceInstanceId: 'w2', sourceTemplateId: 'library_witch', kind: 'trigger', key: 'on_death', order: 0 },
        ];
        expect(onEffects(staged, 'on_death')).toHaveLength(2); // both On-Death triggers registered

        const p1HandBefore = staged.fields.hand.player_1!.length;
        const p2HandBefore = staged.fields.hand.player_2!.length;

        // Wound BOTH witches to lethal in one clone, then settle (a pass) — both die
        // and both On-Death triggers fire off the same death batch, each MINTING a
        // triggered ability onto the Effects Stack (rather than drawing inline).
        const w: GAState = cloneState(staged);
        for (const pid of ['player_1', 'player_2'] as const) {
            for (const u of w.fields.field[pid]!) if (u.entityId === 'library_witch') u.counters!.damage = 1;
        }
        const killed = pass(w, 'player_1');
        expect(killed.fields.graveyard.player_1!.some(c => c.id === 'w1')).toBe(true);
        expect(killed.fields.graveyard.player_2!.some(c => c.id === 'w2')).toBe(true);
        expect(killed.fields.stack.filter(o => o.entityId === 'triggered_ability')).toHaveLength(2);
        expect(onEffects(killed, 'on_death')).toHaveLength(0); // triggers swept once fired
        expect(killed.fields.hand.player_1!.length).toBe(p1HandBefore); // not drawn yet — on the stack

        // Resolving the stack draws them one-at-a-time; each drew from its own deck.
        const s2 = resolveStack(killed);
        expect(s2.fields.stack).toHaveLength(0);
        expect(s2.fields.hand.player_1!.length).toBe(p1HandBefore + 1);
        expect(s2.fields.hand.player_2!.length).toBe(p2HandBefore + 1);
    });

    it('On Death: two SAME-SIDE Library Witches draw two DISTINCT cards (the race the stack fixes)', () => {
        // The regression that motivated triggers-on-the-stack: two same-controller
        // On-Death draws are independent simultaneous draws from ONE deck. Resolved
        // as siblings they both read the same top card (net +1). Minted onto the
        // Effects Stack they resolve one-at-a-time, each thinning the deck for the
        // next — net +2 distinct cards.
        let s = gameWithHands([
            card('w1', 'library_witch'), card('w2', 'library_witch'),
            card('p1', 'blitz_mage'), card('p2', 'blitz_mage'),
            card('p3', 'blitz_mage'), card('p4', 'blitz_mage'),
        ]);
        s = summon(s, 'w1', ['p1', 'p2']);
        s = summon(s, 'w2', ['p3', 'p4']);
        expect(onEffects(s, 'on_death')).toHaveLength(2);

        const deckBefore = s.fields.main_deck.player_1!.slice(0, 2).map(c => c.id); // the two cards that should be drawn
        const handBefore = s.fields.hand.player_1!.length;

        // player_1 controls TWO simultaneous On-Death triggers → they order their
        // own first (MTG's rule), which is what puts the two abilities on the stack.
        const killed = killAll(s, 'library_witch');
        expect(killed.fields.pending_choices[0]?.entityId).toBe('order_triggers');
        expect(killed.fields.pending_choices[0]?.counters?.chooser).toBe('player_1');
        expect(killed.fields.stack).toHaveLength(0); // nothing minted until ordered
        const ordered = ok(killed, { type: 'SUBMIT_CHOICE', playerId: 'player_1', payload: { answer: { order: [0, 1] } } });
        expect(ordered.fields.stack.filter(o => o.entityId === 'triggered_ability')).toHaveLength(2);

        const s2 = resolveStack(ordered);
        // Two DISTINCT cards drawn (not the same top card twice).
        expect(s2.fields.hand.player_1!.length).toBe(handBefore + 2);
        const handIds = new Set(s2.fields.hand.player_1!.map(c => c.id));
        for (const id of deckBefore) expect(handIds.has(id)).toBe(true);

        // The order_triggers answer must be a full permutation (Totality Law: a
        // valid order always exists, but a malformed one is rejected, not deadlocked).
        const bad = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, killed,
            { type: 'SUBMIT_CHOICE', playerId: 'player_1', payload: { answer: { order: [0, 0] } } });
        expect(bad.error).toContain('permutation');
        const wrongPlayer = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, killed,
            { type: 'SUBMIT_CHOICE', playerId: 'player_2', payload: { answer: { order: [0, 1] } } });
        expect(wrongPlayer.error).toBeDefined(); // only the controller orders their own triggers
    });

    it("Magus Disciple's +1 champion level folds through calculateLevel (two stack to +2)", () => {
        let s = gameWithHands([
            card('m1', 'magus_disciple'), card('m2', 'magus_disciple'),
            card('p1', 'blitz_mage'), card('p2', 'blitz_mage'),
            card('p3', 'blitz_mage'), card('p4', 'blitz_mage'),
        ]);
        expect(championLevel(s, 'player_1')).toBe(0); // level-0 spirit champion

        s = summon(s, 'm1', ['p1', 'p2']);
        expect(championLevel(s, 'player_1')).toBe(1);
        s = summon(s, 'm2', ['p3', 'p4']);
        expect(championLevel(s, 'player_1')).toBe(2);
        expect(onEffects(s, 'champion_level')).toHaveLength(2);

        // The aura is anchored to each disciple — killing them removes the buff.
        const dead = killAll(s, 'magus_disciple');
        expect(championLevel(dead, 'player_1')).toBe(0);
        expect(onEffects(dead, 'champion_level')).toHaveLength(0);
    });

    it('Magus Disciple On Death draws only when the champion shares its class (Class Bonus)', () => {
        const base = gameWithHands([card('m', 'magus_disciple'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage')]);
        const summoned = summon(base, 'm', ['p1', 'p2']);
        expect(summoned.fields.hand.player_1).toHaveLength(0);

        // Case A — champion is a MAGE (Rai): [CLERIC/MAGE] disciple matches → the
        // On-Death ability mints onto the stack; resolving it draws.
        const mage: GAState = cloneState(summoned);
        championOf(mage, 'player_1')!.entityId = 'rai_spellcrafter';
        const afterMage = resolveStack(killAll(mage, 'magus_disciple'));
        expect(afterMage.fields.hand.player_1).toHaveLength(1);

        // Case B — champion stays a SPIRIT: no shared class → no ability, no draw.
        const afterSpirit = killAll(summoned, 'magus_disciple');
        expect(afterSpirit.fields.stack).toHaveLength(0);
        expect(afterSpirit.fields.hand.player_1).toHaveLength(0);
        // Both cases still send the disciple to the graveyard.
        expect(afterMage.fields.graveyard.player_1!.some(c => c.entityId === 'magus_disciple')).toBe(true);
        expect(afterSpirit.fields.graveyard.player_1!.some(c => c.entityId === 'magus_disciple')).toBe(true);
    });

    it('Floating Memory: a graveyard FM card pays 1 of a memory cost; a non-FM card cannot', () => {
        const s = gameWithHands([]);
        const clone: GAState = cloneState(s);
        // Honorable Vanguard has Floating Memory; Blitz Mage does not.
        clone.fields.graveyard.player_1 = [card('hv', 'honorable_vanguard'), card('bm', 'blitz_mage')];
        clone.fields.memory.player_1 = [card('mm', 'blitz_mage')];

        // Cost 2 = 1 FM substitution (hv) + 1 random banish from memory → legal.
        expect(validateMemoryPayment(clone, 'player_1', 2, ['hv'])).toBe(true);
        // A non-FM graveyard card can't float.
        expect(validateMemoryPayment(clone, 'player_1', 2, ['bm'])).toContain('Floating Memory');
        // FM can cover the whole cost with no memory left to banish.
        clone.fields.memory.player_1 = [];
        expect(validateMemoryPayment(clone, 'player_1', 1, ['hv'])).toBe(true);
        // But if the remainder still needs a random banish and memory is empty → rejected.
        expect(validateMemoryPayment(clone, 'player_1', 2, ['hv'])).toContain('random banish');
    });
});

describe('Grand Archive — Wave 1b enlighten engine', () => {
    /** Fresh RAI starter game at player_1's Main, holding Opportunity. player_1's
     *  champion is the level-0 spirit_of_fire; its deck has careful_study /
     *  peer_into_mana / arcane_sight / rai_spellcrafter for these tests. */
    function freshMain(): GAState {
        const { state } = testGame({
            seed: 'w1b-seed',
            decks: { player_1: RAI_STARTER, player_2: LORRAINE_STARTER },
        });
        return cloneState(state);
    }

    /** Pass whole rounds until the Effects Stack is empty (resolving minted
     *  abilities / spells one-at-a-time). Bounded + error-checked. */
    function resolveStack(s: GAState): GAState {
        let st = s;
        for (let i = 0; i < 12 && st.fields.stack.length > 0 && !st.counters.game_over; i++) {
            const r = passRound(st);
            expect(r.error).toBeUndefined();
            st = r.state;
        }
        return st;
    }

    /** Seat `entityId` (an action card) on the Effects Stack under player_1 and
     *  resolve it, so its resolveEffect runs — the cast/payment path is exercised
     *  elsewhere; this isolates the resolution effect. */
    function resolveSpell(s: GAState, entityId: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.stack = [{ id: `spell_${entityId}`, entityId, owner: 'player_1', counters: { controller: 'player_1' } } as unknown as GACardInstance];
        c.counters.priority = 'player_1';
        c.counters.consecutive_passes = 0;
        return resolveStack(c);
    }

    const enlightenOf = (s: GAState, pid = 'player_1') => (championOf(s, pid)!.counters!.enlighten as number) ?? 0;

    it('the universal ability removes three enlighten to draw (on the stack), rejecting under three', () => {
        const s = freshMain();
        championOf(s, 'player_1')!.counters!.enlighten = 5;
        const handBefore = s.fields.hand.player_1!.length;

        const activated = ok(s, { type: 'ACTIVATE_ENLIGHTEN', playerId: 'player_1' });
        expect(enlightenOf(activated)).toBe(2);                                   // cost paid up front on activation
        expect(activated.fields.stack.filter(o => o.entityId === 'triggered_ability')).toHaveLength(1);
        expect(activated.fields.hand.player_1!.length).toBe(handBefore);          // the draw is on the stack, not yet done

        const drawn = resolveStack(activated);
        expect(drawn.fields.stack).toHaveLength(0);
        expect(drawn.fields.hand.player_1!.length).toBe(handBefore + 1);

        // Under three enlighten → illegal (no partial payment, no draw).
        const low = freshMain();
        championOf(low, 'player_1')!.counters!.enlighten = 2;
        const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, low, { type: 'ACTIVATE_ENLIGHTEN', playerId: 'player_1' });
        expect(r.error).toContain('three');
    });

    it('the ability activates repeatedly while enlighten allows, each draw resolving before the next pays', () => {
        // Two activations off one champion: 6 enlighten → −3, −3 → two abilities on
        // the stack, resolving to two DISTINCT draws (the sequencing barrier — not
        // one top card read twice, like the On-Death race).
        const s = freshMain();
        championOf(s, 'player_1')!.counters!.enlighten = 6;
        const handBefore = s.fields.hand.player_1!.length;
        const topTwo = s.fields.main_deck.player_1!.slice(0, 2).map(c => c.id);

        const once = ok(s, { type: 'ACTIVATE_ENLIGHTEN', playerId: 'player_1' });
        const twice = ok(once, { type: 'ACTIVATE_ENLIGHTEN', playerId: 'player_1' });
        expect(enlightenOf(twice)).toBe(0);
        expect(twice.fields.stack.filter(o => o.entityId === 'triggered_ability')).toHaveLength(2);

        const drawn = resolveStack(twice);
        expect(drawn.fields.hand.player_1!.length).toBe(handBefore + 2);
        const handIds = new Set(drawn.fields.hand.player_1!.map(c => c.id));
        for (const id of topTwo) expect(handIds.has(id)).toBe(true);              // two distinct cards, not a doubled draw
    });

    it('Careful Study adds 5 enlighten; a second enlighten spell accumulates (relative add, no clobber)', () => {
        const s = freshMain();
        expect(enlightenOf(s)).toBe(0);

        const afterStudy = resolveSpell(s, 'careful_study');
        expect(enlightenOf(afterStudy)).toBe(5);

        // Peer into Mana adds 2 + champion level (0 here) — lands ON TOP of the 5,
        // proving the counter write is relative (a `set` would have clobbered to 2).
        const afterPeer = resolveSpell(afterStudy, 'peer_into_mana');
        expect(enlightenOf(afterPeer)).toBe(7);
    });

    it('Peer into Mana scales with champion level (2 + LV)', () => {
        const s = freshMain();
        expect(enlightenOf(resolveSpell(s, 'peer_into_mana'))).toBe(2);           // LV 0 → +2

        // Arcane Sight raises the champion a level (until end of turn); Peer now +3.
        const raised = resolveSpell(s, 'arcane_sight');
        expect(championLevel(raised, 'player_1')).toBe(1);
        expect(enlightenOf(resolveSpell(raised, 'peer_into_mana'))).toBe(3);
    });

    it('Arcane Sight: draws a card and grants +1 level until end of turn (swept in the End phase)', () => {
        const s = freshMain();
        const handBefore = s.fields.hand.player_1!.length;

        const raised = resolveSpell(s, 'arcane_sight');
        expect(raised.fields.hand.player_1!.length).toBe(handBefore + 1);
        expect(championLevel(raised, 'player_1')).toBe(1);

        // Play out the turn; the End phase wears off the until-end-of-turn modifier.
        const nextTurn = until(raised, st => st.turnState.activePlayerId === 'player_2');
        expect(championLevel(nextTurn, 'player_1')).toBe(0);
    });

    it('Rai, Spellcrafter On Enter mints "+2 enlighten" onto the stack as it materializes', () => {
        const s = freshMain();
        const mat0: GAState = cloneState(s);
        mat0.turnState.phaseId = 'materialize';
        mat0.turnState.activePlayerId = 'player_1';
        mat0.counters.priority = 'player_1';
        mat0.counters.consecutive_passes = 0;
        mat0.counters.materialized_this_turn.player_1 = false;
        mat0.fields.memory.player_1 = mat0.fields.hand.player_1!.splice(0, 1);    // one card to pay Rai's memory cost

        const raiId = mat0.fields.material_deck.player_1!.find(c => c.entityId === 'rai_spellcrafter')!.id;
        const mat = ok(mat0, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: raiId } });

        const rai = onField(mat, 'player_1', 'rai_spellcrafter');
        expect(rai).toBeDefined();
        expect(rai!.counters!.enlighten).toBe(0);                                 // carried 0; On Enter is on the stack, not resolved
        expect(mat.fields.stack.filter(o => o.entityId === 'triggered_ability')).toHaveLength(1);

        const resolved = resolveStack(mat);
        expect(onField(resolved, 'player_1', 'rai_spellcrafter')!.counters!.enlighten).toBe(2);
    });
});

describe('Grand Archive — Wave 1c targeted actions / direct damage', () => {
    const card = (id: string, entityId: string, owner = 'player_1'): GACardInstance => ({ id, entityId, owner } as GACardInstance);

    /** Fresh RAI starter game at player_1's Main, holding Opportunity, with
     *  player_1's hand replaced. player_1's champion is spirit_of_fire (SPIRIT,
     *  LV 0) — so MAGE spells get NO Class Bonus until we swap the champion. */
    function freshMain(hand: GACardInstance[]): GAState {
        const { state } = testGame({ seed: 'w1c-seed', decks: { player_1: RAI_STARTER, player_2: LORRAINE_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = hand;
        return s;
    }
    /** Make player_1's champion a MAGE (rai_spellcrafter) so [Class Bonus] applies. */
    function mageChampion(s: GAState): GAState {
        const c: GAState = cloneState(s);
        championOf(c, 'player_1')!.entityId = 'rai_spellcrafter';
        return c;
    }
    /** Seat a vanilla target ally on `pid`'s field (undamaged, awake). */
    function withAlly(s: GAState, pid: string, id: string, entityId: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.field[pid]!.push({ id, entityId, owner: pid, counters: { rested: false, damage: 0 } } as unknown as GACardInstance);
        return c;
    }
    function resolveStack(s: GAState): GAState {
        let st = s;
        for (let i = 0; i < 12 && st.fields.stack.length > 0 && !st.counters.game_over; i++) {
            const r = passRound(st);
            expect(r.error).toBeUndefined();
            st = r.state;
        }
        return st;
    }
    /** Seat an action on the stack under player_1 and resolve it (setup shortcut for
     *  self-targeting spells like Arcane Sight — bypasses the activation/payment path). */
    function resolveSpell(s: GAState, entityId: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.stack = [{ id: `spell_${entityId}`, entityId, owner: 'player_1', counters: { controller: 'player_1' } } as unknown as GACardInstance];
        c.counters.priority = 'player_1';
        c.counters.consecutive_passes = 0;
        return resolveStack(c);
    }
    const activate = (s: GAState, cardId: string, payment: string[], target?: string) =>
        ok(s, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId, payment, target } });
    const damageOn = (s: GAState, id: string) => (findChampOrUnit(s, id)?.counters?.damage as number | undefined) ?? 0;
    const findChampOrUnit = (s: GAState, id: string): GACardInstance | undefined => {
        for (const pid of s.players) {
            const hit = s.fields.field[pid]!.find(c => c.id === id);
            if (hit) return hit;
        }
        return undefined;
    };

    it('Fireball deals 1 + champion level to a target unit (scaling proven at LV 0 and LV 1)', () => {
        const base = freshMain([card('fb', 'fireball'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage'), card('p3', 'blitz_mage'), card('p4', 'blitz_mage')]);
        const enemyChamp = championOf(base, 'player_2')!.id;

        // LV 0 → 1 damage. Fireball is FAST + costs 4 (SPIRIT champion, no bonus).
        const lv0 = resolveStack(activate(base, 'fb', ['p1', 'p2', 'p3', 'p4'], enemyChamp));
        expect(damageOn(lv0, enemyChamp)).toBe(1);

        // Raise player_1's champion to LV 1 (Arcane Sight), then a fresh Fireball → 2.
        const raised = resolveSpell(base, 'arcane_sight');
        expect(championLevel(raised, 'player_1')).toBe(1);
        const raisedHand = cloneState(raised);
        raisedHand.fields.hand.player_1 = [card('fb2', 'fireball'), card('q1', 'blitz_mage'), card('q2', 'blitz_mage'), card('q3', 'blitz_mage'), card('q4', 'blitz_mage')];
        raisedHand.counters.priority = 'player_1';
        const lv1 = resolveStack(activate(raisedHand, 'fb2', ['q1', 'q2', 'q3', 'q4'], championOf(raisedHand, 'player_2')!.id));
        expect(damageOn(lv1, championOf(raisedHand, 'player_2')!.id)).toBe(2);
    });

    it('[Class Bonus] reduces reserve cost only when the champion shares the class', () => {
        const hand = [card('fb', 'fireball'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage'), card('p3', 'blitz_mage'), card('p4', 'blitz_mage')];
        const spirit = freshMain(hand);                     // SPIRIT champion → Fireball costs the full 4
        const enemy = championOf(spirit, 'player_2')!.id;

        // SPIRIT: paying 2 is short (cost 4); paying 4 is accepted.
        const short = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, spirit,
            { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'fb', payment: ['p1', 'p2'], target: enemy } });
        expect(short.error).toContain('Reserve cost is 4');
        expect(activate(spirit, 'fb', ['p1', 'p2', 'p3', 'p4'], enemy).fields.stack).toHaveLength(1);

        // MAGE: [Class Bonus] −2 → costs 2. Paying 2 is now accepted; paying 4 overpays.
        const mage = mageChampion(spirit);
        expect(activate(mage, 'fb', ['p1', 'p2'], enemy).fields.stack).toHaveLength(1);
        const over = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, mage,
            { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'fb', payment: ['p1', 'p2', 'p3', 'p4'], target: enemy } });
        expect(over.error).toContain('Reserve cost is 2');
    });

    it('Focused Flames deals 4 to a target ALLY (lethal here) and cannot target a champion', () => {
        const withTarget = withAlly(freshMain([card('ff', 'focused_flames'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage')]), 'player_2', 'ally1', 'barrier_servant'); // life 2
        const enemyChamp = championOf(withTarget, 'player_2')!.id;

        // A champion is not an ally → rejected at activation (target validated up front).
        const badTarget = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, withTarget,
            { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'ff', payment: ['p1', 'p2'], target: enemyChamp } });
        expect(badTarget.error).toContain('must target an ally');

        // Targeting the ally: 4 damage ≥ its 2 life → dies (death SBA sends it to the graveyard).
        const resolved = resolveStack(activate(withTarget, 'ff', ['p1', 'p2'], 'ally1'));
        expect(findChampOrUnit(resolved, 'ally1')).toBeUndefined();
        expect(resolved.fields.graveyard.player_2!.some(c => c.id === 'ally1')).toBe(true);
    });

    it('Ignite the Soul deals 1 to a target unit; its [Class Bonus] Floating Memory is class-gated', () => {
        const withTarget = withAlly(freshMain([card('ig', 'ignite_the_soul'), card('p1', 'blitz_mage')]), 'player_2', 'ally1', 'barrier_servant'); // life 2
        const resolved = resolveStack(activate(withTarget, 'ig', ['p1'], 'ally1'));
        expect(damageOn(resolved, 'ally1')).toBe(1); // 1 < 2 life → survives, counter readable

        // [Class Bonus] Floating Memory: usable from the graveyard ONLY while the
        // champion is a MAGE (shares Ignite's class). A SPIRIT champion → not FM.
        const graved = cloneState(withTarget);
        graved.fields.graveyard.player_1 = [card('ig_g', 'ignite_the_soul')];
        graved.fields.memory.player_1 = [card('mm', 'blitz_mage')];
        expect(validateMemoryPayment(graved, 'player_1', 2, ['ig_g'])).toContain('Floating Memory'); // SPIRIT: no FM
        expect(validateMemoryPayment(mageChampion(graved), 'player_1', 2, ['ig_g'])).toBe(true);      // MAGE: FM active
    });

    it('a spell whose target left play before resolution fizzles (no damage), still going to the graveyard', () => {
        const withTarget = withAlly(freshMain([card('fb', 'fireball'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage'), card('p3', 'blitz_mage'), card('p4', 'blitz_mage')]), 'player_2', 'ally1', 'barrier_servant');
        const activated = activate(withTarget, 'fb', ['p1', 'p2', 'p3', 'p4'], 'ally1');
        expect(activated.fields.stack.filter(o => o.entityId === 'fireball')).toHaveLength(1);

        // The target leaves the field (bounce/kill) before Fireball resolves.
        const gone: GAState = cloneState(activated);
        const idx = gone.fields.field.player_2!.findIndex(c => c.id === 'ally1');
        const [ally] = gone.fields.field.player_2!.splice(idx, 1);
        gone.fields.graveyard.player_2!.push(ally!);

        const resolved = resolveStack(gone);
        expect(resolved.fields.stack).toHaveLength(0);
        expect((gone.fields.graveyard.player_2!.find(c => c.id === 'ally1')!.counters?.damage as number | undefined) ?? 0).toBe(0); // no damage dealt
        expect(resolved.fields.graveyard.player_1!.some(c => c.id === 'fb')).toBe(true); // Fireball still resolved away
    });

    it('two spells hitting one unit accumulate damage on the stack (relative add, no clobber — batched)', () => {
        // Two FAST spells (Ignite + Fireball) both target the champion; player_1
        // stacks both, they resolve one-at-a-time (LIFO) and each ADDS to the damage
        // counter — 1 (Ignite) + 1 (Fireball LV0) = 2, not a clobbering set.
        const s = freshMain([
            card('ig', 'ignite_the_soul'), card('fb', 'fireball'),
            card('p0', 'blitz_mage'),
            card('p1', 'blitz_mage'), card('p2', 'blitz_mage'), card('p3', 'blitz_mage'), card('p4', 'blitz_mage'),
        ]);
        const enemy = championOf(s, 'player_2')!.id;

        const a1 = activate(s, 'ig', ['p0'], enemy);        // FAST: player_1 keeps Opportunity
        const a2 = activate(a1, 'fb', ['p1', 'p2', 'p3', 'p4'], enemy);
        expect(a2.fields.stack.filter(o => o.entityId === 'ignite_the_soul' || o.entityId === 'fireball')).toHaveLength(2);

        const resolved = resolveStack(a2);
        expect(damageOn(resolved, enemy)).toBe(2);
    });
});

describe('Grand Archive — Wave 1d glimpse (scry) / reorder', () => {
    const card = (id: string, entityId: string, owner = 'player_1'): GACardInstance => ({ id, entityId, owner } as GACardInstance);

    function freshMain(): GAState {
        const { state } = testGame({ seed: 'w1d-seed', decks: { player_1: RAI_STARTER, player_2: LORRAINE_STARTER } });
        return cloneState(state);
    }
    /** Seat an action on the stack under player_1 and resolve it. The loop exits when
     *  the stack empties — which includes the case where the resolution POSTED a
     *  glimpse pending choice (the spell has gone to the graveyard, stack empty). */
    function resolveSpell(s: GAState, entityId: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.stack = [{ id: `spell_${entityId}`, entityId, owner: 'player_1', counters: { controller: 'player_1' } } as unknown as GACardInstance];
        c.counters.priority = 'player_1';
        c.counters.consecutive_passes = 0;
        for (let i = 0; i < 12 && c.fields.stack.length > 0 && !c.counters.game_over; i++) {
            const r = passRound(c);
            expect(r.error).toBeUndefined();
            Object.assign(c, r.state);
        }
        return c;
    }
    const submit = (s: GAState, answer: unknown, pid = 'player_1') =>
        dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, { type: 'SUBMIT_CHOICE', playerId: pid, payload: { answer } });
    const topN = (s: GAState, n: number) => s.fields.main_deck.player_1!.slice(0, n).map(c => c.id);
    const deckIds = (s: GAState) => s.fields.main_deck.player_1!.map(c => c.id);

    it('Idle Thoughts: look at top 4, put them back on top in a chosen order (no bottom allowed)', () => {
        const s = freshMain();
        const [a, b, c, d] = topN(s, 4);
        const rest = deckIds(s).slice(4);

        const posted = resolveSpell(s, 'idle_thoughts');
        expect(posted.fields.pending_choices[0]?.entityId).toBe('glimpse');
        expect(posted.fields.pending_choices[0]?.counters?.chooser).toBe('player_1');

        // A scramble (not just a reverse) — exercises the prepend-in-reverse reorder.
        const done = submit(posted, { top: [c, a, d, b], bottom: [] });
        expect(done.error).toBeUndefined();
        expect(deckIds(done.state)).toEqual([c, a, d, b, ...rest]); // reordered on top, middle untouched
        expect(done.state.fields.pending_choices).toHaveLength(0);

        // Bottom placement is illegal for Idle Thoughts (top-only), non-permutations
        // are rejected, and only the chooser may answer.
        expect(submit(posted, { top: [a, b, c], bottom: [d] }).error).toContain('no bottom placement');
        expect(submit(posted, { top: [a, a, b, c], bottom: [] }).error).toContain('more than one position');
        expect(submit(posted, { top: [a, b, c], bottom: [] }).error).toContain('exactly once');
        expect(submit(posted, { top: [c, a, d, b], bottom: [] }, 'player_2').error).toBeDefined();
    });

    it('Idle Thoughts: putting the cards back in the SAME order is always a legal answer (totality)', () => {
        const s = freshMain();
        const before = deckIds(s);
        const posted = resolveSpell(s, 'idle_thoughts');
        const done = submit(posted, { top: topN(posted, 4), bottom: [] });
        expect(done.error).toBeUndefined();
        expect(deckIds(done.state)).toEqual(before); // identity arrangement — deck unchanged
    });

    it('Scry the Skies at LV 0 is a vacuous glimpse — no choice, just a draw into MEMORY', () => {
        const s = freshMain();
        expect(championLevel(s, 'player_1')).toBe(0);
        const memBefore = s.fields.memory.player_1!.length;
        const deckBefore = s.fields.main_deck.player_1!.length;
        const drawnId = topN(s, 1)[0];

        const done = resolveSpell(s, 'scry_the_skies');
        expect(done.fields.pending_choices).toHaveLength(0);              // glimpse 0 → no arrangement
        expect(done.fields.memory.player_1!.length).toBe(memBefore + 1);  // drew into memory, not hand
        expect(done.fields.memory.player_1!.some(c => c.id === drawnId)).toBe(true);
        expect(done.fields.main_deck.player_1!.length).toBe(deckBefore - 1);
    });

    it('Scry the Skies at LV 1: glimpse the top card to the bottom, then draw the NEW top into memory', () => {
        const raised = resolveSpell(freshMain(), 'arcane_sight'); // +1 champion level (until end of turn) + a draw
        expect(championLevel(raised, 'player_1')).toBe(1);
        const looked = topN(raised, 1)[0];
        const newTop = deckIds(raised)[1];

        const posted = resolveSpell(raised, 'scry_the_skies');
        expect(posted.fields.pending_choices[0]?.entityId).toBe('glimpse');

        const done = submit(posted, { top: [], bottom: [looked] });      // send the looked card to the bottom
        expect(done.error).toBeUndefined();
        expect(done.state.fields.memory.player_1!.some(c => c.id === newTop)).toBe(true); // drew what was underneath
        expect(deckIds(done.state)[deckIds(done.state).length - 1]).toBe(looked);         // looked card now on the bottom
    });

    it('glimpse split arrangement: top and bottom partitions both apply in one batch', () => {
        // Synthesize a Glimpse-4-with-bottom pending choice (no current card is Glimpse
        // 4, but this exercises the choice template's split reorder directly): top and
        // bottom each take two of the four looked-at cards.
        const s = freshMain();
        const [a, b, c, d] = topN(s, 4);
        const rest = deckIds(s).slice(4);

        const staged: GAState = cloneState(s);
        staged.fields.pending_choices = [{
            id: 'choice_glimpse_1_x', entityId: 'glimpse', name: 'Glimpse', type: 'choice',
            counters: { chooser: 'player_1', cards: JSON.stringify([a, b, c, d]), allowBottom: true, drawToMemory: false },
        } as unknown as GACardInstance];

        const done = submit(staged, { top: [c, a], bottom: [b, d] });
        expect(done.error).toBeUndefined();
        // [top… , unchanged middle… , bottom…]; bottom listed top-to-bottom (b above d).
        expect(deckIds(done.state)).toEqual([c, a, ...rest, b, d]);
        expect(done.state.fields.pending_choices).toHaveLength(0);
    });
});

describe('Grand Archive — Wave 1e buff counters / attack power / On Hit', () => {
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const pass = (s: GAState, pid: string) => ok(s, { type: 'EXCHANGE_PRIORITY', playerId: pid });
    const submit = (s: GAState, pid: string, answer: unknown) => ok(s, { type: 'SUBMIT_CHOICE', playerId: pid, payload: { answer } });
    const bhv = (u: GACardInstance) => getCardBehavior(grandArchiveDsl, u);
    const onField = (s: GAState, pid: string, id: string) => s.fields.field[pid]!.find(u => u.id === id);

    /** A game at player_1's Main with empty hands and controlled fields. player_1 is
     *  Lorraine (WARRIOR champions available); champion set per test. */
    function mainState(): GAState {
        const { state } = testGame({ seed: 'w1e-seed', decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = [];
        s.fields.hand.player_2 = [];
        return s;
    }
    /** Seat an action on the stack (with an optional stamped target) and resolve it. */
    function resolveSpell(s: GAState, entityId: string, target?: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.stack = [{ id: `spell_${entityId}`, entityId, owner: 'player_1', counters: { controller: 'player_1', ...(target ? { target } : {}) } } as unknown as GACardInstance];
        c.counters.priority = 'player_1';
        c.counters.consecutive_passes = 0;
        for (let i = 0; i < 8 && c.fields.stack.length > 0 && !c.counters.game_over; i++) {
            const r = passRound(c);
            expect(r.error).toBeUndefined();
            Object.assign(c, r.state);
        }
        return c;
    }
    /** Drive combat AND the Effects Stack to empty (declining intercept/retaliation),
     *  so a champion attack's On-Hit ability minted onto the stack also resolves. */
    function driveCombatAndStack(s: GAState): GAState {
        for (let i = 0; i < 30 && (s.fields.combat.length > 0 || s.fields.stack.length > 0) && !s.counters.game_over; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice) {
                s = submit(s, choice.counters!.chooser as string, choice.entityId === 'intercept' ? { redirect: false } : { retaliators: [] });
                continue;
            }
            const active = s.turnState.activePlayerId!;
            s = pass(s, active);
            if (s.fields.combat.length === 0 && s.fields.stack.length === 0) break;
            s = pass(s, active === 'player_1' ? 'player_2' : 'player_1');
        }
        return s;
    }

    it('Training Session puts a buff counter on your ally: +1 power and +1 life each', () => {
        const s = mainState();
        s.fields.field.player_1 = [unit('c1', 'lorraine_wandering_warrior', 'player_1', { enlighten: 0 }), unit('a1', 'blitz_mage', 'player_1')]; // ally POW 3 / LIFE 1
        const done = resolveSpell(s, 'training_session', 'a1');

        const ally = onField(done, 'player_1', 'a1')!;
        expect(ally.counters!.buff).toBe(1);
        expect(calculatePower(done, ally)).toBe(4);                    // 3 + 1
        expect(calculateAllyLife(bhv(ally), ally)).toBe(2);            // 1 + 1

        // The +1 life is real at the SBA: the ally survives damage that equals its
        // BASE life (1) because its buffed life is 2.
        const wounded: GAState = cloneState(done);
        onField(wounded, 'player_1', 'a1')!.counters!.damage = 1;
        const settled = pass(wounded, 'player_1');
        expect(onField(settled, 'player_1', 'a1')).toBeDefined();      // survived
    });

    it('Training Session must target an ally YOU control (not an enemy ally, not a champion)', () => {
        const s = mainState();
        s.fields.field.player_1 = [unit('c1', 'lorraine_wandering_warrior', 'player_1', { enlighten: 0 })];
        s.fields.field.player_2 = [unit('e1', 'blitz_mage', 'player_2')];
        s.fields.hand.player_1 = [unit('ts', 'training_session', 'player_1'), unit('p1', 'blitz_mage', 'player_1'), unit('p2', 'blitz_mage', 'player_1')]; // res 2

        const act = (target: string) => dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s,
            { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'ts', payment: ['p1', 'p2'], target } });
        expect(act('e1').error).toContain('ally you control');   // enemy ally
        expect(act('c1').error).toContain('must target an ally'); // a champion is not an ally
    });

    it('Opening Cut gets +2 POWER only with a WARRIOR champion AND exactly one card in memory', () => {
        const s = mainState();
        s.fields.field.player_1 = [unit('c1', 'lorraine_wandering_warrior', 'player_1', { enlighten: 0 })]; // WARRIOR
        s.fields.intent.player_1 = [unit('oc', 'opening_cut', 'player_1')];
        const champ = () => onField(s, 'player_1', 'c1')!;

        s.fields.memory.player_1 = [unit('m1', 'blitz_mage', 'player_1')];                                   // exactly 1
        expect(calculatePower(s, champ())).toBe(3);                                                          // 1 + 2
        s.fields.memory.player_1 = [];                                                                       // 0 → no bonus
        expect(calculatePower(s, champ())).toBe(1);
        s.fields.memory.player_1 = [unit('m1', 'blitz_mage', 'player_1'), unit('m2', 'blitz_mage', 'player_1')]; // 2 → no bonus
        expect(calculatePower(s, champ())).toBe(1);

        // Non-WARRIOR champion with exactly one card in memory → still no bonus.
        s.fields.field.player_1 = [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })]; // SPIRIT
        s.fields.memory.player_1 = [unit('m1', 'blitz_mage', 'player_1')];
        expect(calculatePower(s, champ())).toBe(1);
    });

    it('Wind Cutter gets +1 POWER with a matching (WARRIOR/RANGER) champion', () => {
        const s = mainState();
        s.fields.intent.player_1 = [unit('wc', 'wind_cutter', 'player_1')];
        s.fields.field.player_1 = [unit('c1', 'lorraine_wandering_warrior', 'player_1', { enlighten: 0 })]; // WARRIOR
        expect(calculatePower(s, onField(s, 'player_1', 'c1')!)).toBe(2);                                   // 1 + 1
        s.fields.field.player_1 = [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })];             // SPIRIT — no bonus
        expect(calculatePower(s, onField(s, 'player_1', 'c1')!)).toBe(1);
    });

    it("Savage Slash's [Class Bonus] Floating Memory is gated on a WARRIOR champion", () => {
        const s = mainState();
        s.fields.field.player_1 = [unit('c1', 'lorraine_wandering_warrior', 'player_1', { enlighten: 0 })]; // WARRIOR
        s.fields.graveyard.player_1 = [unit('ss', 'savage_slash', 'player_1')];
        s.fields.memory.player_1 = [unit('mm', 'blitz_mage', 'player_1')];
        expect(validateMemoryPayment(s, 'player_1', 2, ['ss'])).toBe(true); // WARRIOR → FM active

        const spirit: GAState = cloneState(s);
        spirit.fields.field.player_1 = [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })];        // SPIRIT
        expect(validateMemoryPayment(spirit, 'player_1', 2, ['ss'])).toContain('Floating Memory');
    });

    /** Activate Wind Cutter into intent, attack with the champion, and resolve the
     *  On-Hit ability — with a single `memoryCard` seeded in memory to make the
     *  random reveal deterministic. */
    function windCutterOnHit(memoryCard: string): GAState {
        const s = mainState();
        s.fields.field.player_1 = [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })];
        s.fields.field.player_2 = [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })];
        s.fields.hand.player_1 = [unit('wc', 'wind_cutter', 'player_1'), unit('p1', 'blitz_mage', 'player_1'), unit('p2', 'blitz_mage', 'player_1')]; // res 2
        s.fields.memory.player_1 = [unit('mw', memoryCard, 'player_1')];

        let st = ok(s, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'wc', payment: ['p1', 'p2'] } });
        st = pass(pass(st, 'player_1'), 'player_2'); // resolves into intent (registers On Hit)
        expect(st.fields.intent.player_1!.map(c => c.id)).toEqual(['wc']);

        st = ok(st, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'c1', target: 'c2' } });
        return driveCombatAndStack(st);
    }

    it('Wind Cutter On Hit: a WIND card revealed from memory returns Wind Cutter to memory', () => {
        const done = windCutterOnHit('wind_cutter'); // WIND element
        expect(onField(done, 'player_2', 'c2')!.counters!.damage).toBe(1);      // the hit landed
        expect(done.fields.memory.player_1!.some(c => c.id === 'wc')).toBe(true);   // returned to memory
        expect(done.fields.graveyard.player_1!.some(c => c.id === 'wc')).toBe(false);
    });

    it('Wind Cutter On Hit: a non-WIND card revealed leaves Wind Cutter spent in the graveyard', () => {
        const done = windCutterOnHit('blitz_mage'); // FIRE element
        expect(onField(done, 'player_2', 'c2')!.counters!.damage).toBe(1);      // the hit still landed
        expect(done.fields.graveyard.player_1!.some(c => c.id === 'wc')).toBe(true);  // stays spent
        expect(done.fields.memory.player_1!.some(c => c.id === 'wc')).toBe(false);
    });
});

describe('Grand Archive — Wave 2a regalia banish-cost abilities', () => {
    /** A game at player_1's Main (Lorraine; WIND champion) with empty hands. `p2Deck`
     *  chooses the opponent's champion element (RAI → FIRE champion by default). */
    function mainState(p2Deck = RAI_STARTER): GAState {
        const { state } = testGame({ seed: 'w2a-seed', decks: { player_1: LORRAINE_STARTER, player_2: p2Deck } });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = [];
        s.fields.hand.player_2 = [];
        return s;
    }
    /** Seat a regalia on player_1's field; optionally register a static aura modifier
     *  (the effect record `registerEntityEffects` would add on materialize). */
    function withRegalia(s: GAState, cardId: string, entityId: string, modifierKey?: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.field.player_1!.push({ id: cardId, entityId, owner: 'player_1', counters: { rested: false } } as unknown as GACardInstance);
        if (modifierKey) {
            c.effects = [...(c.effects ?? []), { instanceId: `${modifierKey}_${cardId}`, sourceInstanceId: cardId, sourceTemplateId: entityId, kind: 'modifier', key: modifierKey, order: 0 } as unknown as NonNullable<GAState['effects']>[number]];
        }
        return c;
    }
    function resolveStack(s: GAState): GAState {
        let st = s;
        for (let i = 0; i < 12 && st.fields.stack.length > 0 && !st.counters.game_over; i++) {
            const r = passRound(st);
            expect(r.error).toBeUndefined();
            st = r.state;
        }
        return st;
    }
    const activate = (s: GAState, cardId: string) => ok(s, { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId } });
    const inBanish = (s: GAState, id: string) => s.fields.banish.player_1!.some(c => c.id === id);

    it('Bauble of Abundance: banish it → each player draws a card (from their own deck)', () => {
        const s = withRegalia(mainState(), 'bb', 'bauble_of_abundance');
        const p1Top = s.fields.main_deck.player_1![0]!.id;
        const p2Top = s.fields.main_deck.player_2![0]!.id;

        const activated = activate(s, 'bb');
        expect(inBanish(activated, 'bb')).toBe(true);                                    // cost paid up front
        expect(activated.fields.stack.filter(o => o.entityId === 'triggered_ability')).toHaveLength(1);
        expect(activated.fields.hand.player_1!.length).toBe(0);                          // draw is on the stack

        const done = resolveStack(activated);
        expect(done.fields.hand.player_1!.some(c => c.id === p1Top)).toBe(true);         // each drew their own top
        expect(done.fields.hand.player_2!.some(c => c.id === p2Top)).toBe(true);
    });

    it('Fire Resonance Bauble: banish → draw, but only if an opponent controls a FIRE champion', () => {
        // Opponent = Rai (FIRE champion) → allowed.
        const yes = withRegalia(mainState(RAI_STARTER), 'fr', 'fire_resonance_bauble');
        const done = resolveStack(activate(yes, 'fr'));
        expect(inBanish(done, 'fr')).toBe(true);
        expect(done.fields.hand.player_1!.length).toBe(1);

        // Opponent = Lorraine (WIND champion) → rejected, nothing spent.
        elementStubs = false; // the negative case needs an opponent WITHOUT fire
        const no = withRegalia(mainState(LORRAINE_STARTER), 'fr', 'fire_resonance_bauble');
        elementStubs = true;
        const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, no, { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId: 'fr' } });
        expect(r.error).toContain('fire element champion');
        expect(inBanish(r.state, 'fr')).toBe(false);
    });

    it('Water Resonance Bauble is un-activatable with no opposing WATER champion in the pool', () => {
        const s = withRegalia(mainState(RAI_STARTER), 'wr', 'water_resonance_bauble'); // Rai champion is FIRE, not WATER
        const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId: 'wr' } });
        expect(r.error).toContain('water element champion');
    });

    it("a champion's element is ACCUMULATED across levels — a Rai leveled past its Spirit still counts as FIRE", () => {
        // player_2 is a NORM-element Rai (Spellcrafter) that leveled up FROM Spirit of
        // Fire — the passed level sits in the lineage. Fire Resonance must see FIRE,
        // even though the face champion's own element is NORM.
        const base = mainState(RAI_STARTER);
        championOf(base, 'player_2')!.entityId = 'rai_spellcrafter';                  // face champion: NORM
        base.fields.lineage.player_2 = [{ id: 'sof', entityId: 'spirit_of_fire', owner: 'player_2', counters: {} } as unknown as GACardInstance];

        const s = withRegalia(base, 'fr', 'fire_resonance_bauble');
        const done = resolveStack(activate(s, 'fr'));                                 // FIRE seen via the lineage → allowed
        expect(inBanish(done, 'fr')).toBe(true);
        expect(done.fields.hand.player_1!.length).toBe(1);
    });

    it('Tome of Knowledge: [Class Bonus] +1 level to a MAGE champion; banishing it draws and ends the buff', () => {
        const base = mainState();
        championOf(base, 'player_1')!.entityId = 'rai_spellcrafter';        // MAGE, LV 1
        const withTome = withRegalia(base, 'tk', 'tome_of_knowledge', 'champion_level');
        expect(championLevel(withTome, 'player_1')).toBe(2);               // 1 + 1 (class matches)

        // Non-MAGE champion → the [Class Bonus] does not apply.
        const spirit = withRegalia(mainState(), 'tk', 'tome_of_knowledge', 'champion_level'); // Lorraine's SPIRIT champion is LV 0
        expect(championLevel(spirit, 'player_1')).toBe(0);

        // Banish → draw; the aura sweeps once the tome leaves the field.
        const done = resolveStack(activate(withTome, 'tk'));
        expect(inBanish(done, 'tk')).toBe(true);
        expect(done.fields.hand.player_1!.length).toBe(1);
        expect(championLevel(done, 'player_1')).toBe(1);                   // back to base — buff gone
    });

    it('Crystal of Empowerment: banish → champion +2 level until end of turn (swept in the End phase)', () => {
        const base = mainState();
        championOf(base, 'player_1')!.entityId = 'rai_spellcrafter';        // MAGE, LV 1
        const s = withRegalia(base, 'cr', 'crystal_of_empowerment');

        const done = resolveStack(activate(s, 'cr'));
        expect(inBanish(done, 'cr')).toBe(true);
        expect(championLevel(done, 'player_1')).toBe(3);                   // 1 + 2 (survives the crystal's own banish)

        const nextTurn = until(done, st => st.turnState.activePlayerId === 'player_2');
        expect(championLevel(nextTurn, 'player_1')).toBe(1);              // wore off at end of turn
    });
});

describe('Grand Archive — Wave 2b champion lineage folds', () => {
    const c = (id: string, entityId: string): GACardInstance => ({ id, entityId, owner: 'player_1' } as GACardInstance);

    /** A game whose player_1 champion is swapped to `entityId` (a level-3 champion),
     *  with its self-aura modifier `modifierKey` registered (as materialize would). */
    function championState(entityId: string, modifierKey: string): GAState {
        const { state } = testGame({ seed: 'w2b-seed', decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER } });
        const s: GAState = cloneState(state);
        const champ = championOf(s, 'player_1')!;
        champ.entityId = entityId;
        s.effects = [...(s.effects ?? []), { instanceId: `${modifierKey}_${champ.id}`, sourceInstanceId: champ.id, sourceTemplateId: entityId, kind: 'modifier', key: modifierKey, order: 0 } as unknown as NonNullable<GAState['effects']>[number]];
        s.fields.memory.player_1 = []; // keep Opening Cut's memory-conditional bonus off
        return s;
    }

    it('Lorraine Crux Knight: attacks get +1 power per regalia weapon in your banishment', () => {
        const s = championState('lorraine_crux_knight', 'weapon_power');
        const champ = () => championOf(s, 'player_1')!;
        expect(calculatePower(s, champ())).toBe(0); // empty intent, empty banishment

        s.fields.banish.player_1 = [c('w1', 'warriors_longsword'), c('w2', 'ornamental_greatsword')]; // two weapons
        expect(calculatePower(s, champ())).toBe(2);

        // A non-weapon regalia in banishment does NOT count.
        s.fields.banish.player_1 = [c('w1', 'warriors_longsword'), c('bb', 'bauble_of_abundance')];
        expect(calculatePower(s, champ())).toBe(1);

        // Stacks on top of an attack card in intent (Opening Cut POW 1, no memory bonus).
        s.fields.banish.player_1 = [c('w1', 'warriors_longsword'), c('w2', 'ornamental_greatsword')];
        s.fields.intent.player_1 = [c('oc', 'opening_cut')];
        expect(calculatePower(s, champ())).toBe(3); // 1 + 2
    });

    it('Rai Storm Seer: +1 level per arcane-element Mage Spell in your banishment', () => {
        const s = championState('rai_storm_seer', 'banishment_level');
        expect(championLevel(s, 'player_1')).toBe(3); // base LV 3, empty banishment

        s.fields.banish.player_1 = [
            c('as1', 'arcane_sight'), c('as2', 'arcane_sight'), // ARCANE MAGE SPELL ✓✓
            c('fb', 'fireball'),                                 // FIRE Mage Spell — not arcane ✗
        ];
        expect(championLevel(s, 'player_1')).toBe(5); // 3 + 2 (fireball excluded)
    });
});

describe('Grand Archive — Wave 2c weapons + durability', () => {
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const pass = (s: GAState, pid: string) => ok(s, { type: 'EXCHANGE_PRIORITY', playerId: pid });
    const find = (s: GAState, pid: string, id: string) => s.fields.field[pid]!.find(u => u.id === id);

    function combatState(p1Field: GACardInstance[], p2Field: GACardInstance[]): GAState {
        const { state } = testGame({ seed: 'w2c-seed', decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.field.player_1 = p1Field;
        s.fields.field.player_2 = p2Field;
        s.fields.hand.player_1 = [];
        s.fields.hand.player_2 = [];
        s.fields.memory.player_1 = [];
        return s;
    }
    /** Resolve a live combat to completion, declining any intercept/retaliation. */
    function driveCombat(s: GAState): GAState {
        for (let i = 0; i < 20 && s.fields.combat.length > 0 && !s.counters.game_over; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice) {
                s = ok(s, { type: 'SUBMIT_CHOICE', playerId: choice.counters!.chooser as string, payload: { answer: choice.entityId === 'intercept' ? { redirect: false } : { retaliators: [] } } });
                continue;
            }
            const active = s.turnState.activePlayerId!;
            s = pass(s, active);
            if (s.fields.combat.length === 0) break;
            s = pass(s, active === 'player_1' ? 'player_2' : 'player_1');
        }
        return s;
    }
    const attackWith = (s: GAState, weapon?: string) =>
        ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'c1', target: 'c2', ...(weapon ? { weapon } : {}) } });

    it('a champion attacks with a weapon alone: damage = weapon power, and it loses a durability', () => {
        const s0 = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 }), unit('wl', 'warriors_longsword', 'player_1', { durability: 2 })],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })],
        );
        const done = driveCombat(attackWith(s0, 'wl'));
        expect(find(done, 'player_2', 'c2')!.counters!.damage).toBe(1);   // SPIRIT champ: no class bonus → POW 1
        expect(find(done, 'player_1', 'wl')!.counters!.durability).toBe(1); // 2 → 1
    });

    it("Warrior's Longsword gets +1 POWER with a WARRIOR champion", () => {
        const s0 = combatState(
            [unit('c1', 'lorraine_wandering_warrior', 'player_1', { enlighten: 0 }), unit('wl', 'warriors_longsword', 'player_1', { durability: 2 })],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })],
        );
        const done = driveCombat(attackWith(s0, 'wl'));
        expect(find(done, 'player_2', 'c2')!.counters!.damage).toBe(2); // 1 + 1 class bonus
    });

    it('a weapon reduced to 0 durability is sacrificed to banishment', () => {
        const s0 = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 }), unit('wl', 'warriors_longsword', 'player_1', { durability: 1 })],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })],
        );
        const done = driveCombat(attackWith(s0, 'wl'));
        expect(find(done, 'player_1', 'wl')).toBeUndefined();                         // gone from the field
        expect(done.fields.banish.player_1!.some(c => c.id === 'wl')).toBe(true);     // sacrificed to banishment
    });

    it('a weapon used alongside an attack card deals the SUM of their power', () => {
        const s0 = combatState(
            [unit('c1', 'lorraine_wandering_warrior', 'player_1', { enlighten: 0 }), unit('wl', 'warriors_longsword', 'player_1', { durability: 2 })],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })],
        );
        s0.fields.intent.player_1 = [unit('oc', 'opening_cut', 'player_1')]; // POW 1 (memory empty → no +2)
        const done = driveCombat(attackWith(s0, 'wl'));
        expect(find(done, 'player_2', 'c2')!.counters!.damage).toBe(3);       // 1 (Opening Cut) + 2 (Longsword, WARRIOR)
        expect(done.fields.graveyard.player_1!.some(c => c.id === 'oc')).toBe(true);  // attack card spent
        expect(find(done, 'player_1', 'wl')!.counters!.durability).toBe(1);   // weapon durability dropped
    });

    it('a bare champion (no attack card, no weapon) cannot declare an attack', () => {
        const s0 = combatState(
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })],
        );
        const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s0,
            { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'c1', target: 'c2' } });
        expect(r.error).toContain('intent or a weapon');
    });
});

describe('Grand Archive — Wave 2d bespoke regalia & champions', () => {
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const find = (s: GAState, pid: string, id: string) => s.fields.field[pid]!.find(u => u.id === id);

    function mainState(): GAState {
        const { state } = testGame({ seed: 'w2d-seed', decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = [];
        s.fields.hand.player_2 = [];
        return s;
    }
    function resolveStack(s: GAState): GAState {
        let st = s;
        for (let i = 0; i < 12 && st.fields.stack.length > 0 && !st.counters.game_over; i++) {
            const r = passRound(st);
            expect(r.error).toBeUndefined();
            st = r.state;
        }
        return st;
    }

    it('Endura: REST + remove an enlighten counter → deal 1 damage to a target unit (slow)', () => {
        const s = mainState();
        championOf(s, 'player_1')!.counters!.enlighten = 2;
        s.fields.field.player_1!.push(unit('en', 'endura_scepter_of_ignition', 'player_1'));
        const enemy = championOf(s, 'player_2')!.id;

        const activated = ok(s, { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId: 'en', target: enemy } });
        expect(find(activated, 'player_1', 'en')!.counters!.rested).toBe(true);       // REST cost
        expect(championOf(activated, 'player_1')!.counters!.enlighten).toBe(1);        // enlighten cost paid
        const done = resolveStack(activated);
        expect(championOf(done, 'player_2')!.counters!.damage).toBe(1);

        // With no enlighten to remove, it can't be activated.
        const broke = mainState();
        championOf(broke, 'player_1')!.counters!.enlighten = 0;
        broke.fields.field.player_1!.push(unit('en', 'endura_scepter_of_ignition', 'player_1'));
        const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, broke,
            { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId: 'en', target: championOf(broke, 'player_2')!.id } });
        expect(r.error).toContain('enlighten');
    });

    /** Seat Life Essence Amulet + `allyIds` (Blitz Mages, LIFE 1) on player_1's field,
     *  with the amulet's trigger registered; `active` sets whose turn it is. */
    function amuletState(active: string, allyIds: string[]): GAState {
        const s = mainState();
        const champ = championOf(s, 'player_1')!;
        s.turnState.activePlayerId = active;
        s.turnState.phaseId = 'main';
        s.counters.priority = active;
        s.counters.consecutive_passes = 0;
        s.fields.field.player_1 = [champ, unit('am', 'life_essence_amulet', 'player_1'), ...allyIds.map(id => unit(id, 'blitz_mage', 'player_1'))];
        s.effects = [...(s.effects ?? []), { instanceId: 'ally_died_offturn_am', sourceInstanceId: 'am', sourceTemplateId: 'life_essence_amulet', kind: 'trigger', key: 'ally_died_offturn', order: 0 } as unknown as NonNullable<GAState['effects']>[number]];
        return s;
    }
    /** Drive the stack, auto-ordering any `order_triggers` and answering each
     *  `banish_for_draw` from `banishAnswers` (default decline). */
    function driveAll(s: GAState, banishAnswers: boolean[] = []): GAState {
        let bi = 0;
        let idle = 0; // consecutive empty-stack passes (lets the death SBA settle + mint the trigger)
        for (let i = 0; i < 24 && !s.counters.game_over && idle < 3; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice) {
                let answer: unknown;
                if (choice.entityId === 'order_triggers') {
                    const n = (JSON.parse(choice.counters!.groups as string) as unknown[]).length;
                    answer = { order: Array.from({ length: n }, (_, k) => k) };
                } else if (choice.entityId === 'banish_for_draw') {
                    answer = { banish: banishAnswers[bi++] ?? false };
                } else break;
                s = ok(s, { type: 'SUBMIT_CHOICE', playerId: choice.counters!.chooser as string, payload: { answer } });
                idle = 0;
                continue;
            }
            const p = s.counters.priority;
            if (!p) break;
            const before = s.fields.stack.length;
            const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, { type: 'EXCHANGE_PRIORITY', playerId: p });
            if (r.error) break;
            s = r.state;
            idle = (before === 0 && s.fields.stack.length === 0 && s.fields.pending_choices.length === 0) ? idle + 1 : 0;
        }
        return s;
    }

    it('Life Essence Amulet: an ally dying on the OPPONENT\'s turn lets you banish it to draw (or decline)', () => {
        const base = amuletState('player_2', ['a1']); // player_2's turn, player_1's ally
        const handBefore = base.fields.hand.player_1!.length;

        const killed: GAState = cloneState(base);
        find(killed, 'player_1', 'a1')!.counters!.damage = 1; // lethal (LIFE 1)
        const banished = driveAll(killed, [true]);
        expect(banished.fields.banish.player_1!.some(c => c.id === 'am')).toBe(true);
        expect(banished.fields.hand.player_1!.length).toBe(handBefore + 1);

        // Declining keeps the amulet and draws nothing.
        const killed2: GAState = cloneState(base);
        find(killed2, 'player_1', 'a1')!.counters!.damage = 1;
        const declined = driveAll(killed2, [false]);
        expect(find(declined, 'player_1', 'am')).toBeDefined();
        expect(declined.fields.hand.player_1!.length).toBe(handBefore);
    });

    it('Life Essence Amulet: two allies dying in one batch still banish it only ONCE (net one draw)', () => {
        const base = amuletState('player_2', ['a1', 'a2']);
        const handBefore = base.fields.hand.player_1!.length;

        const killed: GAState = cloneState(base);
        find(killed, 'player_1', 'a1')!.counters!.damage = 1;
        find(killed, 'player_1', 'a2')!.counters!.damage = 1;
        const done = driveAll(killed, [true, true]); // offer banish for both firings
        expect(done.fields.banish.player_1!.filter(c => c.id === 'am')).toHaveLength(1); // banished once
        expect(done.fields.hand.player_1!.length).toBe(handBefore + 1);                  // exactly one draw
        expect(done.fields.pending_choices).toHaveLength(0);
    });

    it('Life Essence Amulet does NOT trigger when your ally dies on YOUR OWN turn', () => {
        const base = amuletState('player_1', ['a1']); // player_1's own turn
        const killed: GAState = cloneState(base);
        find(killed, 'player_1', 'a1')!.counters!.damage = 1;
        const done = driveAll(killed, [true]);
        expect(done.fields.pending_choices).toHaveLength(0);              // no offer
        expect(find(done, 'player_1', 'am')).toBeDefined();              // amulet untouched
    });

    // ── Surveillance Stone: "opponent's 3rd attack each turn" ordinal trigger ──────
    /** Seat player_2's Surveillance Stone(s) (`stoneIds`) + champion; player_1 (the
     *  turn player) fields three Blitz Mages to attack player_2's champion with. */
    function surveillanceState(stoneIds: string[]): GAState {
        const s = mainState();
        const champ1 = championOf(s, 'player_1')!;
        const champ2 = championOf(s, 'player_2')!;
        s.fields.field.player_1 = [champ1, unit('a1', 'blitz_mage', 'player_1'), unit('a2', 'blitz_mage', 'player_1'), unit('a3', 'blitz_mage', 'player_1')];
        s.fields.field.player_2 = [champ2, ...stoneIds.map(id => unit(id, 'surveillance_stone', 'player_2'))];
        s.effects = [
            ...(s.effects ?? []),
            ...stoneIds.map((id, k) => ({ instanceId: `opponent_third_attack_${id}`, sourceInstanceId: id, sourceTemplateId: 'surveillance_stone', kind: 'trigger', key: 'opponent_third_attack', order: k } as unknown as NonNullable<GAState['effects']>[number])),
        ];
        return s;
    }
    /** Drive stack + combat to rest, auto-ordering order_triggers, answering each
     *  banish_for_draw from `banishAnswers`, and declining intercept/retaliation.
     *  Stops the moment stack + combat are empty (no phase-advancing over-pass). */
    function driveCombatAll(s: GAState, banishAnswers: boolean[] = []): GAState {
        let bi = 0;
        for (let i = 0; i < 40 && !s.counters.game_over; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice) {
                let answer: unknown;
                switch (choice.entityId) {
                    case 'order_triggers': answer = { order: Array.from({ length: (JSON.parse(choice.counters!.groups as string) as unknown[]).length }, (_, k) => k) }; break;
                    case 'banish_for_draw': answer = { banish: banishAnswers[bi++] ?? false }; break;
                    case 'intercept': answer = { redirect: false }; break;
                    case 'retaliation': answer = { retaliators: [] }; break;
                    default: return s;
                }
                s = ok(s, { type: 'SUBMIT_CHOICE', playerId: choice.counters!.chooser as string, payload: { answer } });
                continue;
            }
            if (s.fields.stack.length === 0 && s.fields.combat.length === 0) break;
            const p = s.counters.priority;
            if (!p) break;
            const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, { type: 'EXCHANGE_PRIORITY', playerId: p });
            if (r.error) break;
            s = r.state;
        }
        return s;
    }
    const attack = (s: GAState, attacker: string): GAState =>
        driveCombatAll(ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker, target: championOf(s, 'player_2')!.id } }));

    it("Surveillance Stone offers a banish-for-draw on the opponent's THIRD attack each turn (not the 1st or 2nd)", () => {
        let s = surveillanceState(['ss']);
        const handBefore = s.fields.hand.player_2!.length;

        s = attack(s, 'a1'); // 1st attack — no offer
        s = attack(s, 'a2'); // 2nd attack — no offer
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(find(s, 'player_2', 'ss')).toBeDefined();
        expect(s.fields.hand.player_2!.length).toBe(handBefore);

        // 3rd attack fires the trigger; player_2 banishes the stone to draw.
        s = driveCombatAll(ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'a3', target: championOf(s, 'player_2')!.id } }), [true]);
        expect(s.fields.banish.player_2!.some(c => c.id === 'ss')).toBe(true);
        expect(s.fields.hand.player_2!.length).toBe(handBefore + 1);
    });

    it('Surveillance Stone: the ordinal resets each turn (fresh count after wake up)', () => {
        let s = surveillanceState(['ss']);
        s = attack(s, 'a1');
        s = attack(s, 'a2');
        // Simulate reaching player_1's next turn: reset the per-turn attack count.
        s = cloneState(s);
        s.counters.attacks_this_turn.player_1 = 0;
        // First attack of the "new turn" is ordinal 1 again → no offer.
        s = driveCombatAll(ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'a3', target: championOf(s, 'player_2')!.id } }));
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(find(s, 'player_2', 'ss')).toBeDefined();
    });

    it('BATCHED: two Surveillance Stones both see the same 3rd attack (ordered, both may banish)', () => {
        let s = surveillanceState(['ss1', 'ss2']);
        const handBefore = s.fields.hand.player_2!.length;
        s = attack(s, 'a1');
        s = attack(s, 'a2');
        // Two stones → two firings on ONE ATTACK_DECLARED → order_triggers then two offers.
        s = driveCombatAll(ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'a3', target: championOf(s, 'player_2')!.id } }), [true, true]);
        expect(s.fields.banish.player_2!.filter(c => c.id === 'ss1' || c.id === 'ss2')).toHaveLength(2);
        expect(s.fields.hand.player_2!.length).toBe(handBefore + 2);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    /** Drive combat to rest but STOP the instant an order_triggers choice is the
     *  head (declining intercept/retaliation along the way) — so a test can
     *  inspect the enumeration surface of that pending choice. */
    function driveToOrderTriggers(s: GAState): GAState {
        for (let i = 0; i < 40 && !s.counters.game_over; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice?.entityId === 'order_triggers') return s;
            if (choice) {
                let answer: unknown;
                switch (choice.entityId) {
                    case 'intercept': answer = { redirect: false }; break;
                    case 'retaliation': answer = { retaliators: [] }; break;
                    default: return s;
                }
                s = ok(s, { type: 'SUBMIT_CHOICE', playerId: choice.counters!.chooser as string, payload: { answer } });
                continue;
            }
            if (s.fields.stack.length === 0 && s.fields.combat.length === 0) return s;
            const p = s.counters.priority;
            if (!p) return s;
            const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, { type: 'EXCHANGE_PRIORITY', playerId: p });
            if (r.error) return s;
            s = r.state;
        }
        return s;
    }

    it('ENUMERATION: order_triggers offers legal SUBMIT_CHOICE candidates (one player, 2 simultaneous triggers)', () => {
        let s = surveillanceState(['ss1', 'ss2']);
        s = attack(s, 'a1');
        s = attack(s, 'a2');
        // Third attack fires BOTH stones' triggers simultaneously for player_2 → order_triggers.
        s = driveToOrderTriggers(ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'a3', target: championOf(s, 'player_2')!.id } }));
        const choice = s.fields.pending_choices[0];
        expect(choice?.entityId).toBe('order_triggers');
        const chooser = choice!.counters!.chooser as string; // player_2 controls both stones
        const n = (JSON.parse(choice!.counters!.groups as string) as unknown[]).length;
        expect(n).toBe(2);

        // (1) The enumeration-driven surface offers ≥1 SUBMIT_CHOICE, and each dispatches
        //     cleanly (res.error undefined) — the pre-fix stall produced ZERO here.
        const submits = availableActions(grandArchiveDsl, s, chooser).filter(a => a.type === 'SUBMIT_CHOICE');
        expect(submits.length).toBeGreaterThan(0);
        expect(submits).toHaveLength(2); // both permutations of [0,1] for N=2
        let bound = 0;
        for (const a of submits) {
            expect(bound++).toBeLessThan(50);
            const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, a);
            expect(r.error).toBeUndefined();
            // (2) Every enumerated answer is a genuine permutation → validateAnswer accepts it.
            expect((a.payload!.answer as { order: number[] }).order.slice().sort((x, y) => x - y)).toEqual([0, 1]);
        }
    });

    // ── Arcanist's Prism: beginning-of-recollection memory recycle ─────────────────
    /** A loose card instance for a non-field zone (memory / deck / hand). */
    const card = (id: string, owner = 'player_1'): GACardInstance =>
        ({ id, entityId: 'blitz_mage', owner } as unknown as GACardInstance);
    /** Player_1 poised at the materialize phase (so a pass advances into recollection),
     *  with `prismIds` seated + registered, `mem` in memory, and `deck` in the library. */
    function recollectState(prismIds: string[], mem: string[], deck: string[]): GAState {
        const s = mainState();
        s.turnState.phaseId = 'materialize';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        s.fields.field.player_1 = [championOf(s, 'player_1')!, ...prismIds.map(id => unit(id, 'arcanists_prism', 'player_1'))];
        s.effects = [
            ...(s.effects ?? []),
            ...prismIds.map((id, k) => ({ instanceId: `at_recollection_${id}`, sourceInstanceId: id, sourceTemplateId: 'arcanists_prism', kind: 'trigger', key: 'at_recollection', order: k } as unknown as NonNullable<GAState['effects']>[number])),
        ];
        s.fields.memory.player_1 = mem.map(id => card(id));
        s.fields.main_deck.player_1 = deck.map(id => card(id));
        s.fields.hand.player_1 = [];
        return s;
    }
    /** Advance materialize → recollection, ordering any batched triggers and answering
     *  the prism_order choice with `order`. Stops once recollection is fully processed
     *  (latch discharged, stack clear). */
    function drivePrism(s: GAState, order: string[]): GAState {
        for (let i = 0; i < 24 && !s.counters.game_over; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice) {
                let answer: unknown;
                if (choice.entityId === 'order_triggers') answer = { order: Array.from({ length: (JSON.parse(choice.counters!.groups as string) as unknown[]).length }, (_, k) => k) };
                else if (choice.entityId === 'arcanists_prism_order') answer = { order };
                else return s;
                s = ok(s, { type: 'SUBMIT_CHOICE', playerId: choice.counters!.chooser as string, payload: { answer } });
                continue;
            }
            if (s.turnState.phaseId === 'recollection' && !s.counters.pending_recollection.player_1 && s.fields.stack.length === 0) break;
            const p = s.counters.priority;
            if (!p) break;
            const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, { type: 'EXCHANGE_PRIORITY', playerId: p });
            if (r.error) break;
            s = r.state;
        }
        return s;
    }

    it("Arcanist's Prism recycles your whole memory onto the deck bottom, then draws that many", () => {
        const s = recollectState(['ap'], ['m1', 'm2'], ['d1', 'd2', 'd3']);
        const done = drivePrism(s, ['m1', 'm2']);
        expect(done.fields.memory.player_1).toHaveLength(0);                                    // memory emptied…
        expect(done.fields.main_deck.player_1!.map(c => c.id)).toEqual(['d3', 'm1', 'm2']);     // …onto the bottom
        expect(done.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2']);         // drew the OLD top two
    });

    it("Arcanist's Prism honors the chosen bottom-deck order", () => {
        const s = recollectState(['ap'], ['m1', 'm2'], ['d1', 'd2']);
        const done = drivePrism(s, ['m2', 'm1']);                                               // reversed
        expect(done.fields.main_deck.player_1!.map(c => c.id)).toEqual(['m2', 'm1']);           // d1,d2 drawn; m2 above m1
        expect(done.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2']);
    });

    it('without Arcanist\'s Prism, recollection just returns memory to hand (deferral is transparent)', () => {
        const s = recollectState([], ['m1', 'm2'], ['d1']);
        const done = drivePrism(s, []);
        expect(done.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['m1', 'm2']);         // returned to hand
        expect(done.fields.memory.player_1).toHaveLength(0);
        expect(done.fields.main_deck.player_1!.map(c => c.id)).toEqual(['d1']);                 // deck untouched
    });

    it('BATCHED: two Arcanist\'s Prisms fire on one recollection; memory is recycled only ONCE', () => {
        const s = recollectState(['ap1', 'ap2'], ['m1'], ['d1', 'd2']);
        const done = drivePrism(s, ['m1']);
        expect(done.fields.memory.player_1).toHaveLength(0);
        expect(done.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);                      // drew 1, not 2
        expect(done.fields.main_deck.player_1!.map(c => c.id)).toEqual(['d2', 'm1']);           // one recycle
    });

    // ── Ornamental Greatsword: [Class Bonus] targeted On-Enter ally buff ───────────
    /** Player_1 poised to materialize the mem-0 Greatsword ('og') from the material
     *  deck, with `champ` as its champion and `allies` on the field. */
    function greatswordState(champ: string, allies: string[]): GAState {
        const s = mainState();
        s.turnState.phaseId = 'materialize';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        s.fields.field.player_1 = [unit('c1', champ, 'player_1', { enlighten: 0 }), ...allies.map(id => unit(id, 'blitz_mage', 'player_1'))];
        s.fields.material_deck.player_1 = [unit('og', 'ornamental_greatsword', 'player_1')];
        s.fields.memory.player_1 = [];
        return s;
    }
    /** Resolve the On-Enter ability on the stack, answering a buff_ally choice with
     *  `answer` (omit when no choice is expected). */
    function driveEnter(s: GAState, answer?: unknown): GAState {
        for (let i = 0; i < 16 && !s.counters.game_over; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice) {
                if (answer === undefined) return s; // unexpected choice — let the test assert
                s = ok(s, { type: 'SUBMIT_CHOICE', playerId: choice.counters!.chooser as string, payload: { answer } });
                continue;
            }
            if (s.fields.stack.length === 0) break;
            const p = s.counters.priority;
            if (!p) break;
            const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, { type: 'EXCHANGE_PRIORITY', playerId: p });
            if (r.error) break;
            s = r.state;
        }
        return s;
    }
    /** Pass rounds until the End phase is entered (its onEnter sweeps until-EOT mods). */
    function driveToEnd(s: GAState): GAState {
        for (let i = 0; i < 30 && s.turnState.phaseId !== 'end' && !s.counters.game_over; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice) { s = ok(s, { type: 'SUBMIT_CHOICE', playerId: choice.counters!.chooser as string, payload: { answer: { order: [] } } }); continue; }
            const p = s.counters.priority;
            if (!p) break;
            const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, { type: 'EXCHANGE_PRIORITY', playerId: p });
            if (r.error) break;
            s = r.state;
        }
        return s;
    }

    it("Ornamental Greatsword's On-Enter gives a chosen ally +1 POWER, which wears off at end of turn", () => {
        const s = greatswordState('lorraine_wandering_warrior', ['a1']); // WARRIOR champ → [Class Bonus] applies
        const entered = driveEnter(ok(s, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: 'og' } }), { allyId: 'a1' });
        expect(find(entered, 'player_1', 'og')).toBeDefined();                         // the weapon entered
        expect(calculatePower(entered, find(entered, 'player_1', 'a1')!)).toBe(4);     // 3 + 1

        const swept = driveToEnd(entered);
        expect(calculatePower(swept, find(swept, 'player_1', 'a1')!)).toBe(3);         // +1 wore off at end of turn
    });

    it("Ornamental Greatsword's On-Enter does nothing without the [Class Bonus] (non-WARRIOR/GUARDIAN champion)", () => {
        const s = greatswordState('spirit_of_wind', ['a1']); // SPIRIT champ → no class bonus
        const entered = driveEnter(ok(s, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: 'og' } }));
        expect(entered.fields.pending_choices).toHaveLength(0);                        // no target choice offered
        expect(calculatePower(entered, find(entered, 'player_1', 'a1')!)).toBe(3);     // unbuffed
    });

    it('Ornamental Greatsword still materializes with no ally to target (On-Enter fizzles)', () => {
        const s = greatswordState('lorraine_wandering_warrior', []); // WARRIOR champ but no allies
        const entered = driveEnter(ok(s, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: 'og' } }));
        expect(find(entered, 'player_1', 'og')).toBeDefined();                         // weapon on the field
        expect(entered.fields.pending_choices).toHaveLength(0);                        // nothing to target
        expect(entered.fields.stack).toHaveLength(0);                                  // ability resolved (fizzled)
    });

    // ── Lorraine, Wandering Warrior: On-Enter free weapon tutor ────────────────────
    /** Player_1 poised to level the LV0 spirit into Wandering Warrior ('ww'), with
     *  `matDeckWeapons` also in the material deck and `mem` memory to pay ww's mem 1. */
    function wanderState(matDeckWeapons: string[], mem: string[]): GAState {
        const s = mainState();
        s.turnState.phaseId = 'materialize';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        s.fields.material_deck.player_1 = [unit('ww', 'lorraine_wandering_warrior', 'player_1'), ...matDeckWeapons.map(id => unit(id, id === 'sos' ? 'sword_of_seeking' : 'ornamental_greatsword', 'player_1'))];
        s.fields.memory.player_1 = mem.map(id => card(id));
        s.fields.hand.player_1 = [];
        return s;
    }

    it("Lorraine, Wandering Warrior's On-Enter tutors a chosen mem-0 weapon onto the field", () => {
        const s = wanderState(['og', 'sos'], ['m1']); // two mem-0 weapons offered; ww costs mem 1
        const done = driveEnter(ok(s, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: 'ww' } }), { weaponId: 'sos' });
        expect(championOf(done, 'player_1')!.id).toBe('ww');                            // leveled up
        expect(find(done, 'player_1', 'sos')).toBeDefined();                            // the chosen weapon entered
        expect(find(done, 'player_1', 'sos')!.counters!.durability).toBe(2);            // seeded durability (DUR 2)
        expect(done.fields.material_deck.player_1!.some(c => c.id === 'sos')).toBe(false); // left the material deck
        expect(done.fields.material_deck.player_1!.some(c => c.id === 'og')).toBe(true);   // the unchosen one stays
    });

    it("Lorraine, Wandering Warrior levels up normally when the material deck has no mem-0 weapon", () => {
        const s = wanderState([], ['m1']); // no weapons to tutor
        const done = driveEnter(ok(s, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: 'ww' } }));
        expect(championOf(done, 'player_1')!.id).toBe('ww');
        expect(done.fields.pending_choices).toHaveLength(0);                            // no tutor offered
        expect(done.fields.stack).toHaveLength(0);                                      // On-Enter fizzled cleanly
    });

    // ── Prismatic Edge: composite [Class Bonus] reveal-memory On-Enter ─────────────
    // NOTE: the WATER→draw branch is untestable — the implemented pool has no WATER
    // card. The code path is trivial (`if WATER → draw`); fire + wind are covered.
    const memCard = (id: string, template: string, owner: string): GACardInstance =>
        ({ id, entityId: template, owner } as unknown as GACardInstance);
    /** Player_1 poised to materialize Prismatic Edge ('pe', mem 2) with `champ1` as
     *  champion; player_1 has two fillers to pay the cost, and player_2's memory holds
     *  the element cards the On-Enter reads (untouched by player_1's own payment). */
    function prismaticState(champ1: string): GAState {
        const s = mainState();
        s.turnState.phaseId = 'materialize';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        s.fields.field.player_1 = [unit('c1', champ1, 'player_1', { enlighten: 0 })];
        s.fields.material_deck.player_1 = [unit('pe', 'prismatic_edge', 'player_1')];
        s.fields.memory.player_1 = [card('f1'), card('f2')];                            // 2 fillers pay mem 2
        s.fields.memory.player_2 = [memCard('w1', 'wind_cutter', 'player_2'), memCard('r1', 'blitz_mage', 'player_2')]; // WIND + FIRE
        return s;
    }

    it("Prismatic Edge On-Enter: fire → 3 damage to a chosen unit, wind → opponent random-banishes", () => {
        const s = prismaticState('lorraine_wandering_warrior'); // WARRIOR → [Class Bonus]
        const p2champ = championOf(s, 'player_2')!.id;
        const done = driveEnter(ok(s, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: 'pe' } }), { target: p2champ });
        expect(find(done, 'player_1', 'pe')).toBeDefined();                             // the weapon entered
        expect(championOf(done, 'player_2')!.counters!.damage).toBe(3);                 // FIRE branch → 3 damage
        expect(done.fields.memory.player_2!.length).toBe(1);                            // WIND branch: 2 → 1 banished
    });

    // Seat-contract regression (seat-fuzzer game=ga seed ga-m5): the FIRE choice
    // keyed validateAnswer on `answer.targetId`, but GA's generic choice-answer
    // soup only brews `{target|cardId|allyId|unitId|weaponId}` — never `targetId`
    // — so the enumeration surfaced ZERO legal SUBMIT_CHOICE answers and a seat-
    // only client hard-stalled. Keying on `target` (GA's house key for "choose a
    // unit on the field") makes the soup produce legal, dispatchable offers.
    it('Prismatic Edge FIRE enumerates a legal, dispatchable target (seat no longer stalls)', () => {
        const s = prismaticState('lorraine_wandering_warrior'); // WARRIOR → [Class Bonus]
        // Drive the materialize up to the FIRE pending choice, but do NOT answer it.
        const atChoice = driveEnter(ok(s, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: 'pe' } }));
        const choice = atChoice.fields.pending_choices[0];
        expect(choice?.entityId).toBe('prismatic_edge_fire');
        const chooser = choice!.counters!.chooser as string;

        const submits = availableActions(grandArchiveDsl, atChoice, chooser).filter(a => a.type === 'SUBMIT_CHOICE');
        expect(submits.length).toBeGreaterThan(0); // pre-fix: ZERO
        let bound = 0;
        for (const a of submits) {
            expect(bound++).toBeLessThan(50);
            const ans = (a.payload as { answer: { target?: unknown } }).answer;
            expect(typeof ans.target).toBe('string'); // keyed on `target`, never `targetId`
            const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, atChoice, a);
            expect(r.error).toBeUndefined();
        }
    });

    it('Prismatic Edge does nothing without the [Class Bonus] (non-WARRIOR champion)', () => {
        const s = prismaticState('spirit_of_wind'); // SPIRIT, not WARRIOR
        const before = s.fields.memory.player_2!.length;
        const done = driveEnter(ok(s, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: 'pe' } }));
        expect(find(done, 'player_1', 'pe')).toBeDefined();                             // weapon still enters
        expect(done.fields.pending_choices).toHaveLength(0);                            // no FIRE choice
        expect(done.fields.memory.player_2!.length).toBe(before);                       // no WIND banish
        expect((championOf(done, 'player_2')!.counters!.damage as number | undefined) ?? 0).toBe(0);
    });

    // ── Lorraine, Blademaster: On-Enter +2 POWER + granted On-Kill draw (until EOT) ─
    const boonEffect = (kind: 'modifier' | 'trigger', champId: string) => (kind === 'modifier'
        ? { instanceId: `bm_boon_${champId}`, sourceInstanceId: champId, sourceTemplateId: 'blademaster_boon', kind, key: 'power2', targetId: champId, order: 0 }
        : { instanceId: `bm_onkill_${champId}`, sourceInstanceId: champId, sourceTemplateId: 'blademaster_boon', kind, key: 'on_kill_draw', order: 0 }
    ) as unknown as NonNullable<GAState['effects']>[number];

    it("Blademaster's On-Enter grants +2 POWER + an On-Kill trigger, both wearing off at end of turn", () => {
        const s = mainState();
        s.turnState.phaseId = 'materialize';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        s.fields.field.player_1 = [unit('c0', 'lorraine_wandering_warrior', 'player_1', { enlighten: 0 })]; // LV1 lorraine to level from
        s.fields.material_deck.player_1 = [unit('bm', 'lorraine_blademaster', 'player_1')];
        s.fields.intent.player_1 = [unit('oc', 'opening_cut', 'player_1')]; // POW 1 (memory empty → no +2)
        s.fields.memory.player_1 = [card('p1'), card('p2')]; // pay mem 2

        const entered = driveEnter(ok(s, { type: 'MATERIALIZE', playerId: 'player_1', payload: { cardId: 'bm' } }));
        expect(championOf(entered, 'player_1')!.id).toBe('bm');
        expect(calculatePower(entered, championOf(entered, 'player_1')!)).toBe(3);      // intent 1 + boon 2
        expect(entered.effects!.some(e => e.instanceId === 'bm_boon_bm')).toBe(true);
        expect(entered.effects!.some(e => e.instanceId === 'bm_onkill_bm')).toBe(true);

        const swept = driveToEnd(entered);
        expect(swept.effects!.some(e => e.instanceId === 'bm_boon_bm')).toBe(false);    // +2 gone
        expect(swept.effects!.some(e => e.instanceId === 'bm_onkill_bm')).toBe(false);  // On-Kill gone
    });

    it("Blademaster's granted On-Kill draws a card when Lorraine's attack kills a unit", () => {
        const s = mainState();
        s.turnState.phaseId = 'main';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        s.fields.field.player_1 = [unit('c1', 'lorraine_blademaster', 'player_1', { enlighten: 0 })];
        s.fields.field.player_2 = [championOf(s, 'player_2')!, unit('a1', 'blitz_mage', 'player_2')]; // LIFE 1
        s.fields.intent.player_1 = [unit('oc', 'opening_cut', 'player_1')];
        s.fields.memory.player_1 = [];
        s.effects = [...(s.effects ?? []), boonEffect('modifier', 'c1'), boonEffect('trigger', 'c1')];
        const handBefore = s.fields.hand.player_1!.length;

        const done = driveCombatAll(ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'c1', target: 'a1' } }));
        expect(find(done, 'player_2', 'a1')).toBeUndefined();                           // ally killed (POW 1+2 ≥ 1)
        expect(done.fields.hand.player_1!.length).toBe(handBefore + 1);                 // On-Kill drew
    });

    it('BATCHED: two units killed by Lorraine in one batch fire On-Kill twice (two draws)', () => {
        const s = mainState();
        s.turnState.phaseId = 'main';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        s.fields.field.player_1 = [unit('c1', 'lorraine_blademaster', 'player_1', { enlighten: 0 })];
        // Two opposing allies already at lethal, both with Lorraine as their last damager.
        s.fields.field.player_2 = [championOf(s, 'player_2')!,
            unit('a1', 'blitz_mage', 'player_2', { damage: 1, last_damager: 'c1' }),
            unit('a2', 'blitz_mage', 'player_2', { damage: 1, last_damager: 'c1' })];
        s.effects = [...(s.effects ?? []), boonEffect('trigger', 'c1')];
        const handBefore = s.fields.hand.player_1!.length;

        const done = driveAll(s); // settles both deaths → 2× ALLY_DIED(killer c1) → order_triggers → 2 draws
        expect(find(done, 'player_2', 'a1')).toBeUndefined();
        expect(find(done, 'player_2', 'a2')).toBeUndefined();
        expect(done.fields.hand.player_1!.length).toBe(handBefore + 2);                 // both On-Kills drew
    });

    // ── Mana Limiter: static enlighten-payment restriction + own banish-draw ───────
    it('Mana Limiter forbids removing enlighten counters to pay costs (blocks ACTIVATE_ENLIGHTEN)', () => {
        const s = mainState();
        championOf(s, 'player_1')!.counters!.enlighten = 3;
        s.fields.field.player_1!.push(unit('ml', 'mana_limiter', 'player_1'));
        const blocked = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, { type: 'ACTIVATE_ENLIGHTEN', playerId: 'player_1' });
        expect(blocked.error).toContain('Mana Limiter');

        const s2 = mainState(); // without the limiter, the same activation is legal
        championOf(s2, 'player_1')!.counters!.enlighten = 3;
        const allowed = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s2, { type: 'ACTIVATE_ENLIGHTEN', playerId: 'player_1' });
        expect(allowed.error).toBeUndefined();
    });

    it('Mana Limiter blocks an enlighten-cost regalia ability (Endura)', () => {
        const s = mainState();
        championOf(s, 'player_1')!.counters!.enlighten = 2;
        s.fields.field.player_1!.push(unit('en', 'endura_scepter_of_ignition', 'player_1'), unit('ml', 'mana_limiter', 'player_1'));
        const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s,
            { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId: 'en', target: championOf(s, 'player_2')!.id } });
        expect(r.error).toContain('Mana Limiter');
    });

    it("Mana Limiter's own ability: banish it to draw with six+ enlighten (its banish cost is legal)", () => {
        const s = mainState();
        championOf(s, 'player_1')!.counters!.enlighten = 6;
        s.fields.field.player_1!.push(unit('ml', 'mana_limiter', 'player_1'));
        const handBefore = s.fields.hand.player_1!.length;
        const activated = ok(s, { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId: 'ml' } });
        expect(activated.fields.banish.player_1!.some(c => c.id === 'ml')).toBe(true);   // banished up front
        const done = resolveStack(activated);
        expect(done.fields.hand.player_1!.length).toBe(handBefore + 1);                  // drew

        const s2 = mainState(); // five enlighten → condition fails
        championOf(s2, 'player_1')!.counters!.enlighten = 5;
        s2.fields.field.player_1!.push(unit('ml', 'mana_limiter', 'player_1'));
        const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s2, { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId: 'ml' } });
        expect(r.error).toContain('six or more');
    });

    // ── Rai, Archmage: inherited first-Mage-action enlighten (persists from lineage) ─
    const inheritedTrigger = (champId: string) => ({ instanceId: `inherited_mage_${champId}`, sourceInstanceId: champId, sourceTemplateId: 'rai_archmage', kind: 'trigger', key: 'inherited_mage', order: 0 } as unknown as NonNullable<GAState['effects']>[number]);
    const activateMain = (s: GAState, cardId: string) => resolveStack(ok(s, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId } }));

    it('Rai, Archmage: your FIRST Mage action each turn adds an enlighten counter (not the second)', () => {
        const s = mainState();
        s.turnState.phaseId = 'main';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        s.fields.field.player_1 = [unit('c1', 'rai_archmage', 'player_1', { enlighten: 0 })];
        s.effects = [...(s.effects ?? []), inheritedTrigger('c1')];
        s.fields.hand.player_1 = [unit('a1', 'arcane_sight', 'player_1'), unit('a2', 'arcane_sight', 'player_1')]; // MAGE actions, res 0

        const afterFirst = activateMain(s, 'a1');
        expect(championOf(afterFirst, 'player_1')!.counters!.enlighten).toBe(1);        // first Mage action → +1
        const afterSecond = activateMain(afterFirst, 'a2');
        expect(championOf(afterSecond, 'player_1')!.counters!.enlighten).toBe(1);       // second → no more
    });

    it("Rai, Archmage's inherited effect keeps firing after you level PAST it (from the lineage zone)", () => {
        const s = mainState();
        s.turnState.phaseId = 'main';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        s.fields.field.player_1 = [unit('ss', 'rai_storm_seer', 'player_1', { enlighten: 0 })]; // active champ
        s.fields.lineage.player_1 = [unit('am', 'rai_archmage', 'player_1')];                   // Archmage passed under it
        s.effects = [...(s.effects ?? []), inheritedTrigger('am')];
        s.fields.hand.player_1 = [unit('a1', 'arcane_sight', 'player_1')];

        const done = activateMain(s, 'a1');
        expect(championOf(done, 'player_1')!.id).toBe('ss');                            // active is Storm Seer
        expect(championOf(done, 'player_1')!.counters!.enlighten).toBe(1);              // inherited effect enlightened the ACTIVE champ
    });

    it('only INHERITED effects survive in the lineage zone (a non-inherited effect on a passed champion is swept)', () => {
        const s = mainState();
        s.turnState.phaseId = 'main';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        s.fields.field.player_1 = [unit('ss', 'rai_storm_seer', 'player_1', { enlighten: 0 })];
        s.fields.lineage.player_1 = [unit('am', 'rai_archmage', 'player_1'), unit('bm', 'lorraine_blademaster', 'player_1')];
        s.effects = [...(s.effects ?? []),
            inheritedTrigger('am'), // inherited → kept
            { instanceId: 'on_enter_bm', sourceInstanceId: 'bm', sourceTemplateId: 'lorraine_blademaster', kind: 'trigger', key: 'on_enter', order: 0 } as unknown as NonNullable<GAState['effects']>[number], // non-inherited → swept
        ];
        const settled = ok(s, { type: 'EXCHANGE_PRIORITY', playerId: 'player_1' }); // any dispatch runs the sweep
        expect(settled.effects!.some(e => e.instanceId === 'inherited_mage_am')).toBe(true);   // inherited kept in lineage
        expect(settled.effects!.some(e => e.instanceId === 'on_enter_bm')).toBe(false);        // non-inherited swept from lineage
    });
});

describe('Grand Archive — Wave 3a combat auras, class-bonus Intercept & enters-rested', () => {
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const card = (id: string, owner = 'player_1'): GACardInstance => ({ id, entityId: 'blitz_mage', owner } as unknown as GACardInstance);
    const find = (s: GAState, pid: string, id: string) => s.fields.field[pid]!.find(u => u.id === id);
    const aura = (id: string, template: string, key: string) =>
        ({ instanceId: `${key}_${id}`, sourceInstanceId: id, sourceTemplateId: template, kind: 'modifier', key, order: 0 } as unknown as NonNullable<GAState['effects']>[number]);

    /** A settled game with player_1's champion set to `champ1` (LV read from its def)
     *  and `p1Field` allies/weapons seated; `auras` registers matchTarget modifiers. */
    function fieldState(champ1: string, p1Field: GACardInstance[], auras: NonNullable<GAState['effects']> = []): GAState {
        const { state } = testGame({ seed: 'w3a-seed', decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.field.player_1 = [unit('c1', champ1, 'player_1', { enlighten: 0 }), ...p1Field];
        s.fields.hand.player_1 = [];
        s.effects = [...(s.effects ?? []), ...auras];
        return s;
    }
    function resolveStack(s: GAState): GAState {
        let st = s;
        for (let i = 0; i < 12 && st.fields.stack.length > 0 && !st.counters.game_over; i++) {
            const r = passRound(st);
            expect(r.error).toBeUndefined();
            st = r.state;
        }
        return st;
    }

    it('Banner Knight gives OTHER allies +1 POWER with a Level-2+ WARRIOR champion (not itself)', () => {
        const s = fieldState('lorraine_blademaster', // LV2 WARRIOR
            [unit('bk', 'banner_knight', 'player_1'), unit('a1', 'blitz_mage', 'player_1')],
            [aura('bk', 'banner_knight', 'banner')]);
        expect(calculatePower(s, find(s, 'player_1', 'a1')!)).toBe(4); // 3 + 1
        expect(calculatePower(s, find(s, 'player_1', 'bk')!)).toBe(1); // NOT self-buffed (printed 1)
    });

    it('Banner Knight does not buff below champion level 2', () => {
        const s = fieldState('lorraine_wandering_warrior', // LV1 WARRIOR
            [unit('bk', 'banner_knight', 'player_1'), unit('a1', 'blitz_mage', 'player_1')],
            [aura('bk', 'banner_knight', 'banner')]);
        expect(calculatePower(s, find(s, 'player_1', 'a1')!)).toBe(3); // no buff (level < 2)
    });

    it('Banner Knight also buffs a weapon you control (weapon power folds too)', () => {
        const s = fieldState('lorraine_blademaster',
            [unit('bk', 'banner_knight', 'player_1'), unit('wl', 'warriors_longsword', 'player_1', { durability: 2 })],
            [aura('bk', 'banner_knight', 'banner')]);
        // Warrior's Longsword: printed 1 + 1 (WARRIOR class bonus) + 1 (Banner Knight) = 3.
        expect(effectiveWeaponPower(s, 'player_1', find(s, 'player_1', 'wl')!)).toBe(3);
    });

    it("Phalanx Captain buffs other Human allies +1 POWER only while they're attacking", () => {
        const s = fieldState('lorraine_blademaster',
            [unit('pc', 'phalanx_captain', 'player_1'), unit('a1', 'blitz_mage', 'player_1')], // blitz_mage is HUMAN, POW 3
            [aura('pc', 'phalanx_captain', 'rally')]);
        s.turnState.phaseId = 'main';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        expect(calculatePower(s, find(s, 'player_1', 'a1')!)).toBe(3); // not attacking → no buff

        const inCombat = ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'a1', target: championOf(s, 'player_2')!.id } });
        expect(calculatePower(inCombat, find(inCombat, 'player_1', 'a1')!)).toBe(4); // attacking → +1
    });

    it('Crusader of Aesa enters the field rested', () => {
        const s = fieldState('lorraine_blademaster', []);
        s.turnState.phaseId = 'main';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        s.fields.hand.player_1 = [unit('cr', 'crusader_of_aesa', 'player_1'), card('p1'), card('p2'), card('p3')];
        const done = resolveStack(ok(s, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'cr', payment: ['p1', 'p2', 'p3'] } }));
        expect(find(done, 'player_1', 'cr')!.counters!.rested).toBe(true);
    });

    it('Class-Bonus Intercept (Esteemed Knight / Crusader) is granted only with a matching champion', () => {
        const champId = (s: GAState) => championOf(s, 'player_1')!.id;
        const warrior = fieldState('lorraine_blademaster', [unit('ek', 'esteemed_knight', 'player_1'), unit('cr', 'crusader_of_aesa', 'player_1')]);
        expect(interceptAllies(warrior, 'player_1', champId(warrior)).map(u => u.id).sort()).toEqual(['cr', 'ek']);

        const mage = fieldState('rai_archmage', [unit('ek', 'esteemed_knight', 'player_1')]); // MAGE champ → no WARRIOR class bonus
        expect(interceptAllies(mage, 'player_1', champId(mage)).map(u => u.id)).not.toContain('ek');
    });
});

describe('Grand Archive — Wave 3b damage prevention (replacement effects)', () => {
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const find = (s: GAState, pid: string, id: string) => s.fields.field[pid]!.find(u => u.id === id);
    /** A staged prevention shield effect (as a card's resolveEffect would create it). */
    const shield = (key: 'prevent_1' | 'prevent_instance', targetId: string, template: string, uniq: string) =>
        ({ instanceId: `${key}_${template}_${targetId}_${uniq}`, sourceInstanceId: targetId, sourceTemplateId: template, kind: 'replacement', key, order: 0, targetId } as unknown as NonNullable<GAState['effects']>[number]);

    /** A combat state with explicit fields and `active` as the turn player (attacker). */
    function combatState(active: string, p1Field: GACardInstance[], p2Field: GACardInstance[]): GAState {
        const { state } = testGame({ seed: 'w3b-seed', decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.field.player_1 = p1Field;
        s.fields.field.player_2 = p2Field;
        s.fields.hand.player_1 = [];
        s.fields.hand.player_2 = [];
        s.fields.memory.player_1 = [];
        s.turnState.phaseId = 'main';
        s.turnState.activePlayerId = active;
        s.counters.priority = active;
        s.counters.consecutive_passes = 0;
        return s;
    }
    function driveCombat(s: GAState): GAState {
        const active = s.turnState.activePlayerId!;
        const other = active === 'player_1' ? 'player_2' : 'player_1';
        for (let i = 0; i < 20 && s.fields.combat.length > 0 && !s.counters.game_over; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice) {
                s = ok(s, { type: 'SUBMIT_CHOICE', playerId: choice.counters!.chooser as string, payload: { answer: choice.entityId === 'intercept' ? { redirect: false } : { retaliators: [] } } });
                continue;
            }
            s = ok(s, { type: 'EXCHANGE_PRIORITY', playerId: active });
            if (s.fields.combat.length === 0) break;
            s = ok(s, { type: 'EXCHANGE_PRIORITY', playerId: other });
        }
        return s;
    }
    function resolveStack(s: GAState): GAState {
        let st = s;
        for (let i = 0; i < 14 && st.fields.stack.length > 0 && !st.counters.game_over; i++) {
            const r = passRound(st);
            expect(r.error).toBeUndefined();
            st = r.state;
        }
        return st;
    }

    it('Deflecting Edge prevents the next 3 COMBAT damage (a 5-damage hit lands as 2)', () => {
        const s = combatState('player_1',
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 }), unit('v1', 'crusader_of_aesa', 'player_2')]); // LIFE 4
        s.fields.intent.player_1 = [unit('ss', 'sudden_steel', 'player_1')]; // POW 5
        s.effects = [...(s.effects ?? []), ...[0, 1, 2].map(i => shield('prevent_1', 'v1', 'deflecting_edge', `u${i}`))];
        const done = driveCombat(ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'c1', target: 'v1' } }));
        expect(find(done, 'player_2', 'v1')!.counters!.damage).toBe(2); // 5 − 3 prevented
    });

    it('Deflecting Edge does NOT prevent non-combat damage (combat filter)', () => {
        const s = combatState('player_1',
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 1 }), unit('en', 'endura_scepter_of_ignition', 'player_1')],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 }), unit('v1', 'crusader_of_aesa', 'player_2')]);
        s.effects = [...(s.effects ?? []), shield('prevent_1', 'v1', 'deflecting_edge', 'u0')];
        // Endura: REST + remove 1 enlighten → deal 1 (non-combat) to v1.
        const done = resolveStack(ok(s, { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId: 'en', target: 'v1' } }));
        expect(find(done, 'player_2', 'v1')!.counters!.damage).toBe(1); // combat-only shield doesn't apply
    });

    it('Spellshield: Arcane prevents the next hit to your champion and banks that much enlighten', () => {
        const s = combatState('player_2', // player_2 attacks player_1's champion
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 }), unit('atk', 'blitz_mage', 'player_2')]); // POW 3
        s.effects = [...(s.effects ?? []), shield('prevent_instance', 'c1', 'spellshield_arcane', 'u0')];
        const done = driveCombat(ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_2', payload: { attacker: 'atk', target: 'c1' } }));
        expect(find(done, 'player_1', 'c1')!.counters!.damage).toBe(0);       // fully prevented
        expect(find(done, 'player_1', 'c1')!.counters!.enlighten).toBe(3);    // banked = 3 prevented
    });

    it("Barrier Servant's ability (remove 2 enlighten) shields it from the next damage", () => {
        const s = combatState('player_1',
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 2 }), unit('bs', 'barrier_servant', 'player_1')],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })]);
        const activated = ok(s, { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId: 'bs' } });
        expect(championOf(activated, 'player_1')!.counters!.enlighten).toBe(0); // paid two enlighten
        const done = resolveStack(activated);
        expect(done.effects!.some(e => e.kind === 'replacement' && e.key === 'prevent_instance' && e.targetId === 'bs')).toBe(true);
    });

    it('Clarent shields each unit you control from the next 1 non-combat damage (durability cost)', () => {
        const s = combatState('player_1',
            [unit('c1', 'lorraine_wandering_warrior', 'player_1', { enlighten: 1 }), // WARRIOR → [Class Bonus]
             unit('cl', 'clarent_sword_of_peace', 'player_1', { durability: 2 }),
             unit('a1', 'blitz_mage', 'player_1'),
             unit('en', 'endura_scepter_of_ignition', 'player_1')],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 })]);
        const activated = ok(s, { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId: 'cl' } });
        expect(find(activated, 'player_1', 'cl')!.counters!.durability).toBe(1); // paid one durability
        const shielded = resolveStack(activated);
        expect(shielded.effects!.filter(e => e.kind === 'replacement' && e.sourceTemplateId === 'clarent_sword_of_peace').length).toBe(4); // one per unit
        // Endura deals 1 non-combat to a1 → prevented by its Clarent shield.
        const done = resolveStack(ok(shielded, { type: 'ACTIVATE_REGALIA', playerId: 'player_1', payload: { cardId: 'en', target: 'a1' } }));
        expect(find(done, 'player_1', 'a1')!.counters!.damage).toBe(0);
    });

    it('prevention shields expire at end of turn (unused Deflecting Edge shield is swept)', () => {
        const s = combatState('player_1',
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 }), unit('v1', 'crusader_of_aesa', 'player_2')]);
        s.effects = [...(s.effects ?? []), shield('prevent_1', 'v1', 'deflecting_edge', 'u0')];
        // Pass rounds until the End phase runs its cleanup.
        let st = s;
        for (let i = 0; i < 30 && st.turnState.phaseId !== 'end' && !st.counters.game_over; i++) {
            const r = passRound(st);
            expect(r.error).toBeUndefined();
            st = r.state;
        }
        expect(st.effects!.some(e => e.kind === 'replacement')).toBe(false); // shield gone at end of turn
    });
});

describe('Grand Archive — Wave 3c Cleave (Hurricane Sweep)', () => {
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const find = (s: GAState, pid: string, id: string) => s.fields.field[pid]!.find(u => u.id === id);

    function combatState(active: string, p1Field: GACardInstance[], p2Field: GACardInstance[]): GAState {
        const { state } = testGame({ seed: 'w3c-cleave', decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.field.player_1 = p1Field;
        s.fields.field.player_2 = p2Field;
        s.fields.hand.player_1 = [];
        s.fields.hand.player_2 = [];
        s.turnState.phaseId = 'main';
        s.turnState.activePlayerId = active;
        s.counters.priority = active;
        s.counters.consecutive_passes = 0;
        return s;
    }
    function driveCombat(s: GAState): GAState {
        const active = s.turnState.activePlayerId!;
        const other = active === 'player_1' ? 'player_2' : 'player_1';
        for (let i = 0; i < 20 && s.fields.combat.length > 0 && !s.counters.game_over; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice) {
                s = ok(s, { type: 'SUBMIT_CHOICE', playerId: choice.counters!.chooser as string, payload: { answer: choice.entityId === 'intercept' ? { redirect: false } : { retaliators: [] } } });
                continue;
            }
            s = ok(s, { type: 'EXCHANGE_PRIORITY', playerId: active });
            if (s.fields.combat.length === 0) break;
            s = ok(s, { type: 'EXCHANGE_PRIORITY', playerId: other });
        }
        return s;
    }

    it('BATCHED: Cleave hits every unit the chosen opponent controls in one simultaneous batch', () => {
        const s = combatState('player_1',
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 }),
             unit('a1', 'veteran_soldier', 'player_2'),   // LIFE 3
             unit('a2', 'crusader_of_aesa', 'player_2')]); // LIFE 4
        s.fields.intent.player_1 = [unit('hs', 'hurricane_sweep', 'player_1')]; // POW 1, Cleave
        const done = driveCombat(ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'c1', target: 'a1' } }));
        expect(find(done, 'player_2', 'c2')!.counters!.damage).toBe(1); // champion hit too
        expect(find(done, 'player_2', 'a1')!.counters!.damage).toBe(1);
        expect(find(done, 'player_2', 'a2')!.counters!.damage).toBe(1);
    });

    it("Cleave can't be intercepted — no intercept window opens and the Intercept ally is hit", () => {
        const s = combatState('player_1',
            [unit('c1', 'spirit_of_wind', 'player_1', { enlighten: 0 })],
            [unit('c2', 'spirit_of_fire', 'player_2', { enlighten: 0 }),
             unit('sr', 'swift_recruit', 'player_2')]); // Intercept, LIFE 2
        s.fields.intent.player_1 = [unit('hs', 'hurricane_sweep', 'player_1')];
        // Target the champion: a NORMAL attack here would post an intercept choice.
        const declared = ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'c1', target: 'c2' } });
        expect(declared.fields.pending_choices.some(c => c.entityId === 'intercept')).toBe(false); // window skipped
        const done = driveCombat(declared);
        expect(find(done, 'player_2', 'c2')!.counters!.damage).toBe(1); // champion still hit (not redirected)
        expect(find(done, 'player_2', 'sr')!.counters!.damage).toBe(1); // interceptor hit as well
    });
});

describe('Grand Archive — Wave 3c Weaponsmith (beginning-of-recollection durability)', () => {
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const find = (s: GAState, pid: string, id: string) => s.fields.field[pid]!.find(u => u.id === id);

    /** Player_1 poised at materialize (a pass advances into recollection) with a
     *  `champ`, `smiths` Weaponsmiths (triggers registered), and optionally a weapon. */
    function recollectState(champ: string, smiths: string[], withWeapon: boolean): GAState {
        const { state } = testGame({ seed: 'w3c-smith', decks: { player_1: LORRAINE_STARTER, player_2: RAI_STARTER } });
        const s: GAState = cloneState(state);
        s.turnState.phaseId = 'materialize';
        s.turnState.activePlayerId = 'player_1';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        const field = [unit('champ', champ, 'player_1', { enlighten: 0 })];
        smiths.forEach(id => field.push(unit(id, 'weaponsmith', 'player_1')));
        if (withWeapon) field.push(unit('wpn', 'warriors_longsword', 'player_1', { durability: 2 }));
        s.fields.field.player_1 = field;
        s.effects = [
            ...(s.effects ?? []),
            ...smiths.map((id, k) => ({ instanceId: `at_recollection_${id}`, sourceInstanceId: id, sourceTemplateId: 'weaponsmith', kind: 'trigger', key: 'at_recollection', order: k } as unknown as NonNullable<GAState['effects']>[number])),
        ];
        s.fields.memory.player_1 = [];
        s.fields.hand.player_1 = [];
        return s;
    }
    /** Advance materialize → recollection, ordering batched triggers and answering
     *  each add_durability choice with `weaponTarget`. Stops once recollection is done. */
    function driveRecollect(s: GAState, weaponTarget?: string): GAState {
        for (let i = 0; i < 24 && !s.counters.game_over; i++) {
            const choice = s.fields.pending_choices[0];
            if (choice) {
                let answer: unknown;
                if (choice.entityId === 'order_triggers') answer = { order: Array.from({ length: (JSON.parse(choice.counters!.groups as string) as unknown[]).length }, (_, k) => k) };
                else if (choice.entityId === 'weaponsmith_durability') answer = { weaponId: weaponTarget };
                else return s;
                s = ok(s, { type: 'SUBMIT_CHOICE', playerId: choice.counters!.chooser as string, payload: { answer } });
                continue;
            }
            if (s.turnState.phaseId === 'recollection' && !s.counters.pending_recollection.player_1 && s.fields.stack.length === 0) break;
            const p = s.counters.priority;
            if (!p) break;
            s = ok(s, { type: 'EXCHANGE_PRIORITY', playerId: p });
        }
        return s;
    }

    it('BATCHED: two Weaponsmiths each add a durability counter on one recollection (2 → 4)', () => {
        const s = recollectState('lorraine_wandering_warrior', ['w1', 'w2'], true); // WARRIOR → [Class Bonus]
        const done = driveRecollect(s, 'wpn');
        expect(find(done, 'player_1', 'wpn')!.counters!.durability).toBe(4); // 2 + two counters
    });

    it('Weaponsmith fizzles with no legal target (you control no weapon)', () => {
        const s = recollectState('lorraine_wandering_warrior', ['w1'], false);
        const done = driveRecollect(s); // no add_durability choice should ever be posted
        expect(done.turnState.phaseId).toBe('recollection');
        expect(done.fields.pending_choices.some(c => c.entityId === 'weaponsmith_durability')).toBe(false);
    });

    it('Weaponsmith does nothing without the [Class Bonus] (non-WARRIOR champion)', () => {
        const s = recollectState('spirit_of_wind', ['w1'], true); // SPIRIT, not WARRIOR
        const done = driveRecollect(s, 'wpn');
        expect(find(done, 'player_1', 'wpn')!.counters!.durability).toBe(2); // untouched
    });
});

describe('Grand Archive — Wave 4a reused-mechanic cards', () => {
    const card = (id: string, entityId: string, owner = 'player_1'): GACardInstance => ({ id, entityId, owner } as GACardInstance);
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    /** RAI starter at player_1's Main, holding Opportunity, hand replaced. player_1's
     *  champion is spirit_of_fire (SPIRIT, LV 0) — MAGE spells get no Class Bonus. */
    function freshMain(hand: GACardInstance[]): GAState {
        const { state } = testGame({ seed: 'w4a-seed', decks: { player_1: RAI_STARTER, player_2: LORRAINE_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = hand;
        return s;
    }
    function mageChampion(s: GAState): GAState {
        const c: GAState = cloneState(s);
        championOf(c, 'player_1')!.entityId = 'rai_spellcrafter';
        return c;
    }
    function withAlly(s: GAState, pid: string, id: string, entityId: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.field[pid]!.push({ id, entityId, owner: pid, counters: { rested: false, damage: 0 } } as unknown as GACardInstance);
        return c;
    }
    function resolveStack(s: GAState): GAState {
        let st = s;
        for (let i = 0; i < 12 && st.fields.stack.length > 0 && !st.counters.game_over; i++) {
            const r = passRound(st);
            expect(r.error).toBeUndefined();
            st = r.state;
        }
        return st;
    }
    const activate = (s: GAState, cardId: string, payment: string[], target?: string) =>
        ok(s, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId, payment, target } });
    const findU = (s: GAState, id: string): GACardInstance | undefined => {
        for (const pid of s.players) { const hit = s.fields.field[pid]!.find(c => c.id === id); if (hit) return hit; }
        return undefined;
    };
    const damageOn = (s: GAState, id: string) => (findU(s, id)?.counters?.damage as number | undefined) ?? 0;

    it('Reclaim returns an ally you control to hand; rejects an opposing ally', () => {
        let s = freshMain([card('rc', 'reclaim'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage')]); // cost 2
        s = withAlly(s, 'player_1', 'mine', 'blitz_mage');
        s = withAlly(s, 'player_2', 'theirs', 'blitz_mage');
        const bad = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s,
            { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'rc', payment: ['p1', 'p2'], target: 'theirs' } });
        expect(bad.error).toContain('ally you control');
        const done = resolveStack(activate(s, 'rc', ['p1', 'p2'], 'mine'));
        expect(findU(done, 'mine')).toBeUndefined();                             // off the field
        expect(done.fields.hand.player_1!.some(c => c.id === 'mine')).toBe(true); // back in hand
    });

    it('BATCHED: Favorable Winds gives each ally you control +1 LIFE until end of turn', () => {
        let s = freshMain([card('fw', 'favorable_winds'), card('p1', 'blitz_mage')]); // cost 1
        s = withAlly(s, 'player_1', 'a1', 'blitz_mage');        // LIFE 1
        s = withAlly(s, 'player_1', 'a2', 'veteran_soldier');  // LIFE 3
        const done = resolveStack(activate(s, 'fw', ['p1']));
        expect(effectiveAllyLife(done, findU(done, 'a1')!)).toBe(2); // 1 + 1
        expect(effectiveAllyLife(done, findU(done, 'a2')!)).toBe(4); // 3 + 1
        expect((done.effects ?? []).filter(e => e.sourceTemplateId === 'favorable_winds').length).toBe(2);
    });

    it('Favorable Winds pushes an ally past otherwise-lethal damage (control: unbuffed dies)', () => {
        // Buffed: LIFE 1 ally → effective 2, survives 1 damage.
        let s = freshMain([card('fw', 'favorable_winds'), card('p1', 'blitz_mage')]);
        s = withAlly(s, 'player_1', 'a1', 'blitz_mage');
        const buffed = cloneState(resolveStack(activate(s, 'fw', ['p1'])));
        findU(buffed, 'a1')!.counters!.damage = 1;
        const survived = ok(buffed, { type: 'EXCHANGE_PRIORITY', playerId: buffed.counters.priority as string });
        expect(findU(survived, 'a1')).toBeDefined();
        // Control: same ally, same damage, no buff → dies at the SBA.
        const nb = cloneState(withAlly(freshMain([]), 'player_1', 'a1', 'blitz_mage'));
        nb.counters.priority = 'player_1';
        findU(nb, 'a1')!.counters!.damage = 1;
        const dead = ok(nb, { type: 'EXCHANGE_PRIORITY', playerId: 'player_1' });
        expect(findU(dead, 'a1')).toBeUndefined();
    });

    it('BATCHED: Impassioned Tutor On Attack gives your champion +1 level EOT — only the attacker fires', () => {
        const { state } = testGame({ seed: 'w4a-tutor', decks: { player_1: RAI_STARTER, player_2: LORRAINE_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = []; s.fields.hand.player_2 = [];
        s.turnState.phaseId = 'main';
        s.counters.priority = 'player_1';
        s.counters.consecutive_passes = 0;
        const champ = championOf(s, 'player_1')!;
        s.fields.field.player_1 = [champ, unit('t1', 'impassioned_tutor', 'player_1'), unit('t2', 'impassioned_tutor', 'player_1')];
        s.effects = [
            ...(s.effects ?? []),
            { instanceId: 'on_attack_t1', sourceInstanceId: 't1', sourceTemplateId: 'impassioned_tutor', kind: 'trigger', key: 'on_attack', order: 0 } as unknown as NonNullable<GAState['effects']>[number],
            { instanceId: 'on_attack_t2', sourceInstanceId: 't2', sourceTemplateId: 'impassioned_tutor', kind: 'trigger', key: 'on_attack', order: 1 } as unknown as NonNullable<GAState['effects']>[number],
        ];
        const p2champ = championOf(s, 'player_2')!.id;
        const declared = ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 't1', target: p2champ } });
        const resolved = resolveStack(declared);
        expect(championLevel(resolved, 'player_1')).toBe(1); // +1, not +2 — t2 (not the attacker) didn't fire
    });

    it('BATCHED: Anger the Skies hits every ally (both sides), never champions — 3 base, 4 with [Class Bonus]', () => {
        let s = freshMain([card('as', 'anger_the_skies'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage'), card('p3', 'blitz_mage')]); // cost 3
        s = withAlly(s, 'player_1', 'mine', 'crusader_of_aesa');    // LIFE 4 — survives 3
        s = withAlly(s, 'player_2', 'theirs', 'crusader_of_aesa');  // LIFE 4
        const done = resolveStack(activate(s, 'as', ['p1', 'p2', 'p3']));
        expect(damageOn(done, 'mine')).toBe(3);
        expect(damageOn(done, 'theirs')).toBe(3);
        expect(damageOn(done, championOf(done, 'player_1')!.id)).toBe(0); // champions untouched
        expect(damageOn(done, championOf(done, 'player_2')!.id)).toBe(0);

        // [Class Bonus] (MAGE champion) → 4, lethal to the same LIFE-4 ally.
        let m = mageChampion(freshMain([card('as', 'anger_the_skies'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage'), card('p3', 'blitz_mage')]));
        m = withAlly(m, 'player_1', 'mine', 'crusader_of_aesa');
        m.counters.priority = 'player_1';
        const done2 = resolveStack(activate(m, 'as', ['p1', 'p2', 'p3']));
        expect(findU(done2, 'mine')).toBeUndefined(); // 4 damage killed the LIFE-4 ally
    });

    it('Flame-Rune Swordsman has [Class Bonus] Floating Memory (only while champion shares its class)', () => {
        const s = freshMain([]);
        const behavior = getCardBehavior(grandArchiveDsl, card('frs', 'flame_rune_swordsman'));
        expect(hasFloatingMemory(s, 'player_1', behavior)).toBe(false);          // SPIRIT champion → no FM
        expect(hasFloatingMemory(mageChampion(s), 'player_1', behavior)).toBe(true); // MAGE champion → FM active
    });
});

describe('Grand Archive — Wave 4b Efficiency + big burn', () => {
    const card = (id: string, entityId: string, owner = 'player_1'): GACardInstance => ({ id, entityId, owner } as GACardInstance);
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const fodder = (n: number) => Array.from({ length: n }, (_, i) => card(`m${i}`, 'blitz_mage'));
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `m${i}`);
    const behaviorOf = (id: string) => getCardBehavior(grandArchiveDsl, card('probe', id));

    function freshMain(hand: GACardInstance[]): GAState {
        const { state } = testGame({ seed: 'w4b-seed', decks: { player_1: RAI_STARTER, player_2: LORRAINE_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = hand;
        return s;
    }
    function mageChampion(s: GAState): GAState {
        const c: GAState = cloneState(s);
        championOf(c, 'player_1')!.entityId = 'rai_spellcrafter'; // MAGE, LV 1
        return c;
    }
    function withAlly(s: GAState, pid: string, id: string, entityId: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.field[pid]!.push({ id, entityId, owner: pid, counters: { rested: false, damage: 0 } } as unknown as GACardInstance);
        return c;
    }
    function resolveStack(s: GAState): GAState {
        let st = s;
        for (let i = 0; i < 14 && st.fields.stack.length > 0 && !st.counters.game_over; i++) {
            const r = passRound(st);
            expect(r.error).toBeUndefined();
            st = r.state;
        }
        return st;
    }
    function resolveSpell(s: GAState, entityId: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.stack = [{ id: `spell_${entityId}`, entityId, owner: 'player_1', counters: { controller: 'player_1' } } as unknown as GACardInstance];
        c.counters.priority = 'player_1';
        c.counters.consecutive_passes = 0;
        return resolveStack(c);
    }
    const activate = (s: GAState, cardId: string, payment: string[], target?: string) =>
        ok(s, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId, payment, target } });
    const findU = (s: GAState, id: string): GACardInstance | undefined => {
        for (const pid of s.players) { const hit = s.fields.field[pid]!.find(c => c.id === id); if (hit) return hit; }
        return undefined;
    };
    const damageOn = (s: GAState, id: string) => (findU(s, id)?.counters?.damage as number | undefined) ?? 0;

    it('Efficiency reduces reserve cost by champion level; [Class Bonus] Efficiency only when class matches', () => {
        const base = freshMain([]); // spirit_of_fire, LV 0
        const ab = behaviorOf('arcane_blast'); // unconditional Efficiency
        expect(effectiveReserveCost(base, 'player_1', ab)).toBe(11);            // LV 0 → no reduction
        const lv1 = resolveSpell(base, 'arcane_sight');                         // SPIRIT champion → LV 1
        expect(championLevel(lv1, 'player_1')).toBe(1);
        expect(effectiveReserveCost(lv1, 'player_1', ab)).toBe(10);            // 11 − 1

        const dis = behaviorOf('disintegrate'); // [Class Bonus] Efficiency (MAGE)
        expect(effectiveReserveCost(lv1, 'player_1', dis)).toBe(8);            // SPIRIT champ → gate closed, no reduction
        const mage = mageChampion(base);                                       // rai_spellcrafter, MAGE, LV 1
        expect(championLevel(mage, 'player_1')).toBe(1);
        expect(effectiveReserveCost(mage, 'player_1', dis)).toBe(7);          // 8 − 1, gate open
    });

    it('Disintegrate destroys a target ally regardless of its life/damage (0-damage LIFE-4 ally dies)', () => {
        let s = freshMain([card('di', 'disintegrate'), ...fodder(8)]); // SPIRIT LV0 → cost 8
        const enemyChamp = championOf(s, 'player_2')!.id;
        const bad = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s,
            { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'di', payment: ids(8), target: enemyChamp } });
        expect(bad.error).toContain('ally or regalia'); // a champion is neither
        s = withAlly(s, 'player_2', 'victim', 'crusader_of_aesa'); // LIFE 4, undamaged
        const done = resolveStack(activate(s, 'di', ids(8), 'victim'));
        expect(findU(done, 'victim')).toBeUndefined();
        expect(done.fields.graveyard.player_2!.some(c => c.id === 'victim')).toBe(true);
    });

    it('Disintegrate destroys a regalia (to the graveyard)', () => {
        let s = freshMain([card('di', 'disintegrate'), ...fodder(8)]);
        s = cloneState(s);
        s.fields.field.player_2!.push(unit('reg', 'warriors_longsword', 'player_2', { durability: 2 }));
        const done = resolveStack(activate(s, 'di', ids(8), 'reg'));
        expect(findU(done, 'reg')).toBeUndefined();
        expect(done.fields.graveyard.player_2!.some(c => c.id === 'reg')).toBe(true);
    });

    it('BATCHED: Purge in Flames hits every unit except YOUR champion (2 base, 3 with [Class Bonus])', () => {
        let s = freshMain([card('pf', 'purge_in_flames'), ...fodder(8)]); // SPIRIT LV0 → cost 8, deals 2
        s = withAlly(s, 'player_1', 'mine', 'crusader_of_aesa');   // LIFE 4
        s = withAlly(s, 'player_2', 'theirs', 'crusader_of_aesa');
        const done = resolveStack(activate(s, 'pf', ids(8)));
        expect(damageOn(done, 'mine')).toBe(2);
        expect(damageOn(done, 'theirs')).toBe(2);
        expect(damageOn(done, championOf(done, 'player_2')!.id)).toBe(2); // opponent champion IS hit
        expect(damageOn(done, championOf(done, 'player_1')!.id)).toBe(0); // your champion is NOT

        // [Class Bonus] MAGE champion (LV 1 → Efficiency drops cost 8→7) → deals 3.
        let m = mageChampion(freshMain([card('pf', 'purge_in_flames'), ...fodder(7)]));
        m = withAlly(m, 'player_1', 'mine', 'crusader_of_aesa');
        m.counters.priority = 'player_1';
        const done2 = resolveStack(activate(m, 'pf', ids(7)));
        expect(damageOn(done2, 'mine')).toBe(3);
    });

    it('Arcane Blast deals 11 to a target champion; rejects a non-champion target', () => {
        let s = freshMain([card('ab', 'arcane_blast'), ...fodder(11)]); // SPIRIT LV0 → cost 11
        s = withAlly(s, 'player_2', 'ally', 'blitz_mage');
        const bad = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s,
            { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'ab', payment: ids(11), target: 'ally' } });
        expect(bad.error).toContain('champion');
        const oppChamp = championOf(s, 'player_2')!.id;
        const done = resolveStack(activate(s, 'ab', ids(11), oppChamp));
        expect(damageOn(done, oppChamp)).toBe(11);
    });
});

describe('Grand Archive — Wave 4c additional / optional activation costs', () => {
    const card = (id: string, entityId: string, owner = 'player_1'): GACardInstance => ({ id, entityId, owner } as GACardInstance);
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const fodder = (n: number) => Array.from({ length: n }, (_, i) => card(`m${i}`, 'blitz_mage'));
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `m${i}`);

    function freshMain(hand: GACardInstance[]): GAState {
        const { state } = testGame({ seed: 'w4c-seed', decks: { player_1: RAI_STARTER, player_2: LORRAINE_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = hand;
        return s;
    }
    function withAlly(s: GAState, pid: string, id: string, entityId: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.field[pid]!.push({ id, entityId, owner: pid, counters: { rested: false, damage: 0 } } as unknown as GACardInstance);
        return c;
    }
    const activate = (s: GAState, cardId: string, payment: string[], extra: Record<string, unknown> = {}) =>
        ok(s, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId, payment, ...extra } });
    /** Resolve the stack, answering any pending choice from `answers` (keyed by the
     *  choice's entityId). Stops when the stack is clear and no choice is pending. */
    function settle(s: GAState, answers: Record<string, unknown> = {}): GAState {
        for (let i = 0; i < 16 && !s.counters.game_over; i++) {
            const ch = s.fields.pending_choices[0];
            if (ch) {
                s = ok(s, { type: 'SUBMIT_CHOICE', playerId: ch.counters!.chooser as string, payload: { answer: answers[ch.entityId] } });
                continue;
            }
            if (s.fields.stack.length === 0) break;
            const r = passRound(s);
            if (r.error) break;
            s = r.state;
        }
        return s;
    }
    const findU = (s: GAState, id: string): GACardInstance | undefined => {
        for (const pid of s.players) { const hit = s.fields.field[pid]!.find(c => c.id === id); if (hit) return hit; }
        return undefined;
    };

    it('Cremation Ritual sacrifices an ally you control (additional cost) and draws two', () => {
        let s = freshMain([card('cr', 'cremation_ritual'), ...fodder(3)]); // res 3
        s = withAlly(s, 'player_1', 'a1', 'blitz_mage');
        const bad = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s,
            { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'cr', payment: ids(3) } }); // no sacrifice chosen
        expect(bad.error).toContain('sacrificing an ally');
        const done = settle(activate(s, 'cr', ids(3), { cost: { sacrifice: 'a1' } }));
        expect(findU(done, 'a1')).toBeUndefined();
        expect(done.fields.graveyard.player_1!.some(c => c.id === 'a1')).toBe(true);
        expect(done.fields.hand.player_1!.length).toBe(2); // hand emptied by cost, then drew two
    });

    it("Spirit's Blessing returns a regalia to your material deck, wakes your champion, and draws", () => {
        let s = freshMain([card('sb', 'spirits_blessing'), card('p1', 'blitz_mage')]); // res 1
        s = cloneState(s);
        s.fields.field.player_1!.push(unit('reg', 'warriors_longsword', 'player_1', { durability: 2 }));
        championOf(s, 'player_1')!.counters!.rested = true;
        const bad = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s,
            { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId: 'sb', payment: ['p1'] } }); // no regalia chosen
        expect(bad.error).toContain('returning a regalia');
        const done = settle(activate(s, 'sb', ['p1'], { cost: { returnRegalia: 'reg' } }));
        expect(findU(done, 'reg')).toBeUndefined();
        expect(done.fields.material_deck.player_1!.some(c => c.id === 'reg')).toBe(true);
        expect(championOf(done, 'player_1')!.counters!.rested).toBe(false); // woken
    });

    it('Spirit Blade: Ascension returns a Sword regalia and puts a Sword regalia from your material deck onto the field', () => {
        let s = freshMain([card('asc', 'spirit_blade_ascension'), card('p1', 'blitz_mage')]); // res 1
        s = cloneState(s);
        s.fields.field.player_1!.push(unit('onfield', 'warriors_longsword', 'player_1', { durability: 2 })); // SWORD regalia to return
        s.fields.material_deck.player_1!.push(card('indeck', 'clarent_sword_of_peace'));                     // SWORD regalia to tutor
        const declared = activate(s, 'asc', ['p1'], { cost: { returnSword: 'onfield' } });
        expect(declared.fields.material_deck.player_1!.some(c => c.id === 'onfield')).toBe(true); // returned at activation
        const done = settle(declared, { spirit_blade_ascension_tutor: { regaliaId: 'indeck' } });
        expect(findU(done, 'indeck')).toBeDefined();                              // tutored onto the field
        expect(findU(done, 'indeck')!.counters!.durability).toBe(2);             // durability seeded (Clarent = 2)
    });

    it('Crux Sight: declined → draw + graveyard; paid (+2 reserve) → draw, self-banish, return a Crux card', () => {
        // Declined: no optional cost → to the graveyard, not banished.
        const declined = settle(activate(freshMain([card('cx', 'crux_sight')]), 'cx', []));
        expect(declined.fields.graveyard.player_1!.some(c => c.id === 'cx')).toBe(true);
        expect((declined.fields.banish.player_1 ?? []).some(c => c.id === 'cx')).toBe(false);

        // Paid: the optional +2 reserve → banish self + return a Crux card from graveyard.
        let s2 = freshMain([card('cx', 'crux_sight'), card('r1', 'blitz_mage'), card('r2', 'blitz_mage')]);
        s2 = cloneState(s2);
        s2.fields.graveyard.player_1 = [card('cg', 'spirits_blessing')]; // a CRUX card already in the graveyard
        const paid = settle(activate(s2, 'cx', [], { cost: { pay: true, cards: ['r1', 'r2'] } }), { crux_sight_return: { cardId: 'cg' } });
        expect(paid.fields.banish.player_1!.some(c => c.id === 'cx')).toBe(true);   // self-banished
        expect(paid.fields.memory.player_1!.some(c => c.id === 'r1')).toBe(true);   // the 2 reserve cards paid
        expect(paid.fields.hand.player_1!.some(c => c.id === 'cg')).toBe(true);     // Crux card returned to hand
    });
});

describe('Grand Archive — Wave 4d Spirit Blade specials', () => {
    const card = (id: string, entityId: string, owner = 'player_1'): GACardInstance => ({ id, entityId, owner } as GACardInstance);
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const behaviorOf = (id: string) => getCardBehavior(grandArchiveDsl, card('probe', id));

    function freshMain(hand: GACardInstance[]): GAState {
        const { state } = testGame({ seed: 'w4d-seed', decks: { player_1: RAI_STARTER, player_2: LORRAINE_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = hand; s.fields.hand.player_2 = [];
        return s;
    }
    const activate = (s: GAState, cardId: string, payment: string[], extra: Record<string, unknown> = {}) =>
        ok(s, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId, payment, ...extra } });
    const findU = (s: GAState, id: string): GACardInstance | undefined => {
        for (const pid of s.players) { const hit = s.fields.field[pid]!.find(c => c.id === id); if (hit) return hit; }
        return undefined;
    };
    const damageOn = (s: GAState, id: string) => (findU(s, id)?.counters?.damage as number | undefined) ?? 0;
    function resolveStack(s: GAState): GAState {
        let st = s;
        for (let i = 0; i < 14 && st.fields.stack.length > 0 && !st.counters.game_over; i++) { const r = passRound(st); if (r.error) break; st = r.state; }
        return st;
    }
    function resolveSpellTarget(s: GAState, entityId: string, target?: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.stack = [{ id: `spell_${entityId}`, entityId, owner: 'player_1', counters: { controller: 'player_1', ...(target ? { target } : {}) } } as unknown as GACardInstance];
        c.counters.priority = 'player_1'; c.counters.consecutive_passes = 0;
        return resolveStack(c);
    }
    /** Resolve the stack + answer choices, WITHOUT advancing an in-progress combat
     *  (stops at empty stack) — for post-declaration triggers like Ghost Strike. */
    function settle(s: GAState, answers: Record<string, unknown> = {}): GAState {
        for (let i = 0; i < 16 && !s.counters.game_over; i++) {
            const ch = s.fields.pending_choices[0];
            if (ch) { s = ok(s, { type: 'SUBMIT_CHOICE', playerId: ch.counters!.chooser as string, payload: { answer: answers[ch.entityId] } }); continue; }
            if (s.fields.stack.length === 0) break;
            const r = passRound(s); if (r.error) break; s = r.state;
        }
        return s;
    }
    /** Drive combat + stack + choices to quiescence (declining intercept/retaliation). */
    function run(s: GAState, answers: Record<string, unknown> = {}): GAState {
        for (let i = 0; i < 40 && !s.counters.game_over; i++) {
            const ch = s.fields.pending_choices[0];
            if (ch) {
                const def = ch.entityId === 'intercept' ? { redirect: false } : ch.entityId === 'retaliation' ? { retaliators: [] } : answers[ch.entityId];
                s = ok(s, { type: 'SUBMIT_CHOICE', playerId: ch.counters!.chooser as string, payload: { answer: def } });
                continue;
            }
            if (s.fields.combat.length > 0 || s.fields.stack.length > 0) {
                const p = s.counters.priority; if (!p) break;
                const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, { type: 'EXCHANGE_PRIORITY', playerId: p });
                if (r.error) break; s = r.state; continue;
            }
            break;
        }
        return s;
    }
    /** A Main-phase combat state: player_1 (RAI) champion + given fields/intent. */
    function combatBase(p1Field: GACardInstance[], p2Field: GACardInstance[], intent: GACardInstance[] = []): GAState {
        const { state } = testGame({ seed: 'w4d-combat', decks: { player_1: RAI_STARTER, player_2: LORRAINE_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = []; s.fields.hand.player_2 = [];
        s.fields.field.player_1 = p1Field; s.fields.field.player_2 = p2Field;
        s.fields.intent.player_1 = intent;
        s.turnState.phaseId = 'main'; s.turnState.activePlayerId = 'player_1';
        s.counters.priority = 'player_1'; s.counters.consecutive_passes = 0;
        return s;
    }

    it('BATCHED: Dispersion banishes Sword weapons and splits their durability as damage among units', () => {
        let s = freshMain([card('disp', 'spirit_blade_dispersion')]); // res 0
        s = cloneState(s);
        s.fields.field.player_1!.push(unit('w1', 'warriors_longsword', 'player_1', { durability: 2 }));
        s.fields.field.player_1!.push(unit('w2', 'clarent_sword_of_peace', 'player_1', { durability: 2 })); // total 4
        s.fields.field.player_2!.push(unit('t1', 'crusader_of_aesa', 'player_2')); // LIFE 4
        s.fields.field.player_2!.push(unit('t2', 'crusader_of_aesa', 'player_2'));
        // Reject: a split that doesn't total the removed durability.
        let mid = activate(s, 'disp', []);
        mid = passRound(mid).state; // resolve → dispersion choice posted
        const bad = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, mid,
            { type: 'SUBMIT_CHOICE', playerId: 'player_1', payload: { answer: { weapons: ['w1', 'w2'], split: [{ target: 't1', amount: 2 }] } } });
        expect(bad.error).toContain('must total 4');
        // Happy path: 4 durability split 3/1 across two units.
        const done = settle(activate(s, 'disp', []), { spirit_blade_dispersion_resolve: { weapons: ['w1', 'w2'], split: [{ target: 't1', amount: 3 }, { target: 't2', amount: 1 }] } });
        expect(findU(done, 'w1')).toBeUndefined();
        expect(done.fields.banish.player_1!.some(c => c.id === 'w2')).toBe(true);
        expect(damageOn(done, 't1')).toBe(3);
        expect(damageOn(done, 't2')).toBe(1);
    });

    it('Ghost Strike On Attack: banish a material-deck card → your champion attacks get +1 POWER (EOT)', () => {
        const champ = { id: 'c1', entityId: 'spirit_of_fire', owner: 'player_1', counters: { rested: false, damage: 0, enlighten: 0 } } as unknown as GACardInstance;
        const s = combatBase([champ], [unit('c2', 'spirit_of_wind', 'player_2', { enlighten: 0 })], [unit('gs', 'spirit_blade_ghost_strike', 'player_1')]); // POW 1
        s.fields.material_deck.player_1 = [card('md', 'warriors_longsword')];
        s.effects = [
            ...(s.effects ?? []),
            { instanceId: 'on_attack_gs', sourceInstanceId: 'gs', sourceTemplateId: 'spirit_blade_ghost_strike', kind: 'trigger', key: 'on_attack', order: 0 } as unknown as NonNullable<GAState['effects']>[number],
        ];
        const p2champ = championOf(s, 'player_2')!.id;
        const done = settle(ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'c1', target: p2champ } }), { spirit_blade_ghost_strike_boon: { banish: 'md' } });
        expect(done.fields.banish.player_1!.some(c => c.id === 'md')).toBe(true);
        expect(calculatePower(done, championOf(done, 'player_1')!)).toBe(2); // 1 (Ghost Strike) + 1 (boon)
    });

    it('Spirit Blade: Infusion — costs 2 less after champion combat damage, and gives a Sword weapon +3 POWER', () => {
        const s = freshMain([]);
        const inf = behaviorOf('spirit_blade_infusion');
        expect(effectiveReserveCost(s, 'player_1', inf)).toBe(2);              // base
        const s2 = cloneState(s); s2.counters.champion_dealt_combat_damage_this_turn.player_1 = true;
        expect(effectiveReserveCost(s2, 'player_1', inf)).toBe(0);             // −2 conditional

        const s3 = cloneState(s);
        s3.fields.field.player_1!.push(unit('w', 'warriors_longsword', 'player_1', { durability: 2 }));
        const before = effectiveWeaponPower(s3, 'player_1', findU(s3, 'w')!);
        const done = resolveSpellTarget(s3, 'spirit_blade_infusion', 'w');
        expect(effectiveWeaponPower(done, 'player_1', findU(done, 'w')!)).toBe(before + 3);
    });

    it("Infusion's granted 'On Champion Hit: Draw' fires when the champion deals combat damage with the weapon", () => {
        const champ = { id: 'c1', entityId: 'spirit_of_fire', owner: 'player_1', counters: { rested: false, damage: 0, enlighten: 0 } } as unknown as GACardInstance;
        const s = combatBase([champ, unit('w', 'warriors_longsword', 'player_1', { durability: 2 })], [unit('c2', 'spirit_of_wind', 'player_2', { enlighten: 0 })]);
        s.fields.main_deck.player_1 = [card('draw1', 'blitz_mage')]; // a card to draw
        // Grant Infusion's until-EOT boon directly on the weapon.
        s.effects = [
            ...(s.effects ?? []),
            { instanceId: 'infpow_w', sourceInstanceId: 'w', sourceTemplateId: 'infusion_boon', kind: 'modifier', key: 'temp_power_3', targetId: 'w', order: 0 } as unknown as NonNullable<GAState['effects']>[number],
            { instanceId: 'infhit_w', sourceInstanceId: 'w', sourceTemplateId: 'infusion_boon', kind: 'trigger', key: 'on_champion_hit', order: 0 } as unknown as NonNullable<GAState['effects']>[number],
        ];
        const p2champ = championOf(s, 'player_2')!.id;
        const done = run(ok(s, { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attacker: 'c1', target: p2champ, weapon: 'w' } }));
        expect(done.fields.hand.player_1!.some(c => c.id === 'draw1')).toBe(true); // On Champion Hit drew
    });
});

describe('Grand Archive — Wave 4e delayed trigger + variable choices', () => {
    const card = (id: string, entityId: string, owner = 'player_1'): GACardInstance => ({ id, entityId, owner } as GACardInstance);
    const unit = (id: string, entityId: string, owner: string, extra: Record<string, number | boolean | string> = {}): GACardInstance =>
        ({ id, entityId, owner, counters: { rested: false, damage: 0, ...extra } } as unknown as GACardInstance);
    const behaviorOf = (id: string) => getCardBehavior(grandArchiveDsl, card('probe', id));
    function freshMain(hand: GACardInstance[]): GAState {
        const { state } = testGame({ seed: 'w4e-seed', decks: { player_1: RAI_STARTER, player_2: LORRAINE_STARTER } });
        const s: GAState = cloneState(state);
        s.fields.hand.player_1 = hand; s.fields.hand.player_2 = [];
        return s;
    }
    function mageChampion(s: GAState): GAState {
        const c: GAState = cloneState(s);
        championOf(c, 'player_1')!.entityId = 'rai_spellcrafter';
        return c;
    }
    const activate = (s: GAState, cardId: string, payment: string[], extra: Record<string, unknown> = {}) =>
        ok(s, { type: 'ACTIVATE', playerId: 'player_1', payload: { cardId, payment, ...extra } });
    const findU = (s: GAState, id: string): GACardInstance | undefined => {
        for (const pid of s.players) { const hit = s.fields.field[pid]!.find(c => c.id === id); if (hit) return hit; }
        return undefined;
    };
    const damageOn = (s: GAState, id: string) => (findU(s, id)?.counters?.damage as number | undefined) ?? 0;
    function resolveStack(s: GAState): GAState {
        let st = s;
        for (let i = 0; i < 14 && st.fields.stack.length > 0 && !st.counters.game_over; i++) { const r = passRound(st); if (r.error) break; st = r.state; }
        return st;
    }
    function resolveSpellTarget(s: GAState, entityId: string, target?: string): GAState {
        const c: GAState = cloneState(s);
        c.fields.stack = [{ id: `spell_${entityId}`, entityId, owner: 'player_1', counters: { controller: 'player_1', ...(target ? { target } : {}) } } as unknown as GACardInstance];
        c.counters.priority = 'player_1'; c.counters.consecutive_passes = 0;
        return resolveStack(c);
    }
    function settle(s: GAState, answers: Record<string, unknown> = {}): GAState {
        for (let i = 0; i < 16 && !s.counters.game_over; i++) {
            const ch = s.fields.pending_choices[0];
            if (ch) { s = ok(s, { type: 'SUBMIT_CHOICE', playerId: ch.counters!.chooser as string, payload: { answer: answers[ch.entityId] } }); continue; }
            if (s.fields.stack.length === 0) break;
            const r = passRound(s); if (r.error) break; s = r.state;
        }
        return s;
    }
    /** Advance from Main to the End phase and let the delayed discard resolve. */
    function driveToEndDischarge(s: GAState): GAState {
        for (let i = 0; i < 80 && !s.counters.game_over; i++) {
            const ch = s.fields.pending_choices[0];
            if (ch) { s = ok(s, { type: 'SUBMIT_CHOICE', playerId: ch.counters!.chooser as string, payload: { answer: {} } }); continue; }
            if (s.turnState.phaseId === 'end' && s.fields.stack.length === 0 && !(s.effects ?? []).some(e => e.instanceId.startsWith('arcane_disp_'))) break;
            const p = s.counters.priority; if (!p) break;
            const r = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, s, { type: 'EXCHANGE_PRIORITY', playerId: p });
            if (r.error) break; s = r.state;
        }
        return s;
    }

    it('Arcane Disposition draws two, then discards your hand at the next end phase (self-removing delayed trigger)', () => {
        const s = freshMain([card('ad', 'arcane_disposition'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage'), card('p3', 'blitz_mage')]); // res 3
        const cast = resolveStack(activate(s, 'ad', ['p1', 'p2', 'p3']));
        expect(cast.fields.hand.player_1!.length).toBeGreaterThanOrEqual(2);        // drew two
        expect((cast.effects ?? []).some(e => e.instanceId === 'arcane_disp_player_1')).toBe(true); // scheduled
        const ended = driveToEndDischarge(cast);
        expect(ended.turnState.phaseId).toBe('end');
        expect(ended.fields.hand.player_1!.length).toBe(0);                          // hand discarded
        expect((ended.effects ?? []).some(e => e.instanceId === 'arcane_disp_player_1')).toBe(false); // self-removed
    });

    it('Creative Shock: [Class Bonus] discarding a fire card lets you deal 2 to a unit', () => {
        let s = mageChampion(freshMain([card('cs', 'creative_shock'), card('fb', 'fireball'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage'), card('p3', 'blitz_mage')]));
        s = cloneState(s);
        s.fields.field.player_2!.push(unit('victim', 'crusader_of_aesa', 'player_2')); // LIFE 4
        s.counters.priority = 'player_1';
        const done = settle(activate(s, 'cs', ['p1', 'p2', 'p3']), { creative_shock_discard: { cardId: 'fb' }, creative_shock_damage: { target: 'victim' } });
        expect(done.fields.graveyard.player_1!.some(c => c.id === 'fb')).toBe(true);  // discarded the fire card
        expect(damageOn(done, 'victim')).toBe(2);                                     // Class Bonus payoff
    });

    it('Creative Shock without the [Class Bonus] never deals the fire-discard damage', () => {
        // SPIRIT champion: discarding a fire card does NOT post the damage choice.
        let s = freshMain([card('cs', 'creative_shock'), card('fb', 'fireball'), card('p1', 'blitz_mage'), card('p2', 'blitz_mage'), card('p3', 'blitz_mage')]);
        s = cloneState(s);
        s.fields.field.player_2!.push(unit('victim', 'crusader_of_aesa', 'player_2'));
        const done = settle(activate(s, 'cs', ['p1', 'p2', 'p3']), { creative_shock_discard: { cardId: 'fb' } });
        expect(done.fields.graveyard.player_1!.some(c => c.id === 'fb')).toBe(true);
        expect(damageOn(done, 'victim')).toBe(0); // no payoff without the class bonus
    });

    it('Power Overwhelming removes N enlighten → +N champion level until end of turn', () => {
        let s = freshMain([card('po', 'power_overwhelming')]); // res 0
        s = cloneState(s);
        championOf(s, 'player_1')!.counters!.enlighten = 3;
        const done = settle(activate(s, 'po', []), { power_overwhelming_remove: { amount: 2 } });
        expect(championOf(done, 'player_1')!.counters!.enlighten).toBe(1); // 3 − 2
        expect(championLevel(done, 'player_1')).toBe(2);                    // +2 (base 0)
    });

    it('Inspiring Call: costs 2 less after your champion attacked; allies +1 POWER EOT + draw into memory', () => {
        const s = freshMain([]);
        const ic = behaviorOf('inspiring_call');
        expect(effectiveReserveCost(s, 'player_1', ic)).toBe(3);
        const s2 = cloneState(s); s2.counters.champion_attacked_this_turn.player_1 = true;
        expect(effectiveReserveCost(s2, 'player_1', ic)).toBe(1);          // −2 conditional

        let s3 = cloneState(s);
        s3.fields.field.player_1!.push(unit('a1', 'blitz_mage', 'player_1'));
        s3.fields.main_deck.player_1 = [card('topcard', 'fireball'), ...s3.fields.main_deck.player_1!];
        const powerBefore = calculatePower(s3, findU(s3, 'a1')!);
        const done = resolveSpellTarget(s3, 'inspiring_call');
        expect(calculatePower(done, findU(done, 'a1')!)).toBe(powerBefore + 1);      // ally +1 POWER
        expect(done.fields.memory.player_1!.some(c => c.id === 'topcard')).toBe(true); // drew into memory
    });
});
