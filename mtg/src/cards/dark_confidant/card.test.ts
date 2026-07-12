// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, passUntil, drainStack } from '../../tests/harness.js';

describe('Dark Confidant — upkeep: reveal top card to hand, lose life = its MV', () => {
    it('reveals and draws the top card at the next upkeep, losing life equal to its mana value', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            deck: { player_1: [mtgCard('top', 'lightning_strike'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island')],
                    player_2: [mtgCard('qd1', 'mountain'), mtgCard('qd2', 'mountain'), mtgCard('qd3', 'mountain')] },
            hand: { player_1: [mtgCard('bob', 'dark_confidant')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bob' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Bob resolves onto the battlefield
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bob')).toBe(true);

        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1'); // Bob's controller's next upkeep
        s = drainStack(s); // the upkeep trigger resolves off the stack
        expect(s.fields.hand.player_1!.some(c => c.id === 'top')).toBe(true);
        expect(s.counters.health.player_1).toBe(18); // lost life equal to Lightning Strike's MV (2)
    });

    it('costs nothing (0 life lost) off a 0-mana-value top card', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            deck: { player_1: [mtgCard('top', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island')],
                    player_2: [mtgCard('qd1', 'mountain'), mtgCard('qd2', 'mountain'), mtgCard('qd3', 'mountain')] },
            hand: { player_1: [mtgCard('bob', 'dark_confidant')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bob' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1');
        s = drainStack(s);
        expect(s.fields.hand.player_1!.some(c => c.id === 'top')).toBe(true);
        expect(s.counters.health.player_1).toBe(20);
    });
});
