// Divergence pins: the colored mana is CHOSEN-TYPE-only (a wrong-type
// creature cannot touch it), and the uncounterable rider survives floating.
import { MState, mtgCard, makeState, act, drainStack, readyCreature, passUntil, MtgCardInstance } from '../../tests/harness.js';

const submit = (s: MState, pid: string, answer: unknown) => {
    const pc = (s.fields.pending_choices ?? [])[0]!;
    expect(pc).toBeDefined();
    const r = act(s, 'SUBMIT_CHOICE', pid, { choiceId: pc.id, answer });
    if (r.error) throw new Error(`submit: ${r.error}`);
    return drainStack(r.state);
};
const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Cavern of Souls — strictness pins', () => {
    it('a wrong-type creature cannot be paid with the typed mana at all', () => {
        const s = makeState({
            hand: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [onField('cav', 'cavern_of_souls', { tapped: false, chosenType: 'Human' }), onField('mtn', 'mountain')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' }).error).toBeTruthy();
    });

    it('floated typed mana keeps the spend restriction AND the rider', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('mage', 'soul_scar_mage'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [onField('cav', 'cavern_of_souls', { tapped: false, chosenType: 'Human' })], player_2: [] },
        });
        const m = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cav', abilityKey: 'r' });
        expect(m.error).toBeUndefined();
        s = m.state;
        expect(s.counters.floating_mana_typed.player_1).toBe('Human:R');
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] }).error).toBeTruthy();
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mage' });
        expect(r.error).toBeUndefined();
        expect(r.state.fields.stack.find(c => c.id === 'mage')!.counters?.cantBeCountered).toBe(true);
        expect(r.state.counters.floating_mana_typed.player_1).toBe('');
    });
});
