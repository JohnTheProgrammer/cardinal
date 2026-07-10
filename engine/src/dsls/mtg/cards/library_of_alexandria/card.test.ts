import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Library of Alexandria — {T}: Add {C}; {T}: draw a card only with exactly 7 in hand', () => {
    it('taps for colorless mana', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('lib', 'library_of_alexandria'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'lib' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('C');
    });

    it('rejects the draw ability with fewer than seven cards, allows it with exactly seven', () => {
        const hand6 = Array.from({ length: 6 }, (_, i) => mtgCard(`h${i}`, 'opt'));
        let s = makeState({
            hand: { player_1: hand6, player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('lib', 'library_of_alexandria'), counters: { tapped: false } }], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lib', abilityKey: 'study' }).error)
            .toMatch(/exactly seven/i);

        const hand7 = [...hand6, mtgCard('h6', 'opt')];
        s = makeState({
            hand: { player_1: hand7, player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('lib', 'library_of_alexandria'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lib', abilityKey: 'study' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.hand.player_1).toHaveLength(8); // drew the card
        expect(s.fields.deck.player_1).toHaveLength(0);
    });
});
