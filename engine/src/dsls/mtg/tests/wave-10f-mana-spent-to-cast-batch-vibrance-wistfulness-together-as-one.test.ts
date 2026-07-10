// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10f mana-spent-to-cast batch (Vibrance, Wistfulness, Together as One)', () => {
    /** Resolve the stack + auto-order same-controller triggers, routing card
     *  choices through onChoice. Mirrors the Wave 10c driver. */
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc) {
                if (pc.entityId === 'order_triggers') {
                    const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                    s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                    continue;
                }
                const next = onChoice(s, pc);
                if (next) { s = next; continue; }
            }
            if (s.fields.stack.length > 0) {
                s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state;
                continue;
            }
            break;
        }
        return s;
    }

    it('Vibrance: {R}{R} spent → deal 3 damage; green mode does not fire', () => {
        let s = makeState({
            floating: { player_1: 'RRRRR', player_2: '' }, // 3 generic + 2 hybrid, all R
            hand: { player_1: [mtgCard('vib', 'vibrance')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vib' }).state;
        expect(s.fields.stack[0]!.counters!.pipsSpent).toBe('RRRRR');
        s = drive(s, (st, pc) => pc.entityId === 'vibrance_blaze'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state : null);
        expect(s.counters.health.player_2).toBe(17); // 20 - 3
        // Green mode never fired: no land fetch happened (hand still just the creature-gone state).
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'vib')).toBe(true);
    });

    it('Vibrance: {G}{G} spent → search a land to hand and gain 2 life', () => {
        let s = makeState({
            floating: { player_1: 'GGGGG', player_2: '' },
            hand: { player_1: [mtgCard('vib', 'vibrance')], player_2: [] },
            deck: { player_1: [mtgCard('land', 'forest'), mtgCard('x', 'shock')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vib' }).state;
        s = drive(s, (st, pc) => pc.entityId === 'vibrance_fetch'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'land' } }).state : null);
        expect(handIds(s, 'player_1')).toContain('land');
        expect(s.counters.health.player_1).toBe(22); // gained 2
    });

    it('Wistfulness: {U}{U} spent → draw two, discard one; {G}{G} not paid so no exile', () => {
        let s = makeState({
            floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('wis', 'wistfulness')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'shock'), mtgCard('d3', 'forest')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('ench', 'sol_ring')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wis' }).state;
        s = drive(s, (st, pc) => pc.entityId === 'wistfulness_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['d1'] } }).state : null);
        // Drew d1,d2 then discarded d1 → hand has d2; sol_ring still on p2 (G not spent).
        expect(handIds(s, 'player_1')).toContain('d2');
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('d1');
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'ench')).toBe(true);
    });

    it('Together as One (Converge): X = distinct colors spent drives draw/damage/life', () => {
        let s = makeState({
            floating: { player_1: 'WUBRGC', player_2: '' }, // 6 mana, 5 distinct colors
            hand: { player_1: [mtgCard('tao', 'together_as_one')], player_2: [] },
            deck: { player_1: [mtgCard('a', 'island'), mtgCard('b', 'island'), mtgCard('c', 'island'), mtgCard('d', 'island'), mtgCard('e', 'island'), mtgCard('f', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tao', targets: ['player_1', 'player_2'] }).state;
        expect(s.fields.stack[0]!.counters!.colorsSpent).toBe(5);
        s = drive(s, () => null);
        expect(handIds(s, 'player_1')).toHaveLength(5); // drew X=5
        expect(s.counters.health.player_2).toBe(15); // 20 - 5
        expect(s.counters.health.player_1).toBe(25); // 20 + 5
    });
});
