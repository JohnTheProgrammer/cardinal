// ─── Engine contract exercised through the MTG DSL ──────────────────────────
// Moved VERBATIM from engine/src/tests/{game,engine}.test.ts in the 2026-07
// workspace split: these are engine-behavior tests that use the MTG DSL as
// their fixture, so they live with the fixture. The engine's own copies of
// the same mechanics run over HS/GA in the engine workspace.

import { createGameState, settleState, dispatch, engineActionRegistry } from '@cardinal/engine/engine/index.js';
import { GameState, GameDefinition } from '@cardinal/engine/engine/types.js';
import { mtgDsl, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef } from '../index.js';

/** Answers the opening mulligan choices (everyone keeps) — copy of the
 *  game.test.ts helper (each workspace keeps its own). */
function keepAllHands<S extends GameState<any, any, any, any>>(
    dsl: GameDefinition<any, any, any, any>,
    state: S,
    keepAnswer: Record<string, unknown>
): S {
    let s: S = state;
    for (let i = 0; (s.fields as { pending_choices?: { id: string; entityId: string; counters?: Record<string, unknown> }[] }).pending_choices?.[0]?.entityId === 'mulligan'; i++) {
        if (i > 10) throw new Error('mulligan choices did not clear');
        const c = (s.fields as { pending_choices: { id: string; entityId: string; counters?: Record<string, unknown> }[] }).pending_choices[0]!;
        const r = dispatch(dsl, s, {
            type: 'SUBMIT_CHOICE', playerId: c.counters?.chooser as string,
            payload: { choiceId: c.id, answer: keepAnswer },
        });
        if (r.error) throw new Error(`keep(${c.counters?.chooser}): ${r.error}`);
        s = r.state as unknown as S;
    }
    return s;
}


describe('MTG opening mulligans are SEQUENTIAL in turn order (CR 103.4 — batch 11 G)', () => {
    const pregame = (): GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef> => {
        const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, 'mull-seed', 2, {
            player_1: { decks: { main: Array(12).fill('island') } },
            player_2: { decks: { main: Array(12).fill('mountain') } },
        });
        return settleState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, raw).state;
    };
    const byChooser = (st: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, pid: string) =>
        st.fields.pending_choices.find(c => c.counters?.chooser === pid)!;

    it('the starting player declares first; the second seat is rejected until then', () => {
        const s0 = pregame();
        // both opening decisions pend at once (seeded FIFO in APNAP order by
        // onSetup); only the HEAD (the starting player's) is answerable —
        // batch 11 G reverted batch 8's concurrent reading FOR MTG (the
        // concurrent machinery stays; Hearthstone still exercises it).
        expect(s0.fields.pending_choices.filter(c => c.entityId === 'mulligan')).toHaveLength(2);

        // player_2 answering FIRST is rejected — P1's decision is the head
        const p2c = byChooser(s0, 'player_2');
        const early = dispatch(mtgDsl, s0, {
            type: 'SUBMIT_CHOICE', playerId: 'player_2',
            payload: { choiceId: p2c.id, answer: { keep: true, bottom: [] } },
        });
        expect(early.error).toMatch(/resolves first/);

        // player_1 keeps → player_2's decision becomes the head and resolves
        const p1c = byChooser(s0, 'player_1');
        const r1 = dispatch(mtgDsl, s0, {
            type: 'SUBMIT_CHOICE', playerId: 'player_1',
            payload: { choiceId: p1c.id, answer: { keep: true, bottom: [] } },
        });
        expect(r1.error).toBeUndefined();
        const r2 = dispatch(mtgDsl, r1.state, {
            type: 'SUBMIT_CHOICE', playerId: 'player_2',
            payload: { choiceId: byChooser(r1.state, 'player_2').id, answer: { keep: true, bottom: [] } },
        });
        expect(r2.error).toBeUndefined();
        expect(r2.state.fields.pending_choices).toHaveLength(0);

        // …and one player can never answer the OTHER's choice (chooser guard)
        const bad = dispatch(mtgDsl, r1.state, {
            type: 'SUBMIT_CHOICE', playerId: 'player_1',
            payload: { choiceId: byChooser(r1.state, 'player_2').id, answer: { keep: true, bottom: [] } },
        });
        expect(bad.error).toBeTruthy();
    });
});

