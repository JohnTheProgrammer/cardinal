// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 7 — equipment, vehicles & recursion', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('Skullclamp: +1/-1 kills a 1/1, draws two, and the clamp survives unattached', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [artifact('clamp', 'skullclamp', {}), readyCreature('sailor', 'spectral_sailor')], player_2: [] },
        });
        s.effects = [{ instanceId: 'clamp_h', sourceInstanceId: 'clamp', sourceTemplateId: 'skullclamp', kind: 'trigger', key: 'harvest', order: 0 },
                     { instanceId: 'clamp_b', sourceInstanceId: 'clamp', sourceTemplateId: 'skullclamp', kind: 'modifier', key: 'equipped_boost', order: 0 }];
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'clamp', abilityKey: 'equip', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // equip resolves → 1/1 becomes 2/0 → dies
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('sailor');
        s = drainStack(s); // the harvest death trigger now resolves off the stack (CR 603.3)
        expect(s.fields.hand.player_1!).toHaveLength(2); // harvest drew 2
        const clamp = s.fields.battlefield.player_1!.find(c => c.id === 'clamp')!;
        expect(clamp.counters?.attachedTo).toBe(''); // unattached, not buried
    });

    it('living weapon: Nettlecyst brings its own Germ and the boost counts your artifacts', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            hand: { player_1: [mtgCard('cyst', 'nettlecyst')], player_2: [] },
            battlefield: { player_1: [artifact('ring', 'sol_ring', {})], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cyst' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the living-weapon ETB trigger now resolves off the stack (CR 603.3)
        const germ = s.fields.battlefield.player_1!.find(c => c.entityId === 'germ_token')!;
        expect(germ).toBeDefined();
        const cyst = s.fields.battlefield.player_1!.find(c => c.id === 'cyst')!;
        expect(cyst.counters?.attachedTo).toBe(germ.id);
        // Germ: 0/0 + (Sol Ring + Nettlecyst = 2 artifacts) = 2/2.
        expect(calculatePower(s, germ as Parameters<typeof calculatePower>[1])).toBe(2);
        expect(calculateToughness(s, germ as Parameters<typeof calculateToughness>[1])).toBe(2);
    });

    it('vehicles: an uncrewed Copter cannot attack; crewed, it attacks and loots', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('h1', 'mountain')], player_2: [] },
            battlefield: { player_1: [artifact('copter', 'smugglers_copter', { tapped: false, summoningSickness: false }),
                                       readyCreature('sailor', 'spectral_sailor')], player_2: [] },
        });
        s.effects = [{ instanceId: 'c_l', sourceInstanceId: 'copter', sourceTemplateId: 'smugglers_copter', kind: 'trigger', key: 'looter', order: 0 }];
        expect(declareAttackers(s, 'player_1', ['copter']).error)
            .toContain('not a creature');
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'copter', abilityKey: 'crew', payment: { tapCreatures: ['sailor'] } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sailor')!.counters?.tapped).toBe(true);
        s = declareAttackers(s, 'player_1', ['copter']).state;
        s = drainStack(s); // the looter trigger now resolves off the stack (CR 603.3) before posting its choice
        expect(s.fields.pending_choices[0]?.entityId).toBe('smugglers_copter_loot');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { draw: true } }).state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: 'h1' } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('h1');
    });

    it("Shorikai needs eight power to crew — a Pilot's bonus counts", () => {
        let s = makeState({
            battlefield: { player_1: [
                artifact('shorikai', 'shorikai_genesis_engine', { tapped: false, summoningSickness: false }),
                readyCreature('gris', 'griselbrand'), // 7 power
                { ...mtgCard('pilot', 'pilot_token'), isToken: true, counters: { tapped: false, summoningSickness: false } } as MtgCardInstance,
            ], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'shorikai', abilityKey: 'crew', payment: { tapCreatures: ['gris'] } }).error)
            .toContain('less than crew');
        // Griselbrand 7 + Pilot (1 power, crews as 3) = 10 ≥ 8.
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'shorikai', abilityKey: 'crew', payment: { tapCreatures: ['gris', 'pilot'] } }).state;
        expect(s.fields.stack).toHaveLength(1);
    });

    it('Sword of the Meek climbs out of the graveyard onto a 1/1', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            graveyard: { player_1: [{ ...mtgCard('sword', 'sword_of_the_meek'), owner: 'player_1' } as MtgCardInstance], player_2: [] },
            hand: { player_1: [mtgCard('sailor', 'spectral_sailor')], player_2: [] },
        });
        s.effects = [{ instanceId: 'meek', sourceInstanceId: 'sword', sourceTemplateId: 'sword_of_the_meek', kind: 'trigger', key: 'meek_return', order: 0 }];
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sailor' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // 1/1 enters → sword's "may return" trigger
        // The meek_return trigger resolves off the stack (CR 603.3) and posts a
        // "may" confirm choice — answer it to return + attach the sword.
        s = drainStack(s, (st, pc) => pc.entityId === 'sword_of_the_meek_return'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { return: true } }).state : null);
        const sword = s.fields.battlefield.player_1!.find(c => c.id === 'sword')!;
        expect(sword).toBeDefined();
        expect(sword.counters?.attachedTo).toBe('sailor');
        // Sailor is now 2/3.
        const sailor = s.fields.battlefield.player_1!.find(c => c.id === 'sailor')!;
        expect(calculateToughness(s, sailor as Parameters<typeof calculateToughness>[1])).toBe(3);
    });

    it('Shallow Grave raises the freshest corpse hasty, then exiles it; Corpse Dance buys itself back', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('d2', 'island')] },
            // 'old' entered the graveyard first (lower index); 'gris' arrived
            // later (higher index) — the TRUE top of the pile, i.e. the newest
            // creature card. Shallow Grave raises the topmost/newest one.
            graveyard: { player_1: [mtgCard('old', 'spectral_sailor'), mtgCard('gris', 'griselbrand')], player_2: [] },
            hand: { player_1: [mtgCard('grave', 'shallow_grave')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'grave' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('gris'); // NEWEST (topmost) creature, not 'old'
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s); // the end-step exile trigger now resolves off the stack (CR 603.3)
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('gris');

        let d = makeState({
            floating: { player_1: 'CCCCB', player_2: '' },
            graveyard: { player_1: [mtgCard('sailor', 'spectral_sailor')], player_2: [] },
            hand: { player_1: [mtgCard('dance', 'corpse_dance')], player_2: [] },
        });
        d = act(d, 'CAST_SPELL', 'player_1', { cardId: 'dance', options: ['buyback'] }).state;
        d = act(d, 'EXCHANGE_PRIORITY', 'player_1').state;
        d = act(d, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(d.fields.hand.player_1!.map(c => c.id)).toContain('dance'); // buyback
        expect(d.fields.battlefield.player_1!.map(c => c.id)).toContain('sailor');
    });

    it('Shadowspear strips hexproof so removal can land', () => {
        let s = makeState({
            floating: { player_1: 'CR', player_2: '' },
            hand: { player_1: [mtgCard('shock1', 'shock')], player_2: [] },
            battlefield: {
                player_1: [artifact('spear_eq', 'shadowspear', {})],
                player_2: [readyCreature('claw', 'hired_claw')],
            },
        });
        // Give the claw hexproof via a synthetic grant to prove the strip.
        mtgDsl.cards!.test_veil = { id: 'test_veil', name: 'Test Veil', types: ['enchantment'],
            modifiers: { veil: { aura: true, matchTarget: (_s, _src, t) => t.id === 'claw', grantKeywords: ['hexproof'] } } };
        try {
            s.effects = [{ instanceId: 'veil', sourceInstanceId: 'spear_eq', sourceTemplateId: 'test_veil', kind: 'modifier', key: 'veil', order: 0 }];
            expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'shock1', targets: ['claw'] }).error).toContain('hexproof');
            s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'spear_eq', abilityKey: 'unveil' }).state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
            expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'shock1', targets: ['claw'] }).error).toBeUndefined();
        } finally {
            delete mtgDsl.cards!.test_veil;
        }
    });
});
