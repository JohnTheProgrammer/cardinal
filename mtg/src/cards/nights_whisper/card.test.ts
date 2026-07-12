// Per-card oracle test: Night's Whisper — "You draw two cards and lose 2
// life." It's a LIFE-LOSS effect (not a "pay 2 life" cost) — castable even
// with too little life to survive it, unlike a cost which would require
// having the life to pay up front.
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';

describe("Night's Whisper", () => {
    it('draws two cards and loses 2 life', () => {
        let s = makeState({
            floating: { player_1: 'BB' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('nw', "nights_whisper")] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'nw' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!).toHaveLength(2);
        expect(s.counters.health.player_1).toBe(18);
    });

    it('is castable at 1 life — it is a life LOSS effect, not a life-payment cost', () => {
        let s = makeState({
            floating: { player_1: 'BB' },
            health: { player_1: 1, player_2: 20 },
            hand: { player_1: [mtgCard('nw', "nights_whisper")] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'nw' });
        expect(cast.error).toBeUndefined(); // no cost-affordability check on lose-life effects
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_1).toBe(-1);
        expect(s.counters.game_over).toBe(true);
        expect(s.counters.winner).toBe('player_2');
    });

    // "Lose 2 life" must be a pure life-loss primitive, NOT damage: it must
    // bypass even the most absolute damage-prevention shield (The One Ring's
    // "protection from everything"), because it is not damage at all
    // (CR 119.3/118.2 distinguish life loss from damage explicitly).
    it('bypasses damage prevention entirely — it is life loss, not damage', () => {
        let s = makeState({
            floating: { player_1: 'BB' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('nw', 'nights_whisper')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
        });
        s = {
            ...s,
            effects: [...(s.effects ?? []), {
                instanceId: 'test_shield', sourceInstanceId: 'test_source', sourceTemplateId: 'the_one_ring',
                kind: 'permission', key: 'protection_everything', order: 0, targetId: 'player_1',
            }],
        } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'nw' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Even "protection from everything" — an absolute damage shield — does
        // NOT stop this: the life loss still lands.
        expect(s.counters.health.player_1).toBe(18);
    });
});