describe('Pure Stateless Engine Core (MTG members)', () => {
    describe('MTG — Priority and turn flow', () => {
        it('should process turns normally with draw phase for both players in 1v1', () => {
            // Real libraries: the draw step is a real draw now (an empty
            // library is a decking loss, CR 704.5c).
            const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, 'test-seed', 2, {
                player_1: { decks: { main: Array(12).fill('island') } },
                player_2: { decks: { main: Array(12).fill('mountain') } },
            });
            let state = keepAllHands(mtgDsl, settleState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, raw).state, { keep: true, bottom: [] });

            // MTG starts in untap, which auto-advances to upkeep
            expect(state.turnState.turnId).toBe('standard_turn');
            expect(state.turnState.phaseId).toBe('upkeep');
            expect(state.counters.priority).toBe('player_1');
            expect(state.turnState.activePlayerId).toBe('player_1');

            const passPriority = (
                currentState: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>
            ): GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef> => {
                // Both players pass, in whatever order priority currently sits
                // (the blockers step opens with the DEFENDER holding it).
                let s = currentState;
                // Declaring attackers/blockers is a turn-based action, not a
                // priority pass: answer the (empty) declaration first so the
                // priority round can run. With no attackers, combat_attackers
                // routes straight to combat_end (CR 508.8 skip).
                const decl = s.fields.pending_choices[0];
                if (decl && (decl.entityId === 'declare_attackers' || decl.entityId === 'declare_blockers')) {
                    const answer = decl.entityId === 'declare_attackers' ? { attackerIds: [] } : { blocks: [] };
                    s = dispatch<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, s,
                        { type: 'SUBMIT_CHOICE', playerId: decl.counters!.chooser as string, payload: { answer } }).state;
                }
                for (let i = 0; i < 2; i++) {
                    s = dispatch<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, s, { type: 'EXCHANGE_PRIORITY', playerId: s.counters.priority! }).state;
                }
                // Nobody plays a card in this walkthrough, so hands exceed the
                // maximum at cleanup — answer the discard demand (CR 514.1)
                // like a real player, which also lets cleanup end.
                const choice = s.fields.pending_choices[0];
                if (choice && choice.entityId === 'cleanup_discard') {
                    const chooser = choice.counters!.chooser as string;
                    const excess = choice.counters!.excess as number;
                    const discard = (s.fields.hand[chooser] || []).slice(0, excess).map(c => c.id);
                    s = dispatch<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, s,
                        { type: 'SUBMIT_CHOICE', playerId: chooser, payload: { answer: { discard } } }).state;
                }
                return s;
            };

            // Player 1's turn:
            // upkeep → main1 → combat phases → main2 → end. The game's first
            // turn has NO draw step at all — the starting player skips it
            // (CR 103.8a) and a skipped step is never entered, so upkeep's
            // `next` routes straight to main1.
            state = passPriority(state); // upkeep → main1 (draw skipped)
            expect(state.turnState.phaseId).toBe('main1');

            state = passPriority(state); // main1 → combat_start
            state = passPriority(state); // combat_start → combat_attackers
            // No attackers declared → combat_attackers routes straight to
            // combat_end, skipping the blockers and damage steps (CR 508.8).
            state = passPriority(state); // combat_attackers → combat_end
            state = passPriority(state); // combat_end → main2
            state = passPriority(state); // main2 → end

            // end → cleanup (auto-advances) → untap (auto-advances) → upkeep for Player 2
            state = passPriority(state);
            expect(state.turnState.activePlayerId).toBe('player_2');
            expect(state.turnState.phaseId).toBe('upkeep');

            // Player 2's turn:
            state = passPriority(state); // upkeep → draw
            expect(state.turnState.phaseId).toBe('draw');

            state = passPriority(state); // draw → main1
            state = passPriority(state); // main1 → combat_start
            state = passPriority(state); // combat_start → combat_attackers
            state = passPriority(state); // combat_attackers → combat_end (no attackers, CR 508.8)
            state = passPriority(state); // combat_end → main2
            state = passPriority(state); // main2 → end

            // end → cleanup (auto-advances) → untap (auto-advances) → upkeep for Player 1 (second turn)
            state = passPriority(state);
            expect(state.turnState.activePlayerId).toBe('player_1');
            expect(state.turnState.phaseId).toBe('upkeep');
            expect(state.turnState.playerTurnCounts.player_1).toBe(1);
        });
    });

    describe('Action validation', () => {
        it('should reject unknown action types with an error', () => {
            const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, 'test-seed', 2);
            const initial = keepAllHands(mtgDsl, settleState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, raw).state, { keep: true, bottom: [] });
            const result = dispatch<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, initial, { type: 'NONEXISTENT_ACTION' });

            expect(result.error).toContain("Unknown action type 'NONEXISTENT_ACTION'");
            expect(result.delta).toEqual([]);
        });
        it('should reject EXCHANGE_PRIORITY from a player without priority', () => {
            const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, 'test-seed', 2);
            const initial = keepAllHands(mtgDsl, settleState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, raw).state, { keep: true, bottom: [] });
            expect(initial.counters.priority).toBe('player_1');

            const result = dispatch<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, initial, { type: 'EXCHANGE_PRIORITY', playerId: 'player_2' });

            expect(result.error).toContain("does not have priority");
            expect(result.delta).toEqual([]);
            expect(result.state.counters.priority).toBe('player_1');
        });
        it('should reject EXCHANGE_PRIORITY with no playerId', () => {
            const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, 'test-seed', 2);
            const initial = keepAllHands(mtgDsl, settleState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, raw).state, { keep: true, bottom: [] });
            const result = dispatch<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, initial, { type: 'EXCHANGE_PRIORITY' });

            expect(result.error).toContain("does not have priority");
        });
    });

    describe('Infinite loop protection', () => {
        it('should throw if shouldAdvance always returns true', () => {
            const { resolveTurn: _, ...baseDsl } = mtgDsl;
            const infiniteDsl = {
                ...baseDsl,
                phases: {
                    loop: { id: 'loop', name: 'Loop', shouldAdvance: () => true }
                },
                turns: {
                    t: { id: 't', name: 'T', phases: ['loop'] }
                },
                initialTurnId: 't',
            };

            const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(infiniteDsl, 'test-seed', 2);
            expect(() => settleState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(infiniteDsl, raw)).toThrow(/exceeded 100 iterations/);
        });
    });
});

