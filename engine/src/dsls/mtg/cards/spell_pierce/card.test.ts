// Per-card oracle test, co-located with the card def. Reference pattern for
// the shared pay_or_counter choice: spell_stutter/card.test.ts.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Spell Pierce — {U} counter target noncreature spell unless its controller pays {2}', () => {
    it('rejects targeting a creature spell', () => {
        const bolt = { ...mtgCard('bear', 'grizzly_bears'), counters: { controller: 'player_2' } };
        const s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('sp', 'spell_pierce')], player_2: [] },
            stack: [bolt],
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sp', targets: ['bear'] });
        expect(res.error).toMatch(/creature spell/i);
    });

    it('counters a noncreature spell when its controller cannot pay {2}', () => {
        const bolt = { ...mtgCard('bolt', 'lightning_strike'), counters: { controller: 'player_2', targets: 'player_1' } };
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('sp', 'spell_pierce')], player_2: [] },
            stack: [bolt],
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sp', targets: ['bolt'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.stack.map(c => c.id)).toEqual(['bolt', 'sp']);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // spell pierce resolves, poses pay_or_counter to p2
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_2');
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.counters.health.player_1).toBe(20); // bolt never resolved
    });

    it('the spell resolves normally if its controller pays {2}', () => {
        const bolt = { ...mtgCard('bolt', 'lightning_strike'), counters: { controller: 'player_2', targets: 'player_1' } };
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('sp', 'spell_pierce')], player_2: [] },
            battlefield: { player_1: [], player_2: [
                { ...mtgCard('mt1', 'mountain'), counters: { tapped: false } },
                { ...mtgCard('mt2', 'mountain'), counters: { tapped: false } },
            ] },
            stack: [bolt],
        });
        const castSp = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sp', targets: ['bolt'] });
        expect(castSp.error).toBeUndefined();
        s = castSp.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // pay_or_counter's { pay: true } auto-taps untapped sources via
        // planAndPay — no pre-floated mana required to pay the ransom.
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: true } }).state;
        expect(s.fields.stack.map(c => c.id)).toEqual(['bolt']);
        expect(s.fields.battlefield.player_2!.every(c => c.counters?.tapped)).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // bolt resolves
        expect(s.counters.health.player_1).toBe(17);
    });
});
