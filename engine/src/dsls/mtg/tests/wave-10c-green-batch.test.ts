// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10c green batch', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    /** Resolve everything on the stack + auto-order same-controller triggers,
     *  invoking `onChoice` for card-specific pending choices. Stops when quiet. */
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
            if (s.fields.stack.length > 0) {
                s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state;
                continue;
            }
            break;
        }
        return s;
    }

    it('Haywire Mite: sac to exile an artifact; dies-trigger gains 2 life', () => {
        let s = makeState({
            floating: { player_1: 'G', player_2: '' },
            battlefield: { player_1: [readyCreature('hm', 'haywire_mite')], player_2: [onField('art', 'sol_ring', { tapped: false })] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'hm', abilityKey: 'disarm', targets: ['art'], payment: {} }).state;
        expect(s.counters.health.player_1).toBe(22); // sac paid at activation → dies-trigger already gained 2
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // disarm resolves → exile
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('art');
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('hm');
    });

    it('Wistfulness evoked for {U}{U}: the muse mode draws two + discards, then it sacrifices itself', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('wis', 'wistfulness')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wis', method: 'evoke' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves; muse + evoke-sac trigger
        s = drive(s, (st, pc) => pc.entityId === 'wistfulness_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['d1'] } }).state : null);
        expect(handIds(s, 'player_1')).toContain('d2');             // drew two, kept one
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(expect.arrayContaining(['d1', 'wis'])); // discard + evoke sac
    });

    it('Wistfulness evoked for {U}{U} while Forests are untapped: spends the FLOAT, not the lands (hybrid picks fewest taps)', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            // The (GU)(GU) evoke could be paid 'GG' by tapping these Forests; the
            // floated {U}{U} must be spent instead (fewest taps) so the 'UU'/muse
            // mode fires — the regression the old first-payable-variant code hit.
            battlefield: { player_1: [
                { ...mtgCard('f1', 'forest'), counters: { tapped: false } },
                { ...mtgCard('f2', 'forest'), counters: { tapped: false } },
            ], player_2: [] },
            hand: { player_1: [mtgCard('wis', 'wistfulness')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wis', method: 'evoke' }).state;
        // the Forests were NOT tapped and the floated {U}{U} was consumed
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'f1')!.counters?.tapped).toBeFalsy();
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'f2')!.counters?.tapped).toBeFalsy();
        expect(s.counters.floating_mana.player_1 ?? '').toBe('');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves; UU spent → muse (draw two) mode
        s = drive(s, (st, pc) => pc.entityId === 'wistfulness_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['d1'] } }).state : null);
        expect(handIds(s, 'player_1')).toContain('d2'); // muse fired: drew two, kept one
    });
});
