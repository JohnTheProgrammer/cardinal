// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10 Combat & tempo — Spider-Woman (Venom Blast: opponents enter tapped)', () => {
    const resolveStack = (s: MState): MState => {
        for (let i = 0; i < 30 && s.fields.stack.length > 0; i++) {
            if (s.fields.pending_choices.length > 0) break;
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        return s;
    };

    it("opponents' creatures AND artifacts enter tapped", () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1',
            floating: { player_1: '', player_2: 'GGGG' },
            hand: { player_1: [], player_2: [mtgCard('bear', 'grizzly_bears'), mtgCard('rock', 'sol_ring')] },
            battlefield: { player_1: [readyCreature('spider', 'spider_woman_stunning_savior')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bear' }).state;
        s = resolveStack(s);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'bear')!.counters!.tapped).toBe(true);
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'rock' }).state;
        s = resolveStack(s);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'rock')!.counters!.tapped).toBe(true);
    });

    it("with no opposing Spider-Woman, permanents enter untapped as usual", () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1',
            floating: { player_1: '', player_2: 'GG' },
            hand: { player_1: [], player_2: [mtgCard('bear', 'grizzly_bears')] },
            battlefield: { player_1: [], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bear' }).state;
        s = resolveStack(s);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'bear')!.counters!.tapped).toBe(false);
    });
});
