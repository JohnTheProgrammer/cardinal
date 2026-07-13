// Divergence pins: the copy keeps "except it has this ability" (re-copy
// works) and does NOT re-fire the copied land's ETB (CR 707.9).
import { MState, mtgCard, makeState, act, drainStack, readyCreature, calculatePower, currentTypes, hasKeyword, passUntil, declareBlockers, MtgCardInstance } from '../../tests/harness.js';

const submit = (s: MState, pid: string, answer: unknown) => {
    const pc = (s.fields.pending_choices ?? [])[0]!;
    expect(pc).toBeDefined();
    const r = act(s, 'SUBMIT_CHOICE', pid, { choiceId: pc.id, answer });
    if (r.error) throw new Error(`submit: ${r.error}`);
    return drainStack(r.state);
};
const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe("Thespian's Stage — strictness pins", () => {
    it('copies without ETB re-fire, then can copy AGAIN via the retained ability', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [onField('stage', 'thespians_stage'), onField('lf', 'lotus_field')], player_2: [] },
        });
        let r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'stage', abilityKey: 'perform', targets: ['lf'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const stage = () => s.fields.battlefield.player_1!.find(c => c.id === 'stage')!;
        expect(stage().entityId).toBe('lotus_field');
        expect(s.fields.pending_choices ?? []).toHaveLength(0); // no sac-two re-fire
        // Untap it, refill mana, copy AGAIN via the retained ability.
        s = { ...s,
            counters: { ...s.counters, floating_mana: { ...s.counters.floating_mana, player_1: 'CC' } },
            fields: { ...s.fields, battlefield: { ...s.fields.battlefield, player_1: s.fields.battlefield.player_1!.map(c => c.id === 'stage' ? { ...c, counters: { ...c.counters, tapped: false } } : c) } } } as MState;
        r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'stage', abilityKey: 'perform', grantedFrom: 'thespians_stage', targets: ['lf'] });
        expect(r.error).toBeUndefined();
    });
});
