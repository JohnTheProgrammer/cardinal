// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe("Aang's Iceberg — flash jail + waterbend sacrifice", () => {
    // Flash-cast the Iceberg from p1's hand and resolve it onto the battlefield,
    // returning the state at the freeze_pick choice (bind ability on the stack).
    const flashInIceberg = (s: MState): MState => {
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'berg' });
        expect(cast.error).toBeUndefined();
        let t = cast.state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // Iceberg resolves → ETB trigger
        return t;
    };

    it('flash: castable at instant speed on the opponent turn', () => {
        // makeState defaults to p1's main1; put priority scenario on p2's turn.
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_1',
            floating: { player_1: 'WWW' },
            hand: { player_1: [mtgCard('berg', 'aangs_iceberg')] },
            battlefield: { player_2: [readyCreature('c', 'hired_claw')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'berg' });
        expect(cast.error).toBeUndefined(); // Flash — legal on the opponent's turn
    });

    it('ETB exiles the chosen OTHER nonland permanent until the Iceberg leaves; it returns on sacrifice', () => {
        let s = makeState({
            floating: { player_1: 'WWWWWW' }, // cast {2}{W} + waterbend {3}
            hand: { player_1: [mtgCard('berg', 'aangs_iceberg')] },
            battlefield: { player_2: [readyCreature('claw', 'hired_claw')] },
        });
        s = flashInIceberg(s);
        // The freeze_pick choice is posted; bind ability waits on the stack.
        const pick = s.fields.pending_choices.find(c => c.entityId === 'aangs_iceberg_freeze_pick')!;
        expect(pick).toBeDefined();
        // The Iceberg itself is "another permanent" only — self-target refused.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'berg' } }).error)
            .toMatch(/another permanent/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'claw' } }).state;
        s = drainStack(s); // bind ability resolves → exile
        const jailed = s.fields.exile.player_2!.find(c => c.id === 'claw')!;
        expect(jailed).toBeDefined();
        expect(jailed.counters!.jailedBy).toBe('berg');
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);

        // Waterbend {3}: sacrifice the Iceberg → its prisoner returns to the battlefield.
        const melt = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'berg', abilityKey: 'melt', payment: {} });
        expect(melt.error).toBeUndefined();
        s = melt.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'berg')).toBe(false); // sacrificed
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'berg')).toBe(true);
        // Release trigger returns the jailed claw to its owner's battlefield.
        s = drainStack(s);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'claw')).toBe(true);
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
    });

    it('"up to one": declining the freeze_pick exiles nothing', () => {
        let s = makeState({
            floating: { player_1: 'WWW' },
            hand: { player_1: [mtgCard('berg', 'aangs_iceberg')] },
            battlefield: { player_2: [readyCreature('claw', 'hired_claw')] },
        });
        s = flashInIceberg(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'aangs_iceberg_freeze_pick')).toBe(true);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state; // decline
        s = drainStack(s);
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0); // nothing exiled
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'claw')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'berg')).toBe(true); // Iceberg stays
    });

    it('totality: with no OTHER nonland permanent to exile, the ETB posts no choice', () => {
        // Only lands and the Iceberg itself exist — nothing legal to freeze.
        let s = makeState({
            floating: { player_1: 'WWW' },
            hand: { player_1: [mtgCard('berg', 'aangs_iceberg')] },
            battlefield: { player_2: [{ ...mtgCard('isle', 'island'), counters: { tapped: false } } as MtgCardInstance] },
        });
        s = flashInIceberg(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'aangs_iceberg_freeze_pick')).toBe(false);
        expect(s.fields.stack.some(c => c.entityId?.includes('bind'))).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'berg')).toBe(true);
    });

    it('waterbend {3}: sacrifice, then scry 2 (a scry choice is posted)', () => {
        let s = makeState({
            floating: { player_1: 'WWWWWW' },
            hand: { player_1: [mtgCard('berg', 'aangs_iceberg')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')] },
            battlefield: { player_2: [] },
        });
        // Flash it in with nothing to freeze (empty p2 board) → straight onto battlefield.
        s = flashInIceberg(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'berg')).toBe(true);
        const melt = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'berg', abilityKey: 'melt', payment: {} });
        expect(melt.error).toBeUndefined();
        s = melt.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'berg')).toBe(true); // sacrificed as a cost
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // melt resolves → scry 2 posts
        const scry = s.fields.pending_choices.find(c => c.entityId === 'aangs_iceberg_scry');
        expect(scry).toBeDefined();
        expect(scry!.counters!.n).toBe(2);
    });

    it('BATCHED-invariant: two Icebergs key their prisoners independently — releasing one frees only its own', () => {
        // Each Iceberg has already jailed a distinct creature (jailedBy = its
        // instance id). Sacrificing one Iceberg's release trigger must return
        // ONLY the card it jailed, never the other jailer's prisoner — the
        // source-keying that keeps simultaneous jail releases from cross-firing.
        let s = makeState({
            floating: { player_1: 'WWWWWW' },
            battlefield: {
                player_1: [
                    { ...mtgCard('b1', 'aangs_iceberg'), counters: { tapped: false } } as MtgCardInstance,
                    { ...mtgCard('b2', 'aangs_iceberg'), counters: { tapped: false } } as MtgCardInstance,
                ],
                player_2: [],
            },
            exile: {
                player_1: [],
                player_2: [
                    { ...mtgCard('p1', 'hired_claw'), counters: { jailedBy: 'b1' } } as MtgCardInstance,
                    { ...mtgCard('p2', 'spectral_sailor'), counters: { jailedBy: 'b2' } } as MtgCardInstance,
                ],
            },
        });
        // Register both release triggers (hand-built board runs no registration).
        s = { ...s, effects: [...(s.effects ?? []),
            { instanceId: 'rel_b1', sourceInstanceId: 'b1', sourceTemplateId: 'aangs_iceberg', kind: 'trigger', key: 'release', order: 0 },
            { instanceId: 'rel_b2', sourceInstanceId: 'b2', sourceTemplateId: 'aangs_iceberg', kind: 'trigger', key: 'release', order: 1 },
        ] } as MState;
        // Sacrifice b1 only.
        const melt = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'melt', payment: {} });
        expect(melt.error).toBeUndefined();
        s = drainStack(melt.state);
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toEqual(['p1']); // only b1's prisoner returned
        expect(s.fields.exile.player_2!.map(c => c.id)).toEqual(['p2']);       // b2's prisoner still jailed
    });
});
