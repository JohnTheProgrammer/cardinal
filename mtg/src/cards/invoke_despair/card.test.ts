// Divergence pin: the three arms are SEQUENTIAL — a permanent sacrificed to
// an earlier arm is GONE for the later ones ("then repeat this process").
import { MState, mtgCard, makeState, act, drainStack, readyCreature, calculatePower, calculateToughness, currentTypes, hasKeyword, passUntil, MtgCardInstance } from '../../tests/harness.js';

const submit = (s: MState, pid: string, answer: unknown) => {
    const pc = (s.fields.pending_choices ?? [])[0]!;
    expect(pc).toBeDefined();
    const r = act(s, 'SUBMIT_CHOICE', pid, { choiceId: pc.id, answer });
    if (r.error) throw new Error(`submit: ${r.error}`);
    return drainStack(r.state);
};
const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Invoke Despair — strictness pins', () => {
    it('an enchantment creature fed to the creature arm empties the enchantment arm', () => {
        let s = makeState({
            floating: { player_1: 'CBBBB', player_2: '' },
            hand: { player_1: [mtgCard('inv', 'invoke_despair')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'forest'), mtgCard('d3', 'mountain')], player_2: [] },
            battlefield: { player_2: [readyCreature('wf', 'enduring_innocence')], player_1: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'inv', targets: ['player_2'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = submit(s, 'player_2', { sacrifice: 'wf' });
        expect(s.counters.health.player_2).toBe(16); // ench + pw arms BOTH fell back
        expect(s.fields.hand.player_1!).toHaveLength(2);
        expect((s.fields.pending_choices ?? [])).toHaveLength(0);
    });
});
