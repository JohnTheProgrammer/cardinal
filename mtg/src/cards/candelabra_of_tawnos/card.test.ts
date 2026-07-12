// Per-card oracle test for Candelabra of Tawnos — "{X}, {T}: Untap X target
// lands." Verifies the X-bound target count, the {T} self-cost, that ANY land
// (yours or an opponent's) is a legal target, and that the X sibling untaps all
// apply in one resolution batch. Helpers come from the MTG test harness.
import { MState, makeState, mtgCard, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

describe('Candelabra of Tawnos — {X},{T}: Untap X target lands', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const board = (floating: string) => makeState({
        floating: { player_1: floating, player_2: '' },
        battlefield: {
            player_1: [onField('cand', 'candelabra_of_tawnos'), onField('l1', 'forest', { tapped: true }), onField('l2', 'island', { tapped: true })],
            player_2: [onField('foe', 'mountain', { tapped: true })],
        },
    });

    it('X=1: untaps exactly one target land, spends {1} and taps Candelabra', () => {
        let s = board('C');
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cand', abilityKey: 'untap', x: 1, targets: ['l1'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l1')!.counters!.tapped).toBe(false);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cand')!.counters!.tapped).toBe(true); // {T} paid
        expect(s.counters.floating_mana.player_1).toBe(''); // the single {C} spent on X=1
    });

    it("an opponent's land is a legal target (\"X target lands\", any controller)", () => {
        let s = board('C');
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cand', abilityKey: 'untap', x: 1, targets: ['foe'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'foe')!.counters!.tapped).toBe(false);
    });

    it('BATCHED: X=2 untaps two lands in ONE resolution — both flip (no clobber)', () => {
        let s = board('CC');
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cand', abilityKey: 'untap', x: 2, targets: ['l1', 'l2'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l1')!.counters!.tapped).toBe(false);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l2')!.counters!.tapped).toBe(false);
        expect(s.counters.floating_mana.player_1).toBe(''); // CC spent on X=2
    });

    it('the target count must equal X (a mismatch is rejected)', () => {
        const s = board('CC');
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cand', abilityKey: 'untap', x: 2, targets: ['l1'] }).error)
            .toMatch(/exactly X/i);
    });

    it('a non-land target is rejected', () => {
        const s = board('C');
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cand', abilityKey: 'untap', x: 1, targets: ['cand'] }).error)
            .toMatch(/not a land/i);
    });

    it('duplicate targets are rejected (must be distinct)', () => {
        const s = board('CC');
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cand', abilityKey: 'untap', x: 2, targets: ['l1', 'l1'] }).error)
            .toMatch(/distinct/i);
    });

    it('cannot activate while Candelabra is already tapped (its {T} cost is unpayable)', () => {
        const s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [onField('cand', 'candelabra_of_tawnos', { tapped: true }), onField('l1', 'forest', { tapped: true })], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cand', abilityKey: 'untap', x: 1, targets: ['l1'] }).error).toBeTruthy();
    });
});
