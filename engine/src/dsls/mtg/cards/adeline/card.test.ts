// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Adeline, Resplendent Cathar — vigilance, count CDA, attack muster', () => {
    const musterRow = (order: number, src = 'ade') =>
        ({ instanceId: `muster_${src}_${order}`, sourceInstanceId: src, sourceTemplateId: 'adeline', kind: 'trigger', key: 'muster', order });
    const cdaRow = (src = 'ade') =>
        ({ instanceId: `cda_${src}`, sourceInstanceId: src, sourceTemplateId: 'adeline', kind: 'modifier', key: 'cathar_count', order: 0, targetId: src });

    it("vigilance: Adeline attacks without tapping; her power equals your creature count", () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('ade', 'adeline'), readyCreature('claw', 'hired_claw')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), musterRow(0), cdaRow()] } as MState;
        const ade = () => s.fields.battlefield.player_1!.find(c => c.id === 'ade')!;
        s = declareAttackers(s, 'player_1', ['ade']).state;
        expect(ade().counters!.tapped).toBe(false); // vigilance — untapped after attacking
        s = drainStack(s); // muster resolves off the stack, adding a token
        // Adeline + Hired Claw + the muster token = 3 creatures → power 3.
        expect(calculatePower(s, ade())).toBe(3);
    });

    it('muster: creates a 1/1 white Human token tapped and attacking', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('ade', 'adeline')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), musterRow(0), cdaRow()] } as MState;
        s = declareAttackers(s, 'player_1', ['ade']).state;
        s = drainStack(s);
        const token = s.fields.battlefield.player_1!.find(c => c.entityId === 'human_token')!;
        expect(token).toBeDefined();
        expect(token.counters!.tapped).toBe(true);
        expect(token.counters!.attacking).toBe(true);
        expect(calculatePower(s, token)).toBe(1);
        expect(calculateToughness(s, token)).toBe(1);
    });

    it('the muster trigger fires only when ADELINE\'S controller is the attacker', () => {
        // Opponent attacks with their own creature; Adeline's controller (p1) is
        // not attacking, so no token is minted.
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'combat_attackers', priority: 'player_2',
            battlefield: { player_1: [readyCreature('ade', 'adeline')], player_2: [readyCreature('att', 'hired_claw')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), musterRow(0), cdaRow()] } as MState;
        s = declareAttackers(s, 'player_2', ['att']).state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'human_token')).toBe(false);
    });

    it('the count CDA tracks creatures leaving as well — a lone Adeline is 1 power', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('ade', 'adeline')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), cdaRow()] } as MState;
        const ade = s.fields.battlefield.player_1!.find(c => c.id === 'ade')!;
        expect(calculatePower(s, ade)).toBe(1); // she counts herself
        expect(calculateToughness(s, ade)).toBe(4); // toughness is a fixed 4
    });

    it('BATCHED: two attack triggers resolving off ONE DECLARE_ATTACKERS mint two distinct tokens', () => {
        // Adeline carries two muster trigger rows (index 0 and 1); both fire off
        // the single DECLARE_ATTACKERS event. The token-mint uniq guard must give
        // each token a distinct id — a collision would drop one to a single token.
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('ade', 'adeline')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), musterRow(0), musterRow(1), cdaRow()] } as MState;
        s = declareAttackers(s, 'player_1', ['ade']).state;
        s = drainStack(s);
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'human_token');
        expect(tokens).toHaveLength(2); // two distinct tokens, no id collision
        expect(new Set(tokens.map(t => t.id)).size).toBe(2);
        tokens.forEach(t => {
            expect(t.counters!.tapped).toBe(true);
            expect(t.counters!.attacking).toBe(true);
        });
        // CDA now sees Adeline + 2 tokens = 3 creatures.
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'ade')!)).toBe(3);
    });
});
