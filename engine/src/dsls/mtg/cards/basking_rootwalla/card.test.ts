import { MState, mtgCard, makeState, readyCreature, act, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Basking Rootwalla — 1/1 pump once per turn, madness {0}', () => {
    it('{1}{G}: +2/+2 until end of turn, but only once per turn', () => {
        let s = makeState({
            floating: { player_1: 'CGCG', player_2: '' },
            battlefield: { player_1: [readyCreature('walla', 'basking_rootwalla')], player_2: [] },
        });
        const walla = () => s.fields.battlefield.player_1!.find(c => c.id === 'walla')!;
        expect(calculatePower(s, walla())).toBe(1);
        expect(calculateToughness(s, walla())).toBe(1);
        const first = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'walla', abilityKey: 'pump' });
        expect(first.error).toBeUndefined();
        s = first.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(calculatePower(s, walla())).toBe(3);
        expect(calculateToughness(s, walla())).toBe(3);
        // Second activation this turn is illegal.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'walla', abilityKey: 'pump' }).error)
            .toMatch(/already been activated/i);
    });

    it('a discarded Rootwalla casts for its madness cost {0}', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('bt', 'bitter_triumph'), mtgCard('walla', 'basking_rootwalla')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', targets: ['sailor'], method: 'discard', payment: { discard: ['walla'] } }).state;
        expect(s.fields.pending_choices[0]!.entityId).toBe('madness_window');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cast: { cardId: 'walla', method: 'madness' } } }).state;
        expect(s.fields.stack.map(c => c.id)).toContain('walla');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('walla');
    });
});
