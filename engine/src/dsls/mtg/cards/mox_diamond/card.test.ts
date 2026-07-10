// Per-card oracle test, co-located with the card def. Oracle:
//   If this artifact would enter, you may discard a land card instead. If you
//   do, put this artifact onto the battlefield. If you don't, put it into its
//   owner's graveyard.
//   {T}: Add one mana of any color.
// type_line is "Artifact" — Mox Diamond is NOT legendary (regression: the def
// wrongly carried supertypes:['Legendary']; removed).
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

// Cast Mox Diamond ({0}) and resolve; its resolveSpell fires at resolution.
const resolveMox = (hand: MtgCardInstance[]): MState => {
    let s = makeState({ hand: { player_1: [mtgCard('mox', 'mox_diamond'), ...hand], player_2: [] } });
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mox' });
    expect(cast.error).toBeUndefined();
    s = cast.state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolveSpell runs → pay choice or straight to graveyard
};

const untappedMox = (id: string) => ({ ...mtgCard(id, 'mox_diamond'), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;

describe('Mox Diamond', () => {
    it('keep arm: discarding a land puts Mox onto the battlefield and never into the graveyard', () => {
        let s = resolveMox([mtgCard('isl', 'island')]);
        expect(s.fields.pending_choices[0]!.name).toMatch(/Mox Diamond/);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'isl' } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mox')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mox')).toBe(false); // never touched the yard
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'isl')).toBe(true);  // the land was discarded
    });

    it('decline arm (card:null): Mox goes to the graveyard even with a land available', () => {
        let s = resolveMox([mtgCard('isl', 'island')]);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mox')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mox')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'isl')).toBe(true); // land kept
    });

    it('no land in hand: resolveSpell bins Mox with no choice posted (totality)', () => {
        const s = resolveMox([]); // Mox is the only card
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mox')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mox')).toBe(false);
    });

    it('rejects discarding a non-land card', () => {
        const s = resolveMox([mtgCard('bolt', 'lightning_bolt')]); // only a non-land in hand → still has a choice? no land → no choice
        // With no land in hand Mox bins itself; assert no choice and try to (illegally) discard the nonland via a fresh land-bearing setup:
        expect(s.fields.pending_choices).toHaveLength(0);
        const s2 = resolveMox([mtgCard('isl', 'island'), mtgCard('bolt', 'lightning_bolt')]);
        expect(act(s2, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } }).error).toBeTruthy();
    });

    it('{T}: adds one mana of any chosen color', () => {
        const s = makeState({ battlefield: { player_1: [untappedMox('mox')], player_2: [] } });
        for (const [key, color] of [['w', 'W'], ['u', 'U'], ['b', 'B'], ['r', 'R'], ['g', 'G']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mox', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });

    it('is not legendary: two Mox Diamonds coexist (no legend-rule sacrifice)', () => {
        const s = makeState({ battlefield: { player_1: [untappedMox('m1'), untappedMox('m2')], player_2: [] } });
        // A plain priority pass triggers state-based checks; both survive.
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(res.error).toBeUndefined();
        expect(res.state.fields.battlefield.player_1!.filter(c => c.entityId === 'mox_diamond')).toHaveLength(2);
    });
});