describe('the setup→play gate and onExit timing (MTG members)', () => {
    it('MOVE_TO_NEXT_PHASE is rejected while the setup gate holds', () => {
        const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(
            mtgDsl, 'gate-x', 2,
            { player_1: { main: Array(20).fill('island') }, player_2: { main: Array(20).fill('mountain') } },
        );
        const s = settleState(mtgDsl, raw).state;
        expect(s.turnState.phaseId).toBe('setup');
        const r = dispatch(mtgDsl, s, { type: 'MOVE_TO_NEXT_PHASE' });
        expect(r.error).toMatch(/has not begun/);
    });
    it("'setup' is a reserved phase id", () => {
        const bad = {
            ...mtgDsl,
            phases: { ...mtgDsl.phases, setup: { id: 'setup', name: 'X', shouldAdvance: () => true } },
        } as typeof mtgDsl;
        expect(() => createGameState(bad, 'bad-x', 2)).toThrow(/reserved/);
    });
});

describe('uniqueness by construction (the simultaneity-law backstops)', () => {
    it('PLACE_ENTITY rejects a duplicate entity id loudly instead of corrupting silently', () => {
        const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, 'dup-seed', 2, {
            player_1: { decks: { main: ['island'] } }, player_2: { decks: { main: ['island'] } },
        });
        const state = keepAllHands(mtgDsl, settleState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, raw).state, { keep: true, bottom: [] });
        const existingId = state.fields.hand.player_1![0]!.id;
        expect(() => engineActionRegistry.PLACE_ENTITY!(state, {
            type: 'PLACE_ENTITY',
            payload: { entity: { id: existingId, entityId: 'island' }, toField: 'hand', toPlayerId: 'player_1' },
        }, mtgDsl, () => {})).toThrow(/already exists/i);
    });

    it('ADD_EFFECT rejects a duplicate effect instanceId', () => {
        const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, 'dup-seed-2', 2);
        const state = keepAllHands(mtgDsl, settleState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, raw).state, { keep: true, bottom: [] });
        const eff = { instanceId: 'dup_e', sourceInstanceId: 'x', sourceTemplateId: 'island', kind: 'modifier', key: 'k', order: 0 };
        const once = engineActionRegistry.ADD_EFFECT!(state, { type: 'ADD_EFFECT', payload: { effect: eff } }, mtgDsl, () => {});
        expect(() => engineActionRegistry.ADD_EFFECT!(once, { type: 'ADD_EFFECT', payload: { effect: { ...eff } } }, mtgDsl, () => {}))
            .toThrow(/already exists/i);
    });
});

