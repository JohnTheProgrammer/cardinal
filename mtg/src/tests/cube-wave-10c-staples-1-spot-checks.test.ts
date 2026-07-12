// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 10c (staples 1) — spot checks', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('the Duress family filters what you may take (and forbids a false fail-to-find)', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('du', 'duress')], player_2: [mtgCard('c1', 'hired_claw'), mtgCard('s1', 'counterspell'), mtgCard('l1', 'island')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'du', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'c1' } }).error).toMatch(/not qualify/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).error).toMatch(/must choose/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 's1' } }).state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 's1')).toBe(true);
    });

    it('Hymn to Tourach discards two at random, seed-deterministically', () => {
        const build = () => makeState({
            seed: 'hymn',
            floating: { player_1: 'BB', player_2: '' },
            hand: { player_1: [mtgCard('hymn', 'hymn_to_tourach')],
                    player_2: [mtgCard('a', 'island'), mtgCard('b', 'shock'), mtgCard('c', 'counterspell')] },
        });
        let s = build();
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hymn', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_2!).toHaveLength(1);
        expect(s.fields.graveyard.player_2!).toHaveLength(2);
        const kept = s.fields.hand.player_2![0]!.id;
        let t = build();
        t = act(t, 'CAST_SPELL', 'player_1', { cardId: 'hymn', targets: ['player_2'] }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.hand.player_2![0]!.id).toBe(kept); // same seed → same picks
    });

    it('Remand bounces to hand; Memory Lapse tucks on top', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'CUCU', player_2: 'RR' },
            deck: { player_2: [mtgCard('under', 'island')], player_1: [mtgCard('p1a', 'island'), mtgCard('p1b', 'island')] },
            hand: { player_1: [mtgCard('rem', 'remand'), mtgCard('lapse', 'memory_lapse')], player_2: [mtgCard('shk', 'shock')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rem', targets: ['shk'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // remand resolves
        expect(s.fields.hand.player_2!.some(c => c.id === 'shk')).toBe(true);
        // Round two: lapse it onto the library.
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const lp = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lapse', targets: ['shk'] });
        expect(lp.error).toBeUndefined();
        s = lp.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.deck.player_2![0]!.id).toBe('shk'); // on top
    });

    it('exalted: attacking alone gets +1/+1 until end of turn', () => {
        let s = makeState({
            activePlayerId: 'player_1',
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('spear', 'monastery_swiftspear'), readyCreature('noble', 'noble_hierarch')], player_2: [] },
        });
        s = { ...s, effects: [
            { instanceId: 'ex', sourceInstanceId: 'noble', sourceTemplateId: 'noble_hierarch', kind: 'trigger', key: 'exalted', order: 0 },
        ] } as MState;
        s = declareAttackers(s, 'player_1', ['spear']).state;
        s = drainStack(s); // the exalted trigger now resolves off the stack (CR 603.3), before the buff must apply
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state; // no blocks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // damage: 1+1 exalted = 2
        expect(s.counters.health.player_2).toBe(18);
    });

    it('Once Upon a Time is free only as your first spell of the game', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'hired_claw'), mtgCard('d2', 'island'), mtgCard('d3', 'shock'),
                               mtgCard('d4', 'island'), mtgCard('d5', 'island'), mtgCard('d6', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('ouat', 'once_upon_a_time')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ouat', method: 'free' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'd1' } }).state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);
        // A second one is no longer free.
        let t = s;
        t = { ...t, fields: { ...t.fields, hand: { ...t.fields.hand, player_1: [...t.fields.hand.player_1!, mtgCard('ouat2', 'once_upon_a_time')] } } } as MState;
        expect(act(t, 'CAST_SPELL', 'player_1', { cardId: 'ouat2', method: 'free' }).error).toMatch(/first spell/i);
    });
});
