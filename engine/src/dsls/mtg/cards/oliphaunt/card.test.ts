// Per-card oracle test for Oliphaunt. Oracle:
//   Trample.
//   Whenever this creature attacks, another target creature you control gets
//   +2/+0 and gains trample until end of turn.
//   Mountaincycling {1}.
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, calculatePower, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const row = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'oliphaunt', kind: 'trigger', key: 'trumpet', order: 0 });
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

describe('Oliphaunt', () => {
    it('attack trigger: another creature you control gets +2/+0 and trample', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('oli', 'oliphaunt'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [row('t1', 'oli')] } as MState;
        s = declareAttackers(s, 'player_1', ['oli']).state;
        s = drive(s, (st, pc) => pc.entityId === 'oliphaunt_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } }).state : null);
        const bear = bfp1(s, 'bear');
        expect(calculatePower(s, bear)).toBe(4); // 2 + 2
        expect(hasKeyword(s, bear, 'trample')).toBe(true);
    });

    it('"another target creature you control": the aim choice cannot target Oliphaunt itself', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('oli', 'oliphaunt'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [row('t1', 'oli')] } as MState;
        s = declareAttackers(s, 'player_1', ['oli']).state;
        const aim = s.fields.pending_choices.find(c => c.entityId === 'oliphaunt_aim');
        expect(aim).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'oli' } }).error).toBeTruthy();
    });

    it('totality: with no OTHER creature to buff, the attack trigger does not post', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('oli', 'oliphaunt')], player_2: [] },
        });
        s = { ...s, effects: [row('t1', 'oli')] } as MState;
        s = declareAttackers(s, 'player_1', ['oli']).state;
        expect(s.fields.pending_choices.some(c => c.entityId === 'oliphaunt_aim')).toBe(false);
        expect(s.fields.stack.some(c => c.entityId === 'oliphaunt_charge')).toBe(false);
    });

    it('Mountaincycling {1}: discard to search a Mountain into hand', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('oli', 'oliphaunt')], player_2: [] },
            deck: { player_1: [mtgCard('spell', 'shock'), mtgCard('mtn', 'mountain')], player_2: [] },
        });
        s = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'oli' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'spell' } }).error).toBeTruthy(); // not a Mountain
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'mtn' } }).state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'mtn')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'oli')).toBe(true);
    });

    it('BATCHED: two Oliphaunts attack together — two aim choices, both pumps land, no id collision', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [
                readyCreature('oli1', 'oliphaunt'), readyCreature('oli2', 'oliphaunt'), readyCreature('bear', 'grizzly_bears'),
            ], player_2: [] },
        });
        s = { ...s, effects: [row('t1', 'oli1'), row('t2', 'oli2')] } as MState;
        s = declareAttackers(s, 'player_1', ['oli1', 'oli2']).state; // both trumpet triggers gather in one pass
        s = drive(s, (st, pc) => pc.entityId === 'oliphaunt_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } }).state : null); // both buff the bear
        const bear = bfp1(s, 'bear');
        expect(calculatePower(s, bear)).toBe(6); // 2 + 2 + 2 — two distinct modifiers, no collision
        expect(hasKeyword(s, bear, 'trample')).toBe(true);
    });
});
