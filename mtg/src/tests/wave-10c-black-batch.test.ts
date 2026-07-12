// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10c black batch', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc) {
                if (pc.entityId === 'order_triggers') {
                    const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                    s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                    continue;
                }
                const next = onChoice(s, pc);
                if (next) { s = next; continue; }
            }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    }

    it('Overlord of the Balemurk (impending): enters a non-creature with 5 time counters', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            hand: { player_1: [mtgCard('ov', 'overlord_of_the_balemurk')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'elvish_mystic'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ov', method: 'impending' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves; enters + dredge mills
        // reclaim the milled creature.
        s = drive(s, (st, pc) => pc.entityId === 'overlord_of_the_balemurk_reclaim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'd1' } }).state : null);
        const ov = s.fields.battlefield.player_1!.find(c => c.id === 'ov')!;
        expect(ov.counters!.time).toBe(5);
        expect(handIds(s, 'player_1')).toContain('d1'); // milled creature reclaimed
    });
});
