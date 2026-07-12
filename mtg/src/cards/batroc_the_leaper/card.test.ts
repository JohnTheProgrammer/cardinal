// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

// Batroc the Leaper — Multikicker {2}; enters with a +1/+1 counter per kick;
// ETB "deals damage equal to his power to each of up to X targets", X = kicks.
describe('Batroc the Leaper — multikicker counters + power-scaled ETB burn', () => {
    const bat = (s: MState) => s.fields.battlefield.player_1!.find(c => c.entityId === 'batroc_the_leaper')!;
    const resolveEnter = (s: MState): MState => {
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // spell resolves → savate trigger onto the stack
        return s;
    };

    it('unkicked: enters a vanilla 2/2 and poses no leap choice (X = 0)', () => {
        let s = makeState({
            floating: { player_1: '1R', player_2: '' },
            hand: { player_1: [mtgCard('bt', 'batroc_the_leaper')], player_2: [] },
            battlefield: { player_2: [readyCreature('v', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt' });
        expect(cast.error).toBeUndefined();
        s = resolveEnter(cast.state);
        s = drainStack(s);
        expect(calculatePower(s, bat(s))).toBe(2);            // no kick counters
        expect(bat(s).counters!.plus1 ?? 0).toBe(0); // no kick counters added
        expect(s.fields.pending_choices).toHaveLength(0);    // savate handle returned [] at X=0
        expect(s.counters.health.player_2).toBe(20);
    });

    it('kicked once: enters a 3/3 and burns one target for 3', () => {
        let s = makeState({
            floating: { player_1: '111R', player_2: '' }, // {1}{R} + {2} kicker
            hand: { player_1: [mtgCard('bt', 'batroc_the_leaper')], player_2: [] },
            battlefield: { player_2: [readyCreature('v', 'sheoldred')] }, // 4/5 survives 3
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', x: 1 });
        expect(cast.error).toBeUndefined();
        s = resolveEnter(cast.state);
        expect(calculatePower(s, bat(s))).toBe(3);            // 2/2 + one +1/+1
        s = drainStack(s, (st, pc) => pc.entityId === 'batroc_the_leaper_leap'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: ['v'] } }).state : null);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'v')!.counters!.damage).toBe(3);
    });

    it('"up to X": kicked twice may still choose FEWER targets (one, or none)', () => {
        let s = makeState({
            floating: { player_1: '11111R', player_2: '' }, // {1}{R} + {2}{2}
            hand: { player_1: [mtgCard('bt', 'batroc_the_leaper')], player_2: [] },
            battlefield: { player_2: [readyCreature('v', 'sheoldred')] },
        });
        s = resolveEnter(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', x: 2 }).state);
        expect(calculatePower(s, bat(s))).toBe(4); // enters 4/4
        // One target of the up-to-two: only that creature is dealt 4.
        s = drainStack(s, (st, pc) => pc.entityId === 'batroc_the_leaper_leap'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: ['v'] } }).state : null);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'v')!.counters!.damage).toBe(4);
        expect(s.counters.health.player_2).toBe(20); // the face was NOT chosen
    });

    it('decline arm: choosing { targets: null } deals no damage', () => {
        let s = makeState({
            floating: { player_1: '111R', player_2: '' },
            hand: { player_1: [mtgCard('bt', 'batroc_the_leaper')], player_2: [] },
            battlefield: { player_2: [readyCreature('v', 'sheoldred')] },
        });
        s = resolveEnter(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', x: 1 }).state);
        s = drainStack(s, (st, pc) => pc.entityId === 'batroc_the_leaper_leap'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: null } }).state : null);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'v')!.counters!.damage).toBe(0);
        expect(s.counters.health.player_2).toBe(20);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('too many targets is rejected (cap is X)', () => {
        let s = makeState({
            floating: { player_1: '111R', player_2: '' },
            hand: { player_1: [mtgCard('bt', 'batroc_the_leaper')], player_2: [] },
            battlefield: { player_2: [readyCreature('v1', 'grizzly_bears'), readyCreature('v2', 'grizzly_bears')] },
        });
        s = resolveEnter(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', x: 1 }).state);
        s = drainStack(s); // stop at the leap choice
        const pc = s.fields.pending_choices[0]!;
        expect(pc.entityId).toBe('batroc_the_leaper_leap');
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: ['v1', 'v2'] } }).error)
            .toMatch(/up to 1/i); // X = 1, two targets illegal
    });

    it('BATCHED: kicked twice fires ONE resolveChoice that damages two targets in a single batch', () => {
        // "each of up to X targets" — the leap resolveChoice emits two
        // DAMAGE_TARGET actions computed against one power snapshot (§4.1a): a
        // creature and the opponent both take 4 in the same batch.
        let s = makeState({
            floating: { player_1: '11111R', player_2: '' },
            hand: { player_1: [mtgCard('bt', 'batroc_the_leaper')], player_2: [] },
            battlefield: { player_2: [readyCreature('v', 'sheoldred')] },
        });
        s = resolveEnter(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', x: 2 }).state);
        s = drainStack(s, (st, pc) => pc.entityId === 'batroc_the_leaper_leap'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: ['v', 'player_2'] } }).state : null);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'v')!.counters!.damage).toBe(4); // creature took 4
        expect(s.counters.health.player_2).toBe(16); // player took 4 in the same batch
    });
});
