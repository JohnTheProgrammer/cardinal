// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Mind Stone', () => {
    const stone = (id: string) => ({ ...mtgCard(id, 'mind_stone'), counters: { tapped: false } });

    it('{T}: Add {C} — a plain mana ability, no sacrifice', () => {
        const s = makeState({
            battlefield: { player_1: [stone('ms')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ms' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('C');
        // Tapped for mana, but still on the battlefield (no sacrifice on this path).
        expect(res.state.fields.battlefield.player_1!.find(c => c.id === 'ms')!.counters?.tapped).toBe(true);
        expect(res.state.fields.battlefield.player_1!.some(c => c.id === 'ms')).toBe(true);
    });

    it('{1}, {T}, Sacrifice: draws a card and leaves the battlefield for the graveyard', () => {
        let s: MState = makeState({
            floating: { player_1: 'W', player_2: '' },
            battlefield: { player_1: [stone('ms')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ms', abilityKey: 'crack' });
        expect(res.error).toBeUndefined();
        s = res.state;
        // The sac cost fires immediately (CR 602.2f) — the source is gone from
        // the battlefield and the ability itself (a fresh instance, NOT 'ms')
        // sits on the stack awaiting resolution.
        expect(s.fields.stack).toHaveLength(1);
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ms')).toBe(true);
        // The {1} generic cost was paid from the floating pool immediately (activation cost).
        expect(s.counters.floating_mana.player_1).toBe('');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ms')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ms')).toBe(false);
    });

    it('cannot crack without paying the {1} — insufficient mana rejects the activation', () => {
        const s = makeState({
            floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [stone('ms')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ms', abilityKey: 'crack' });
        expect(res.error).toBeDefined();
    });

    // Two SEPARATE activated abilities, both requiring {T}: once the mana
    // ability has tapped Mind Stone, the sac ability's own {T} cost can no
    // longer be paid — a single Mind Stone can't do both in one turn.
    it('using the mana ability first taps Mind Stone, leaving the sac ability unusable that turn', () => {
        const s = makeState({
            floating: { player_1: '1', player_2: '' },
            battlefield: { player_1: [stone('ms')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const tapped = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ms' });
        expect(tapped.error).toBeUndefined();
        expect(tapped.state.fields.battlefield.player_1!.find(c => c.id === 'ms')!.counters?.tapped).toBe(true);
        const crack = act(tapped.state, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ms', abilityKey: 'crack' });
        expect(crack.error).toBeDefined(); // already tapped — crack's own {T} cost can't be paid
        // Mind Stone is still on the battlefield (tapped, not sacrificed) — the
        // second ability never went through.
        expect(crack.state.fields.battlefield.player_1!.some(c => c.id === 'ms')).toBe(true);
    });
});
