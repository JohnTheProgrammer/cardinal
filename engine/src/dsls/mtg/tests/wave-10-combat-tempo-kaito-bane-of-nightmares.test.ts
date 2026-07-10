// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10 Combat & tempo — Kaito, Bane of Nightmares', () => {
    const kaitoCard = (loyalty = 4) =>
        ({ ...mtgCard('kaito', 'kaito_bane_of_nightmares'), counters: { loyalty } }) as MtgCardInstance;
    // Hand-built Kaito skips the entry pipeline: register its CDA static by hand.
    const withCDA = (s: MState): MState =>
        ({ ...s, effects: [...(s.effects ?? []), { instanceId: 'kaito_cda', sourceInstanceId: 'kaito', sourceTemplateId: 'kaito_bane_of_nightmares', kind: 'modifier', key: 'kaito_creature', order: 0 }] }) as MState;
    const resolveStack = (s: MState): MState => {
        for (let i = 0; i < 8 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
            s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state;
        }
        return s;
    };

    it("CDA: a 3/4 Ninja with hexproof on your turn while it has loyalty", () => {
        const s = withCDA(makeState({ activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: { player_1: [kaitoCard(4)], player_2: [] } }));
        const kaito = s.fields.battlefield.player_1![0]!;
        expect(isCreatureNow(s, kaito)).toBe(true);
        expect(hasKeyword(s, kaito, 'hexproof')).toBe(true);
        expect(calculatePower(s, kaito)).toBe(3);
        expect(calculateToughness(s, kaito)).toBe(4);
        expect(currentSubtypes(s, kaito)).toContain('Ninja');
    });

    it("CDA is off on the opponent's turn and at zero loyalty", () => {
        const opp = withCDA(makeState({ activePlayerId: 'player_2', phaseId: 'main1',
            battlefield: { player_1: [kaitoCard(4)], player_2: [] } }));
        expect(isCreatureNow(opp, opp.fields.battlefield.player_1![0]!)).toBe(false);
        expect(hasKeyword(opp, opp.fields.battlefield.player_1![0]!, 'hexproof')).toBe(false);
        const zero = withCDA(makeState({ activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: { player_1: [kaitoCard(0)], player_2: [] } }));
        expect(isCreatureNow(zero, zero.fields.battlefield.player_1![0]!)).toBe(false);
    });

    it('+1: creates an emblem giving your Ninjas +1/+1', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: { player_1: [kaitoCard(4), readyCreature('shin', 'fallen_shinobi')], player_2: [] } });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kaito', abilityKey: 'emblem' }).state;
        s = resolveStack(s);
        expect(s.fields.command.player_1!.some(c => c.entityId === 'kaito_emblem')).toBe(true);
        const shin = s.fields.battlefield.player_1!.find(c => c.id === 'shin')!; // printed Ninja
        expect(calculatePower(s, shin)).toBe(6);   // 5 + 1
        expect(calculateToughness(s, shin)).toBe(5); // 4 + 1
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'kaito')!.counters!.loyalty).toBe(5);
    });

    it('effective-types: Kaito, animated as a Ninja by his CDA, self-pumps under his own emblem', () => {
        // CDA active (your turn + loyalty) makes Kaito a 3/4 Ninja; the emblem's
        // anthem now matches EFFECTIVE subtypes, so his own emblem buffs him.
        let s = withCDA(makeState({ activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: { player_1: [kaitoCard(4)], player_2: [] } }));
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kaito', abilityKey: 'emblem' }).state;
        s = resolveStack(s);
        const kaito = s.fields.battlefield.player_1!.find(c => c.id === 'kaito')!;
        expect(currentSubtypes(s, kaito)).toContain('Ninja'); // live Ninja via the CDA
        expect(calculatePower(s, kaito)).toBe(4);   // 3 (CDA) + 1 (own emblem)
        expect(calculateToughness(s, kaito)).toBe(5); // 4 (CDA) + 1
    });

    it('−2: taps a target creature and puts two stun counters on it', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: { player_1: [kaitoCard(4)], player_2: [readyCreature('bear', 'grizzly_bears')] } });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kaito', abilityKey: 'tap_stun', targets: ['bear'] }).state;
        s = resolveStack(s);
        const bear = s.fields.battlefield.player_2!.find(c => c.id === 'bear')!;
        expect(bear.counters!.tapped).toBe(true);
        expect(bear.counters!.stun).toBe(2);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'kaito')!.counters!.loyalty).toBe(2); // 4 − 2
    });

    it('life-loss tracker: damage to a player bumps life_lost_this_turn', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'main1',
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // bolt resolves
        expect(s.counters.health.player_2).toBe(17); // 3 damage
        expect(s.counters.life_lost_this_turn.player_2).toBe(3);
    });

    it('ninjutsu: Kaito can sneak in as a tapped attacker during your combat', () => {
        const attacker = { ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: true, attacking: true, attackTarget: '', damage: 0 } } as MtgCardInstance;
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_blockers', priority: 'player_1',
            floating: { player_1: 'UBB', player_2: '' },
            hand: { player_1: [mtgCard('kaito', 'kaito_bane_of_nightmares')], player_2: [] },
            battlefield: { player_1: [attacker], player_2: [] } });
        const r = act(s, 'NINJUTSU', 'player_1', { cardId: 'kaito', returnId: 'bear' });
        expect(r.error).toBeUndefined();
        s = r.state;
        const kaito = s.fields.battlefield.player_1!.find(c => c.id === 'kaito');
        expect(kaito).toBeDefined();
        expect(kaito!.counters!.attacking).toBe(true);
        expect(kaito!.counters!.loyalty).toBe(4); // entered as a fresh planeswalker
        expect(isCreatureNow(s, kaito!)).toBe(true); // your turn + loyalty ⇒ a creature
    });
});
