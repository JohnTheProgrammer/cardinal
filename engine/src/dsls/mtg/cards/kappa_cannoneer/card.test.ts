// Per-card oracle test for Kappa Cannoneer. Oracle:
//   Improvise. Ward {4}.
//   "Whenever this creature or another artifact you control enters, put a
//    +1/+1 counter on this creature. It can't be blocked this turn."
// Improvise + Ward {4} are exercised end-to-end in cube-wave-10b; here we pin
// the cannonade trigger itself — its own-entry firing, the artifact/non-artifact
// discrimination, the granted cantBeBlocked, and the §4.1a BATCHED case (several
// artifacts entering in ONE settle pass) that a per-firing `index` disambiguates.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, hasKeyword, calculatePower, MtgCardInstance } from '../../tests/harness.js';

const kappaOf = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'kappa')!;

// Cast `cardId` for player_1 and fully resolve it (both pass, then drain any
// triggers it puts on the stack). Bounded + error-checked.
function castResolve(s: MState, cardId: string, targets?: string[]): MState {
    const r = act(s, 'CAST_SPELL', 'player_1', { cardId, ...(targets ? { targets } : {}) });
    if (r.error) throw new Error(`cast ${cardId}: ${r.error}`);
    s = r.state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // spell resolves
    return drainStack(s); // resolve the ETB trigger(s) off the stack (CR 603.3)
}

describe('Kappa Cannoneer — the cannonade ETB trigger', () => {
    it('fires on its OWN entry: a +1/+1 counter (4/4 → 5/5) and cannot be blocked this turn', () => {
        let s = makeState({ floating: { player_1: 'UUUUUU', player_2: '' }, // {5}{U}
            hand: { player_1: [mtgCard('kappa', 'kappa_cannoneer')], player_2: [] } });
        s = castResolve(s, 'kappa');
        const kappa = kappaOf(s);
        expect(kappa.counters!.plus1).toBe(1);
        expect(calculatePower(s, kappa as Parameters<typeof calculatePower>[1])).toBe(5);
        expect(hasKeyword(s, kappa, 'cantBeBlocked')).toBe(true);
        // Exactly one slip modifier row targeting Kappa.
        expect((s.effects ?? []).filter(e => e.key === 'slip' && e.targetId === 'kappa')).toHaveLength(1);
    });

    it('fires on ANOTHER artifact entering, but NOT on a non-artifact creature', () => {
        let s = makeState({ floating: { player_1: 'UUUUUUGG', player_2: '' },
            hand: { player_1: [mtgCard('kappa', 'kappa_cannoneer'), mtgCard('petal', 'lotus_petal'), mtgCard('bear', 'grizzly_bears')], player_2: [] } });
        s = castResolve(s, 'kappa');
        expect(kappaOf(s).counters!.plus1).toBe(1); // own entry

        s = castResolve(s, 'petal'); // an artifact → Kappa grows
        expect(kappaOf(s).counters!.plus1).toBe(2);

        s = castResolve(s, 'bear'); // a plain creature → no trigger
        expect(kappaOf(s).counters!.plus1).toBe(2);
    });

    it("Ward {4}: an opponent's spell targeting Kappa is ransomed for {4}", () => {
        let s = makeState({ floating: { player_1: 'UUUUUU', player_2: 'RCCCC' },
            hand: { player_1: [mtgCard('kappa', 'kappa_cannoneer')], player_2: [mtgCard('shk', 'shock')] } });
        s = castResolve(s, 'kappa');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass to p2
        const shk = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['kappa'] });
        expect(shk.error).toBeUndefined();
        s = shk.state;
        const ransom = s.fields.pending_choices.find(c => c.entityId === 'ward_ransom');
        expect(ransom).toBeDefined();
        expect(ransom!.counters!.amount).toBe(4);
        // Decline the ransom → the Shock is countered by Ward.
        const declined = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } });
        expect(declined.error).toBeUndefined();
        s = drainStack(declined.state);
        expect(kappaOf(s).counters!.damage ?? 0).toBe(0); // Shock never resolved
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'shk')).toBe(true); // countered → graveyard
    });

    // §4.1a BATCHED: Myr Battlesphere's ETB mints FOUR Myr artifact tokens in one
    // settle pass, so Kappa's cannonade fires four times against the SAME
    // entity_seq snapshot. The slip modifier's id must carry the firing `index`
    // or the second ADD_EFFECT collides on a duplicate instanceId (the bug this
    // card's fix closes). Assert: no throw, and every firing counted.
    it('BATCHED: four artifact tokens entering at once each grow Kappa — no id collision', () => {
        let s = makeState({ floating: { player_1: 'UUUUUUUUUUUUU', player_2: '' }, // {5}{U} + {7}
            hand: { player_1: [mtgCard('kappa', 'kappa_cannoneer'), mtgCard('sphere', 'myr_battlesphere')], player_2: [] } });
        s = castResolve(s, 'kappa');
        expect(kappaOf(s).counters!.plus1).toBe(1); // own entry

        // Battlesphere enters (+1, its own artifact ETB) then its assemble makes
        // four Myr artifact tokens SIMULTANEOUSLY (+4). No crash on the batch.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sphere' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const resolve = act(s, 'EXCHANGE_PRIORITY', 'player_2'); // battlesphere resolves
        expect(resolve.error).toBeUndefined();
        s = drainStack(resolve.state); // order + resolve every cannonade firing

        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'myr_token')).toHaveLength(4);
        // 1 (self) + 1 (Battlesphere) + 4 (the four Myr) = 6.
        expect(kappaOf(s).counters!.plus1).toBe(6);
        // Distinct slip rows minted per firing (no duplicate-id crash swallowed).
        expect((s.effects ?? []).filter(e => e.key === 'slip' && e.targetId === 'kappa').length).toBeGreaterThanOrEqual(4);
    });
});
