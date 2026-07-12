// Per-card oracle test for Ocelot Pride. Oracle:
//   First strike, lifelink. Ascend.
//   At the beginning of your end step, if you gained life this turn, create a
//   1/1 white Cat creature token. Then if you have the city's blessing, for each
//   token you control that entered this turn, create a token that's a copy of it.
import { MState, mtgCard, makeState, readyCreature, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const prideRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'ocelot_pride', kind: 'trigger', key: 'pride', order: 0 });
const cats = (s: MState) => s.fields.battlefield.player_1!.filter(c => c.entityId === 'cat_white_token');

describe('Ocelot Pride — end-step litter', () => {
    it('gained life this turn → one 1/1 Cat at your end step', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('q1', 'island')] },
            battlefield: { player_1: [readyCreature('pride', 'ocelot_pride')], player_2: [] },
        });
        s = { ...s, effects: [prideRow('op', 'pride')],
            counters: { ...s.counters, life_gained_this_turn: { player_1: 3, player_2: 0 } } } as MState;
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(cats(s)).toHaveLength(1);
    });

    it('no life gained → no Cat (the "if you gained life" gate)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('q1', 'island')] },
            battlefield: { player_1: [readyCreature('pride', 'ocelot_pride')], player_2: [] },
        });
        s = { ...s, effects: [prideRow('op', 'pride')] } as MState; // life_gained_this_turn defaults to 0
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(cats(s)).toHaveLength(0);
    });

    it("with the city's blessing, the fresh Cat is copied — Cat + its copy", () => {
        // Ten permanents + Ascend → the blessing latches at settle, then the
        // "for each token you control that entered this turn" doubles the litter.
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('q1', 'island')] },
            battlefield: { player_1: [
                readyCreature('pride', 'ocelot_pride'),
                ...Array.from({ length: 9 }, (_, i) => onField(`petal${i}`, 'lotus_petal')),
            ], player_2: [] },
        });
        s = { ...s, effects: [prideRow('op', 'pride')],
            counters: { ...s.counters, life_gained_this_turn: { player_1: 1, player_2: 0 } } } as MState;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // settle → ascend latches
        expect(s.counters.city_blessing.player_1).toBe(true);
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(cats(s)).toHaveLength(2); // the Cat + its blessed copy
    });

    it('BATCHED: two Ocelot Prides fire on the same end step — one Cat each, distinct ids, no collision', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('q1', 'island')] },
            battlefield: { player_1: [readyCreature('p1', 'ocelot_pride'), readyCreature('p2', 'ocelot_pride')], player_2: [] },
        });
        s = { ...s, effects: [prideRow('op1', 'p1'), prideRow('op2', 'p2')],
            counters: { ...s.counters, life_gained_this_turn: { player_1: 2, player_2: 0 } } } as MState;
        s = passUntil(s, 'end', 'player_1'); // both END_STEP_BEGAN triggers gather in one pass
        s = drainStack(s);
        const made = cats(s);
        expect(made).toHaveLength(2); // one from each pride — no id collision throw
        expect(new Set(made.map(c => c.id)).size).toBe(2); // ids genuinely distinct (uniq: index)
    });
});
