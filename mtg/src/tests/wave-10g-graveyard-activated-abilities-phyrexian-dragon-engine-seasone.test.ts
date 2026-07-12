// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10g graveyard-activated abilities (Phyrexian Dragon Engine, Seasoned Pyromancer)', () => {
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    }

    it('Phyrexian Dragon Engine: unearth returns it with haste + the from-graveyard wheel, exiled at end step', () => {
        let s = makeState({
            floating: { player_1: 'RRRRR', player_2: '' },
            hand: { player_1: [mtgCard('junk', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'forest'), mtgCard('d3', 'mountain')], player_2: [] },
            graveyard: { player_1: [mtgCard('pde', 'phyrexian_dragon_engine')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'pde', abilityKey: 'unearth', payment: {} });
        expect(res.error).toBeUndefined();
        s = drive(res.state, (st, pc) => pc.entityId === 'phyrexian_dragon_engine_wheel'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { go: true } }).state : null);
        const pde = s.fields.battlefield.player_1!.find(c => c.id === 'pde');
        expect(pde).toBeDefined();
        expect(hasKeyword(s, pde! as Parameters<typeof hasKeyword>[1], 'haste')).toBe(true);
        expect(handIds(s, 'player_1').sort()).toEqual(['d1', 'd2', 'd3']); // wheeled: discarded junk, drew three
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'junk')).toBe(true);
        s = passUntil(s, 'end');
        s = drive(s, () => null);
        expect(s.fields.exile.player_1!.some(c => c.id === 'pde')).toBe(true); // end-step self-exile
    });
});
