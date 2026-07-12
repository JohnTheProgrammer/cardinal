import { createGameState, settleState, dispatch, modifyCounter, engineActionRegistry, availableActions } from '../engine/index.js';
import { mtgDsl, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef } from '../dsls/mtg/index.js';
import { hearthstoneDsl, HSCounters, HSFields, HSCardDef, HSEntityDef, HSCardInstance, calculateAttack, calculateHealth } from '../dsls/hearthstone/index.js';
import { grandArchiveDsl, GACounters, GAFields, GACardDef, GAEntityDef } from '../dsls/grand-archive/index.js';
import { GameState, GameAction, GameDefinition } from '../engine/types.js';


/** Answers the opening mulligan choices (everyone keeps): MTG keeps with an
 *  empty bottom, HS replaces nothing. Both ride the shared pending-choice
 *  machinery, so the loop is game-agnostic. */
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

describe('Pure Stateless Engine Core', () => {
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

    describe('Grand Archive — First-turn rules', () => {
        it('should start player 1 at main phase on their first turn', () => {
            const raw = createGameState<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, 'test-seed', 2);
            const state = settleState<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, raw).state;

            // resolveTurn starts player 1 at 'main' (skipping wake_up → draw)
            expect(state.turnState.phaseId).toBe('main');
            expect(state.turnState.activePlayerId).toBe('player_1');
            expect(state.counters.priority).toBe('player_1');
        });

        it('should start player 2 at draw phase on their first turn', () => {
            const raw = createGameState<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, 'test-seed', 2);
            let state = settleState<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, raw).state;

            const passPriority = (
                currentState: GameState<GACounters, GAFields, GACardDef, GAEntityDef>
            ): GameState<GACounters, GAFields, GACardDef, GAEntityDef> => {
                const activeId = currentState.turnState.activePlayerId!;
                const nonActiveId = activeId === 'player_1' ? 'player_2' : 'player_1';
                const r1 = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, currentState, { type: 'EXCHANGE_PRIORITY', playerId: activeId });
                const r2 = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, r1.state, { type: 'EXCHANGE_PRIORITY', playerId: nonActiveId });
                return r2.state;
            };

            // Player 1 starts at main, phases remaining: main → end = 2 passes
            state = passPriority(state); // main → end
            state = passPriority(state); // end → player 2's turn

            // Player 2 should start at draw
            expect(state.turnState.activePlayerId).toBe('player_2');
            expect(state.turnState.phaseId).toBe('draw');
        });

        it('should use full standard turn for both players on subsequent turns', () => {
            // Real decks (champion in material, ≥2 turns of draws in main) so the
            // phase walk doesn't trip the deck-out loss, which now freezes play.
            const setupConfig = {
                player_1: { decks: { main: Array.from({ length: 20 }, () => 'blitz_mage'), material: ['spirit_of_wind'] } },
                player_2: { decks: { main: Array.from({ length: 20 }, () => 'library_witch'), material: ['spirit_of_fire'] } },
            };
            const raw = createGameState<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, 'test-seed', 2, setupConfig);
            let state = settleState<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, raw).state;

            const passPriority = (
                currentState: GameState<GACounters, GAFields, GACardDef, GAEntityDef>
            ): GameState<GACounters, GAFields, GACardDef, GAEntityDef> => {
                const activeId = currentState.turnState.activePlayerId!;
                const nonActiveId = activeId === 'player_1' ? 'player_2' : 'player_1';
                const r1 = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, currentState, { type: 'EXCHANGE_PRIORITY', playerId: activeId });
                const r2 = dispatch<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, r1.state, { type: 'EXCHANGE_PRIORITY', playerId: nonActiveId });
                return r2.state;
            };

            // Player 1 first turn: main → end = 2 phases
            state = passPriority(state); // main → end
            state = passPriority(state); // end → player 2's turn

            // Player 2 first turn: draw → main → end = 3 phases
            state = passPriority(state); // draw → main
            state = passPriority(state); // main → end
            state = passPriority(state); // end → player 1's second turn

            // Player 1's second turn should be full: wake_up → ... → end
            expect(state.turnState.activePlayerId).toBe('player_1');
            expect(state.turnState.phaseId).toBe('wake_up');
            expect(state.turnState.playerTurnCounts.player_1).toBe(1);
        });
    });

    describe('Hearthstone — End Turn System & Mana Progression', () => {
        it('should settle into main phase with mana incremented on init', () => {
            const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2);
            const state = keepAllHands(hearthstoneDsl, settleState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, raw).state, { replace: [] });

            expect(state.turnState.phaseId).toBe('main');
            expect(state.turnState.activePlayerId).toBe('player_1');
            expect(state.counters.mana.player_1).toBe(1);
            expect(state.counters.max_mana.player_1).toBe(1);
        });

        it('should fast-forward to next player main phase on END_TURN', () => {
            const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2);
            const initial = keepAllHands(hearthstoneDsl, settleState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, raw).state, { replace: [] });

            const { state, delta, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, initial, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' });

            expect(error).toBeUndefined();
            expect(delta.some(d => d.payload?.phaseId === 'end_of_turn')).toBe(true);
            expect(delta.some(d => d.payload?.phaseId === 'start_of_turn')).toBe(true);
            expect(delta.some(d => d.payload?.phaseId === 'main')).toBe(true);

            expect(state.turnState.phaseId).toBe('main');
            expect(state.turnState.activePlayerId).toBe('player_2');
            expect(state.counters.mana.player_2).toBe(1);
        });

        it('should increment mana every turn and cap at 10', () => {
            // Decks large enough that 20 turns of draws never fatigue a hero to death —
            // this test isolates mana progression from the fatigue/win-loss systems.
            const filler = Array.from({ length: 25 }, () => 'wisp');
            const setupConfig = { player_1: { decks: { main: [...filler] } }, player_2: { decks: { main: [...filler] } } };
            const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2, setupConfig);
            let state = keepAllHands(hearthstoneDsl, settleState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, raw).state, { replace: [] });

            // Turn 1 (P1): max_mana = 1
            expect(state.counters.max_mana.player_1).toBe(1);
            expect(state.counters.max_mana.player_2).toBe(0);

            // Pass 20 turns total (10 turns for each player)
            for (let i = 0; i < 20; i++) {
                const activeId = state.turnState.activePlayerId!;
                state = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, state, { type: 'HEARTHSTONE_END_TURN', playerId: activeId }).state;
            }

            // After 10 turns each:
            // Player 1 has had 11 start_of_turn phases (turn numbers 0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20)
            // So P1 max_mana should be 11, but capped at 10.
            // Player 2 has had 10 start_of_turn phases (turn numbers 1, 3, 5, 7, 9, 11, 13, 15, 17, 19)
            // So P2 max_mana should be 10.
            expect(state.counters.max_mana.player_1).toBe(10);
            expect(state.counters.max_mana.player_2).toBe(10);
            expect(state.counters.mana.player_1).toBe(10);
            expect(state.counters.mana.player_2).toBe(10);
        });
    });

    describe('Hearthstone — Deck Loading', () => {
        it('hydrates decks, deals opening hands, and preserves determinism', () => {
            const deckList = [
                'fireball', 'arcane_missile', 'river_crocolisk', 'wisp', 'murloc_raider',
                'bloodfen_raptor', 'wolfrider', 'nightblade', 'oasis_snapjaw', 'boulderfist_ogre',
            ];
            const setupConfig = {
                player_1: { decks: { main: [...deckList] } },
                player_2: { decks: { main: [...deckList] } },
            };

            const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'match-seed', 2, setupConfig);
            const state = keepAllHands(hearthstoneDsl, settleState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, raw).state, { replace: [] });

            // P1 is on the play: opening hand 3 + start-of-turn draw 1 = 4; deck 10 - 4 = 6.
            expect(state.fields.hand.player_1!).toHaveLength(4);
            expect(state.fields.deck.player_1!).toHaveLength(6);

            // P2 is on the draw: opening hand 4 + The Coin = 5; no turn draw yet; deck 10 - 4 = 6.
            expect(state.fields.hand.player_2!).toHaveLength(5);
            expect(state.fields.deck.player_2!).toHaveLength(6);
            expect(state.fields.hand.player_2!.some(c => c.entityId === 'the_coin')).toBe(true);

            // Every dealt card is a correctly hydrated instance (template fields copied on).
            const realCards = [
                ...state.fields.deck.player_1!,
                ...state.fields.hand.player_1!.filter(c => c.entityId !== 'the_coin'),
            ];
            for (const c of realCards) {
                const def = hearthstoneDsl.cards![c.entityId]!;
                expect(c.name).toBe(def.name);
                expect(c.cost).toBe(def.cost);
            }
        });

        it('should throw if deck references an undefined card ID', () => {
            // Hydration lives in onSetup (shared hydrateDecks helper), which
            // createGameState runs — so the throw surfaces at creation.
            const setupConfig = {
                player_1: { decks: { main: ['fireball', 'nonexistent_card'] } }
            };

            expect(() => {
                createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2, setupConfig);
            }).toThrow("Card definition 'nonexistent_card' not found in DSL");
        });
    });

    describe('Hearthstone — Targeting & Damage Resolution', () => {
        // Shared base state: P2 is active in main phase with 4 mana,
        // a Fireball in hand, and Hero entities on both sides ready to target.
        // Constructed directly — no createGameState/settleState/structuredClone needed.
        const fireball: HSCardInstance = {
            id: 'fireball_in_hand',
            entityId: 'fireball',
            name: 'Fireball',
            cost: 4,
            type: 'spell',
        };

        const baseState: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
            players: ['player_1', 'player_2'],
            counters: {
                health:             { player_1: 30, player_2: 30 },
                armor:              { player_1: 0,  player_2: 0  },
                mana:               { player_1: 0,  player_2: 4  },
                max_mana:           { player_1: 0,  player_2: 4  },
                fatigue:            { player_1: 0,  player_2: 0  },
                active_player:      'player_2',
                end_turn_requested: false,
                game_over:          false,
                winner:             '',
                hero_power:         { player_1: '', player_2: '' },
                hero_power_used:    { player_1: false, player_2: false },
                hero_attacks_this_turn: { player_1: 0, player_2: 0 },
                hero_frozen:        { player_1: false, player_2: false },
                hero_frozen_this_turn: { player_1: false, player_2: false },
                entity_seq:         0,
            },
            fields: {
                deck:        { player_1: [],       player_2: []       },
                hand:        { player_1: [],       player_2: [fireball] },
                battlefield: { player_1: [],       player_2: []       },
                graveyard:   { player_1: [],       player_2: []       },
                removed:     { player_1: [],       player_2: []       },
                weapon:      { player_1: [],       player_2: []       },
                hero_power:  { player_1: [],       player_2: []       },
                secret_zone: { player_1: [],       player_2: []       },
                hero: {
                    player_1: [{ id: 'hero_player_1', entityId: 'hero', name: 'Hero player_1' }],
                    player_2: [{ id: 'hero_player_2', entityId: 'hero', name: 'Hero player_2' }],
                },
                pending_choices: [],
            },
            turnState: {
                activePlayerId:   'player_2',
                turnId:           'standard_turn',
                phaseId:          'main',
                turnNumber:       1,
                playerTurnCounts: { player_1: 0, player_2: 0 },
            },
            seed:  'test-seed',
            nonce: 0,
        };

        it('should apply damage to hero directly, reducing health when PLAY_CARD is dispatched', () => {
            const { state: nextState, delta, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, baseState,
                { type: 'PLAY_CARD', playerId: 'player_2', payload: { cardId: 'fireball_in_hand', targetId: 'hero_player_1' } }
            );

            expect(error).toBeUndefined();
            expect(nextState.counters.health.player_1).toBe(24);         // 30 - 6 = 24
            expect(nextState.counters.mana.player_2).toBe(0);            // Spent 4 mana
            expect(nextState.fields.hand.player_2!.length).toBe(0);      // Played from hand
            expect(nextState.fields.graveyard.player_2!.length).toBe(1); // Moved to graveyard

            // Delta must record the nested DAMAGE_TARGET dispatched by Fireball's resolvePlay
            expect(delta.some(d =>
                d.type === 'DAMAGE_TARGET' &&
                d.payload?.targetId === 'hero_player_1' &&
                d.payload?.amount === 6
            )).toBe(true);
        });

        it('should reduce armor first before reducing health', () => {
            const stateWithArmor: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...baseState,
                counters: {
                    ...baseState.counters,
                    armor: { player_1: 5, player_2: 0 },
                },
            };

            const result = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithArmor,
                { type: 'PLAY_CARD', playerId: 'player_2', payload: { cardId: 'fireball_in_hand', targetId: 'hero_player_1' } }
            );

            expect(result.error).toBeUndefined();
            expect(result.state.counters.armor.player_1).toBe(0);  // Armor fully consumed
            expect(result.state.counters.health.player_1).toBe(29); // 5 armor absorbs 5, 1 bleeds through (30 - 1 = 29)
        });

        it('should reject play card action if target is in an invalid field', () => {
            // A card sitting in a deck — not a legal Fireball target
            const cardInDeck: HSCardInstance = { id: 'deck_card', entityId: 'fireball', name: 'Fireball', cost: 4, type: 'spell' };
            const stateWithDeckTarget: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...baseState,
                fields: {
                    ...baseState.fields,
                    deck: { player_1: [cardInDeck], player_2: [] },
                },
            };

            const result = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithDeckTarget,
                { type: 'PLAY_CARD', playerId: 'player_2', payload: { cardId: 'fireball_in_hand', targetId: 'deck_card' } }
            );

            expect(result.error).toContain('Fireball can only target a Hero or a Minion on the Battlefield');
        });

        it('should reject play card action if target does not exist', () => {
            const result = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, baseState,
                { type: 'PLAY_CARD', playerId: 'player_2', payload: { cardId: 'fireball_in_hand', targetId: 'nonexistent_target' } }
            );

            expect(result.error).toContain("Target entity 'nonexistent_target' not found");
        });
    });

    describe('Engine-Generated Events & Delta Logs', () => {
        it('should emit GAME_SETUP (and only later START_TURN) upon settleState', () => {
            const setupConfig = {
                player_1: { decks: { main: ['fireball'] } },
                player_2: { decks: { main: ['arcane_missile'] } }
            };

            const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2, setupConfig);
            const { state, delta } = settleState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, raw);

            // 1. Verify GAME_SETUP exists
            expect(delta[0]).toEqual({
                type: 'GAME_SETUP',
                payload: { players: ['player_1', 'player_2'] }
            });

            // 2. Setup itself is an unlogged pure transform — onSetup's
            // hydration/dealing journals nothing, so no card identity from any
            // decklist appears in the settle delta.
            expect(JSON.stringify(delta)).not.toContain('fireball');
            expect(JSON.stringify(delta)).not.toContain('arcane_missile');
            // …but the decks really were hydrated into fields.
            expect(state.fields.hand.player_1!.length + state.fields.deck.player_1!.length).toBe(1);

            // 3. The setup→play gate holds the clock: no START_TURN while the
            // opening mulligan choices are pending — the game rests at the
            // reserved 'setup' phase.
            expect(delta.some(d => d.type === 'START_TURN')).toBe(false);
            expect(state.turnState.phaseId).toBe('setup');

            // 4. The dispatch that answers the LAST choice carries the game
            // start: START_TURN for player_1, then the first phase's effects.
            let s = state;
            let lastDelta: GameAction[] = [];
            while (s.fields.pending_choices[0]) {
                const c = s.fields.pending_choices[0];
                const r = dispatch(hearthstoneDsl, s, {
                    type: 'SUBMIT_CHOICE', playerId: (c.counters as unknown as Record<string, unknown>).chooser as string,
                    payload: { choiceId: c.id, answer: { replace: [] } },
                });
                expect(r.error).toBeUndefined();
                s = r.state;
                lastDelta = r.delta;
            }
            expect(lastDelta.some(d => d.type === 'START_TURN' && d.playerId === 'player_1' && d.payload?.turnNumber === 0)).toBe(true);
            expect(s.turnState.phaseId).toBe('main');
        });

        it('should emit END_TURN and START_TURN actions on turn transition', () => {
            const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2);
            const initial = keepAllHands(hearthstoneDsl, settleState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, raw).state, { replace: [] });

            const { delta } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, initial, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' });

            // On transition from P1 to P2:
            // Should emit END_TURN for player_1, START_TURN for player_2, and MOVE_TO_NEXT_PHASE
            expect(delta.some(d => d.type === 'END_TURN' && d.playerId === 'player_1' && d.payload?.turnNumber === 0)).toBe(true);
            expect(delta.some(d => d.type === 'START_TURN' && d.playerId === 'player_2' && d.payload?.turnNumber === 1)).toBe(true);
            expect(delta.some(d => d.type === 'MOVE_TO_NEXT_PHASE' && d.payload?.activePlayerId === 'player_2')).toBe(true);
        });
    });

    describe('Turn tracking', () => {
        it('should increment turnNumber and playerTurnCounts on turn transitions', () => {
            const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2);
            let state = keepAllHands(hearthstoneDsl, settleState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, raw).state, { replace: [] });

            expect(state.turnState.turnNumber).toBe(0);
            expect(state.turnState.playerTurnCounts.player_1).toBe(0);

            state = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, state, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' }).state;

            expect(state.turnState.turnNumber).toBe(1);
            expect(state.turnState.playerTurnCounts.player_1).toBe(1);
            expect(state.turnState.playerTurnCounts.player_2).toBe(0);

            state = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, state, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_2' }).state;

            expect(state.turnState.turnNumber).toBe(2);
            expect(state.turnState.playerTurnCounts.player_1).toBe(1);
            expect(state.turnState.playerTurnCounts.player_2).toBe(1);
        });
    });

    describe('previousState tracking', () => {
        it('should return a snapshot of the state before the action was applied', () => {
            const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2);
            const initial = keepAllHands(hearthstoneDsl, settleState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, raw).state, { replace: [] });

            const { previousState, state } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, initial, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' });

            expect(previousState).toEqual(initial);
            expect(previousState.turnState.activePlayerId).toBe('player_1');
            expect(state.turnState.activePlayerId).toBe('player_2');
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

        it('should reject END_TURN from the wrong player', () => {
            const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2);
            const initial = keepAllHands(hearthstoneDsl, settleState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, raw).state, { replace: [] });

            const result = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, initial, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_2' });

            expect(result.error).toContain("not the active player");
            expect(result.state.turnState.activePlayerId).toBe('player_1');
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

    describe('Immutability checks', () => {
        it('should throw TypeError when attempting to mutate state directly', () => {
            const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2);
            const state = keepAllHands(hearthstoneDsl, settleState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, raw).state, { replace: [] });
            
            // Mutating a top-level property should throw
            expect(() => {
                (state as unknown as { players: string[] }).players = [];
            }).toThrow(TypeError);

            // Mutating a nested property should throw
            expect(() => {
                state.counters.health.player_1 = 99;
            }).toThrow(TypeError);

            expect(() => {
                state.turnState.phaseId = 'nonexistent';
            }).toThrow(TypeError);
        });

        it('should verify previousState returned by dispatch is frozen and not mutated', () => {
            const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2);
            const initial = keepAllHands(hearthstoneDsl, settleState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, raw).state, { replace: [] });
            const { previousState, state } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, initial, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' });

            expect(Object.isFrozen(previousState)).toBe(true);
            expect(Object.isFrozen(state)).toBe(true);
            expect(previousState).not.toBe(state); // Separate references
            
            // Assert mutation on previousState throws
            expect(() => {
                previousState.counters.health.player_1 = 99;
            }).toThrow(TypeError);
        });
    });

    describe('Hearthstone — Minion Combat & State-Based Actions', () => {
        // ── Shared minion base state ────────────────────────────────────────────
        // P1 is active in main phase with 4 mana. A Wisp (1/1) for P1 and a
        // River Crocolisk (2/3) for P2 are both on the battlefield with counters
        // initialized, simulating the state after they were played in prior turns
        // (summoning sickness already cleared).

        const wisp_p1: HSCardInstance = {
            id: 'wisp_p1',
            entityId: 'wisp',
            name: 'Wisp',
            cost: 0,
            type: 'minion',
            baseHealth: 1,
            baseAttack: 1,
            counters: { damageTaken: 0, attacksThisTurn: 0, summoningSickness: false },
        };

        const crocolisk_p2: HSCardInstance = {
            id: 'crocolisk_p2',
            entityId: 'river_crocolisk',
            name: 'River Crocolisk',
            cost: 2,
            type: 'minion',
            baseHealth: 3,
            baseAttack: 2,
            counters: { damageTaken: 0, attacksThisTurn: 0, summoningSickness: false },
        };

        const minionBaseState: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
            players: ['player_1', 'player_2'],
            counters: {
                health:             { player_1: 30, player_2: 30 },
                armor:              { player_1: 0,  player_2: 0  },
                mana:               { player_1: 4,  player_2: 0  },
                max_mana:           { player_1: 4,  player_2: 4  },
                fatigue:            { player_1: 0,  player_2: 0  },
                active_player:      'player_1',
                end_turn_requested: false,
                game_over:          false,
                winner:             '',
                hero_power:         { player_1: '', player_2: '' },
                hero_power_used:    { player_1: false, player_2: false },
                hero_attacks_this_turn: { player_1: 0, player_2: 0 },
                hero_frozen:        { player_1: false, player_2: false },
                hero_frozen_this_turn: { player_1: false, player_2: false },
                entity_seq:         0,
            },
            fields: {
                deck:        { player_1: [], player_2: [] },
                hand:        { player_1: [], player_2: [] },
                battlefield: { player_1: [wisp_p1], player_2: [crocolisk_p2] },
                graveyard:   { player_1: [], player_2: [] },
                removed:     { player_1: [], player_2: [] },
                weapon:      { player_1: [], player_2: [] },
                hero_power:  { player_1: [], player_2: [] },
                secret_zone: { player_1: [], player_2: [] },
                hero: {
                    player_1: [{ id: 'hero_player_1', entityId: 'hero', name: 'Hero player_1' }],
                    player_2: [{ id: 'hero_player_2', entityId: 'hero', name: 'Hero player_2' }],
                },
                pending_choices: [],
            },
            turnState: {
                activePlayerId:   'player_1',
                turnId:           'standard_turn',
                phaseId:          'main',
                turnNumber:       2,
                playerTurnCounts: { player_1: 1, player_2: 1 },
            },
            seed:  'test-seed',
            nonce: 0,
        };

        // ── Card placement ──────────────────────────────────────────────────────

        it('should place a minion on the battlefield with counters initialized', () => {
            const wispInHand: HSCardInstance = {
                id: 'wisp_in_hand',
                entityId: 'wisp',
                name: 'Wisp',
                cost: 0,
                type: 'minion',
                baseHealth: 1,
                baseAttack: 1,
            };

            const stateWithWispInHand: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...minionBaseState,
                fields: {
                    ...minionBaseState.fields,
                    battlefield: { player_1: [],           player_2: [crocolisk_p2] },
                    hand:        { player_1: [wispInHand], player_2: [] },
                },
            };

            const { state, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithWispInHand,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'wisp_in_hand' } }
            );

            expect(error).toBeUndefined();
            expect(state.fields.hand.player_1!.length).toBe(0);          // Removed from hand
            expect(state.fields.battlefield.player_1!.length).toBe(1);   // Placed on battlefield
            expect(state.fields.graveyard.player_1!.length).toBe(0);     // NOT in graveyard

            const placed = state.fields.battlefield.player_1![0]!;
            expect(placed.id).toBe('wisp_in_hand');
            // counters must be initialized by minion cardType's resolvePlay
            expect(placed.counters).toEqual({
                damageTaken: 0,
                attacksThisTurn: 0,
                summoningSickness: true, // freshly played
            });
        });

        // ── DECLARE_ATTACK / simultaneous combat ────────────────────────────────

        it('rejects an off-turn attack by the idle player (offers none), yet allows the same attack on their turn', () => {
            // P1 is active. P2's Crocolisk is un-sick with attacksThisTurn=0
            // (those only reset on P2's own turn start), so ONLY the active-player
            // guard stands between the idle P2 and a mid-turn attack.
            const offTurn = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, minionBaseState,
                { type: 'DECLARE_ATTACK', playerId: 'player_2', payload: { attackerId: 'crocolisk_p2', defenderId: 'hero_player_1' } }
            );
            expect(offTurn.error).toBeDefined();
            expect(offTurn.error).toContain('not the active player');
            // State unchanged: dispatch returns the input reference and empty delta.
            expect(offTurn.state).toBe(minionBaseState);
            expect(offTurn.delta.length).toBe(0);
            expect(offTurn.state.counters.health.player_1).toBe(30);

            // The idle player is offered no attacks at all.
            const p2Actions = availableActions(hearthstoneDsl, minionBaseState, 'player_2');
            expect(p2Actions.some(a => a.type === 'DECLARE_ATTACK')).toBe(false);

            // On P2's OWN turn the identical attack is legal and lands.
            const p2Turn: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...minionBaseState,
                counters: { ...minionBaseState.counters, active_player: 'player_2' },
                turnState: { ...minionBaseState.turnState, activePlayerId: 'player_2' },
            };
            const onTurn = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, p2Turn,
                { type: 'DECLARE_ATTACK', playerId: 'player_2', payload: { attackerId: 'crocolisk_p2', defenderId: 'hero_player_1' } }
            );
            expect(onTurn.error).toBeUndefined();
            expect(onTurn.state.counters.health.player_1).toBe(28); // Crocolisk (2 atk) hit the hero

            // Symmetrically, P2 is now the one offered attacks.
            const p2ActionsOnTurn = availableActions(hearthstoneDsl, p2Turn, 'player_2');
            expect(p2ActionsOnTurn.some(a => a.type === 'DECLARE_ATTACK')).toBe(true);
        });

        it('should apply damage to both minions simultaneously (Wisp attacks Crocolisk)', () => {
            // Wisp (1/1) attacks Crocolisk (2/3):
            //   Wisp deals 1 damage → Crocolisk gets damageTaken = 1 (survives, baseHealth=3)
            //   Crocolisk deals 2 damage → Wisp gets damageTaken = 2 (dies via SBA, baseHealth=1)
            const { state, delta, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, minionBaseState,
                { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attackerId: 'wisp_p1', defenderId: 'crocolisk_p2' } }
            );

            expect(error).toBeUndefined();

            // Wisp should be destroyed by SBA (1 attack kills a 1/1)
            expect(state.fields.battlefield.player_1!.length).toBe(0);
            expect(state.fields.graveyard.player_1!.length).toBe(1);
            expect(state.fields.graveyard.player_1![0]!.id).toBe('wisp_p1');

            // Crocolisk survives with 1 damage taken (1 < 3 baseHealth)
            expect(state.fields.battlefield.player_2!.length).toBe(1);
            const croc = state.fields.battlefield.player_2![0]!;
            expect(croc.counters?.damageTaken).toBe(1);

            // Delta should include the two simultaneous damage events and the DESTROY_ENTITY
            expect(delta.some(d => d.type === 'DAMAGE_TARGET' && d.payload?.targetId === 'crocolisk_p2')).toBe(true);
            expect(delta.some(d => d.type === 'DAMAGE_TARGET' && d.payload?.targetId === 'wisp_p1')).toBe(true);
            expect(delta.some(d => d.type === 'DESTROY_ENTITY' && d.payload?.entityId === 'wisp_p1')).toBe(true);
        });

        it('should destroy both minions in a lethal trade (1/1 vs 1/1)', () => {
            const wisp2: HSCardInstance = {
                id: 'wisp_p2',
                entityId: 'wisp',
                name: 'Wisp',
                cost: 0,
                type: 'minion',
                baseHealth: 1,
                baseAttack: 1,
                counters: { damageTaken: 0, attacksThisTurn: 0, summoningSickness: false },
            };

            const mirrorState: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...minionBaseState,
                fields: {
                    ...minionBaseState.fields,
                    battlefield: { player_1: [wisp_p1], player_2: [wisp2] },
                },
            };

            const { state, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, mirrorState,
                { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attackerId: 'wisp_p1', defenderId: 'wisp_p2' } }
            );

            expect(error).toBeUndefined();

            // Both Wisps die simultaneously — neither survives on the battlefield
            expect(state.fields.battlefield.player_1!.length).toBe(0);
            expect(state.fields.battlefield.player_2!.length).toBe(0);
            expect(state.fields.graveyard.player_1!.length).toBe(1);
            expect(state.fields.graveyard.player_2!.length).toBe(1);
        });

        it('should attack hero directly without retaliation', () => {
            const { state, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, minionBaseState,
                { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attackerId: 'wisp_p1', defenderId: 'hero_player_2' } }
            );

            expect(error).toBeUndefined();
            expect(state.counters.health.player_2).toBe(29); // Hero takes 1 damage from Wisp
            // Wisp should NOT take damage (heroes don't retaliate)
            expect(state.fields.battlefield.player_1!.length).toBe(1);
            expect(state.fields.battlefield.player_1![0]!.counters?.damageTaken).toBe(0);
        });

        // ── Fireball kills a minion via SBA ─────────────────────────────────────

        it('should destroy a minion killed by a spell via State-Based Actions', () => {
            // Fireball deals 6 damage to a Crocolisk (2/3). damageTaken=6 >= baseHealth=3
            // → onStateSettled detects death → DESTROY_ENTITY is enqueued and resolved
            const fireballInHand: HSCardInstance = {
                id: 'fireball_in_hand',
                entityId: 'fireball',
                name: 'Fireball',
                cost: 4,
                type: 'spell',
            };

            const stateWithFireball: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...minionBaseState,
                fields: {
                    ...minionBaseState.fields,
                    hand: { player_1: [fireballInHand], player_2: [] },
                },
            };

            const { state, delta, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithFireball,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'fireball_in_hand', targetId: 'crocolisk_p2' } }
            );

            expect(error).toBeUndefined();
            // Crocolisk should be destroyed (6 damage > 3 baseHealth)
            expect(state.fields.battlefield.player_2!.length).toBe(0);
            expect(state.fields.graveyard.player_2!.length).toBe(1);
            // Delta should contain DESTROY_ENTITY from SBA check
            expect(delta.some(d => d.type === 'DESTROY_ENTITY' && d.payload?.entityId === 'crocolisk_p2')).toBe(true);
        });

        // ── Attack validation ───────────────────────────────────────────────────

        it('should reject DECLARE_ATTACK from a minion with summoning sickness', () => {
            const sickWisp: HSCardInstance = {
                ...wisp_p1,
                counters: { damageTaken: 0, attacksThisTurn: 0, summoningSickness: true },
            };
            const stateWithSick: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...minionBaseState,
                fields: { ...minionBaseState.fields, battlefield: { player_1: [sickWisp], player_2: [crocolisk_p2] } },
            };

            const result = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithSick,
                { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attackerId: 'wisp_p1', defenderId: 'crocolisk_p2' } }
            );

            expect(result.error).toContain('summoning sickness');
        });

        it('should reject DECLARE_ATTACK from a minion that already attacked this turn', () => {
            const exhaustedWisp: HSCardInstance = {
                ...wisp_p1,
                counters: { damageTaken: 0, attacksThisTurn: 1, summoningSickness: false },
            };
            const stateWithExhausted: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...minionBaseState,
                fields: { ...minionBaseState.fields, battlefield: { player_1: [exhaustedWisp], player_2: [crocolisk_p2] } },
            };

            const result = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithExhausted,
                { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attackerId: 'wisp_p1', defenderId: 'crocolisk_p2' } }
            );

            expect(result.error).toContain('already attacked');
        });

        it('should clear summoning sickness at the start of the owning player\'s turn', () => {
            const freshWisp: HSCardInstance = {
                id: 'fresh_wisp',
                entityId: 'wisp',
                name: 'Wisp',
                cost: 0,
                type: 'minion',
                baseHealth: 1,
                baseAttack: 1,
                counters: { damageTaken: 0, attacksThisTurn: 0, summoningSickness: true },
            };

            // We are currently player_1's turn. End the turn and start player_2's turn,
            // then end that turn to get back to player_1 — fresh_wisp should be ready.
            const stateWithFreshWisp: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...minionBaseState,
                fields: {
                    ...minionBaseState.fields,
                    battlefield: { player_1: [freshWisp], player_2: [] },
                },
            };

            let state = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithFreshWisp, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' }
            ).state;
            state = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, state, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_2' }
            ).state;

            expect(state.turnState.activePlayerId).toBe('player_1');
            const wisp = state.fields.battlefield.player_1![0]!;
            expect(wisp.counters?.summoningSickness).toBe(false);
            expect(wisp.counters?.attacksThisTurn).toBe(0);
        });
    });

    describe('Hearthstone — Modifiers, Buffs and Auras', () => {
        const wisp_p1: HSCardInstance = {
            id: 'wisp_p1',
            entityId: 'wisp',
            name: 'Wisp',
            cost: 0,
            type: 'minion',
            baseHealth: 1,
            baseAttack: 1,
            counters: { damageTaken: 0, attacksThisTurn: 0, summoningSickness: false },
        };

        const baseModifiersState: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
            players: ['player_1', 'player_2'],
            counters: {
                health:             { player_1: 30, player_2: 30 },
                armor:              { player_1: 0,  player_2: 0  },
                mana:               { player_1: 10, player_2: 0  },
                max_mana:           { player_1: 10, player_2: 0  },
                fatigue:            { player_1: 0,  player_2: 0  },
                active_player:      'player_1',
                end_turn_requested: false,
                game_over:          false,
                winner:             '',
                hero_power:         { player_1: '', player_2: '' },
                hero_power_used:    { player_1: false, player_2: false },
                hero_attacks_this_turn: { player_1: 0, player_2: 0 },
                hero_frozen:        { player_1: false, player_2: false },
                hero_frozen_this_turn: { player_1: false, player_2: false },
                entity_seq:         0,
            },
            fields: {
                deck:        { player_1: [], player_2: [] },
                hand:        { player_1: [], player_2: [] },
                battlefield: { player_1: [wisp_p1], player_2: [] },
                graveyard:   { player_1: [], player_2: [] },
                removed:     { player_1: [], player_2: [] },
                weapon:      { player_1: [], player_2: [] },
                hero_power:  { player_1: [], player_2: [] },
                secret_zone: { player_1: [], player_2: [] },
                hero: {
                    player_1: [{ id: 'hero_player_1', entityId: 'hero', name: 'Hero player_1' }],
                    player_2: [{ id: 'hero_player_2', entityId: 'hero', name: 'Hero player_2' }],
                },
                pending_choices: [],
            },
            turnState: {
                activePlayerId:   'player_1',
                turnId:           'standard_turn',
                phaseId:          'main',
                turnNumber:       1,
                playerTurnCounts: { player_1: 0, player_2: 0 },
            },
            effects: [],
            seed:  'test-seed',
            nonce: 0,
        };

        it('should apply Blessing of Might to a minion, increasing its attack', () => {
            const mightInHand: HSCardInstance = {
                id: 'might_hand',
                entityId: 'blessing_of_might',
                name: 'Blessing of Might',
                cost: 1,
                type: 'spell'
            };

            const stateWithMight: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...baseModifiersState,
                fields: {
                    ...baseModifiersState.fields,
                    hand: { player_1: [mightInHand], player_2: [] }
                }
            };

            // Play Blessing of Might on wisp_p1
            const { state, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithMight,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'might_hand', targetId: 'wisp_p1' } }
            );

            expect(error).toBeUndefined();
            // Verify effects array has one active modifier
            const mods = state.effects!.filter(e => e.kind === 'modifier');
            expect(mods.length).toBe(1);
            expect(mods[0]!.key).toBe('blessing_of_might_buff');
            expect(mods[0]!.targetId).toBe('wisp_p1');

            // Verify Wisp's calculated attack is now 4 (1 base + 3 buff)
            const wisp = state.fields.battlefield.player_1![0]!;
            const calculatedAttack = calculateAttack(state, wisp);
            expect(calculatedAttack).toBe(4);

            // Verify health remains unchanged (1)
            const calculatedHealthVal = calculateHealth(state, wisp);
            expect(calculatedHealthVal).toBe(1);
        });

        it('should sweep and remove single-target modifiers when the target minion is destroyed', () => {
            const wispWithBuff: HSCardInstance = { ...wisp_p1 };
            const stateWithMight: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...baseModifiersState,
                fields: {
                    ...baseModifiersState.fields,
                    battlefield: { player_1: [wispWithBuff], player_2: [] }
                },
                effects: [{
                    instanceId: 'might_buff_1',
                    sourceInstanceId: 'might_spell_inst',
                    sourceTemplateId: 'blessing_of_might',
                    kind: 'modifier',
                    key: 'blessing_of_might_buff',
                    order: 20,
                    targetId: 'wisp_p1'
                }]
            };

            // Wisp should have 4 attack initially
            expect(calculateAttack(stateWithMight, wispWithBuff)).toBe(4);

            // Destroy the Wisp (SBA or direct damage will settle and sweep it)
            // Let's dispatch a Fireball on wisp_p1 (deals 6 damage, which exceeds 1 health)
            const fireballInHand: HSCardInstance = {
                id: 'fireball_inst',
                entityId: 'fireball',
                name: 'Fireball',
                cost: 4,
                type: 'spell'
            };
            const stateWithFireball: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...stateWithMight,
                fields: {
                    ...stateWithMight.fields,
                    hand: { player_1: [fireballInHand], player_2: [] }
                }
            };

            const { state: nextState, delta, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithFireball,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'fireball_inst', targetId: 'wisp_p1' } }
            );

            expect(error).toBeUndefined();
            // Verify Wisp is destroyed and moved to graveyard
            expect(nextState.fields.battlefield.player_1!.length).toBe(0);
            expect(nextState.fields.graveyard.player_1!.length).toBe(2); // Wisp and Fireball
            expect(nextState.fields.graveyard.player_1!.some(c => c.id === 'wisp_p1')).toBe(true);

            // Verify delta contains REMOVE_EFFECT from garbage collection
            expect(delta.some(d => d.type === 'REMOVE_EFFECT' && d.payload?.instanceId === 'might_buff_1')).toBe(true);

            // Verify the effects array has been cleared of the buff
            expect(nextState.effects!.filter(e => e.kind === 'modifier').length).toBe(0);
        });

        it('should dynamically apply Raid Leader +1 Attack aura to other friendly minions and expire it if Raid Leader is destroyed', () => {
            const raidLeaderInHand: HSCardInstance = {
                id: 'raid_leader_inst',
                entityId: 'raid_leader',
                name: 'Raid Leader',
                cost: 3,
                type: 'minion',
                baseHealth: 2,
                baseAttack: 2
            };

            const stateWithRaidLeader: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...baseModifiersState,
                fields: {
                    ...baseModifiersState.fields,
                    hand: { player_1: [raidLeaderInHand], player_2: [] }
                }
            };

            // Play Raid Leader
            let { state, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithRaidLeader,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'raid_leader_inst' } }
            );

            expect(error).toBeUndefined();
            // Battlefield now contains Wisp and Raid Leader
            expect(state.fields.battlefield.player_1!.length).toBe(2);
            const auras = state.effects!.filter(e => e.kind === 'modifier');
            expect(auras.length).toBe(1);
            expect(auras[0]!.key).toBe('raid_leader_aura');

            const wisp = state.fields.battlefield.player_1!.find(m => m.id === 'wisp_p1')!;
            const leader = state.fields.battlefield.player_1!.find(m => m.id === 'raid_leader_inst')!;

            // Verify Wisp's calculated attack is now 2 (1 base + 1 aura)
            expect(calculateAttack(state, wisp)).toBe(2);
            // Verify Raid Leader's attack remains 2 (cannot target itself)
            expect(calculateAttack(state, leader)).toBe(2);

            // Destroy Raid Leader via Fireball to check if the aura expires and is removed
            const fireballInHand: HSCardInstance = {
                id: 'fb_inst',
                entityId: 'fireball',
                name: 'Fireball',
                cost: 4,
                type: 'spell'
            };
            const stateWithFireball: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...state,
                fields: {
                    ...state.fields,
                    hand: { player_1: [fireballInHand], player_2: [] }
                }
            };

            const result = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithFireball,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'fb_inst', targetId: 'raid_leader_inst' } }
            );

            expect(result.error).toBeUndefined();
            // Raid Leader is dead, only Wisp remains
            expect(result.state.fields.battlefield.player_1!.length).toBe(1);
            expect(result.state.fields.battlefield.player_1![0]!.id).toBe('wisp_p1');

            // Verify REMOVE_EFFECT was enqueued and executed for the expired aura
            expect(result.delta.some(d => d.type === 'REMOVE_EFFECT' && d.payload?.instanceId === 'raid_leader_aura_raid_leader_inst')).toBe(true);

            // Verify effects array is empty
            expect(result.state.effects!.filter(e => e.kind === 'modifier').length).toBe(0);

            // Verify Wisp's attack went back down to 1
            expect(calculateAttack(result.state, result.state.fields.battlefield.player_1![0]!)).toBe(1);
        });

        it('should apply Stormwind Champion aura (+1/+1 to other minions) and remove it when destroyed', () => {
            const championInHand: HSCardInstance = {
                id: 'champ_inst',
                entityId: 'stormwind_champion',
                name: 'Stormwind Champion',
                cost: 7,
                type: 'minion',
                baseHealth: 6,
                baseAttack: 6
            };
            const stateWithChamp: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...baseModifiersState,
                fields: {
                    ...baseModifiersState.fields,
                    hand: { player_1: [championInHand], player_2: [] }
                }
            };

            let { state, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithChamp,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'champ_inst' } }
            );

            expect(error).toBeUndefined();
            const wisp = state.fields.battlefield.player_1!.find(m => m.id === 'wisp_p1')!;
            const champ = state.fields.battlefield.player_1!.find(m => m.id === 'champ_inst')!;

            // Verify Wisp has +1/+1 (calculated: 2 attack, 2 health)
            expect(calculateAttack(state, wisp)).toBe(2);
            expect(calculateHealth(state, wisp)).toBe(2);

            // Verify Stormwind Champion has 6/6 (doesn't buff itself)
            expect(calculateAttack(state, champ)).toBe(6);
            expect(calculateHealth(state, champ)).toBe(6);

            // Destroy Stormwind Champion legitimately: Fireball (6) is lethal to its
            // 6 health, so the engine destroys it via onStateSettled. DESTROY_ENTITY is
            // internal-only and can no longer be dispatched directly.
            const fireballInHand: HSCardInstance = {
                id: 'fb_inst', entityId: 'fireball', name: 'Fireball', cost: 4, type: 'spell'
            };
            const stateWithFireball: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...state,
                counters: { ...state.counters, mana: { ...state.counters.mana, player_1: 4 } },
                fields: { ...state.fields, hand: { player_1: [fireballInHand], player_2: [] } }
            };
            const result = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithFireball,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'fb_inst', targetId: 'champ_inst' } }
            );

            expect(result.error).toBeUndefined();
            // Champion destroyed; only Wisp remains on the battlefield.
            expect(result.state.fields.battlefield.player_1!.map(m => m.id)).toEqual(['wisp_p1']);

            // Wisp should revert to 1/1
            const nextWisp = result.state.fields.battlefield.player_1![0]!;
            expect(calculateAttack(result.state, nextWisp)).toBe(1);
            expect(calculateHealth(result.state, nextWisp)).toBe(1);
        });

        it('should apply Power Word: Shield (+2 health) and draw a card', () => {
            const shieldInHand: HSCardInstance = {
                id: 'shield_inst',
                entityId: 'power_word_shield',
                name: 'Power Word: Shield',
                cost: 1,
                type: 'spell'
            };
            const deckCard: HSCardInstance = {
                id: 'deck_card',
                entityId: 'wisp',
                name: 'Wisp',
                cost: 0,
                type: 'minion',
                baseHealth: 1,
                baseAttack: 1
            };
            const stateWithShield: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...baseModifiersState,
                fields: {
                    ...baseModifiersState.fields,
                    hand: { player_1: [shieldInHand], player_2: [] },
                    deck: { player_1: [deckCard], player_2: [] }
                }
            };

            const { state, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithShield,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'shield_inst', targetId: 'wisp_p1' } }
            );

            expect(error).toBeUndefined();
            const wisp = state.fields.battlefield.player_1![0]!;

            // Verify health is now 3 (1 base + 2 buff)
            expect(calculateHealth(state, wisp)).toBe(3);

            // Verify card was drawn to hand
            expect(state.fields.hand.player_1!.length).toBe(1);
            expect(state.fields.hand.player_1![0]!.id).toBe('deck_card');
            expect(state.fields.deck.player_1!.length).toBe(0);
        });

        it('Equality sets Health to 1 without healing: undamaged minion survives, damaged minion dies to the sweep (batched)', () => {
            // Two minions resolve under ONE Equality cast: one already carries
            // damage, one is clean. Equality drops max Health to 1 but does NOT
            // heal, so the damaged minion meets its cap and dies to the
            // state-based death sweep while the clean one survives at 1.
            const damagedWisp: HSCardInstance = {
                id: 'damaged_wisp',
                entityId: 'wisp',
                name: 'Wisp',
                cost: 0,
                type: 'minion',
                baseHealth: 3,
                baseAttack: 1,
                counters: { damageTaken: 1, attacksThisTurn: 0, summoningSickness: false }
            };
            const healthyWisp: HSCardInstance = {
                id: 'healthy_wisp',
                entityId: 'wisp',
                name: 'Wisp',
                cost: 0,
                type: 'minion',
                baseHealth: 3,
                baseAttack: 1,
                counters: { damageTaken: 0, attacksThisTurn: 0, summoningSickness: false }
            };
            const equalityInHand: HSCardInstance = {
                id: 'equality_inst',
                entityId: 'equality',
                name: 'Equality',
                cost: 2,
                type: 'spell'
            };
            const stateWithEquality: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...baseModifiersState,
                fields: {
                    ...baseModifiersState.fields,
                    hand: { player_1: [equalityInHand], player_2: [] },
                    battlefield: { player_1: [damagedWisp, healthyWisp], player_2: [] }
                }
            };

            const { state, error } = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, stateWithEquality,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'equality_inst' } }
            );

            expect(error).toBeUndefined();
            const board = state.fields.battlefield.player_1!;

            // Damaged minion died to the death sweep (1 damage >= new max Health 1).
            expect(board.find(m => m.id === 'damaged_wisp')).toBeUndefined();
            expect(state.fields.graveyard.player_1!.some(m => m.id === 'damaged_wisp')).toBe(true);

            // Undamaged minion survives, now capped at 1 Health with no damage.
            const survivor = board.find(m => m.id === 'healthy_wisp')!;
            expect(survivor).toBeDefined();
            expect(calculateHealth(state, survivor)).toBe(1);
            expect(survivor.counters?.damageTaken ?? 0).toBe(0);
        });

        it('should resolve modifier layering and play order timestamps correctly', () => {
            const shieldCard: HSCardInstance = { id: 'shield_spell', entityId: 'power_word_shield', name: 'PW:S', cost: 1, type: 'spell' };
            const equalityCard: HSCardInstance = { id: 'equality_spell', entityId: 'equality', name: 'Equality', cost: 2, type: 'spell' };
            
            // Setup 1: PW:S first, then Equality on a minion
            const state1: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...baseModifiersState,
                fields: {
                    ...baseModifiersState.fields,
                    hand: { player_1: [shieldCard, equalityCard], player_2: [] }
                }
            };

            // Play PW:S
            let step = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, state1,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'shield_spell', targetId: 'wisp_p1' } }
            ).state;

            // Play Equality
            let step2 = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, step,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'equality_spell' } }
            ).state;

            // Health should be 1 (Equality overrides PW:S because they are in the same layer and Equality has a later timestamp)
            let wisp = step2.fields.battlefield.player_1![0]!;
            expect(calculateHealth(step2, wisp)).toBe(1);

            // Setup 2: Equality first, then PW:S
            const state2: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...baseModifiersState,
                fields: {
                    ...baseModifiersState.fields,
                    hand: { player_1: [equalityCard, shieldCard], player_2: [] }
                }
            };

            // Play Equality
            step = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, state2,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'equality_spell' } }
            ).state;

            // Play PW:S
            step2 = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, step,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'shield_spell', targetId: 'wisp_p1' } }
            ).state;

            // Health should be 3 (Equality sets base to 1 in layer 10, then PW:S adds +2 in layer 10 with a later timestamp)
            wisp = step2.fields.battlefield.player_1![0]!;
            expect(calculateHealth(step2, wisp)).toBe(3);

            // Setup 3: Equality + active Stormwind Champion (Aura)
            const champ: HSCardInstance = {
                id: 'champ_on_board',
                entityId: 'stormwind_champion',
                name: 'Stormwind Champion',
                cost: 7,
                type: 'minion',
                baseHealth: 6,
                baseAttack: 6,
                counters: { damageTaken: 0, attacksThisTurn: 0, summoningSickness: false }
            };
            const state3: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> = {
                ...baseModifiersState,
                fields: {
                    ...baseModifiersState.fields,
                    hand: { player_1: [equalityCard], player_2: [] },
                    // Have Stormwind Champion on board alongside Wisp
                    battlefield: { player_1: [wisp_p1, champ], player_2: [] }
                },
                // Add stormwind champion aura manually to represent the active minion
                effects: [{
                    instanceId: 'champ_aura_1',
                    sourceInstanceId: 'champ_on_board',
                    sourceTemplateId: 'stormwind_champion',
                    kind: 'modifier',
                    key: 'stormwind_champion_aura',
                    order: 20
                }]
            };

            // Play Equality
            step = dispatch<HSCounters, HSFields, HSCardDef, HSEntityDef>(
                hearthstoneDsl, state3,
                { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'equality_spell' } }
            ).state;

            // Wisp health should be 2:
            // Layer 10 (Equality) sets health to 1.
            // Layer 20 (Stormwind Champion aura) adds +1 health.
            // Result is 2 health, even though Equality was played *after* Stormwind Champion entered.
            const wispAfterEquality = step.fields.battlefield.player_1!.find(m => m.id === 'wisp_p1')!;
            expect(calculateHealth(step, wispAfterEquality)).toBe(2);
        });

    });

});

