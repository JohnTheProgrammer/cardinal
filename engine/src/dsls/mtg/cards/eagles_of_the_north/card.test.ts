// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act, calculatePower, hasKeyword, drainStack } from '../../tests/harness.js';

describe('Eagles of the North — flying; ETB team pump (+1/+0, first strike); Plainscycling {1}', () => {
    it('ETB: creatures you control get +1/+0 and first strike until end of turn', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCW', player_2: '' },
            hand: { player_1: [mtgCard('eagles', 'eagles_of_the_north')], player_2: [] },
            battlefield: { player_1: [readyCreature('mystic', 'elvish_mystic')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eagles' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto the battlefield
        s = drainStack(s); // the ETB trigger resolves off the stack
        const mystic = s.fields.battlefield.player_1!.find(c => c.id === 'mystic')!;
        expect(calculatePower(s, mystic as Parameters<typeof calculatePower>[1])).toBe(2); // 1 base + 1
        expect(hasKeyword(s, mystic as Parameters<typeof hasKeyword>[1], 'firstStrike')).toBe(true);
        // The Eagle pumps itself too.
        const eagles = s.fields.battlefield.player_1!.find(c => c.id === 'eagles')!;
        expect(calculatePower(s, eagles as Parameters<typeof calculatePower>[1])).toBe(4); // 3 base + 1
    });

    it('plainscycling searches for a Plains instead of drawing', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            deck: { player_1: [mtgCard('spell', 'shock'), mtgCard('plains1', 'plains')], player_2: [] },
            hand: { player_1: [mtgCard('eagles', 'eagles_of_the_north')], player_2: [] },
        });
        s = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'eagles' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'spell' } }).error).toMatch(/does not match/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'plains1' } }).state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'plains1')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'eagles')).toBe(true);
    });
});
