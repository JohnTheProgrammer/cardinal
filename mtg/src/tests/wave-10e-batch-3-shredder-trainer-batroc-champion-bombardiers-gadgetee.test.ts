// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10e batch 3 (Shredder / Trainer / Batroc / Champion / Bombardiers / Gadgeteer)', () => {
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

    it('Thundertrap Trainer: offspring pays {4} extra for a 1/1 copy on entry', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCU', player_2: '' },
            hand: { player_1: [mtgCard('tt', 'thundertrap_trainer')], player_2: [] },
            deck: { player_1: [mtgCard('i1', 'lightning_bolt'), mtgCard('c1', 'basking_rootwalla'), mtgCard('i2', 'shock'), mtgCard('l1', 'forest')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tt', options: ['offspring'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (st, pc) => pc.entityId === 'thundertrap_trainer_pick'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'i1' } }).state : null);
        const otters = s.fields.battlefield.player_1!.filter(c => c.entityId === 'thundertrap_trainer');
        expect(otters).toHaveLength(2); // the Trainer + its 1/1 copy
        const copy = otters.find(c => c.isToken)!;
        expect(calculatePower(s, copy)).toBe(1); // printed-override 1/1
        expect(handIds(s, 'player_1')).toContain('i1'); // dug the instant
    });

    it('Broadside Bombardiers: boast only after attacking — 2 + sacrificed mana value to any target', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [
                readyCreature('bb', 'broadside_bombardiers'),
                onField('fuel', 'sol_ring'),
            ], player_2: [] },
        });
        // Before attacking: boast is gated.
        const early = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bb', abilityKey: 'boast', targets: ['player_2'], payment: { sacrifice: ['fuel'] } });
        expect(early.error).toContain('not attacked');
        s = declareAttackers(s, 'player_1', ['bb']).state;
        const boast = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bb', abilityKey: 'boast', targets: ['player_2'], payment: { sacrifice: ['fuel'] } });
        expect(boast.error).toBeUndefined();
        s = drive(boast.state, () => null);
        expect(s.counters.health.player_2).toBe(17); // 2 + Sol Ring's mana value 1
    });
});
