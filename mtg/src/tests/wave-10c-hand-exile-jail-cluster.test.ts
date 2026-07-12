// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10c hand-exile jail cluster', () => {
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

    it('Tidehollow Sculler: only lands in hand → decline is legal (totality), nothing exiled', () => {
        let s = makeState({
            floating: { player_1: 'WB', player_2: '' },
            hand: {
                player_1: [mtgCard('scu', 'tidehollow_sculler')],
                player_2: [mtgCard('land', 'forest')],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'scu' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (st, pc) => pc.entityId === 'tidehollow_sculler_exile'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).state : null);
        expect((s.fields.exile.player_2 || [])).toHaveLength(0);
        expect(handIds(s, 'player_2')).toEqual(['land']);
    });

    it('Deep-Cavern Bat: exile is optional — controller may decline even with a nonland present', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            hand: {
                player_1: [mtgCard('bat', 'deep_cavern_bat')],
                player_2: [mtgCard('bolt', 'lightning_bolt')],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bat' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (st, pc) => pc.entityId === 'deep_cavern_bat_exile'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).state : null);
        expect((s.fields.exile.player_2 || [])).toHaveLength(0);
        expect(handIds(s, 'player_2')).toEqual(['bolt']); // declined — card stays
    });

    it('Two jailers die in one batch (Day of Judgment): each returns ITS card to hand (batched release)', () => {
        let s = makeState({
            floating: { player_1: 'WWWW', player_2: '' }, // Day of Judgment 2WW
            hand: { player_1: [mtgCard('doj', 'day_of_judgment')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('t1', 'tidehollow_sculler'), readyCreature('t2', 'tidehollow_sculler')],
                player_2: [],
            },
        });
        // Each Sculler has already jailed a distinct card (jailedBy = its instance id).
        // The `release` trigger rows are what entry would have registered.
        s = { ...s,
            effects: [
                { instanceId: 'r1', sourceInstanceId: 't1', sourceTemplateId: 'tidehollow_sculler', kind: 'trigger', key: 'release', order: 0 },
                { instanceId: 'r2', sourceInstanceId: 't2', sourceTemplateId: 'tidehollow_sculler', kind: 'trigger', key: 'release', order: 1 },
            ],
            fields: { ...s.fields, exile: { player_1: [], player_2: [
                { ...mtgCard('n1', 'lightning_bolt'), counters: { jailedBy: 't1' } },
                { ...mtgCard('n2', 'lightning_bolt'), counters: { jailedBy: 't2' } },
            ] } },
        } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'doj' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → both Scullers die in one batch
        s = drive(s, () => null); // order + resolve the two release triggers
        expect(handIds(s, 'player_2').sort()).toEqual(['n1', 'n2']); // both returned to owner's hand
        expect((s.fields.exile.player_2 || [])).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'tidehollow_sculler')).toHaveLength(0);
    });
});
