import { createGameState, getCardBehavior } from '../engine/index.js';
import { hearthstoneDsl, HSCounters, HSFields, HSCardDef, HSEntityDef } from '../dsls/hearthstone/index.js';
import { grandArchiveDsl, GACounters, GAFields, GACardDef, GAEntityDef } from '../dsls/grand-archive/index.js';
import { GameDefinition } from '../engine/types.js';

describe('createGameState', () => {
    describe('Hearthstone', () => {
        it('should initialize a 2-player game, run onSetup, with no side effects from onEnter', () => {
            // createGameState returns the game FULLY SET UP (the DSL's onSetup
            // runs at creation, receiving setupConfig as an argument): heroes
            // seated, The Coin dealt, mulligan choices seeded. The game CLOCK
            // has not started — no onEnter side effects (mana ramp, turn draw
            // are settle/dispatch territory).
            const state = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(hearthstoneDsl, 'test-seed', 2);
            expect(state).toEqual({
                players: ['player_1', 'player_2'],
                counters: {
                    active_player: 'player_1',
                    health: { player_1: 30, player_2: 30 },
                    armor: { player_1: 0, player_2: 0 },
                    mana: { player_1: 0, player_2: 0 },       // no onEnter: no mana ramp
                    max_mana: { player_1: 0, player_2: 0 },
                    fatigue: { player_1: 0, player_2: 0 },
                    end_turn_requested: false,
                    game_over: false,
                    winner: '',
                    hero_power: { player_1: '', player_2: '' },
                    hero_power_used: { player_1: false, player_2: false },
                    hero_attacks_this_turn: { player_1: 0, player_2: 0 },
                    hero_frozen: { player_1: false, player_2: false },
                    hero_frozen_this_turn: { player_1: false, player_2: false },
                    entity_seq: 0
                },
                fields: {
                    deck: { player_1: [], player_2: [] },      // no decks configured
                    hand: {
                        player_1: [],
                        // onSetup deals The Coin to the player on the draw.
                        player_2: [{ id: 'coin_player_2', entityId: 'the_coin', name: 'The Coin', cost: 0, type: 'spell' }],
                    },
                    battlefield: { player_1: [], player_2: [] },
                    graveyard: { player_1: [], player_2: [] },
                    removed: { player_1: [], player_2: [] },
                    weapon: { player_1: [], player_2: [] },
                    hero_power: { player_1: [], player_2: [] },
                    secret_zone: { player_1: [], player_2: [] },
                    hero: {
                        player_1: [{ id: 'hero_player_1', entityId: 'hero', name: 'Hero player_1' }],
                        player_2: [{ id: 'hero_player_2', entityId: 'hero', name: 'Hero player_2' }],
                    },
                    // Pregame mulligan decisions, seeded by onSetup (FIFO).
                    pending_choices: [
                        expect.objectContaining({ id: 'mulligan_opening_player_1', entityId: 'mulligan' }),
                        expect.objectContaining({ id: 'mulligan_opening_player_2', entityId: 'mulligan' }),
                    ]
                },
                turnState: {
                    activePlayerId: 'player_1',
                    turnId: 'standard_turn',
                    phaseId: 'start_of_turn',
                    turnNumber: 0,
                    playerTurnCounts: { player_1: 0, player_2: 0 }
                },
                effects: [],
                seed: expect.any(String),
                nonce: 0
            });
        });
    });

    describe('Grand Archive', () => {
        it('should initialize a 2-player game with no onEnter side effects', () => {
            const state = createGameState<GACounters, GAFields, GACardDef, GAEntityDef>(grandArchiveDsl, 'test-seed', 2);
            expect(state).toEqual({
                players: ['player_1', 'player_2'],
                counters: {
                    priority: 'player_1',
                    consecutive_passes: 0,
                    entity_seq: 0,
                    game_over: false,
                    winner: '',
                    decked: { player_1: false, player_2: false },
                    materialized_this_turn: { player_1: false, player_2: false },
                    attacks_this_turn: { player_1: 0, player_2: 0 },
                    mage_actions_this_turn: { player_1: 0, player_2: 0 },
                    champion_attacked_this_turn: { player_1: false, player_2: false },
                    champion_dealt_combat_damage_this_turn: { player_1: false, player_2: false },
                    pending_recollection: { player_1: false, player_2: false }
                },
                fields: {
                    main_deck: { player_1: [], player_2: [] },
                    material_deck: { player_1: [], player_2: [] },
                    hand: { player_1: [], player_2: [] },
                    memory: { player_1: [], player_2: [] },
                    graveyard: { player_1: [], player_2: [] },
                    banish: { player_1: [], player_2: [] },
                    field: { player_1: [], player_2: [] },
                    lineage: { player_1: [], player_2: [] },
                    intent: { player_1: [], player_2: [] },
                    stack: [],
                    combat: [],
                    pending_choices: []
                },
                turnState: {
                    activePlayerId: 'player_1',
                    turnId: 'standard_turn',
                    phaseId: 'wake_up',
                    turnNumber: 0,
                    playerTurnCounts: { player_1: 0, player_2: 0 }
                },
                effects: [],
                seed: expect.any(String),
                nonce: 0
            });
        });
    });

    describe('Error handling', () => {
    });
});

describe('getCardBehavior', () => {
    interface TestCardDef {
        id: string;
        name?: string;
        type?: string;
        baseHealth?: number;
        baseAttack?: number;
        validateAttack?: () => boolean;
    }

    it('should correctly merge type behaviors with card-specific properties', () => {
        const testDsl: GameDefinition<any, any, TestCardDef, any> = {
            counters: [],
            fields: [],
            phases: {},
            turns: {},
            gameActions: {},
            cardTypes: {
                minion: {
                    baseHealth: 1,
                    baseAttack: 1,
                    validateAttack: () => true
                }
            },
            cards: {
                wisp: {
                    id: 'wisp',
                    name: 'Wisp',
                    type: 'minion'
                },
                crocolisk: {
                    id: 'crocolisk',
                    name: 'River Crocolisk',
                    type: 'minion',
                    baseHealth: 3,
                    baseAttack: 2
                }
            }
        };

        const wispBehavior = getCardBehavior<any, any, TestCardDef, any>(testDsl, { id: 'w1', entityId: 'wisp' });
        expect(wispBehavior.baseHealth).toBe(1);
        expect(wispBehavior.baseAttack).toBe(1);
        expect(wispBehavior.name).toBe('Wisp');
        expect(typeof wispBehavior.validateAttack).toBe('function');

        const crocBehavior = getCardBehavior<any, any, TestCardDef, any>(testDsl, { id: 'c1', entityId: 'crocolisk' });
        expect(crocBehavior.baseHealth).toBe(3); // card overrides type
        expect(crocBehavior.baseAttack).toBe(2);  // card overrides type
        expect(crocBehavior.name).toBe('River Crocolisk');
        expect(typeof crocBehavior.validateAttack).toBe('function');
    });

    it('should throw if card definition does not exist in dsl', () => {
        const testDsl: GameDefinition<any, any, TestCardDef, any> = {
            counters: [],
            fields: [],
            phases: {},
            turns: {},
            gameActions: {},
            cards: {}
        };
        expect(() => getCardBehavior<any, any, TestCardDef, any>(testDsl, { id: 'w1', entityId: 'wisp' })).toThrow(/Card definition not found/);
    });
});
