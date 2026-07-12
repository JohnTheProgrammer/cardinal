// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Quantum Riddler draw-doubling replacement', () => {
    const onBf = (id: string, entityId: string) =>
        ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
    // The replacement row Quantum's `replacements: ['quantum_draw']` auto-adds
    // on entry (hand-built battlefields skip the enter pipeline, so post it).
    const qrow = () => ({ instanceId: 'quantum_draw_qr', sourceInstanceId: 'qr', sourceTemplateId: 'quantum_riddler', kind: 'replacement' as const, key: 'quantum_draw', order: 0 });
    // Pass priority until the stack empties (bounded; checks res.error).
    const settle = (s: MState): MState => {
        for (let i = 0; i < 20 && s.fields.stack.length > 0; i++) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        return s;
    };

    it('doubles a whole draw EVENT while you have one or fewer cards in hand (Gush draw-2 → 3, not 4)', () => {
        let s = makeState({
            floating: { player_1: 'CCCCU', player_2: '' }, // Gush {4}{U}
            hand: { player_1: [mtgCard('gush', 'gush')], player_2: [] }, // → 0 in hand once Gush is on the stack
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island')], player_2: [] },
            battlefield: { player_1: [onBf('qr', 'quantum_riddler')], player_2: [] },
        });
        s = { ...s, effects: [qrow()] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gush' }).state;
        s = settle(s);
        // The single "draw two" event is replaced by "draw three" (2 + 1). The
        // internal chain is marked `continuation`, so it is NOT re-doubled to 4.
        expect(s.fields.hand.player_1).toHaveLength(3);
        expect(s.fields.deck.player_1).toHaveLength(1);
    });

    it('does NOT double when you already have two or more cards in hand', () => {
        let s = makeState({
            floating: { player_1: 'CCCCU', player_2: '' },
            hand: { player_1: [mtgCard('gush', 'gush'), mtgCard('h1', 'island'), mtgCard('h2', 'island')], player_2: [] }, // → 2 in hand once Gush is cast
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [onBf('qr', 'quantum_riddler')], player_2: [] },
        });
        s = { ...s, effects: [qrow()] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gush' }).state;
        s = settle(s);
        // Hand holds two cards at draw time (> 1) → no doubling: draw exactly two.
        expect(s.fields.hand.player_1).toHaveLength(4); // 2 held + 2 drawn
        expect(s.fields.deck.player_1).toHaveLength(1);
    });
});
