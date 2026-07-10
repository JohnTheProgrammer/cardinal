import { makeState, mtgCard, act, readyCreature } from '../../tests/harness.js';

describe('Karakas — {T}: Add {W}; {T}: bounce target legendary creature', () => {
    it('taps for W', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('kar', 'karakas'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'kar' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('W');
    });

    it('bounces a legendary creature to its owner\'s hand, but rejects a nonlegendary target', () => {
        let s = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('kar', 'karakas'), counters: { tapped: false } }],
                player_2: [readyCreature('laelia', 'laelia_the_blade_reforged'), readyCreature('elf', 'llanowar_elves')],
            },
        });
        // Rejects a nonlegendary creature.
        const bad = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kar', abilityKey: 'bounce', targets: ['elf'] });
        expect(bad.error).toMatch(/not a legendary creature/i);

        // Bounces the legendary creature — the ability goes on the stack and
        // needs priority passes to resolve (CR 602/603 activation isn't a mana
        // ability here).
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kar', abilityKey: 'bounce', targets: ['laelia'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'laelia')).toBe(false);
        expect(s.fields.hand.player_2!.some(c => c.id === 'laelia')).toBe(true);
        expect(s.fields.battlefield.player_1![0]!.counters!.tapped).toBe(true); // Karakas itself taps
    });
});
