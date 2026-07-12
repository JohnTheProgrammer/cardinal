// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 0 — mana artifacts', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('a Mox casts for {0} with an empty pool and taps for its color', () => {
        let s = makeState({ hand: { player_1: [mtgCard('mox', 'mox_pearl')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mox' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mox')).toBe(true);
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mox' }).state; // mana abilities ride ACTIVATE_MANA_ABILITY
        expect(s.counters.floating_mana.player_1).toBe('W');
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mox' }).error).toContain('already tapped');
    });

    it('generic costs spend colorless from the pool before colored', () => {
        let s = makeState({
            floating: { player_1: 'CCR', player_2: '' },
            hand: { player_1: [mtgCard('strike', 'lightning_strike')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'strike', targets: ['sailor'] }).state;
        // {1}{R}: R pip from the pool's R, generic 1 prefers a C — a C remains
        // (not the R-stranding 'CC' the old left-to-right spend would leave).
        expect(s.counters.floating_mana.player_1).toBe('C');
    });

    it('one multi-mana source covers a whole generic cost, excess floats (Sol Ring → monolith math)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('grim', 'grim_monolith')], player_2: [] },
            battlefield: { player_1: [artifact('bas', 'basalt_monolith', { tapped: false })], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'grim' }).state; // {2} auto-tap plan
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bas')!.counters!.tapped).toBe(true);
        expect(s.counters.floating_mana.player_1).toBe('C'); // CCC − {2} = one floats
    });

    it("a monolith's self-untap ability resolves through the stack", () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            battlefield: { player_1: [artifact('bas', 'basalt_monolith', { tapped: true })], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bas', abilityKey: 'untap' }).state;
        expect(s.fields.stack).toHaveLength(1); // respondable, not a mana ability
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bas')!.counters!.tapped).toBe(false);
        expect(s.counters.floating_mana.player_1).toBe('');
    });

    it('skipsUntap: a tapped monolith survives its untap step; a tapped Mox does not', () => {
        let s = makeState({
            // Real decks: the round-trip to player_1's next untap step crosses
            // a draw step, and an empty library would end the game (704.5c).
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')],
                    player_2: [mtgCard('qd1', 'island'), mtgCard('qd2', 'island')] },
            battlefield: { player_1: [
                artifact('bas', 'basalt_monolith', { tapped: true }),
                artifact('mox', 'mox_ruby', { tapped: true }),
            ], player_2: [] },
        });
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1'); // through player_1's untap step
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bas')!.counters!.tapped).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mox')!.counters!.tapped).toBe(false);
    });

    it("Manifold Key untaps ANOTHER artifact — itself is an illegal target", () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            battlefield: { player_1: [
                artifact('key', 'manifold_key', { tapped: false }),
                artifact('bas', 'basalt_monolith', { tapped: true }),
            ], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'key', abilityKey: 'untap_artifact', targets: ['key'] }).error)
            .toContain('ANOTHER');
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'key', abilityKey: 'untap_artifact', targets: ['bas'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bas')!.counters!.tapped).toBe(false);
    });

    it("Manifold Key's second mode makes an attacker unblockable this turn", () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            floating: { player_1: 'RRR', player_2: '' },
            battlefield: {
                player_1: [readyCreature('claw', 'hired_claw'), artifact('key', 'manifold_key', { tapped: false })],
                player_2: [readyCreature('sailor', 'spectral_sailor')],
            },
        });
        s = declareAttackers(s, 'player_1', ['claw']).state;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'key', abilityKey: 'unblockable', targets: ['claw'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // grant resolves
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers step
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'sailor', attackerId: 'claw' }]).error)
            .toMatch(/can't be blocked/);
    });
});
