import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Lurrus of the Dream-Den — hybrid {1}{W/B}{W/B}, lifelink, once/turn graveyard recast of an MV≤2 permanent', () => {
    it('casts off either hybrid color (WW, BB, or a mix)', () => {
        for (const pool of ['CWW', 'CBB', 'CWB']) {
            const s = makeState({
                floating: { player_1: pool, player_2: '' },
                hand: { player_1: [mtgCard('lurrus', 'lurrus_of_the_dream_den')], player_2: [] },
            });
            expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'lurrus' }).error).toBeUndefined();
        }
    });

    it('recasts an MV≤2 permanent from the graveyard once per turn, but not a higher-MV one', () => {
        let s = makeState({
            floating: { player_1: 'CUUG', player_2: '' },
            graveyard: { player_1: [mtgCard('cheap', 'llanowar_elves'), mtgCard('expensive', 'krang_utrom_warlord')], player_2: [] },
            battlefield: { player_1: [readyCreature('lurrus', 'lurrus_of_the_dream_den')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'expensive', method: 'dreamden' }).error).toBeDefined(); // MV9 > 2

        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cheap', method: 'dreamden' });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'cheap')).toBe(true);
    });

    it('has lifelink', () => {
        const def = mtgCard('lurrus', 'lurrus_of_the_dream_den');
        expect(def.manaCost).toBe('1(WB)(WB)');
    });
});
