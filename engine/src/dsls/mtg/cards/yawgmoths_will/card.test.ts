// Per-card oracle test for Yawgmoth's Will — "Until end of turn, you may play
// lands and cast spells from your graveyard. If a card would be put into your
// graveyard from anywhere this turn, exile that card instead." A permission
// row (cast_from_graveyard) + a replacement row (gy_to_exile), both stamped
// untilEndOfTurn and swept at cleanup.
import { mtgCard, makeState, act, passUntil } from '../../tests/harness.js';

describe("Yawgmoth's Will — cast from graveyard all turn; grave-bound cards exile instead", () => {
    it('lets a spell be cast from the graveyard, and exiles it (and itself) instead of the yard', () => {
        let s = makeState({
            floating: { player_1: 'CCBR', player_2: '' },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            hand: { player_1: [mtgCard('will', 'yawgmoths_will')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'will' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Will resolved → would hit the graveyard → its own replacement exiles it.
        expect(s.fields.exile.player_1!.some(c => c.id === 'will')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'will')).toBe(false);

        // Now the Bolt casts from the graveyard at its normal cost…
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(17);
        // …and exiles instead of returning to the yard.
        expect(s.fields.exile.player_1!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bolt')).toBe(false);
    });

    it('the permission and replacement rows expire at end of turn', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('will', 'yawgmoths_will')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'will' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect((s.effects ?? []).filter(e => e.sourceTemplateId === 'yawgmoths_will').length).toBeGreaterThan(0);
        s = passUntil(s, 'upkeep', 'player_2');
        expect((s.effects ?? []).filter(e => e.sourceTemplateId === 'yawgmoths_will')).toHaveLength(0);
    });
});
