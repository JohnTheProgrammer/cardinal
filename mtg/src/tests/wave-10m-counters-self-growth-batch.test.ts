// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10M: counters & self-growth batch', () => {
    const withCounters = (c: MtgCardInstance, extra: Record<string, unknown>) =>
        ({ ...c, counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;
    const resolveStack = (s: MState): MState => {
        for (let i = 0; i < 30 && (s.fields.stack.length > 0 || s.fields.pending_choices.some(c => c.entityId === 'order_triggers')); i++) {
            const pc = s.fields.pending_choices.find(c => c.entityId === 'order_triggers');
            if (pc) {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            if (s.fields.pending_choices.length > 0) break; // a blocking choice — the caller answers it
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        return s;
    };

    // ── Pentad Prism (Sunburst via tracksColorsSpent + charge-for-any-color) ──
    // KEPT: asserts the mana ability does NOT tap the source (noTap cost) — not
    // checked in the co-located card.test.ts.
    it('Pentad Prism removes a charge counter to add one mana of any color; empty of charges, it cannot', () => {
        let s = makeState({ floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [withCounters(mtgCard('prism', 'pentad_prism'), { charge: 2 })], player_2: [] } });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'prism', abilityKey: 'r' }).state; // pick red
        expect(s.counters.floating_mana.player_1).toBe('R');
        const prism = s.fields.battlefield.player_1!.find(c => c.id === 'prism')!;
        expect(prism.counters!.charge).toBe(1); // one charge spent
        expect(prism.counters!.tapped).toBe(false); // noTap — removing the counter is the cost
        // Drain the last charge, then it's dry.
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'prism', abilityKey: 'g' }).state;
        expect(s.counters.floating_mana.player_1).toBe('RG');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'prism')!.counters!.charge).toBe(0);
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'prism', abilityKey: 'w' }).error).toContain('charge');
    });

});
