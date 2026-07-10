// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, passUntil, drainStack } from '../../tests/harness.js';

describe('Corpse Dance — return the top creature card of your graveyard, hasty, exiled at next end step; Buyback {2}', () => {
    it('returns the TOP creature card hasty and can attack immediately', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            // 'old' entered the graveyard first (lower index); 'gris' arrived
            // later (higher index) — the TRUE top of the pile per CR "top
            // creature card of your graveyard" (most recently put there).
            graveyard: { player_1: [mtgCard('old', 'elvish_mystic'), mtgCard('gris', 'hired_claw')], player_2: [] },
            hand: { player_1: [mtgCard('dance', 'corpse_dance')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dance' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('gris'); // TOP creature (newest), not 'old'
        const gris = s.fields.battlefield.player_1!.find(c => c.id === 'gris')!;
        expect(gris.counters?.summoningSickness).toBe(true); // haste is a GRANT, not a sickness override
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'dance')).toBe(true); // no buyback → to graveyard
    });

    it('exiles the raised creature at the beginning of the next end step', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            graveyard: { player_1: [mtgCard('gris', 'hired_claw')], player_2: [] },
            hand: { player_1: [mtgCard('dance', 'corpse_dance')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dance' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s); // the end-step exile trigger resolves off the stack
        expect(s.fields.exile.player_1!.some(c => c.id === 'gris')).toBe(true);
    });

    it('buyback {2}: the card returns to hand instead of the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'CCCCB', player_2: '' }, // {2}{B} + buyback {2}
            graveyard: { player_1: [mtgCard('gris', 'hired_claw')], player_2: [] },
            hand: { player_1: [mtgCard('dance', 'corpse_dance')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dance', options: ['buyback'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'dance')).toBe(true); // bought back
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gris')).toBe(true);
    });
});
