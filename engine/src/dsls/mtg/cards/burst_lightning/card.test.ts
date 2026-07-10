// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Burst Lightning — kicker as a front-loaded optional cost', () => {
    const base = () => makeState({
        floating: { player_1: 'RRRRR', player_2: '' },
        hand: { player_1: [mtgCard('bl', 'burst_lightning')], player_2: [] },
        battlefield: { player_1: [], player_2: [readyCreature('big', 'tempest_djinn')] },
    });
    const resolveIt = (s: MState) => {
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    };

    it('unkicked deals 2; kicked costs {4} more and deals 4', () => {
        let s = base();
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bl', targets: ['big'] }).state;
        expect(s.counters.floating_mana.player_1).toBe('RRRR'); // paid R
        s = resolveIt(s);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'big')!.counters!.damage).toBe(2);

        let k = base();
        const kicked = act(k, 'CAST_SPELL', 'player_1', { cardId: 'bl', targets: ['big'], options: ['kicker'] });
        expect(kicked.error).toBeUndefined();
        k = kicked.state;
        expect(k.counters.floating_mana.player_1).toBe(''); // paid 4R
        k = resolveIt(k);
        // 4 damage meets the Djinn's toughness 4: the kicked bolt KILLS it.
        expect(k.fields.graveyard.player_2!.some(c => c.id === 'big')).toBe(true);
    });

    it('the generic guard rejects unknown, duplicate, and over-max options', () => {
        const s = base();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bl', targets: ['big'], options: ['overload'] }).error)
            .toMatch(/no option 'overload'/i);
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bl', targets: ['big'], options: ['kicker', 'kicker'] }).error)
            .toMatch(/duplicate/i);
    });

    it('enumeration OFFERS the kicked+targeted cast when affordable, and drops it when it is not', () => {
        // A kicker that adds no target of its own must still be crossed with
        // the spell's targets — the client can only surface choices it is
        // offered. With RRRRR floating, both the base and the kicked cast at
        // the Djinn must appear.
        const rich = availableActions(mtgDsl, base(), 'player_1')
            .filter(a => a.type === 'CAST_SPELL' && a.payload?.cardId === 'bl');
        const atDjinn = (o: GameAction) => (o.payload!.targets as string[])[0] === 'big';
        expect(rich.some(o => atDjinn(o) && !(o.payload!.options as string[] | undefined)?.length)).toBe(true);
        expect(rich.some(o => atDjinn(o) && (o.payload!.options as string[] | undefined)?.includes('kicker'))).toBe(true);

        // With only R floating, the guard filters the kicked shape (can't pay
        // {4} more) but keeps the base cast.
        const poor = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('bl', 'burst_lightning')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('big', 'tempest_djinn')] },
        });
        const offers = availableActions(mtgDsl, poor, 'player_1')
            .filter(a => a.type === 'CAST_SPELL' && a.payload?.cardId === 'bl');
        expect(offers.some(o => atDjinn(o) && !(o.payload!.options as string[] | undefined)?.length)).toBe(true);
        expect(offers.some(o => (o.payload!.options as string[] | undefined)?.includes('kicker'))).toBe(false);
    });
});
