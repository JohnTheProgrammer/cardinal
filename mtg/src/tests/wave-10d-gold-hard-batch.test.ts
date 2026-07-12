// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10d gold/hard batch', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 60; i++) {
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
    const row = (iid: string, src: string, tpl: string, key: string, order: number) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, kind: 'trigger', key, order });

    it('Bloodbraid Challenger: cascade exiles to the first cheaper nonland; the hit casts free, the rest bottom', () => {
        let s = makeState({
            floating: { player_1: 'RRRGG', player_2: '' },
            hand: { player_1: [mtgCard('bb', 'bloodbraid_challenger')], player_2: [] },
            deck: { player_1: [mtgCard('ld', 'forest'), mtgCard('hit', 'sol_ring'), mtgCard('deep', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bb' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        // Cascade posted immediately at cast: forest (land, skipped past) + sol ring (mv1 < 5, hit).
        s = drive(s, (st, pc) => pc.entityId === 'cascade'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cast: true } }).state : null);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bb')).toBe(true); // Challenger resolved
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['deep', 'ld']); // forest bottomed
        const free = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hit', method: 'granted' });
        expect(free.error).toBeUndefined(); // no mana left — it's free
        s = free.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'hit')).toBe(true);
    });

    it('Cloak and Dagger: exiles an opposing CREATURE until it leaves; release returns it to the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'WBR', player_2: '' },
            hand: { player_1: [mtgCard('cd', 'cloak_and_dagger_entwined'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_2: [readyCreature('victim', 'psychic_frog')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cd' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (st, pc) => pc.entityId === 'cloak_and_dagger_entwined_exile'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { creature: 'victim' } }).state : null);
        expect((s.fields.exile.player_2 || []).map(c => c.id)).toEqual(['victim']);
        // Kill Cloak and Dagger (2 toughness) → the creature returns to the battlefield.
        const cnd = s.fields.battlefield.player_1!.find(c => c.entityId === 'cloak_and_dagger_entwined')!;
        // Pools emptied while the ETB resolved — refloat for the bolt.
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'R', player_2: '' } } } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: [cnd.id] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, () => null);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'victim')).toBe(true); // back on the battlefield
        expect((s.fields.exile.player_2 || [])).toHaveLength(0);
    });

    it("Cloak and Dagger: the chosen creature is a legal TARGET — a hexproof one can't be picked", () => {
        let s = makeState({
            floating: { player_1: 'WBR', player_2: '' },
            hand: { player_1: [mtgCard('cd', 'cloak_and_dagger_entwined')], player_2: [] },
            battlefield: { player_2: [readyCreature('cary', 'sylvan_caryatid')], player_1: [] }, // 0/3 hexproof
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cd' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        let sawChoice = false;
        s = drive(s, (st, pc) => {
            if (pc.entityId !== 'cloak_and_dagger_entwined_exile') return null;
            sawChoice = true;
            // Oracle "target creature" — hexproof blocks the opponent's pick…
            expect(act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { creature: 'cary' } }).error).toMatch(/hexproof/i);
            // …and declining is always legal (the "may").
            return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { creature: null } }).state;
        });
        expect(sawChoice).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'cary')).toBe(true); // not exiled
    });
});
