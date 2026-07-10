// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Rockface Village — colorless and creature-only mana', () => {
    it('restricted red pays for a creature (spent first) but never for a Shock', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('sh', 'shock'), mtgCard('hero', 'heartfire_hero')], player_2: [] },
            battlefield: { player_1: [
                { ...mtgCard('v1', 'rockface_village'), counters: { tapped: false } },
                { ...mtgCard('v2', 'rockface_village'), counters: { tapped: false } },
            ], player_2: [] },
        });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'v1', abilityKey: 'creature_red' }).state;
        expect(s.counters.floating_mana_restricted.player_1).toBe('R');
        expect(s.counters.floating_mana.player_1).toBe('');

        // The restricted R cannot pay for an instant.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['player_2'] }).error)
            .toMatch(/cannot pay/i);
        // …but pays a creature spell just fine.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hero' });
        expect(cast.error).toBeUndefined();
        expect(cast.state.counters.floating_mana_restricted.player_1).toBe('');
    });

    it('colorless mana pays generic (a {1}{R} creature from one C + one restricted R)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('mouse', 'manifold_mouse')], player_2: [] },
            battlefield: { player_1: [
                { ...mtgCard('v1', 'rockface_village'), counters: { tapped: false } },
                { ...mtgCard('v2', 'rockface_village'), counters: { tapped: false } },
            ], player_2: [] },
        });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'v1', abilityKey: 'colorless' }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'v2', abilityKey: 'creature_red' }).state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mouse' });
        expect(cast.error).toBeUndefined();
        expect(cast.state.counters.floating_mana.player_1).toBe('');
        expect(cast.state.counters.floating_mana_restricted.player_1).toBe('');
    });

    it('the rally ability is sorcery-only', () => {
        const s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: 'R', player_2: '' },
            battlefield: { player_1: [
                { ...mtgCard('v1', 'rockface_village'), counters: { tapped: false } },
                readyCreature('m1', 'manifold_mouse'),
            ], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'v1', abilityKey: 'rally', targets: ['m1'] }).error)
            .toMatch(/own turn/i);
    });

    it('rally grants +1/+0 and haste to a matching creature, and refuses an off-type one', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            battlefield: { player_1: [
                { ...mtgCard('v1', 'rockface_village'), counters: { tapped: false } },
                readyCreature('mouse', 'manifold_mouse'), // a Mouse — a legal rally target
                readyCreature('bear', 'grizzly_bears'),   // a Bear — off-type
            ], player_2: [] },
        });
        // An off-type creature (Bear) is not a legal rally target.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'v1', abilityKey: 'rally', targets: ['bear'] }).error)
            .toBeDefined();
        const before = calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'mouse')!);
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'v1', abilityKey: 'rally', targets: ['mouse'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        // The pump ability resolves off the stack (CR 603.3), then applies.
        for (let i = 0; i < 6 && s.fields.stack.length > 0; i++) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            expect(r.error).toBeUndefined();
            s = r.state;
        }
        const mouse = s.fields.battlefield.player_1!.find(c => c.id === 'mouse')!;
        expect(calculatePower(s, mouse)).toBe(before + 1); // +1/+0
        expect(hasKeyword(s, mouse, 'haste')).toBe(true);
    });
});
