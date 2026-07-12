// Per-card oracle test for Elspeth, Storm Slayer — co-located with card.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Elspeth, Storm Slayer', () => {
    const walker = (id: string, loyalty: number) =>
        ({ ...mtgCard(id, 'elspeth_storm_slayer'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
    const onField = (id: string, entityId: string) =>
        ({ ...readyCreature(id, entityId) }) as MtgCardInstance;
    // Loyalty abilities go on the stack; resolve by passing priority both ways.
    const resolve = (s: MState) => {
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    };
    const bf1 = (s: MState) => s.fields.battlefield.player_1 ?? [];

    it('+1: creates a Soldier, but her token-doubling static makes TWO; loyalty 5→6', () => {
        let s = makeState({ battlefield: { player_1: [walker('elsp', 5)], player_2: [] } });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'elsp', abilityKey: 'recruit' });
        expect(act1.error).toBeUndefined();
        s = resolve(act1.state);
        expect(bf1(s).filter(c => c.entityId === 'soldier_token')).toHaveLength(2); // 1 doubled to 2
        expect(bf1(s).find(c => c.id === 'elsp')!.counters!.loyalty).toBe(6);
    });

    it('BATCHED token doubling: a 2-token creation event (Esika\'s Chariot ETB) is doubled to FOUR', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' }, // {3}{G} for the Chariot
            hand: { player_1: [mtgCard('char', 'esikas_chariot')], player_2: [] },
            battlefield: { player_1: [walker('elsp', 5)], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'char' });
        expect(cast.error).toBeUndefined();
        s = drainStack(resolve(cast.state)); // Chariot resolves, ETB fires (2 cats → doubled)
        s = drainStack(s);
        expect(bf1(s).filter(c => c.entityId === 'cat_token')).toHaveLength(4);
    });

    it('0: puts a +1/+1 counter on EACH of my creatures (batched sibling writes) and grants flying until my next turn', () => {
        let s = makeState({
            battlefield: { player_1: [walker('elsp', 5), onField('a', 'llanowar_elves'), onField('b', 'llanowar_elves')], player_2: [] },
        });
        const act0 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'elsp', abilityKey: 'skyward' });
        expect(act0.error).toBeUndefined();
        s = resolve(act0.state);
        for (const id of ['a', 'b']) {
            const c = bf1(s).find(x => x.id === id)!;
            expect(c.counters!.plus1).toBe(1);
            expect(hasKeyword(s, c, 'flying')).toBe(true);
        }
        expect(bf1(s).find(c => c.id === 'elsp')!.counters!.loyalty).toBe(5); // 0 ability
        // The flying grant expires after your next turn (turnNumber 2 → 3).
        expect((s.effects ?? []).some(e => e.key === 'skyward' && e.counters?.expiresAfterTurn === 3)).toBe(true);
    });

    it('−3: destroys an opponent\'s creature with mana value 3+; loyalty 5→2', () => {
        let s = makeState({
            battlefield: { player_1: [walker('elsp', 5)], player_2: [onField('gris', 'griselbrand')] },
        });
        const act3 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'elsp', abilityKey: 'smite', targets: ['gris'] });
        expect(act3.error).toBeUndefined();
        s = resolve(act3.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'gris')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'gris')).toBe(true);
        expect(bf1(s).find(c => c.id === 'elsp')!.counters!.loyalty).toBe(2);
    });

    it('−3: rejects a small opponent creature (MV<3) and rejects your own creature', () => {
        let s = makeState({
            battlefield: {
                player_1: [walker('elsp', 5), onField('mine', 'griselbrand')],
                player_2: [onField('small', 'llanowar_elves')],
            },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'elsp', abilityKey: 'smite', targets: ['small'] }).error)
            .toMatch(/mana value less than 3/i);
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'elsp', abilityKey: 'smite', targets: ['mine'] }).error)
            .toMatch(/opponent controls/i);
    });
});
