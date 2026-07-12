import { MState, mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe("Bloodchief's Thirst — destroy a cheap creature/PW, or any one if kicked", () => {
    it('unkicked: destroys a creature with mana value 2 or less', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('bct', 'bloodchiefs_thirst')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] }, // MV 1
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bct', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sailor')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });

    it('unkicked: fizzles against a creature with mana value over 2', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('bct', 'bloodchiefs_thirst')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bc', 'bloodbraid_challenger')] }, // MV 5
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bct', targets: ['bc'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves, but the MV condition fails
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bc')).toBe(true); // survives
    });

    it('kicked: destroys any creature regardless of mana value', () => {
        let s = makeState({
            floating: { player_1: 'CCBB', player_2: '' }, // {B} + kicker {2}{B} = {2}{B}{B}
            hand: { player_1: [mtgCard('bct', 'bloodchiefs_thirst')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bc', 'bloodbraid_challenger')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bct', targets: ['bc'], options: ['kicked'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bc')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bc')).toBe(true);
    });
});
