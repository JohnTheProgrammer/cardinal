// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Faebloom Trick — tokens enter, fight, and cease', () => {
    const cast = () => {
        let s = makeState({
            floating: { player_1: '2UU', player_2: 'R' },
            hand: { player_1: [mtgCard('fbt', 'faebloom_trick')], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [], player_2: [readyCreature('claw', 'hired_claw')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fbt' }).state; // UNTARGETED
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // tokens land, reflexive tap stacks
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'claw' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // the tap ability resolves
        return s;
    };

    it('creates two sick 1/1 flying Faeries and taps the targeted creature', () => {
        const s = cast();
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'faerie_token');
        expect(tokens).toHaveLength(2);
        expect(new Set(tokens.map(t => t.id)).size).toBe(2); // distinct minted ids
        expect(tokens.every(t => t.counters!.summoningSickness === true)).toBe(true);
        expect(tokens.every(t => t.owner === 'player_1')).toBe(true);
        expect(calculatePower(s, tokens[0]!)).toBe(1);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'claw')!.counters!.tapped).toBe(true);
    });

    it('a dead token CEASES TO EXIST — it never rests in a graveyard (CR 111.7)', () => {
        let s = cast();
        const token = s.fields.battlefield.player_1!.find(c => c.entityId === 'faerie_token')!;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass priority to p2
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: [token.id] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // shock resolves, token dies

        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'faerie_token')).toHaveLength(1);
        expect(s.fields.graveyard.player_1!.some(c => c.entityId === 'faerie_token')).toBe(false); // gone entirely
    });

    it('with no opposing creature: two Faeries still enter and NO reflexive tap is posted', () => {
        // The spell is UNTARGETED — an empty opposing board must not fizzle it
        // or leave a dangling pending choice (the totality law).
        let s = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('fbt', 'faebloom_trick')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fbt' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'faerie_token')).toHaveLength(2);
        expect(s.fields.pending_choices).toHaveLength(0); // no victim → no snare choice
    });
});
