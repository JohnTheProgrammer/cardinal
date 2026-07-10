import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Force of Negation', () => {
    it('hard cast counters a noncreature spell and exiles it', () => {
        let s = makeState({
            floating: { player_1: 'CUU' },
            hand: { player_1: [mtgCard('fon', 'force_of_negation')], player_2: [] },
        });
        const bolt = { ...mtgCard('bolt', 'lightning_strike'), counters: { controller: 'player_2', targets: 'player_1' } };
        s = { ...s, fields: { ...s.fields, stack: [bolt] } };
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fon', targets: ['bolt'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.exile.player_2!.some(c => c.id === 'bolt')).toBe(true); // exiled, not the graveyard
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(false);
    });

    it('cannot target a creature spell (noncreature only)', () => {
        let s = makeState({
            floating: { player_1: 'CUU' },
            hand: { player_1: [mtgCard('fon', 'force_of_negation')], player_2: [] },
        });
        const bear = { ...mtgCard('bear', 'grizzly_bears'), counters: { controller: 'player_2' } };
        s = { ...s, fields: { ...s.fields, stack: [bear] } };
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fon', targets: ['bear'] }).error).toBeDefined();
    });

    it("pitch: on an opponent's turn, exile a blue card instead of paying mana", () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('fon', 'force_of_negation'), mtgCard('isl', 'gitaxian_probe')], player_2: [] },
        });
        const bolt = { ...mtgCard('bolt', 'lightning_strike'), counters: { controller: 'player_2', targets: 'player_1' } };
        s = { ...s, fields: { ...s.fields, stack: [bolt] } };
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fon', targets: ['bolt'], method: 'pitch', payment: { exileFromHand: ['isl'] } });
        expect(cast.error).toBeUndefined();
        expect(cast.state.fields.exile.player_1!.some(c => c.id === 'isl')).toBe(true); // blue card pitched
    });

    it('pitch is unavailable on your own turn', () => {
        let s = makeState({
            activePlayerId: 'player_1', priority: 'player_1',
            floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('fon', 'force_of_negation'), mtgCard('isl', 'gitaxian_probe')], player_2: [] },
        });
        const bolt = { ...mtgCard('bolt', 'lightning_strike'), counters: { controller: 'player_2', targets: 'player_1' } };
        s = { ...s, fields: { ...s.fields, stack: [bolt] } };
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fon', targets: ['bolt'], method: 'pitch', payment: { exileFromHand: ['isl'] } }).error)
            .toBeDefined();
    });
});
