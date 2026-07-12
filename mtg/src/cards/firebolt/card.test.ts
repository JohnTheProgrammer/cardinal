import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Firebolt', () => {
    it('cast for {R} deals 2 damage to any target, then rests in the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('fb', 'firebolt')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fb', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.counters.health.player_2).toBe(18);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fb')).toBe(true);
    });

    it('flashback {4}{R} casts from the graveyard, dealing 2, then exiles instead of returning to the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'CCCCR' },
            graveyard: { player_1: [mtgCard('fb', 'firebolt')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fb', targets: ['player_2'], method: 'flashback' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.counters.health.player_2).toBe(18);
        expect(s.fields.exile.player_1!.some(c => c.id === 'fb')).toBe(true); // exiled, not graveyard
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fb')).toBe(false);
    });

    it('flashback is unavailable from hand', () => {
        const s = makeState({
            floating: { player_1: 'CCCCR' },
            hand: { player_1: [mtgCard('fb', 'firebolt')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fb', targets: ['player_2'], method: 'flashback' }).error).toBeDefined();
    });
});
