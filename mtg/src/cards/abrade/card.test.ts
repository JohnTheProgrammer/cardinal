// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Abrade — "Choose one" (deal 3 to a creature / destroy an artifact)', () => {
    it('damage mode: deals exactly 3 to the chosen creature (lethal to a small one)', () => {
        let s = makeState({
            floating: { player_1: 'RR' }, // {1}{R}
            hand: { player_1: [mtgCard('ab', 'abrade')] },
            battlefield: { player_2: [readyCreature('sailor', 'spectral_sailor')] }, // 1/1
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ab', targets: ['sailor'], options: ['damage'], optionTargets: { damage: ['sailor'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = drainStack(s);
        // A 1/1 takes 3 and dies.
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });

    it('damage mode: a bigger creature merely takes 3 marked damage and survives', () => {
        let s = makeState({
            floating: { player_1: 'RR' },
            hand: { player_1: [mtgCard('ab', 'abrade')] },
            battlefield: { player_2: [readyCreature('archon', 'archon_of_cruelty')] }, // 6/6
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ab', targets: ['archon'], options: ['damage'], optionTargets: { damage: ['archon'] } }).state;
        s = drainStack(s);
        const archon = s.fields.battlefield.player_2!.find(c => c.id === 'archon')!;
        expect(archon).toBeDefined();
        expect(archon.counters!.damage).toBe(3);
    });

    it('destroy mode: destroys the chosen artifact', () => {
        let s = makeState({
            floating: { player_1: 'RR' },
            hand: { player_1: [mtgCard('ab', 'abrade')] },
            battlefield: { player_2: [{ ...mtgCard('stone', 'mind_stone'), counters: { tapped: false } } as MtgCardInstance] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ab', targets: ['stone'], options: ['smash'], optionTargets: { smash: ['stone'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'stone')).toBe(true);
    });

    it('"choose one": the damage mode cannot target an artifact that is not a creature', () => {
        let s = makeState({
            floating: { player_1: 'RR' },
            hand: { player_1: [mtgCard('ab', 'abrade')] },
            battlefield: { player_2: [{ ...mtgCard('stone', 'mind_stone'), counters: { tapped: false } } as MtgCardInstance] },
        });
        // Mind Stone is an artifact, not a creature — damage mode is illegal on it.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ab', targets: ['stone'], options: ['damage'], optionTargets: { damage: ['stone'] } }).error)
            .toMatch(/creature/i);
    });

    it('"choose one": the destroy mode cannot target a non-artifact creature', () => {
        let s = makeState({
            floating: { player_1: 'RR' },
            hand: { player_1: [mtgCard('ab', 'abrade')] },
            battlefield: { player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ab', targets: ['sailor'], options: ['smash'], optionTargets: { smash: ['sailor'] } }).error)
            .toMatch(/artifact/i);
    });

    it('exactly one mode: casting with neither (or both) modes is rejected', () => {
        let s = makeState({
            floating: { player_1: 'RR' },
            hand: { player_1: [mtgCard('ab', 'abrade')] },
            battlefield: { player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        // No mode chosen (min 1) → rejected.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ab', targets: ['sailor'], options: [] }).error).toBeDefined();
        // Both modes chosen (max 1) → rejected.
        expect(act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'ab', targets: ['sailor'], options: ['damage', 'smash'],
            optionTargets: { damage: ['sailor'], smash: ['sailor'] },
        }).error).toBeDefined();
    });

    it('BATCHED: two Abrades on the stack together each deal 3 to their own target', () => {
        // Two damage-mode Abrades stacked in one window; when both resolve their
        // DAMAGE_TARGET events land independently — a 6/6 that eats both dies to
        // the accumulated 6, while an untouched bystander is unharmed.
        let s = makeState({
            floating: { player_1: 'RRRR' },
            hand: { player_1: [mtgCard('a1', 'abrade'), mtgCard('a2', 'abrade')] },
            battlefield: { player_2: [readyCreature('archon', 'archon_of_cruelty'), readyCreature('bystander', 'hired_claw')] },
        });
        let cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'a1', targets: ['archon'], options: ['damage'], optionTargets: { damage: ['archon'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        // p1 keeps priority after casting → stack the second before either resolves.
        cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'a2', targets: ['archon'], options: ['damage'], optionTargets: { damage: ['archon'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.stack.filter(c => c.entityId === 'abrade')).toHaveLength(2);
        s = drainStack(s);
        // 3 + 3 = 6 kills the 6/6 Archon; the bystander is untouched.
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toEqual(['bystander']);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'archon')).toBe(true);
    });
});
