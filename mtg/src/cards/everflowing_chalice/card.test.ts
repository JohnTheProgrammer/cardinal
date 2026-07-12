// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Everflowing Chalice — Multikicker {2}; enters with a charge counter per kick; {T}: Add {C} per charge', () => {
    it('unkicked: 0 charge counters, taps for nothing', () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('chal', 'everflowing_chalice')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'chal' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'chal')!.counters!.charge ?? 0).toBe(0);
    });

    it('kicked twice: enters with 2 charge counters and taps for CC', () => {
        let s = makeState({
            floating: { player_1: 'CCCC', player_2: '' },
            hand: { player_1: [mtgCard('chal', 'everflowing_chalice')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'chal', x: 2 }).state; // {0} + 2×{2}
        expect(s.counters.floating_mana.player_1).toBe('');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the ETB charge trigger resolves off the stack
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'chal')!.counters!.charge).toBe(2);
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'chal', abilityKey: 'chalice' }).state;
        expect(s.counters.floating_mana.player_1).toBe('CC');
    });
});