// ─── Replacement provenance is stamped without mutating inputs ──────────────────

describe('replacement provenance purity', () => {
    // Minimal DSL: PING enqueues BLOCKED — deliberately a shared, module-level
    // object — and replaceAction replaces BLOCKED. The engine must stamp the
    // provenance on the DELTA COPY, never on the enqueued/caller-owned object
    // (dispatch inputs and DSL-returned actions are not the engine's to mutate).
    const blocked: GameAction = { type: 'BLOCKED', payload: {} };
    const dsl: GameDefinition<Record<string, any>, Record<string, any>, { id: string }, { id: string }> = {
        counters: [], fields: [],
        phases: { p: { id: 'p', name: 'P', shouldAdvance: () => false } },
        turns: { t: { id: 't', name: 'T', phases: ['p'] } },
        gameActions: {
            PING: { id: 'PING', execute: () => [blocked] },
            BLOCKED: { id: 'BLOCKED', execute: () => { throw new Error('should have been replaced'); } },
        },
        replaceAction: (_s, a) => a.type === 'BLOCKED' ? { actions: [], effectId: 'eff_1' } : null,
    };

    it('stamps meta on the delta entry, leaving the original action object untouched', () => {
        const state = settleState(dsl, createGameState(dsl, 'prov-seed')).state;
        const res = dispatch(dsl, state, { type: 'PING' });
        expect(res.error).toBeUndefined();

        const entry = res.delta.find(a => a.type === 'BLOCKED')!;
        expect(entry.meta?.replacedByEffect).toBe('eff_1'); // provenance recorded…
        expect(entry).not.toBe(blocked);                    // …on a copy,
        expect(blocked.meta).toBeUndefined();               // never on the input.
    });
});

