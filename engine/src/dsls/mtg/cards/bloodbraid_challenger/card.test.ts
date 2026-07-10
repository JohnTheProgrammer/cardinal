import { MState, mtgCard, makeState, act, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Bloodbraid Challenger — cascade, haste, Escape {3}{R}{G} + exile three', () => {
    it('is a 4/3 Elf Berserker with haste', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('bc', 'bloodbraid_challenger'), counters: { tapped: false, summoningSickness: true, damage: 0 } }], player_2: [] } });
        const bc = s.fields.battlefield.player_1!.find(c => c.id === 'bc')!;
        expect(calculatePower(s, bc)).toBe(4);
        expect(calculateToughness(s, bc)).toBe(3);
        expect(hasKeyword(s, bc, 'haste')).toBe(true);
    });

    it('escape is unavailable from hand — only from the graveyard', () => {
        const s = makeState({
            floating: { player_1: 'CCCRG', player_2: '' },
            hand: { player_1: [mtgCard('bc', 'bloodbraid_challenger')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'island'), mtgCard('g2', 'island'), mtgCard('g3', 'island')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bc', method: 'escape' }).error).toMatch(/graveyard/i);
    });

    it('escapes from the graveyard for {3}{R}{G} + exiling three other graveyard cards', () => {
        let s = makeState({
            floating: { player_1: 'CCCRG', player_2: '' },
            hand: { player_1: [], player_2: [] },
            graveyard: { player_1: [mtgCard('bc', 'bloodbraid_challenger'), mtgCard('g1', 'island'), mtgCard('g2', 'island'), mtgCard('g3', 'island')], player_2: [] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bc', method: 'escape', payment: { exileFromGraveyard: ['g1', 'g2', 'g3'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.exile.player_1!.map(c => c.id).sort()).toEqual(['g1', 'g2', 'g3']);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bc')).toBe(false);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bc')).toBe(true);
    });
});
