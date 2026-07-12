// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10d colorless batch', () => {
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

    it('Mightstone and Weakstone: ETB modal — weaken gives -5/-5 until end of turn', () => {
        let s = makeState({
            floating: { player_1: 'CCCCC', player_2: '' },
            hand: { player_1: [mtgCard('ms', 'the_mightstone_and_weakstone')], player_2: [] },
            battlefield: { player_2: [readyCreature('big', 'archon_of_cruelty')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ms' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (st, pc) => pc.entityId === 'the_mightstone_and_weakstone_mode'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'weaken', target: 'big' } }).state : null);
        const big = s.fields.battlefield.player_2!.find(c => c.id === 'big')!;
        expect(calculatePower(s, big)).toBe(1); // 6 − 5
    });

    it("Portal to Phyrexia: upkeep reanimates from ANY graveyard under your control, compleated", () => {
        let s = makeState({
            phaseId: 'untap',
            battlefield: { player_1: [onField('ptl', 'portal_to_phyrexia')], player_2: [] },
            graveyard: { player_2: [mtgCard('dead', 'archon_of_cruelty')], player_1: [] },
        });
        s = { ...s, effects: [row('hv', 'ptl', 'portal_to_phyrexia', 'harvest', 0)] } as MState;
        s = passUntil(s, 'upkeep');
        s = drive(s, (st, pc) => pc.entityId === 'portal_to_phyrexia_pick'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'dead' } }).state : null);
        const dead = s.fields.battlefield.player_1!.find(c => c.id === 'dead')!;
        expect(dead).toBeDefined(); // under YOUR control
        expect(currentSubtypes(s, dead)).toContain('Phyrexian');
    });

    it('Tezzeret −7 emblem: at combat, 3 counters + a noncreature artifact becomes a 0/0 Robot creature', () => {
        let s = makeState({
            battlefield: { player_1: [
                onField('tez', 'tezzeret_cruel_captain', { loyalty: 8 }),
                onField('rock', 'sol_ring'),
            ], player_2: [] },
        });
        const ult = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tez', abilityKey: 'dominion', targets: [], payment: {} });
        expect(ult.error).toBeUndefined();
        s = drive(ult.state, () => null);
        expect(s.fields.command.player_1!.some(c => c.entityId === 'tezzeret_emblem')).toBe(true);
        s = passUntil(s, 'combat_start');
        s = drive(s, (st, pc) => pc.entityId === 'tezzeret_emblem_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'rock' } }).state : null);
        const rock = s.fields.battlefield.player_1!.find(c => c.id === 'rock')!;
        expect(rock.counters!.plus1).toBe(3);
        expect(isCreatureNow(s, rock)).toBe(true); // roboticized
        expect(calculatePower(s, rock)).toBe(3); // 0/0 + three counters
    });
});