// ─── Internal guard failure fizzles (raced effects are events, not bugs) ────────

describe('internal guard failure fizzles instead of throwing', () => {
    // GO enqueues RACED (whose guard always rejects — standing in for "an earlier
    // action in the batch removed my target") followed by AFTER. The dispatch must
    // survive: RACED is logged as a fizzled attempt with the guard's reason, its
    // effect never runs, and AFTER still executes.
    const dsl: GameDefinition<Record<string, any>, Record<string, any>, { id: string }, { id: string }> = {
        counters: [{ id: 'n', name: 'N', type: 'number', initialValue: 0, perPlayer: false }],
        fields: [],
        phases: { p: { id: 'p', name: 'P', shouldAdvance: () => false } },
        turns: { t: { id: 't', name: 'T', phases: ['p'] } },
        gameActions: {
            GO: { id: 'GO', execute: () => [{ type: 'RACED', payload: {} }, { type: 'AFTER', payload: {} }] },
            RACED: {
                id: 'RACED',
                guard: () => 'target vanished',
                execute: () => [modifyCounter({ counterId: 'n', operation: 'add', value: 100 })],
            },
            AFTER: { id: 'AFTER', execute: () => [modifyCounter({ counterId: 'n', operation: 'add', value: 1 })] },
        },
    };

    it('marks the entry meta.fizzled with the reason, skips its effect, and continues the batch', () => {
        const state = settleState(dsl, createGameState(dsl, 'fizzle-seed')).state;
        const res = dispatch(dsl, state, { type: 'GO' });
        expect(res.error).toBeUndefined();

        const raced = res.delta.find(a => a.type === 'RACED')!;
        expect(raced.meta?.fizzled).toBe('target vanished'); // attempt journaled with reason
        expect(res.state.counters.n).toBe(1);                // AFTER ran; RACED's effect did not
    });
});

