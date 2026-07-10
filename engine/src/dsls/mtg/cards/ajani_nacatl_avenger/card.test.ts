// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Ajani, Nacatl Avenger — three loyalty abilities', () => {
    const ajani = (loyalty: number) =>
        ({ ...mtgCard('ajani', 'ajani_nacatl_avenger'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;

    it('+2: puts a +1/+1 counter on each Cat you control; non-Cats untouched; loyalty rises', () => {
        let s = makeState({
            battlefield: { player_1: [
                ajani(3),
                readyCreature('cat1', 'cat_warrior_token'),
                readyCreature('cat2', 'cat_warrior_token'),
                readyCreature('dog', 'monastery_swiftspear'), // not a Cat
            ], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ajani', abilityKey: 'pride' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        // BATCHED counter-writer: one +2 adds exactly ONE counter to EACH Cat,
        // both computed against the same snapshot (never doubled, never skipped).
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cat1')!.counters!.plus1).toBe(1);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cat2')!.counters!.plus1).toBe(1);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'dog')!.counters?.plus1 ?? 0).toBe(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ajani')!.counters!.loyalty).toBe(5); // 3 + 2
    });

    it('0: creates a 2/1 Cat Warrior; the red rider deals damage equal to your creatures', () => {
        let s = makeState({
            battlefield: { player_1: [
                ajani(3),
                readyCreature('goblin', 'monastery_swiftspear'), // a red permanent other than Ajani
            ], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ajani', abilityKey: 'recruit' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // token lands, rider stacks, aim choice posts
        const token = s.fields.battlefield.player_1!.find(c => c.entityId === 'cat_warrior_token')!;
        expect(token).toBeDefined();
        expect(calculatePower(s, token)).toBe(2);
        expect(calculateToughness(s, token)).toBe(1);
        const aim = s.fields.pending_choices.find(c => c.entityId === 'ajani_nacatl_avenger_aim')!;
        expect(aim).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // pounce resolves
        // X counted at RESOLUTION: swiftspear + the new Cat Warrior = 2.
        expect(s.counters.health.player_2).toBe(18);
    });

    it('0: WITHOUT a second red permanent, the reflexive damage rider never fires', () => {
        let s = makeState({
            battlefield: { player_1: [ajani(3)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ajani', abilityKey: 'recruit' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'cat_warrior_token')).toBe(true); // token still made
        expect(s.fields.pending_choices).toHaveLength(0); // no aim choice
        expect(s.fields.stack).toHaveLength(0);            // no rider on the stack
    });

    it('−4: each opponent keeps one of each type and sacrifices the rest (a multi-type fills two slots)', () => {
        let s = makeState({
            battlefield: {
                player_1: [ajani(7)],
                player_2: [
                    readyCreature('c1', 'hired_claw'), readyCreature('c2', 'spectral_sailor'),
                    ({ ...mtgCard('strix', 'baleful_strix'), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance, // artifact creature
                    ({ ...mtgCard('land', 'island'), counters: { tapped: false } }) as MtgCardInstance,
                ],
            },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ajani', abilityKey: 'wrath' });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // wrath resolves → spare choice posts
        expect(s.fields.pending_choices.some(c => c.entityId === 'ajani_nacatl_avenger_spare')).toBe(true);
        // They control an artifact (the Strix) — naming no artifact is illegal.
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { keep: { creature: 'c1' } } }).error)
            .toMatch(/one artifact/i);
        // The Strix fills BOTH the creature and artifact slots.
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { keep: { creature: 'strix', artifact: 'strix' } } }).state;
        expect(s.fields.battlefield.player_2!.map(c => c.id).sort()).toEqual(['land', 'strix']); // land untouched, Strix kept
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['c1', 'c2']); // the rest sacrificed
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ajani')!.counters!.loyalty).toBe(3); // 7 − 4
    });

    it('−4 totality: an opponent with nothing to sacrifice gets no spare choice', () => {
        let s = makeState({
            battlefield: {
                player_1: [ajani(7)],
                // p2 controls only a land — no nonland permanent to force-sacrifice.
                player_2: [({ ...mtgCard('land', 'island'), counters: { tapped: false } }) as MtgCardInstance],
            },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ajani', abilityKey: 'wrath' });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices.some(c => c.entityId === 'ajani_nacatl_avenger_spare')).toBe(false);
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toEqual(['land']); // land survives
    });

    it('−4 BATCHED: several nonland permanents are sacrificed simultaneously in one resolution', () => {
        // Keeping only a creature, the opponent's OTHER nonland permanents (a
        // second creature, an artifact, an enchantment) all leave in one batch.
        let s = makeState({
            battlefield: {
                player_1: [ajani(7)],
                player_2: [
                    readyCreature('keep', 'hired_claw'),
                    readyCreature('c2', 'spectral_sailor'),
                    ({ ...mtgCard('art', 'mind_stone'), counters: { tapped: false } }) as MtgCardInstance,
                    ({ ...mtgCard('ench', 'monster_role'), counters: { tapped: false } }) as MtgCardInstance,
                    ({ ...mtgCard('land', 'island'), counters: { tapped: false } }) as MtgCardInstance,
                ],
            },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ajani', abilityKey: 'wrath' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Keep exactly one of each present type: creature=keep, artifact=art, enchantment=ench.
        const submit = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { keep: { creature: 'keep', artifact: 'art', enchantment: 'ench' } } });
        expect(submit.error).toBeUndefined();
        s = drainStack(submit.state);
        // Only the second creature (c2) had no slot → sacrificed; land untouched.
        expect(s.fields.battlefield.player_2!.map(c => c.id).sort()).toEqual(['art', 'ench', 'keep', 'land']);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toEqual(['c2']);
    });
});
