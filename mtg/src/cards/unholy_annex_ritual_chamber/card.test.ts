// Divergence pins: the Room casts as EITHER door; each door's ability is
// gated on its own door; the locked door unlocks later at its printed cost.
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

describe('Unholy Annex // Ritual Chamber — strictness pins', () => {
    it('chamber-first: Demon arrives, Annex tithe stays locked until unlocked', () => {
        let s = makeState({
            floating: { player_1: 'CCCBB', player_2: '' },
            hand: { player_1: [mtgCard('ua', 'unholy_annex_ritual_chamber')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'swamp')], player_2: [mtgCard('e1', 'island'), mtgCard('e2', 'island')] },
        });
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ua', method: 'chamber' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'demon_token')).toBe(true);
        s = passUntil(s, 'end');
        s = drainStack(s);
        expect(s.fields.hand.player_1!).toHaveLength(0); // Annex locked: no draw, no tithe
        expect(s.counters.health.player_2).toBe(20);
        // Unlock the Annex for its printed {2}{B} — sorcery speed, so on
        // the NEXT main phase; the end step after that fires the tithe.
        s = passUntil(s, 'main1', 'player_2');
        s = passUntil(s, 'main1', 'player_1');
        s = { ...s, counters: { ...s.counters, floating_mana: { ...s.counters.floating_mana, player_1: 'CCB' } } };
        r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ua', abilityKey: 'unlock_annex' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(18); // both doors + the Demon
    });
});
