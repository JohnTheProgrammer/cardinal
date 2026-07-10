// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness.
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, drainStack, hasKeyword, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Aang and La, Ocean\'s Fury — reach/trample stats and the tapped-counter attack trigger', () => {
    it('is a 5/5 with reach and trample', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('aang', 'aang_and_la')], player_2: [] },
        });
        const aang = s.fields.battlefield.player_1!.find(c => c.id === 'aang')!;
        expect(calculatePower(s, aang)).toBe(5);
        expect(calculateToughness(s, aang)).toBe(5);
        expect(hasKeyword(s, aang, 'reach')).toBe(true);
        expect(hasKeyword(s, aang, 'trample')).toBe(true);
    });

    it('attacking puts a +1/+1 counter on every tapped creature you control, but not untapped ones', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [
                readyCreature('aang', 'aang_and_la'),
                { ...readyCreature('already_tapped', 'hired_claw'), counters: { tapped: true, summoningSickness: false, damage: 0 } },
                readyCreature('untapped_friend', 'hired_claw'),
            ], player_2: [] },
        });
        // A hand-built battlefield skips registerPrintedAbilities — seed the
        // trigger row it would have registered on entry (see faerie_mastermind).
        s = { ...s, effects: [
            ...(s.effects ?? []),
            { instanceId: 'aang_tide', sourceInstanceId: 'aang', sourceTemplateId: 'aang_and_la', kind: 'trigger', key: 'tide', order: 0 },
        ] } as MState;
        const res = declareAttackers(s, 'player_1', ['aang']);
        expect(res.error).toBeUndefined();
        s = res.state;
        s = drainStack(s); // the attack trigger resolves off the stack (CR 603.3)
        const byId = (id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;
        expect(byId('aang').counters?.tapped).toBe(true); // attacking taps Aang itself
        expect(byId('aang').counters?.plus1).toBe(1);
        expect(byId('already_tapped').counters?.plus1).toBe(1);
        expect(byId('untapped_friend').counters?.plus1).toBeUndefined();
    });
});
