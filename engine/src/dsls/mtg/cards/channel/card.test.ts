// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Channel — a granted player-level pay-life-for-{C} mana ability', () => {
    const hasChannel = (s: MState, pid: string) =>
        (s.effects ?? []).some(e => e.kind === 'permission' && e.key === 'channel' && e.targetId === pid);
    // Hand-built channel permission row (as the sorcery's resolveEffect registers).
    const channelRow = (pid: string) => ({
        instanceId: `channel_${pid}`, sourceInstanceId: `ch_src_${pid}`, sourceTemplateId: 'channel',
        kind: 'permission' as const, key: 'channel', order: 0, targetId: pid, counters: { untilEndOfTurn: true },
    });

    it('cast {G}{G} → grants the permission; then pay 1 life per {C}, repeatably', () => {
        let s = makeState({ floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('ch', 'channel')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Channel resolves
        expect(hasChannel(s, 'player_1')).toBe(true);
        expect(hasChannel(s, 'player_2')).toBe(false); // only the caster
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ch')).toBe(true); // sorcery to graveyard, permission survives

        // First activation: −1 life, +{C}.
        let res = act(s, 'CHANNEL_MANA', 'player_1');
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(19);
        expect(s.counters.floating_mana.player_1).toBe('C');
        // Repeatable.
        res = act(s, 'CHANNEL_MANA', 'player_1');
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(18);
        expect(s.counters.floating_mana.player_1).toBe('CC');
    });

    it('is enumerated for the caster (permission + life), never for a player without it', () => {
        const s = makeState({ health: { player_1: 5, player_2: 5 },
            battlefield: { player_1: [], player_2: [] } });
        const t = { ...s, effects: [mtgCrownStealRow('player_1'), channelRow('player_1')] } as MState;
        expect(availableActions(mtgDsl, t, 'player_1').some(a => a.type === 'CHANNEL_MANA')).toBe(true);
        expect(availableActions(mtgDsl, t, 'player_2').some(a => a.type === 'CHANNEL_MANA')).toBe(false);
        // Without the permission at all, nobody is offered it.
        expect(availableActions(mtgDsl, s, 'player_1').some(a => a.type === 'CHANNEL_MANA')).toBe(false);
    });

    it('rejected without the Channel permission', () => {
        const s = makeState({ floating: { player_1: '', player_2: '' } });
        expect(act(s, 'CHANNEL_MANA', 'player_1').error).toMatch(/no Channel mana ability/i);
    });

    it('paying the last point of life is legal → you drop to 0 and lose (SBA)', () => {
        let s = makeState({ health: { player_1: 1, player_2: 20 } });
        s = { ...s, effects: [mtgCrownStealRow('player_1'), channelRow('player_1')] } as MState;
        const res = act(s, 'CHANNEL_MANA', 'player_1');
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(0);
        expect(s.counters.floating_mana.player_1).toBe('C'); // the {C} is produced even as you die
        expect(s.counters.game_over).toBe(true);
        expect(s.counters.winner).toBe('player_2');
        // At 0 life a further activation is illegal (can't pay 1 life).
        expect(act(s, 'CHANNEL_MANA', 'player_1').error).toBeDefined();
    });

    it('expires at end of turn — no permission (and no offer) next turn', () => {
        let s = makeState({ floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('ch', 'channel')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [mtgCard('d3', 'island'), mtgCard('d4', 'island')] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(hasChannel(s, 'player_1')).toBe(true);
        s = passUntil(s, 'main1', 'player_2'); // cross player_1's cleanup
        expect(hasChannel(s, 'player_1')).toBe(false);
        expect(act(s, 'CHANNEL_MANA', 'player_1').error).toBeDefined();
    });
});
