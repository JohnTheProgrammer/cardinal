// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

// Blood Artist — "Whenever Blood Artist or another creature dies, target
// player loses 1 life and you gain 1 life." A targeted, STACKED death drain;
// the look-back rule means it fires even for the batch that killed itself.
describe('Blood Artist — the targeted death-drain', () => {
    const castAndResolve = (s: MState, pid: string, cardId: string, other: string): MState => {
        const cast = act(s, 'CAST_SPELL', pid, { cardId });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', pid).state;
        s = act(s, 'EXCHANGE_PRIORITY', other).state;
        return s;
    };
    // Answer every order_triggers (identity) and every drain_target (aim at
    // `victim`) until no drain-related choice is pending. Bounded; no priority
    // passing, so the minted drains stay observable on the stack.
    const answerDrains = (s: MState, victim: string): MState => {
        for (let i = 0; i < 24; i++) {
            const pc = s.fields.pending_choices[0];
            if (!pc) break;
            if (pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const res = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                expect(res.error).toBeUndefined(); s = res.state; continue;
            }
            if (pc.entityId === 'blood_artist_drain_target') {
                const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: victim } });
                expect(res.error).toBeUndefined(); s = res.state; continue;
            }
            break;
        }
        return s;
    };

    it('a single creature death drains the chosen player 1 and gains you 1', () => {
        let s = makeState({});
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'BWWWWWWW', player_2: '' } } } as MState;
        s.fields.hand.player_1 = [mtgCard('ba', 'blood_artist'), mtgCard('vic', 'doomed_traveler'), mtgCard('doj', 'day_of_judgment')];
        s = castAndResolve(s, 'player_1', 'ba', 'player_2');
        s = castAndResolve(s, 'player_1', 'vic', 'player_2');
        s = castAndResolve(s, 'player_1', 'doj', 'player_2'); // wipe kills BA + Traveler
        // Two creatures died → Blood Artist looks back twice; the Traveler's
        // afterlife is a third firing (all owned by p1: one ordering choice).
        s = answerDrains(s, 'player_2');
        expect(s.fields.stack.filter(c => c.entityId === 'blood_artist_drain')).toHaveLength(2);
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(18); // two drains landed
        expect(s.counters.health.player_1).toBe(22);
    });

    it('"target player" can be aimed at yourself (any player is legal)', () => {
        let s = makeState({});
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'BWWWWW', player_2: '' } } } as MState;
        s.fields.hand.player_1 = [mtgCard('ba', 'blood_artist'), mtgCard('doj', 'day_of_judgment')];
        s = castAndResolve(s, 'player_1', 'ba', 'player_2');
        s = castAndResolve(s, 'player_1', 'doj', 'player_2'); // BA dies → its own death drains (look-back)
        expect(s.fields.stack.map(c => c.entityId)).toEqual(['blood_artist_drain']);
        // Aim the loss at yourself: gain 1 and lose 1 → net wash for p1.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'player_1' } }).state;
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(20); // lost 1, gained 1
        expect(s.counters.health.player_2).toBe(20); // untouched
    });

    it('a non-string / non-player target is rejected', () => {
        let s = makeState({});
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'BWWWWW', player_2: '' } } } as MState;
        s.fields.hand.player_1 = [mtgCard('ba', 'blood_artist'), mtgCard('doj', 'day_of_judgment')];
        s = castAndResolve(s, 'player_1', 'ba', 'player_2');
        s = castAndResolve(s, 'player_1', 'doj', 'player_2');
        const pc = s.fields.pending_choices[0]!;
        expect(pc.entityId).toBe('blood_artist_drain_target');
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'nobody' } }).error).toMatch(/player id/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: {} }).error).toMatch(/player id/i);
    });

    it('BATCHED: two Blood Artists both drain for every death in one board-wipe batch', () => {
        // Two Blood Artists + a bystander creature; Day of Judgment kills all
        // three in ONE batch. Each Blood Artist looks back over all three
        // deaths → 3 firings each = SIX drains. p2 loses 6, p1 gains 6.
        let s = makeState({});
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'BBBBGGWWWWWWWWWWWWWW', player_2: '' } } } as MState;
        s.fields.hand.player_1 = [
            mtgCard('ba1', 'blood_artist'), mtgCard('ba2', 'blood_artist'),
            mtgCard('bear', 'grizzly_bears'), mtgCard('doj', 'day_of_judgment'),
        ];
        s = castAndResolve(s, 'player_1', 'ba1', 'player_2');
        s = castAndResolve(s, 'player_1', 'ba2', 'player_2');
        s = castAndResolve(s, 'player_1', 'bear', 'player_2');
        s = castAndResolve(s, 'player_1', 'doj', 'player_2'); // the wipe: 3 creatures die

        // Six drain firings (2 artists × 3 deaths) → order them all, then answer
        // every target as it stacks.
        s = answerDrains(s, 'player_2');
        const drains = s.fields.stack.filter(c => c.entityId === 'blood_artist_drain');
        expect(drains).toHaveLength(6); // 2 Blood Artists × 3 deaths
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(14); // 20 − 6
        expect(s.counters.health.player_1).toBe(26); // 20 + 6
        // No lingering drain effect after the sweep — the posthumous pass is once.
        expect((s.effects ?? []).some(e => e.key === 'drain')).toBe(false);
    });

    it('the life GAIN respects a can\'t-gain-life brand (Screaming Nemesis) but the loss still lands', () => {
        let s = makeState({});
        s = { ...s, counters: { ...s.counters,
            floating_mana: { player_1: 'BWWWWW', player_2: '' },
            cant_gain_life: { player_1: true, player_2: false } } } as MState;
        s.fields.hand.player_1 = [mtgCard('ba', 'blood_artist'), mtgCard('doj', 'day_of_judgment')];
        s = castAndResolve(s, 'player_1', 'ba', 'player_2');
        s = castAndResolve(s, 'player_1', 'doj', 'player_2');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'player_2' } }).state;
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(19); // loss still happens
        expect(s.counters.health.player_1).toBe(20); // gain branded away
    });
});
