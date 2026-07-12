// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('planeswalkers in the crossfire', () => {
    it("damage removes loyalty; Obliterating Bolt's rider EXILES a walker it kills", () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [], player_2: [mtgCard('ob', 'obliterating_bolt')] },
            battlefield: { player_1: [{ ...mtgCard('jaya', 'jaya_fiery_negotiator'), counters: { loyalty: 4, activations_loyalty: 0 } }], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'ob', targets: ['jaya'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // 4 damage → loyalty 0 → dies

        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0);
        expect(s.fields.exile.player_1!.some(c => c.id === 'jaya')).toBe(true);  // the rider!
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'jaya')).toBe(false);
    });

    it('Obliterating Bolt REFUSES a player — the stand-in era is over', () => {
        const s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [], player_2: [mtgCard('ob', 'obliterating_bolt')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'ob', targets: ['player_1'] }).error)
            .toMatch(/not a creature or planeswalker/i);
    });

    it('an attacker may be sent at a planeswalker: its damage strips loyalty, not life', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('swift', 'monastery_swiftspear')],
                player_2: [{ ...mtgCard('jaya', 'jaya_fiery_negotiator'), counters: { loyalty: 4, activations_loyalty: 0 } }],
            },
        });
        s = declareAttackers(s, 'player_1', ['swift'], { swift: 'jaya' }).state;
        s = passUntil(s, 'combat_end');
        expect(s.counters.health.player_2).toBe(20); // the player was never the objective
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'jaya')!.counters!.loyalty).toBe(3);
    });

    it('the legend rule: the CONTROLLER chooses the survivor (CR 704.5j)', () => {
        let s = makeState({
            battlefield: { player_1: [
                { ...mtgCard('jaya_old', 'jaya_fiery_negotiator'), counters: { loyalty: 9, activations_loyalty: 0 } },
                { ...mtgCard('jaya_new', 'jaya_fiery_negotiator'), counters: { loyalty: 4, activations_loyalty: 0 } },
            ], player_2: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // any dispatch → SBA sweep
        const lr = s.fields.pending_choices.find(c => c.entityId === 'legend_rule');
        expect(lr).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { keep: 'nonsense' } }).error).toBeTruthy();
        // Keep the OLD one — the counter-laden copy the auto-newest rule
        // used to kill.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { keep: 'jaya_old' } }).state;
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toEqual(['jaya_old']);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'jaya_new')).toBe(true);
        expect(s.fields.pending_choices).toHaveLength(0); // no re-pose after the cull
    });

    it("the −8 emblem copies your red instants twice (new targets offered per copy, then they cease)", () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('sh', 'shock')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('jaya', 'jaya_fiery_negotiator'), counters: { loyalty: 9, activations_loyalty: 0 } }], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'emblem' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // emblem arrives
        expect(s.fields.command.player_1!.some(c => c.entityId === 'jaya_emblem')).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'jaya')!.counters!.loyalty).toBe(1);

        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['player_2'] }).state;
        expect(s.fields.stack).toHaveLength(3); // the shock + two copies above it
        // "You may choose new targets for the copies" — one choice per copy;
        // keep the first, retarget the second at the caster's own face.
        expect(s.fields.pending_choices.filter(c => c.entityId === 'copy_retarget')).toHaveLength(2);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cancel: true } }).error)
            .toMatch(/not optional/i); // mandatory copies can't be cancelled
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: ['player_1'] } }).state;
        for (let i = 0; i < 3; i++) {
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        }
        expect(s.counters.health.player_2).toBe(16); // one copy + the original
        expect(s.counters.health.player_1).toBe(18); // the retargeted copy
        // Copies cease when they leave the stack; only the real card rests.
        expect(s.fields.graveyard.player_1!.filter(c => c.entityId === 'shock')).toHaveLength(1);
    });
});
