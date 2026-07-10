import { MState, mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Aether Spellbomb — two sacrifice abilities', () => {
    it('{U}, sacrifice: bounces target creature to its owner\'s hand', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            battlefield: {
                player_1: [{ ...mtgCard('bomb', 'aether_spellbomb'), counters: {} }],
                player_2: [readyCreature('foe', 'hired_claw')],
            },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bomb', abilityKey: 'bounce', targets: ['foe'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'foe')).toBe(false);
        expect(s.fields.hand.player_2!.some(c => c.id === 'foe')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bomb')).toBe(true); // sacrificed
    });

    it('{1}, sacrifice: draws a card', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('bomb', 'aether_spellbomb'), counters: {} }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bomb', abilityKey: 'cantrip' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bomb')).toBe(true);
    });
});
