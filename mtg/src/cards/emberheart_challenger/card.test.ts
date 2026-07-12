// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Emberheart Challenger — valiant impulse: exile the top, play it this turn', () => {
    function targeted() {
        // Cast the Challenger (registers prowess + valiant), then Shock it:
        // valiant exiles the library top with a play permission, prowess goes
        // on the stack, and the buffed 3/3 survives the 2 damage.
        let s = makeState({
            floating: { player_1: 'RRR', player_2: '' },
            hand: { player_1: [mtgCard('emb', 'emberheart_challenger'), mtgCard('sh', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('imp', 'mountain'), mtgCard('deep', 'island')], player_2: [mtgCard('p2d1', 'island'), mtgCard('p2d2', 'island')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'emb' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves; triggers register
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['emb'] }).state;
        // Prowess AND valiant fire simultaneously off that one cast — the
        // controller now ORDERS them (CR 603.3b). Default order suffices here
        // (a direct exile and a stack mint don't interact).
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: [0, 1] } }).state;
        // Both triggers now sit on the stack ABOVE the shock (CR 603.3) —
        // resolve just those two ordered triggers (two priority rounds),
        // leaving the shock itself on the stack (resolved explicitly below).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        return s;
    }

    it('exiles the top card face-up with a same-turn play permission', () => {
        let s = targeted();
        const exiled = s.fields.exile.player_1!.find(c => c.id === 'imp')!;
        expect(exiled).toBeDefined();
        expect(exiled.counters!.impulsePlayableBy).toBe('player_1');
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['deep']);

        // Prowess and valiant already resolved inside targeted() (CR 603.3);
        // only the shock itself remains on the stack — resolve it now.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // shock → 2 damage
        const emb = s.fields.battlefield.player_1!.find(c => c.id === 'emb')!;
        expect(calculateToughness(s, emb)).toBe(3);
        expect(emb.counters!.damage).toBe(2);

        // The impulse: PLAY the exiled Mountain from exile.
        const played = act(s, 'PLAY_LAND', 'player_1', { cardId: 'imp' });
        expect(played.error).toBeUndefined();
        s = played.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'imp')).toBe(true);
        expect(s.fields.exile.player_1 ?? []).toHaveLength(0);
    });

    it('the permission dies with the turn — the card stays marooned in exile', () => {
        let s = targeted();
        // Prowess and valiant already resolved inside targeted() (CR 603.3);
        // only the shock itself remains on the stack — resolve it now.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // shock
        s = passUntil(s, 'main1', 'player_2');             // next turn
        expect(act(s, 'PLAY_LAND', 'player_2', { cardId: 'imp' }).error).toBeDefined(); // not theirs, not now
        s = passUntil(s, 'main1', 'player_1');             // p1's own next turn
        expect(act(s, 'PLAY_LAND', 'player_1', { cardId: 'imp' }).error)
            .toMatch(/not in player 'player_1' hand/i);    // permission expired
        expect(s.fields.exile.player_1!.some(c => c.id === 'imp')).toBe(true); // marooned forever
    });
});

describe('Emberheart Challenger — valiant gating (once per turn, you-control only)', () => {
    // Cast the Challenger through the real path so its valiant trigger registers.
    function withEmber(floating: string, extraHand: MtgCardInstance[]) {
        let s = makeState({
            floating: { player_1: floating, player_2: 'RR' },
            hand: { player_1: [mtgCard('emb', 'emberheart_challenger'), ...extraHand], player_2: [mtgCard('osh', 'shock')] },
            deck: { player_1: [mtgCard('imp', 'mountain'), mtgCard('deep', 'island')], player_2: [mtgCard('pd', 'island')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'emb' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // emb resolves; triggers register
        return s;
    }

    it('valiant fires only the FIRST time each turn — a second self-target exiles nothing more', () => {
        // R + generic for Emberheart ({1}{R}), then UU for the two Shore Ups.
        let s = withEmber('RUUU', [mtgCard('su1', 'shore_up'), mtgCard('su2', 'shore_up')]);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'su1', targets: ['emb'] }).state;
        s = drainStack(s, () => null); // valiant + prowess resolve; the Shore Up too
        expect(s.fields.exile.player_1!.map(c => c.id)).toEqual(['imp']); // first targeting exiled the top
        // Second targeting this same turn: valiant is latched → no new exile.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'su2', targets: ['emb'] }).state;
        s = drainStack(s, () => null);
        expect(s.fields.exile.player_1!.map(c => c.id)).toEqual(['imp']); // still just the one
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['deep']);  // nothing further exiled
    });

    it("valiant ignores targeting by a spell you DON'T control", () => {
        let s = withEmber('RU', []); // just Emberheart's {1}{R}
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;                       // pass to p2
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'osh', targets: ['emb'] }).state; // opponent's Shock
        s = drainStack(s, () => null);
        // No valiant: the opponent's spell isn't "a spell you control".
        expect(s.fields.exile.player_1 ?? []).toHaveLength(0);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['imp', 'deep']);
    });
});
