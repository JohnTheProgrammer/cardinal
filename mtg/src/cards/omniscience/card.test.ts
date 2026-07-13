// Divergence pin: the free cast is a MAY — an optional method beside the
// printed cost, never a forced replacement.
import { MState, mtgCard, makeState, act, drainStack, readyCreature, calculatePower, calculateToughness, currentTypes, MtgCardInstance } from '../../tests/harness.js';

const submit = (s: MState, pid: string, answer: unknown) => {
    const pc = (s.fields.pending_choices ?? [])[0]!;
    expect(pc).toBeDefined();
    const r = act(s, 'SUBMIT_CHOICE', pid, { choiceId: pc.id, answer });
    if (r.error) throw new Error(`submit: ${r.error}`);
    return drainStack(r.state);
};
const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Omniscience — strictness pins', () => {
    it('offers the free method AND the printed cost; the method needs Omniscience and your hand', () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [onField('omni', 'omniscience')], player_2: [readyCreature('bears', 'grizzly_bears')] },
            hand: { player_1: [mtgCard('sh', 'shock')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['bears'] }).error).toBeTruthy(); // printed cost unpayable
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['bears'], method: 'omniscience' });
        expect(r.error).toBeUndefined();
        const t = makeState({
            battlefield: { player_1: [], player_2: [readyCreature('bears', 'grizzly_bears')] },
            hand: { player_1: [mtgCard('sh', 'shock')], player_2: [] },
        });
        expect(act(t, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['bears'], method: 'omniscience' }).error).toBeTruthy();
    });
});
