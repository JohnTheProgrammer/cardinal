// Divergence pins: two REQUIRED targets; per-target tap/untap/NONE modes
// (not a toggle); the cipher copy is a real CAST.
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

describe('Hidden Strings — strictness pins', () => {
    it('one target is an illegal cast; each target gets a real mode incl. none', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            hand: { player_1: [mtgCard('hs', 'hidden_strings')], player_2: [] },
            battlefield: {
                player_1: [onField('lf', 'lotus_field', { tapped: true })],
                player_2: [onField('theirs', 'forest', { tapped: true })],
            },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'hs', targets: ['lf'] }).error).toBeTruthy();
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hs', targets: ['lf', 'theirs'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = submit(s, 'player_1', { modes: ['untap', 'none'] });
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'lf')!.counters?.tapped).toBe(false);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'theirs')!.counters?.tapped).toBe(true); // none = untouched
    });
});
