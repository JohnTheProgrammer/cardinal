// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 6a — layers: types, CDAs, animation, cheat & blink', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('Urborg makes every land a Swamp: intrinsic {B} taps and verge conditions light up', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('urborg', 'urborg_tomb_of_yawgmoth')], player_2: [] },
            battlefield: { player_1: [artifact('isl', 'island', {}), artifact('verge', 'wastewood_verge', {})], player_2: [] },
        });
        // Wastewood's {B} needs a Swamp or Forest — dead before Urborg…
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'b' }).error).toContain('activate only if');
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'urborg' }).state;
        // …after: the Island taps for {B} through its granted Swamp type…
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'isl', abilityKey: 'basic_b' }).state;
        expect(s.counters.floating_mana.player_1).toBe('B');
        // …and the verge condition (a Swamp) is satisfied.
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'b' }).error).toBeUndefined();
        // Urborg itself taps for {B} purely via CR 305.6 intrinsics.
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'urborg', abilityKey: 'basic_b' }).error).toBeUndefined();
    });

    it('Celestial Colonnade: animates into a sick 4/4, attacks next turn with vigilance, reverts at cleanup', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')],
                    player_2: [mtgCard('qd1', 'island'), mtgCard('qd2', 'island')] },
            hand: { player_1: [mtgCard('col', 'celestial_colonnade')], player_2: [] },
            battlefield: { player_1: [
                artifact('i1', 'island', {}), artifact('i2', 'island', {}), artifact('i3', 'island', {}),
                artifact('i4', 'island', {}), artifact('p1', 'plains', {}),
            ], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'col' }).state;
        const col = () => s.fields.battlefield.player_1!.find(c => c.id === 'col')!;
        expect(col().counters?.tapped).toBe(true); // enters tapped
        // Untap it manually for the test (Manifold-style shortcut: next turn).
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'main1', 'player_1');
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'col', abilityKey: 'animate' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(calculatePower(s, col() as Parameters<typeof calculatePower>[1])).toBe(4);
        // Attack with it (sickness cleared by its controller's untap step).
        s = passUntil(s, 'combat_attackers', 'player_1');
        s = declareAttackers(s, 'player_1', ['col']).state;
        expect(col().counters?.tapped).toBe(false); // vigilance
        // After the turn wraps, it is a land again.
        s = passUntil(s, 'upkeep', 'player_2');
        expect((s.effects ?? []).filter(e => e.key === 'animate_land')).toHaveLength(0);
    });

    it('an animated land played THIS turn is summoning-sick', () => {
        let s = makeState({
            floating: { player_1: 'CCCWU', player_2: '' },
            hand: { player_1: [mtgCard('col', 'celestial_colonnade')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'col' }).state;
        // (tapped anyway — force-untap via a fresh state instead)
        let t = makeState({
            floating: { player_1: 'CCCWU', player_2: '' },
            phaseId: 'main1',
            battlefield: { player_1: [artifact('col', 'celestial_colonnade', { tapped: false, summoningSickness: true })], player_2: [] },
        });
        t = act(t, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'col', abilityKey: 'animate' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        t = passUntil(t, 'combat_attackers', 'player_1');
        expect(declareAttackers(t, 'player_1', ['col']).error)
            .toContain('summoning sickness');
    });

    it('Creeping Tar Pit animates unblockable', () => {
        let t = makeState({
            floating: { player_1: 'CUB', player_2: '' },
            phaseId: 'main1',
            battlefield: {
                player_1: [artifact('pit', 'creeping_tar_pit', { tapped: false, summoningSickness: false })],
                player_2: [readyCreature('sailor', 'spectral_sailor')],
            },
        });
        t = act(t, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'pit', abilityKey: 'animate' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        t = passUntil(t, 'combat_attackers', 'player_1');
        t = declareAttackers(t, 'player_1', ['pit']).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(declareBlockers(t, 'player_2', [{ blockerId: 'sailor', attackerId: 'pit' }]).error)
            .toMatch(/can't be blocked/);
    });

    it('Flickerwisp exiles a permanent and returns it at the end step (inherited trigger)', () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: '' },
            deck: { player_1: [mtgCard('pd1', 'island')], player_2: [mtgCard('qd1', 'island')] },
            hand: { player_1: [mtgCard('wisp', 'flickerwisp')], player_2: [] },
            battlefield: { player_2: [artifact('tundra1', 'tundra', {})], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wisp' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the ETB exile trigger now resolves off the stack (CR 603.3) before posting its target choice
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'tundra1' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // flick resolves
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('tundra1');
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s); // the return-home delayed trigger now resolves off the stack (CR 603.3)
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toContain('tundra1'); // home again
        expect((s.effects ?? []).filter(e => e.key === 'return_home')).toHaveLength(0); // one-shot cleaned
    });
});
