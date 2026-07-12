import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Lightning Strike — 3 damage to any target', () => {
    it('deals 3 damage to a creature, killing a 1/1', () => {
        let s = makeState({
            floating: { player_1: '1R', player_2: '' },
            hand: { player_1: [mtgCard('strike', 'lightning_strike')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('elf', 'llanowar_elves')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'strike', targets: ['elf'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'elf')).toBe(true);
    });

    it('deals 3 damage to a player directly', () => {
        let s = makeState({
            floating: { player_1: '1R', player_2: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('strike', 'lightning_strike')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'strike', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(17);
    });
});
