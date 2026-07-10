// Per-card oracle test, co-located with the card def.
// Oracle: "Each player chooses a number of lands they control equal to the
// number of lands controlled by the player who controls the fewest, then
// sacrifices the rest. Players discard cards and sacrifice creatures the same way."
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

const lands = (pid: string, s: MState) => (s.fields.battlefield[pid] || []).filter(c => currentTypes(s, c).includes('land'));
const creats = (pid: string, s: MState) => (s.fields.battlefield[pid] || []).filter(c => isCreatureNow(s, c));

/** Cast Balance from p1's hand and resolve, then answer every posted keep
 *  choice by keeping the FIRST `n` eligible ids (rest go). Bounded + checked. */
const resolveBalance = (s0: MState): MState => {
    let s = act(s0, 'CAST_SPELL', 'player_1', { cardId: 'bal' }).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → posts keep choices
    for (let i = 0; i < 12; i++) {
        const pc = s.fields.pending_choices.find(c => c.entityId === 'balance_keep');
        if (!pc) break;
        const chooser = pc.counters!.chooser as string;
        const kind = pc.counters!.kind as string;
        const n = pc.counters!.keep as number;
        const pool = (kind === 'hand'
            ? (s.fields.hand[chooser] || [])
            : (s.fields.battlefield[chooser] || []).filter(c => kind === 'creature' ? isCreatureNow(s, c) : currentTypes(s, c).includes('land'))
        ).map(c => c.id);
        const res = act(s, 'SUBMIT_CHOICE', chooser, { answer: { keep: pool.slice(0, n) } });
        if (res.error) throw new Error(res.error);
        s = res.state;
    }
    return s;
};

describe('Balance', () => {
    it('BATCHED asymmetric board: both players are cut down to the minimum in each category from ONE resolution', () => {
        // p1: 3 lands, 1 creature, hand [bal, h1, h2] (2 after casting Balance).
        // p2: 1 land, 2 creatures, hand [q1] (1).
        // minLands = 1, minCreatures = 1, minHand = 1. Posted choices:
        //   p1 land (keep 1), p2 creature (keep 1), p1 hand (keep 1) — 3 choices,
        //   two choosers, all from the single Balance resolution.
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' }, // {1}{W}
            hand: {
                player_1: [mtgCard('bal', 'balance'), mtgCard('h1', 'shock'), mtgCard('h2', 'shock')],
                player_2: [mtgCard('q1', 'shock')],
            },
            battlefield: {
                player_1: [readyCreature('p1c1', 'hired_claw'),
                    readyCreature('L1', 'forest'), readyCreature('L2', 'forest'), readyCreature('L3', 'forest')],
                player_2: [readyCreature('p2c1', 'hired_claw'), readyCreature('p2c2', 'spectral_sailor'),
                    readyCreature('L4', 'island')],
            },
        });
        s = resolveBalance(s);
        expect(lands('player_1', s)).toHaveLength(1);   // 3 → 1
        expect(lands('player_2', s)).toHaveLength(1);   // already at min
        expect(creats('player_1', s)).toHaveLength(1);  // already at min
        expect(creats('player_2', s)).toHaveLength(1);  // 2 → 1
        expect(s.fields.hand.player_1).toHaveLength(1); // 2 → 1
        expect(s.fields.hand.player_2).toHaveLength(1); // already at min
        // The sacrificed lands / discarded cards are in the graveyard, dead creatures too.
        expect(s.fields.graveyard.player_1!.length).toBeGreaterThanOrEqual(3); // 2 lands + 1 discard (+ Balance itself)
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'p2c1' || c.id === 'p2c2')).toBe(true);
    });

    it('no player exceeds the minimum in any category → nobody loses anything (empty batch)', () => {
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('bal', 'balance')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('L1', 'forest'), readyCreature('c1', 'hired_claw')],
                player_2: [readyCreature('L2', 'island'), readyCreature('c2', 'hired_claw')],
            },
        });
        s = resolveBalance(s);
        expect(s.fields.pending_choices).toHaveLength(0);     // no keep choices were posted
        expect(lands('player_1', s)).toHaveLength(1);
        expect(lands('player_2', s)).toHaveLength(1);
        expect(creats('player_1', s)).toHaveLength(1);
        expect(creats('player_2', s)).toHaveLength(1);
    });

    it('lands only: the caster with more lands sacrifices down to the opponent count', () => {
        // p1 has 2 lands, p2 has 0. minLands = 0 → p1 sacrifices BOTH lands.
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('bal', 'balance')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('L1', 'forest'), readyCreature('L2', 'forest')],
                player_2: [],
            },
        });
        s = resolveBalance(s);
        expect(lands('player_1', s)).toHaveLength(0); // 2 → 0 (opponent controls the fewest: zero)
        expect(s.fields.graveyard.player_1!.filter(c => c.id === 'L1' || c.id === 'L2')).toHaveLength(2);
    });

    it('the keep choice enumerates C(pool, n) combinations for the seat surface', () => {
        // Build a state where p1 must keep exactly 1 of 3 lands; enumeration
        // should offer all three single-card keep answers.
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('bal', 'balance')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('L1', 'forest'), readyCreature('L2', 'forest'), readyCreature('L3', 'forest')],
                player_2: [readyCreature('L4', 'island')],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bal' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const pc = s.fields.pending_choices.find(c => c.entityId === 'balance_keep' && c.counters!.kind === 'land')!;
        expect(pc).toBeDefined();
        const def = mtgDsl.cards!['balance_keep'] as MtgCardDef;
        const answers = def.enumerateAnswers!(s, pc, 'player_1') as { keep: string[] }[];
        expect(answers).toHaveLength(3); // C(3,1)
        expect(answers.every(a => a.keep.length === 1)).toBe(true);
        expect(new Set(answers.map(a => a.keep[0])).size).toBe(3); // each land offered once
    });
});
