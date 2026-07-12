// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10 Combat & tempo — Fallen Shinobi (ninjutsu)', () => {
    const heistTrigger = (s: MState): MState =>
        ({ ...s, effects: [...(s.effects ?? []), { instanceId: 'heist_shin', sourceInstanceId: 'shin', sourceTemplateId: 'fallen_shinobi', kind: 'trigger', key: 'heist', order: 0 }] }) as MState;
    // An unblocked attacker that ninjutsu can return.
    const unblockedAttacker = (id: string) =>
        ({ ...mtgCard(id, 'grizzly_bears'), counters: { tapped: true, attacking: true, attackTarget: '', damage: 0 } }) as MtgCardInstance;

    it('ninjutsu: return an unblocked attacker, put Shinobi in tapped and attacking', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_blockers', priority: 'player_1',
            floating: { player_1: 'UUBB', player_2: '' },
            hand: { player_1: [mtgCard('shin', 'fallen_shinobi')], player_2: [] },
            battlefield: { player_1: [unblockedAttacker('bear')], player_2: [] } });
        const r = act(s, 'NINJUTSU', 'player_1', { cardId: 'shin', returnId: 'bear' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(handIds(s, 'player_1')).toContain('bear'); // the attacker went back to hand
        const shin = s.fields.battlefield.player_1!.find(c => c.id === 'shin');
        expect(shin).toBeDefined();
        expect(shin!.counters!.attacking).toBe(true);
        expect(shin!.counters!.tapped).toBe(true);
        expect(s.counters.floating_mana.player_1).toBe(''); // 2UB paid
    });

    it('ninjutsu is illegal outside the declare-blockers window and on a blocked attacker', () => {
        // Wrong phase.
        const main = makeState({ activePlayerId: 'player_1', phaseId: 'main1', priority: 'player_1',
            floating: { player_1: 'UUBB', player_2: '' },
            hand: { player_1: [mtgCard('shin', 'fallen_shinobi')], player_2: [] },
            battlefield: { player_1: [unblockedAttacker('bear')], player_2: [] } });
        expect(act(main, 'NINJUTSU', 'player_1', { cardId: 'shin', returnId: 'bear' }).error).toMatch(/declare-blockers/i);
        // A BLOCKED attacker can't be returned.
        const blocked = { ...unblockedAttacker('bear'), counters: { tapped: true, attacking: true, blocked: true, attackTarget: '' } } as MtgCardInstance;
        const s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_blockers', priority: 'player_1',
            floating: { player_1: 'UUBB', player_2: '' },
            hand: { player_1: [mtgCard('shin', 'fallen_shinobi')], player_2: [] },
            battlefield: { player_1: [blocked], player_2: [] } });
        expect(act(s, 'NINJUTSU', 'player_1', { cardId: 'shin', returnId: 'bear' }).error).toMatch(/unblocked/i);
    });

});
