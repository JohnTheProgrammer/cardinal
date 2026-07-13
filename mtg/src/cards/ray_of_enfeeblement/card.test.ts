// Divergence pin: negative power is REAL (CR 107.1b) — the fold reports it;
// only damage consumers clamp.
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

describe('Ray of Enfeeblement — strictness pins', () => {
    it('a nonwhite 2/2 goes to -2/1 (negative power, survives); a white 1/1 dies to -4/-4', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            hand: { player_1: [mtgCard('r1', 'ray_of_enfeeblement'), mtgCard('r2', 'ray_of_enfeeblement')], player_2: [] },
            battlefield: { player_2: [readyCreature('bears', 'grizzly_bears'), readyCreature('trav', 'doomed_traveler')], player_1: [] },
        });
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'r1', targets: ['bears'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const bears = s.fields.battlefield.player_2!.find(c => c.id === 'bears')!;
        expect(calculatePower(s, bears)).toBe(-2); // NOT clamped to 0
        expect(calculateToughness(s, bears)).toBe(1);
        r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'r2', targets: ['trav'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('trav');
    });
});
