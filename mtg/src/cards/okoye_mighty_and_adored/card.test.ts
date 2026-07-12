// Per-card oracle test for Okoye, Mighty and Adored. Oracle:
//   When Okoye enters, you become the monarch.
//   At the beginning of combat on your turn, put a +1/+1 counter on target
//   creature. Whenever that creature attacks the monarch this turn, it gains
//   double strike and trample until end of turn.
import { MState, mtgCard, makeState, readyCreature, act, passUntil, declareAttackers, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const row = (iid: string, src: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'okoye_mighty_and_adored', kind: 'trigger', key, order: 0 });
function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
    for (let i = 0; i < 60; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc) {
            if (pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            const next = onChoice(s, pc);
            if (next) { s = next; continue; }
        }
        if (s.fields.stack.length > 0) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state; continue;
        }
        break;
    }
    return s;
}
const bfp1 = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;

describe('Okoye, Mighty and Adored', () => {
    it('ETB: you become the monarch', () => {
        let s = makeState({
            floating: { player_1: 'GGWW', player_2: '' },
            hand: { player_1: [mtgCard('oko', 'okoye_mighty_and_adored')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'oko' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, () => null);
        expect(s.counters.monarch).toBe('player_1');
    });

    it('begin-combat rally: posts the aim choice and places a +1/+1 counter on the chosen creature', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('oko', 'okoye_mighty_and_adored'), readyCreature('atk', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [row('ry', 'oko', 'rally')] } as MState;
        s = passUntil(s, 'combat_start', 'player_1');
        s = drive(s, (st, pc) => pc.entityId === 'okoye_mighty_and_adored_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'atk' } }).state : null);
        expect(bfp1(s, 'atk').counters!.plus1).toBe(1);
    });

    it('valor: the stamped creature attacking the monarch gains double strike and trample', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('oko', 'okoye_mighty_and_adored'), readyCreature('atk', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [row('ry', 'oko', 'rally')], counters: { ...s.counters, monarch: 'player_2' } } as MState;
        s = passUntil(s, 'combat_start', 'player_1');
        s = drive(s, (st, pc) => pc.entityId === 'okoye_mighty_and_adored_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'atk' } }).state : null);
        s = passUntil(s, 'combat_attackers', 'player_1');
        s = declareAttackers(s, 'player_1', ['atk']).state;
        s = drive(s, () => null);
        const atk = bfp1(s, 'atk');
        expect(hasKeyword(s, atk, 'doubleStrike')).toBe(true);
        expect(hasKeyword(s, atk, 'trample')).toBe(true);
    });

    it('valor: NO grant when the attacked player is not the monarch', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('oko', 'okoye_mighty_and_adored'), readyCreature('atk', 'grizzly_bears')], player_2: [] },
        });
        // monarch is nobody — attacking player_2 is not "attacking the monarch".
        s = { ...s, effects: [row('ry', 'oko', 'rally')], counters: { ...s.counters, monarch: '' } } as MState;
        s = passUntil(s, 'combat_start', 'player_1');
        s = drive(s, (st, pc) => pc.entityId === 'okoye_mighty_and_adored_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'atk' } }).state : null);
        s = passUntil(s, 'combat_attackers', 'player_1');
        s = declareAttackers(s, 'player_1', ['atk']).state;
        s = drive(s, () => null);
        const atk = bfp1(s, 'atk');
        expect(hasKeyword(s, atk, 'doubleStrike')).toBe(false);
        expect(hasKeyword(s, atk, 'trample')).toBe(false);
    });

    // Okoye is Legendary, so two under one controller can't coexist and the
    // rally trigger can never fire twice in one begin-combat pass. The valor
    // watcher IS a genuine batched surface though: a single Okoye can stamp two
    // creatures across an extra combat (or two Okoyes across seats in multiplayer),
    // and both stamped creatures then attack the monarch in ONE DECLARE_ATTACKERS
    // pass. Seed two valor rows (the shape inspire adds) and batch them.
    it('BATCHED: two valor rows fire on one DECLARE_ATTACKERS — both attackers get double strike + trample, no collision', () => {
        const valorRow = (iid: string, creature: string) =>
            ({ instanceId: iid, sourceInstanceId: creature, sourceTemplateId: 'okoye_mighty_and_adored',
               kind: 'trigger', key: 'valor', order: 0, counters: { creature, untilEndOfTurn: true } });
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('b1', 'grizzly_bears'), readyCreature('b2', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [valorRow('v1', 'b1'), valorRow('v2', 'b2')], counters: { ...s.counters, monarch: 'player_2' } } as MState;
        s = declareAttackers(s, 'player_1', ['b1', 'b2']).state; // both attack the monarch in one pass
        s = drive(s, () => null);
        const b1 = bfp1(s, 'b1'), b2 = bfp1(s, 'b2');
        expect(hasKeyword(s, b1, 'doubleStrike')).toBe(true);
        expect(hasKeyword(s, b1, 'trample')).toBe(true);
        expect(hasKeyword(s, b2, 'doubleStrike')).toBe(true); // second row fired distinctly
        expect(hasKeyword(s, b2, 'trample')).toBe(true);
    });
});