describe('createGameState (MTG)', () => {
    describe('Magic The Gathering', () => {
        it('should initialize a 2-player game correctly', () => {
            const state = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, 'test-seed', 2);
            expect(state).toEqual({
                players: ['player_1', 'player_2'],
                counters: {
                    priority: 'player_1',
                    health: { player_1: 20, player_2: 20 },
                    poison: { player_1: 0, player_2: 0 },
                    energy: { player_1: 0, player_2: 0 },
                    experience: { player_1: 0, player_2: 0 },
                    spells_cast_this_turn: { player_1: 0, player_2: 0 },
                    creature_spells_cast_this_turn: { player_1: 0, player_2: 0 },
                    pending_creature_entry_counters: { player_1: 0, player_2: 0 },
                    spells_cast_this_game: { player_1: 0, player_2: 0 },
                    life_gained_this_turn: { player_1: 0, player_2: 0 },
                    life_lost_this_turn: { player_1: 0, player_2: 0 },
                    city_blessing: { player_1: false, player_2: false },
                    floating_mana: { player_1: '', player_2: '' },
                    floating_mana_restricted: { player_1: '', player_2: '' },
                    floating_mana_typed: { player_1: '', player_2: '' },
                    floating_mana_artifact: { player_1: '', player_2: '' },
                    floating_mana_legendary: { player_1: '', player_2: '' },
                    floating_mana_combat: { player_1: '', player_2: '' },
                    floating_mana_haste: { player_1: '', player_2: '' },
                    extra_turns: { player_1: 0, player_2: 0 },
                    extra_combats: { player_1: 0, player_2: 0 },
                    combat_reentry: false,
                    permanents_left_this_turn: { player_1: 0, player_2: 0 },
                    cards_left_graveyard_this_turn: { player_1: 0, player_2: 0 },
                    monarch: '',
                    consecutive_passes: 0,
                    lands_played_this_turn: { player_1: 0, player_2: 0 },
                    decked: { player_1: false, player_2: false },
                    cards_drawn_this_turn: { player_1: 0, player_2: 0 },
                    mulligans_taken: { player_1: 0, player_2: 0 },
                    creatures_attacked_this_turn: 0,
                    creatures_attacked_this_combat: 0,
                    damage_prevention_off_turn: 0,
                    end_turn_requested: false,
                    day_night: '',
                    spells_cast_by_last_active: 0,
                    first_strike_combat: false,
                    cant_gain_life: { player_1: false, player_2: false },
                    game_over: false,
                    winner: '',
                    entity_seq: 0
                },
                fields: {
                    battlefield: { player_1: [], player_2: [] },
                    stack: [],
                    pending_choices: [],
                    deck: { player_1: [], player_2: [] },
                    hand: { player_1: [], player_2: [] },
                    graveyard: { player_1: [], player_2: [] },
                    exile: { player_1: [], player_2: [] },
                    command: { player_1: [], player_2: [] }
                },
                turnState: {
                    activePlayerId: 'player_1',
                    turnId: 'standard_turn',
                    phaseId: 'untap',
                    turnNumber: 0,
                    playerTurnCounts: { player_1: 0, player_2: 0 }
                },
                effects: [],
                seed: expect.any(String),
                nonce: 0
            });
        });

        it('should initialize a 4-player game correctly (Commander)', () => {
            const state = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, 'test-seed', 4);
            expect(state).toEqual({
                players: ['player_1', 'player_2', 'player_3', 'player_4'],
                counters: {
                    priority: 'player_1',
                    health: { player_1: 20, player_2: 20, player_3: 20, player_4: 20 },
                    poison: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    energy: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    experience: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    spells_cast_this_turn: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    creature_spells_cast_this_turn: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    pending_creature_entry_counters: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    spells_cast_this_game: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    life_gained_this_turn: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    life_lost_this_turn: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    city_blessing: { player_1: false, player_2: false, player_3: false, player_4: false },
                    floating_mana: { player_1: '', player_2: '', player_3: '', player_4: '' },
                    floating_mana_restricted: { player_1: '', player_2: '', player_3: '', player_4: '' },
                    floating_mana_typed: { player_1: '', player_2: '', player_3: '', player_4: '' },
                    floating_mana_artifact: { player_1: '', player_2: '', player_3: '', player_4: '' },
                    floating_mana_legendary: { player_1: '', player_2: '', player_3: '', player_4: '' },
                    floating_mana_combat: { player_1: '', player_2: '', player_3: '', player_4: '' },
                    floating_mana_haste: { player_1: '', player_2: '', player_3: '', player_4: '' },
                    extra_turns: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    extra_combats: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    combat_reentry: false,
                    permanents_left_this_turn: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    cards_left_graveyard_this_turn: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    monarch: '',
                    consecutive_passes: 0,
                    lands_played_this_turn: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    decked: { player_1: false, player_2: false, player_3: false, player_4: false },
                    cards_drawn_this_turn: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    mulligans_taken: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 },
                    creatures_attacked_this_turn: 0,
                    creatures_attacked_this_combat: 0,
                    damage_prevention_off_turn: 0,
                    end_turn_requested: false,
                    day_night: '',
                    spells_cast_by_last_active: 0,
                    first_strike_combat: false,
                    cant_gain_life: { player_1: false, player_2: false, player_3: false, player_4: false },
                    game_over: false,
                    winner: '',
                    entity_seq: 0
                },
                fields: {
                    battlefield: { player_1: [], player_2: [], player_3: [], player_4: [] },
                    stack: [],
                    pending_choices: [],
                    deck: { player_1: [], player_2: [], player_3: [], player_4: [] },
                    hand: { player_1: [], player_2: [], player_3: [], player_4: [] },
                    graveyard: { player_1: [], player_2: [], player_3: [], player_4: [] },
                    exile: { player_1: [], player_2: [], player_3: [], player_4: [] },
                    command: { player_1: [], player_2: [], player_3: [], player_4: [] }
                },
                turnState: {
                    activePlayerId: 'player_1',
                    turnId: 'standard_turn',
                    phaseId: 'untap',
                    turnNumber: 0,
                    playerTurnCounts: { player_1: 0, player_2: 0, player_3: 0, player_4: 0 }
                },
                effects: [],
                seed: expect.any(String),
                nonce: 0
            });
        });
    });

    describe('Error handling (MTG fixtures)', () => {
        it('should throw when numPlayers is 0', () => {
            expect(() => createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(mtgDsl, 'test-seed', 0)).toThrow('numPlayers must be at least 1');
        });
        it('should throw when a turn references an undefined phase', () => {
            const badDsl = {
                ...mtgDsl,
                turns: {
                    ...mtgDsl.turns,
                    bad_turn: { id: 'bad_turn', name: 'Bad', phases: ['nonexistent_phase'] },
                },
            };
            expect(() => createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(badDsl, 'test-seed', 2)).toThrow("Turn 'bad_turn' references undefined phase 'nonexistent_phase'");
        });
    });
});
