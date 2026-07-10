// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe("Obliterating Bolt's exile rider", () => {
    it('a creature it kills this turn is exiled instead of dying to the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'obliterating_bolt')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });

        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // bolt resolves → lethal + rider

        expect(s.fields.exile.player_2!.some(c => c.id === 'sailor')).toBe(true);      // exiled…
        expect(s.fields.graveyard.player_2 ?? []).toHaveLength(0);                     // …not buried
    });

    it('the rider is "this turn" only — the replacement effect wears off at cleanup', () => {
        // A marked creature that survived the turn: cleanup removes the
        // exile_on_death replacement effect, so a later death would go to the
        // graveyard as normal.
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'end',
            battlefield: { player_1: [readyCreature('spear', 'monastery_swiftspear')], player_2: [] } });
        s.effects = [{ instanceId: 'exile_on_death_spear_0', sourceInstanceId: 'gone_bolt',
            sourceTemplateId: 'obliterating_bolt', kind: 'replacement', key: 'exile_on_death', order: 0, targetId: 'spear',
            counters: { untilEndOfTurn: true } }];

        s = passUntil(s, 'upkeep', 'player_2'); // through cleanup
        expect((s.effects ?? []).filter(e => e.key === 'exile_on_death')).toHaveLength(0);
        expect(s.fields.battlefield.player_1![0]!.id).toBe('spear'); // survivor intact
    });

    it('BATCHED: two marked creatures dying in one board-wipe batch are both exiled', () => {
        // The simultaneity-law test for the replacement: one Day of Judgment
        // emits both CREATURE_DIED events in a single batch; each is
        // intercepted by ITS creature's exile_on_death effect independently —
        // and the unmarked bystander still goes to the graveyard.
        let s = makeState({
            floating: { player_1: 'WWWW', player_2: '' },
            hand: { player_1: [mtgCard('wrath', 'day_of_judgment')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('claw', 'hired_claw')],
                player_2: [readyCreature('sailor', 'spectral_sailor'), readyCreature('djinn', 'tempest_djinn')],
            },
        });
        s.effects = [
            { instanceId: 'exile_on_death_claw_0', sourceInstanceId: 'b1', sourceTemplateId: 'obliterating_bolt', kind: 'replacement', key: 'exile_on_death', order: 0, targetId: 'claw' },
            { instanceId: 'exile_on_death_sailor_1', sourceInstanceId: 'b2', sourceTemplateId: 'obliterating_bolt', kind: 'replacement', key: 'exile_on_death', order: 0, targetId: 'sailor' },
        ];

        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wrath' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // wrath resolves

        expect(s.fields.exile.player_1!.map(c => c.id)).toEqual(['claw']);
        expect(s.fields.exile.player_2!.map(c => c.id)).toEqual(['sailor']);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('djinn'); // unmarked → graveyard
        expect((s.effects ?? []).filter(e => e.key === 'exile_on_death')).toHaveLength(0); // both consumed
    });
});
