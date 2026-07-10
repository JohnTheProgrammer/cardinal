// Per-card oracle test, co-located with the card def.
// Oracle: "Arwen enters with an indestructible counter on it. {1}, Remove an
// indestructible counter from Arwen: Another target creature gains
// indestructible until end of turn. Put a +1/+1 counter and a lifelink counter
// on that creature and a +1/+1 counter and a lifelink counter on Arwen."
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

const withCounters = (c: MtgCardInstance, extra: Record<string, unknown>) =>
    ({ ...c, counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;

describe('Arwen, Mortal Queen', () => {
    it('enters with an indestructible counter, making her indestructible', () => {
        let s = makeState({ floating: { player_1: 'CGW', player_2: '' }, // {1}{G}{W}
            hand: { player_1: [mtgCard('arwen', 'arwen_mortal_queen')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'arwen' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB coronation on the stack
        s = drainStack(s);                                  // coronation resolves (CR 603.3)
        const arwen = s.fields.battlefield.player_1!.find(c => c.id === 'arwen')!;
        expect(arwen.counters!.indestructibleCounter).toBe(1);
        expect(hasKeyword(s, arwen, 'indestructible')).toBe(true);
    });

    it('spends the indestructible counter to shield another creature and grow both', () => {
        let s = makeState({ floating: { player_1: 'C', player_2: '' }, // {1} for the ability
            battlefield: { player_1: [
                withCounters(mtgCard('arwen', 'arwen_mortal_queen'), { indestructibleCounter: 1 }),
                readyCreature('ally', 'hired_claw'),
            ], player_2: [] } });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'arwen', abilityKey: 'bestow_grace', targets: ['ally'], payment: {} });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        const arwen = s.fields.battlefield.player_1!.find(c => c.id === 'arwen')!;
        const ally = s.fields.battlefield.player_1!.find(c => c.id === 'ally')!;
        expect(arwen.counters!.indestructibleCounter).toBe(0);          // counter spent as the cost
        expect(hasKeyword(s, arwen, 'indestructible')).toBe(false);     // so Arwen is no longer indestructible
        expect(arwen.counters!.plus1).toBe(1);                          // Arwen grew
        expect(hasKeyword(s, arwen, 'lifelink')).toBe(true);            // and gained lifelink (counter)
        expect(ally.counters!.plus1).toBe(1);                           // the target grew
        expect(hasKeyword(s, ally, 'lifelink')).toBe(true);
        expect(hasKeyword(s, ally, 'indestructible')).toBe(true);       // and is shielded until EOT
    });

    it('cannot target herself, and cannot activate with no indestructible counter', () => {
        const s = makeState({ floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [
                withCounters(mtgCard('arwen', 'arwen_mortal_queen'), { indestructibleCounter: 1 }),
                readyCreature('ally', 'hired_claw'),
            ], player_2: [] } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'arwen', abilityKey: 'bestow_grace', targets: ['arwen'], payment: {} }).error)
            .toMatch(/ANOTHER/i);
        // No counter left → the remove-counter cost can't be paid.
        const spent = makeState({ floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [
                withCounters(mtgCard('arwen', 'arwen_mortal_queen'), { indestructibleCounter: 0 }),
                readyCreature('ally', 'hired_claw'),
            ], player_2: [] } });
        expect(act(spent, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'arwen', abilityKey: 'bestow_grace', targets: ['ally'], payment: {} }).error).toBeTruthy();
    });

    it('requires the target be another creature on the battlefield (not a non-creature permanent)', () => {
        const s = makeState({ floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [
                withCounters(mtgCard('arwen', 'arwen_mortal_queen'), { indestructibleCounter: 1 }),
                { ...mtgCard('rock', 'sol_ring'), counters: {} } as MtgCardInstance,
            ], player_2: [] } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'arwen', abilityKey: 'bestow_grace', targets: ['rock'], payment: {} }).error).toBeTruthy();
    });

    it('BATCHED counter writes: the four counter modifications land as relative adds in one resolution, no clobber', () => {
        // The ability resolves FOUR sibling counter modifications in one settle
        // (a +1/+1 and a lifelink counter on the target AND on Arwen). Pre-seed
        // existing counters and assert each grew by exactly one — proving the
        // batched adds are relative, not absolute sets that clobber siblings.
        let s = makeState({ floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [
                withCounters(mtgCard('arwen', 'arwen_mortal_queen'), { indestructibleCounter: 1, plus1: 2, lifelinkCounter: 1 }),
                withCounters(mtgCard('ally', 'hired_claw'), { plus1: 1, lifelinkCounter: 1 }),
            ], player_2: [] } });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'arwen', abilityKey: 'bestow_grace', targets: ['ally'], payment: {} });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        const arwen = s.fields.battlefield.player_1!.find(c => c.id === 'arwen')!;
        const ally = s.fields.battlefield.player_1!.find(c => c.id === 'ally')!;
        expect(arwen.counters!.plus1).toBe(3);           // 2 → 3
        expect(arwen.counters!.lifelinkCounter).toBe(2); // 1 → 2
        expect(ally.counters!.plus1).toBe(2);            // 1 → 2
        expect(ally.counters!.lifelinkCounter).toBe(2);  // 1 → 2
    });
});
