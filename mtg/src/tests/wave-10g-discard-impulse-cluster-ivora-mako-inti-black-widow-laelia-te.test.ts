// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10g discard/impulse cluster (Ivora, Mako, Inti, Black Widow, Laelia, Tersa)', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const trigRow = (iid: string, src: string, tpl: string, key: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger', order: 0 });
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 60; i++) {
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
    const bf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;

    it('cycling IS a discard: one cycle feeds BOTH Ivora and Marauding Mako (+1 each)', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },      // pays cycling {2}
            hand: { player_1: [mtgCard('misc', 'miscalculation')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('ivo', 'ivora_insatiable_heir'), onField('mako', 'marauding_mako')], player_2: [] },
        });
        s = { ...s, effects: [
            trigRow('engorge_ivo', 'ivo', 'ivora_insatiable_heir', 'engorge'),
            trigRow('feed_mako', 'mako', 'marauding_mako', 'feed'),
        ] } as MState;
        s = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'misc' }).state;
        s = drive(s, () => null);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'misc')).toBe(true); // discarded
        expect(handIds(s, 'player_1')).toContain('d1');                            // cycling drew
        expect(bf(s, 'ivo').counters!.plus1).toBe(1);
        expect(bf(s, 'mako').counters!.plus1).toBe(1);
    });

    it('Black Widow: the any-color rider lets off-color mana pay for the impulse cast (only with the flag)', () => {
        // Two impulse-granted red bolts in exile; only `flag` carries Black
        // Widow's castAnyColor rider. Controller has ONLY off-color {W}.
        let s = makeState({ floating: { player_1: 'W', player_2: '' }, hand: { player_1: [], player_2: [] } });
        s = { ...s, fields: { ...s.fields, exile: { player_1: [
            { ...mtgCard('flag', 'lightning_bolt'), counters: { impulsePlayableBy: 'player_1', impulseTurn: s.turnState.turnNumber, castAnyColor: true } } as MtgCardInstance,
            { ...mtgCard('plain', 'lightning_bolt'), counters: { impulsePlayableBy: 'player_1', impulseTurn: s.turnState.turnNumber } } as MtgCardInstance,
        ], player_2: [] } } } as MState;
        // Without the rider, {R} cannot be paid by {W}.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'plain', targets: ['player_2'] }).error).toMatch(/not enough mana/i);
        // With the rider, the {R} pip is generic → {W} pays.
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'flag', targets: ['player_2'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1 ?? '').toBe(''); // the {W} was spent
        expect(s.fields.stack.some(c => c.id === 'flag')).toBe(true);
    });

    it('Tersa: ETB loots (discard two, draw two) — the two discards feed a Marauding Mako +2', () => {
        let s = makeState({
            floating: { player_1: 'RRR', player_2: '' },           // pays {2}{R}
            hand: { player_1: [mtgCard('tersa', 'tersa_lightshatter'), mtgCard('a', 'shock'), mtgCard('b', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [onField('mako', 'marauding_mako')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('feed_mako', 'mako', 'marauding_mako', 'feed')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tersa' }).state; // Tersa registers its own triggers on entry
        s = drive(s, (st, pc) => pc.entityId === 'tersa_lightshatter_loot'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['a', 'b'] } }).state : null);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'tersa')).toBe(true);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['a', 'b']);
        expect(handIds(s, 'player_1')).toEqual(expect.arrayContaining(['d1', 'd2'])); // drew two
        expect(bf(s, 'mako').counters!.plus1).toBe(2);             // two discards in the batch
    });

});
