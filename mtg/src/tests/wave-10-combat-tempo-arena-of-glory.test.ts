// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10 Combat & tempo — Arena of Glory', () => {
    const arena = (tapped = false) =>
        ({ ...mtgCard('arena', 'arena_of_glory'), counters: { tapped } }) as MtgCardInstance;

    it('exert: pay {R} elsewhere, tap+stun Arena, float {R}{R} in the haste pool', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'main1',
            floating: { player_1: 'R', player_2: '' }, // pays the exert's {R}
            battlefield: { player_1: [arena()], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'arena', abilityKey: 'exert' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana_haste.player_1).toBe('RR');
        expect(s.counters.floating_mana.player_1).toBe(''); // the {R} was spent
        const a = s.fields.battlefield.player_1!.find(c => c.id === 'arena')!;
        expect(a.counters!.tapped).toBe(true);
        expect(a.counters!.stun).toBe(1); // exert = won't untap next untap step
    });

    it("exert can't pay its own {R} by tapping Arena (the source is excluded)", () => {
        const s = makeState({ activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: { player_1: [arena()], player_2: [] } }); // Arena is the only red source
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'arena', abilityKey: 'exert' }).error).toMatch(/Cannot pay/i);
    });

    it('haste rider: a creature spell paid with haste mana enters with haste until end of turn', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'main1',
            hand: { player_1: [mtgCard('grunt', 'dwarven_grunt')], player_2: [] } });
        // Float R of haste mana directly (as if Arena's exert produced it).
        s = { ...s, counters: { ...s.counters, floating_mana_haste: { player_1: 'R', player_2: '' } } } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'grunt' }).state;
        expect(s.fields.stack.find(c => c.id === 'grunt')!.counters!.gainsHaste).toBe(true);
        expect(s.counters.floating_mana_haste.player_1).toBe(''); // R spent on {R} (grunt costs {R} per oracle)
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // grunt resolves → enters
        const grunt = s.fields.battlefield.player_1!.find(c => c.id === 'grunt')!;
        expect(grunt.counters!.gainsHaste).toBe(false); // stamp cleared on entry
        // The haste grant is a live until-end-of-turn modifier on the grunt.
        expect((s.effects ?? []).some(e => e.key === 'arena_haste' && e.targetId === 'grunt')).toBe(true);
        // It can attack the turn it entered (haste beats summoning sickness).
        s = passUntil(s, 'combat_attackers', 'player_1');
        expect(declareAttackers(s, 'player_1', ['grunt']).error).toBeUndefined();
    });

    it('haste rider does NOT fire when haste mana pays a non-creature spell', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'main1',
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] } });
        s = { ...s, counters: { ...s.counters, floating_mana_haste: { player_1: 'R', player_2: '' } } } as MState;
        const rb = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] });
        expect(rb.error).toBeUndefined();
        s = rb.state;
        expect(s.fields.stack.find(c => c.id === 'bolt')!.counters?.gainsHaste).toBeUndefined();
    });
});