describe('drain-loop runaway protection', () => {
    it('an action that re-enqueues itself trips the drain bound instead of hanging', () => {
        const loopDsl = {
            counters: [], fields: [],
            phases: { main: { id: 'main', name: 'Main', shouldAdvance: () => false } },
            turns: { t: { id: 't', name: 'T', phases: ['main'] } },
            gameActions: {
                LOOP: { id: 'LOOP', execute: () => [{ type: 'LOOP', payload: {} }] },
            },
        };
        const raw = createGameState(loopDsl as never, 'loop-seed', 2);
        const settled = settleState(loopDsl as never, raw).state;
        expect(() => dispatch(loopDsl as never, settled, { type: 'LOOP', playerId: 'player_1' }))
            .toThrow(/drain exceeded/i);
    });
});

describe('the setup→play gate and onExit timing', () => {
    it('onExit actions resolve within the DECLARING phase (pre-advance state)', () => {
        const miniDsl = {
            counters: [{ id: 'exit_phase', name: 'Exit Phase', type: 'string', initialValue: '', perPlayer: false }],
            fields: [],
            phases: {
                a: { id: 'a', name: 'A', shouldAdvance: () => false, onExit: () => [{ type: 'RECORD_PHASE' }] },
                b: { id: 'b', name: 'B', shouldAdvance: () => false },
            },
            turns: { t: { id: 't', name: 'T', phases: ['a', 'b'] } },
            gameActions: {
                RECORD_PHASE: {
                    id: 'RECORD_PHASE',
                    execute: (state: GameState<any, any, any, any>) =>
                        [modifyCounter({ counterId: 'exit_phase', operation: 'set', value: state.turnState.phaseId! })],
                },
            },
            initialTurnId: 't',
        } as unknown as GameDefinition<any, any, any, any>;

        const s0 = settleState(miniDsl, createGameState(miniDsl, 'exit-x', 2)).state;
        expect(s0.turnState.phaseId).toBe('a');
        const r = dispatch(miniDsl, s0, { type: 'MOVE_TO_NEXT_PHASE' });
        expect(r.state.turnState.phaseId).toBe('b');
        // The exit action saw phase 'a' — it belongs to the phase that declared it.
        expect(r.state.counters.exit_phase).toBe('a');
    });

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
