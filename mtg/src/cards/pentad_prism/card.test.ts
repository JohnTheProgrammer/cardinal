// Per-card oracle test for Pentad Prism. Shared driver + toolkit come from the
// MTG test harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

const prism = (id: string, charge: number) =>
    ({ ...mtgCard(id, 'pentad_prism'), counters: { charge }, owner: 'player_1' } as any);

describe('Pentad Prism — Sunburst charge counters and the any-color mana ability', () => {
    it('Sunburst: enters with one charge counter per COLOR of mana spent to cast it', () => {
        // {2} paid with W + U → two distinct colors → two charges.
        let two = makeState({ floating: { player_1: 'WU' }, hand: { player_1: [mtgCard('p', 'pentad_prism')] } });
        const cast = act(two, 'CAST_SPELL', 'player_1', { cardId: 'p' });
        expect(cast.error).toBeUndefined();
        two = drainStack(cast.state);
        expect(two.fields.battlefield.player_1!.find(c => c.id === 'p')!.counters?.charge).toBe(2);

        // {2} paid with two W → one distinct color → one charge.
        let one = makeState({ floating: { player_1: 'WW' }, hand: { player_1: [mtgCard('p', 'pentad_prism')] } });
        one = drainStack(act(one, 'CAST_SPELL', 'player_1', { cardId: 'p' }).state);
        expect(one.fields.battlefield.player_1!.find(c => c.id === 'p')!.counters?.charge).toBe(1);
    });

    it('Sunburst edge: cast with only colorless mana → zero charge counters (no counter placed)', () => {
        let s = makeState({ floating: { player_1: 'CC' }, hand: { player_1: [mtgCard('p', 'pentad_prism')] } });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'p' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const p = s.fields.battlefield.player_1!.find(c => c.id === 'p')!;
        expect(p).toBeDefined();
        expect(p.counters?.charge ?? 0).toBe(0);
    });

    it('mana ability: each activation removes a charge and adds one mana of the chosen color (bounded)', () => {
        let s = makeState({ battlefield: { player_1: [prism('p', 2)], player_2: [] } });
        const w = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'p', abilityKey: 'w' });
        expect(w.error).toBeUndefined();
        s = w.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'p')!.counters?.charge).toBe(1);
        expect([...(s.counters.floating_mana.player_1 ?? '')].sort().join('')).toBe('W');
        const u = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'p', abilityKey: 'u' });
        expect(u.error).toBeUndefined();
        s = u.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'p')!.counters?.charge).toBe(0);
        expect([...(s.counters.floating_mana.player_1 ?? '')].sort().join('')).toBe('UW');
    });

    it('BATCHED: two Prisms each spend a charge (distinct colors) without cross-writing charges', () => {
        let s = makeState({ battlefield: { player_1: [prism('p1', 1), prism('p2', 1)], player_2: [] } });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'p1', abilityKey: 'r' }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'p2', abilityKey: 'g' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'p1')!.counters?.charge).toBe(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'p2')!.counters?.charge).toBe(0);
        expect([...(s.counters.floating_mana.player_1 ?? '')].sort().join('')).toBe('GR');
    });

    it('totality: with no charge counter, the mana ability cannot be activated', () => {
        const s = makeState({ battlefield: { player_1: [prism('p', 0)], player_2: [] } });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'p', abilityKey: 'w' }).error).toBeDefined();
    });
});
