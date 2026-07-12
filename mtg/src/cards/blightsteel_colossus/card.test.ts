import { MState, mtgCard, makeState, readyCreature, act, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Blightsteel Colossus — 11/11 trample/infect/indestructible, shuffles back instead of dying', () => {
    it('is an 11/11 with trample, infect, and indestructible', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('bc', 'blightsteel_colossus'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] } });
        const bc = s.fields.battlefield.player_1!.find(c => c.id === 'bc')!;
        expect(calculatePower(s, bc)).toBe(11);
        expect(calculateToughness(s, bc)).toBe(11);
        expect(hasKeyword(s, bc, 'trample')).toBe(true);
        expect(hasKeyword(s, bc, 'infect')).toBe(true);
        expect(hasKeyword(s, bc, 'indestructible')).toBe(true);
    });

    it('discarded from hand, it shuffles into its library instead of hitting the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('bt', 'bitter_triumph'), mtgCard('bc', 'blightsteel_colossus')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
            deck: { player_1: [mtgCard('l1', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', targets: ['sailor'], method: 'discard', payment: { discard: ['bc'] } }).state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bc')).toBe(false); // never touches the graveyard
        expect(s.fields.deck.player_1!.some(c => c.id === 'bc')).toBe(true);       // shuffled home instead
        expect(s.fields.hand.player_1!.some(c => c.id === 'bc')).toBe(false);
    });
});
