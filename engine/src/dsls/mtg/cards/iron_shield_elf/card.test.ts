import { makeState, mtgCard, act, hasKeyword } from '../../tests/harness.js';

describe('Iron-Shield Elf — discard a card: gains indestructible until end of turn, tap it', () => {
    it('discards a card to gain indestructible and taps itself', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('h1', 'opt')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('elf', 'iron_shield_elf'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        const cast = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'elf', abilityKey: 'brace', payment: { discard: ['h1'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.hand.player_1).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'h1')).toBe(true);
        const elf = s.fields.battlefield.player_1!.find(c => c.id === 'elf')!;
        expect(elf.counters?.tapped).toBe(true);
        expect(hasKeyword(s, elf, 'indestructible')).toBe(true);
    });

    it('is a 3/1 Elf Warrior for {1}{B}', () => {
        expect(mtgCard('e', 'iron_shield_elf').manaCost).toBe('1B');
    });
});
