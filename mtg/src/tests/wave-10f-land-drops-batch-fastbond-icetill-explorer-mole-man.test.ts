// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10f land-drops batch (Fastbond, Icetill Explorer, Mole Man)', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const row = (iid: string, src: string, tpl: string, key: string, order: number) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, kind: 'trigger', key, order });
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

    it('an exiled land under an impulse permission is offered by PLAY_LAND and can be played', () => {
        let s = makeState({ hand: { player_1: [], player_2: [] } });
        s = { ...s, fields: { ...s.fields, exile: { player_1: [
            { ...mtgCard('exl', 'forest'), counters: { impulsePlayableBy: 'player_1', impulseTurn: s.turnState.turnNumber } } as MtgCardInstance,
        ], player_2: [] } } } as MState;
        // Enumerated for the client (the gap this closes) …
        const offers = availableActions(mtgDsl, s, 'player_1')
            .filter(a => a.type === 'PLAY_LAND' && (a.payload as { cardId?: string })?.cardId === 'exl');
        expect(offers).toHaveLength(1);
        // … and actually playable, consuming the land drop.
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: 'exl' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'exl')).toBe(true);
        expect((s.fields.exile.player_1 ?? []).some(c => c.id === 'exl')).toBe(false);
    });

    it('Icetill Explorer: +1 land drop and a land played from the graveyard', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('l1', 'forest')], player_2: [] },
            graveyard: { player_1: [mtgCard('gl', 'mountain')], player_2: [] },
            battlefield: { player_1: [onField('ice', 'icetill_explorer')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' }).state; // drop 1
        const fromGy = act(s, 'PLAY_LAND', 'player_1', { cardId: 'gl' }); // drop 2, from graveyard
        expect(fromGy.error).toBeUndefined();
        s = fromGy.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gl')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'gl')).toBe(false);
        // Allowance is 2 — a third land is rejected (no card left, but the cap holds).
        s = { ...s, fields: { ...s.fields, hand: { ...s.fields.hand, player_1: [mtgCard('l3', 'island')] } } } as MState;
        expect(act(s, 'PLAY_LAND', 'player_1', { cardId: 'l3' }).error).toBeDefined();
    });

    it('Mole Man: landfall makes a Moloid; the Moloid mills on attack', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('l1', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('mm', 'mole_man')], player_2: [] },
        });
        s = { ...s, effects: [row('burrow_mm', 'mm', 'mole_man', 'burrow', 0)] } as MState;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' }).state;
        s = drive(s, () => null); // landfall resolves → Moloid
        const moloid = s.fields.battlefield.player_1!.find(c => c.entityId === 'moloid_token');
        expect(moloid).toBeDefined();

        // Attack with the Moloid → optional mill.
        let c = makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('top', 'island'), mtgCard('next', 'forest')], player_2: [] },
            battlefield: { player_1: [readyCreature('mol', 'moloid_token')], player_2: [] },
        });
        c = { ...c, effects: [row('delve_mol', 'mol', 'moloid_token', 'delve', 0)] } as MState;
        c = declareAttackers(c, 'player_1', ['mol']).state;
        c = drive(c, (st, pc) => pc.entityId === 'moloid_token_grind'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mill: true } }).state : null);
        expect(c.fields.graveyard.player_1!.some(cc => cc.id === 'top')).toBe(true);
    });

    it('BATCHED landfall: Icetill Explorer mills and Mole Man makes a Moloid on the same land entry', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('l1', 'forest')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'island'), mtgCard('next', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('ice', 'icetill_explorer'), onField('mm', 'mole_man')], player_2: [] },
        });
        // Register both landfall triggers (hand-built permanents don't auto-register).
        s = { ...s, effects: [
            row('delve_ice', 'ice', 'icetill_explorer', 'delve', 0),
            row('burrow_mm', 'mm', 'mole_man', 'burrow', 0),
        ] } as MState;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' }).state;
        s = drainStack(s); // both landfall triggers resolve off the stack (CR 603.3), APNAP-ordered
        // One event, two sources: Icetill milled the top card; Mole Man made a Moloid.
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'top')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'moloid_token')).toBe(true);
    });
});
