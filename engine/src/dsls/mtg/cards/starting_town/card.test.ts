import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Starting Town', () => {
    it('enters untapped on its controller\'s first turn and produces {C} for free', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('st', 'starting_town')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        // player_1 has had 0 completed turns — well within "first, second, or third".
        s = { ...s, turnState: { ...s.turnState, playerTurnCounts: { ...s.turnState.playerTurnCounts, player_1: 0 } } };
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'st' }).state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'st')!;
        expect(land.counters?.tapped).not.toBe(true);

        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'st', abilityKey: 'c' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toContain('C');
        expect(res.state.counters.health.player_1).toBe(20); // free — no life cost
    });

    it('enters tapped once its controller has already had three turns', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('st', 'starting_town')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        s = { ...s, turnState: { ...s.turnState, playerTurnCounts: { ...s.turnState.playerTurnCounts, player_1: 3 } } };
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'st' }).state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'st')!;
        expect(land.counters?.tapped).toBe(true);
    });

    it('can pay 1 life to add one mana of any color', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('st', 'starting_town'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'st', abilityKey: 'u' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toContain('U');
        expect(res.state.counters.health.player_1).toBe(19);
    });
});
