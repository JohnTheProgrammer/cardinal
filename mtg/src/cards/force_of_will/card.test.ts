import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Force of Will', () => {
    it('hard cast for {3}{U}{U} counters any spell (including a creature spell)', () => {
        let s = makeState({
            floating: { player_1: 'CCCUU' },
            hand: { player_1: [mtgCard('fow', 'force_of_will')], player_2: [] },
        });
        const bear = { ...mtgCard('bear', 'grizzly_bears'), counters: { controller: 'player_2' } };
        s = { ...s, fields: { ...s.fields, stack: [bear] } };
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fow', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true); // countered normally (to graveyard)
    });

    it('pitch: pay 1 life and exile a blue card from hand, on ANY turn (not opponent-restricted)', () => {
        let s = makeState({
            activePlayerId: 'player_1', priority: 'player_1',
            floating: { player_1: '', player_2: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('fow', 'force_of_will'), mtgCard('probe', 'gitaxian_probe')], player_2: [] },
        });
        const bear = { ...mtgCard('bear', 'grizzly_bears'), counters: { controller: 'player_2' } };
        s = { ...s, fields: { ...s.fields, stack: [bear] } };
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fow', targets: ['bear'], method: 'pitch', payment: { exileFromHand: ['probe'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.counters.health.player_1).toBe(19); // paid 1 life
        expect(s.fields.exile.player_1!.some(c => c.id === 'probe')).toBe(true); // blue card pitched
        s = drainStack(s);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
    });

    it('pitch requires exiling a BLUE card — a non-blue card is rejected', () => {
        let s = makeState({
            activePlayerId: 'player_1', priority: 'player_1',
            floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('fow', 'force_of_will'), mtgCard('bolt', 'lightning_strike')], player_2: [] },
        });
        const bear = { ...mtgCard('bear', 'grizzly_bears'), counters: { controller: 'player_2' } };
        s = { ...s, fields: { ...s.fields, stack: [bear] } };
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fow', targets: ['bear'], method: 'pitch', payment: { exileFromHand: ['bolt'] } }).error)
            .toBeDefined();
    });
});
