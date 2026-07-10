// Per-card oracle test: Orcish Lumberjack — {T}, Sacrifice a Forest: Add
// three mana in any combination of {R} and/or {G}.
import { makeState, readyCreature, act } from '../../tests/harness.js';

describe('Orcish Lumberjack', () => {
    it('taps and sacrifices a Forest for three mana in a chosen R/G combination', () => {
        let s = makeState({
            battlefield: {
                player_1: [readyCreature('lj', 'orcish_lumberjack'), readyCreature('f1', 'forest')],
                player_2: [],
            },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'lj', abilityKey: 'rrg', sacrifice: 'f1' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('RRG');
        // The Forest is gone (sacrificed), the Lumberjack itself is tapped but still on the battlefield.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'f1')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'f1')).toBe(true);
        const lj = s.fields.battlefield.player_1!.find(c => c.id === 'lj')!;
        expect(lj.counters?.tapped).toBe(true);
    });

    it('requires an actual Forest to sacrifice — no legal Forest means no legal activation', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('lj', 'orcish_lumberjack')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'lj', abilityKey: 'ggg' });
        expect(res.error).toBeDefined();
    });

    it('the Forest sacrifice is a real, one-shot cost — a SECOND source cannot reuse an already-sacrificed Forest', () => {
        // Two Lumberjacks, exactly ONE Forest between them: the first
        // activation consumes the Forest for real (not a free/repeatable
        // rider) — the second Lumberjack then has nothing left to sacrifice.
        let s = makeState({
            battlefield: {
                player_1: [readyCreature('lj1', 'orcish_lumberjack'), readyCreature('lj2', 'orcish_lumberjack'), readyCreature('f1', 'forest')],
                player_2: [],
            },
        });
        const first = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'lj1', abilityKey: 'rrr', sacrifice: 'f1' });
        expect(first.error).toBeUndefined();
        s = first.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'f1')).toBe(false); // gone for good
        // lj2 is untapped and otherwise eligible, but there is no Forest left to name.
        const second = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'lj2', abilityKey: 'ggg', sacrifice: 'f1' });
        expect(second.error).toBeDefined();
        expect(s.counters.floating_mana.player_1).toBe('RRR'); // no extra mana snuck in
    });

    it('offers all four R/G combinations for the three mana (a real choice, not a fixed split)', () => {
        const combos: [string, string][] = [['rrr', 'RRR'], ['rrg', 'RRG'], ['rgg', 'RGG'], ['ggg', 'GGG']];
        for (const [key, expected] of combos) {
            const s = makeState({
                battlefield: {
                    player_1: [readyCreature('lj', 'orcish_lumberjack'), readyCreature('f1', 'forest')],
                    player_2: [],
                },
            });
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'lj', abilityKey: key, sacrifice: 'f1' });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(expected);
        }
    });
});
