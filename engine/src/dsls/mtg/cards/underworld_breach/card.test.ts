// Per-card oracle test, co-located with the card def.
// Oracle: "Each nonland card in your graveyard has escape. The escape cost is
// equal to the card's mana cost plus exile three other cards from your
// graveyard. At the beginning of the end step, sacrifice this enchantment."
import { makeState, mtgCard, act, drainStack, passUntil } from '../../tests/harness.js';

describe('Underworld Breach — blanket graveyard escape, sacrifices itself at end step', () => {
    it('escape: casts a graveyard card for its mana cost + exiling three others, and it resolves', () => {
        let s = makeState({
            floating: { player_1: 'CCRR', player_2: '' }, // {1}{R} for Breach + {R} for Bolt
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt'),
                ...Array.from({ length: 3 }, (_, i) => mtgCard(`gy${i}`, 'island'))], player_2: [] },
            hand: { player_1: [mtgCard('breach', 'underworld_breach')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'breach' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Breach resolves onto the battlefield
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'breach')).toBe(true);

        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'bolt', method: 'breach', targets: ['player_2'],
            payment: { exileFromGraveyard: ['gy0', 'gy1', 'gy2'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        // Exiled cards left the graveyard and landed in exile.
        expect(s.fields.exile.player_1!.map(c => c.id).sort()).toEqual(['gy0', 'gy1', 'gy2']);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).not.toEqual(expect.arrayContaining(['gy0', 'gy1', 'gy2']));
        expect(s.fields.graveyard.player_1!.map(c => c.id)).not.toContain('bolt'); // left the graveyard onto the stack
        expect(s.fields.stack.map(c => c.id)).toContain('bolt');

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Bolt resolves
        expect(s.counters.health.player_2).toBe(17); // 20 - 3
    });

    it('sacrifices itself at the beginning of the end step', () => {
        let s = makeState({
            floating: { player_1: 'CR', player_2: '' },
            hand: { player_1: [mtgCard('breach', 'underworld_breach')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'breach' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'breach')).toBe(true);

        s = passUntil(s, 'end', 'player_1'); // the end-step trigger posts to the stack
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'breach')).toBe(false);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('breach');
    });

    it('cannot escape without three OTHER graveyard cards to exile', () => {
        let s = makeState({
            floating: { player_1: 'CCRR', player_2: '' },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt'),
                mtgCard('g0', 'island'), mtgCard('g1', 'island')], player_2: [] }, // only 2 others
            battlefield: { player_1: [mtgCard('breach', 'underworld_breach')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'bolt', method: 'breach', targets: ['player_2'],
            payment: { exileFromGraveyard: ['g0', 'g1'] },
        });
        expect(cast.error).toBeDefined();
    });
});
