// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10k: graveyard-entry event (CARD_PUT_INTO_GRAVEYARD) + Moonshadow + Worldspine', () => {
    // Hand-built permanents skip the enter pipeline, so Moonshadow's printed
    // "put into your graveyard" trigger is registered by hand (the convention).
    const moonRow = () => ({ instanceId: 'feed_moon', sourceInstanceId: 'moon',
        sourceTemplateId: 'moonshadow', kind: 'trigger' as const, key: 'feed', order: 0 });
    const withCounters = (c: MtgCardInstance, extra: Record<string, unknown>) =>
        ({ ...c, counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;

    it('feed: a permanent card put into your graveyard removes a -1/-1 (a nonpermanent does not)', () => {
        // Shock kills player_1's own Sailor (a permanent → feed fires). The Shock
        // itself also hits player_1's graveyard but is an instant (nonpermanent),
        // so it removes no counter. Net: exactly one removal.
        let s = makeState({ floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [
                withCounters(mtgCard('moon', 'moonshadow'), { plus1: -3 }),
                readyCreature('sailor', 'spectral_sailor'),
            ], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), moonRow()] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // shock resolves → sailor dies
        s = drainStack(s); // the feed trigger now resolves off the stack (CR 603.3)
        const moon = s.fields.battlefield.player_1!.find(c => c.entityId === 'moonshadow')!;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sailor')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'shk')).toBe(true);   // instant in gy too…
        expect(moon.counters!.plus1).toBe(-2); // …but only the Sailor (a permanent) removed a counter
    });

});
