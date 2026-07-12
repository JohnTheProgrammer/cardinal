// Per-card oracle test, co-located with the card def.
// Oracle (Spree, choose one+): +{1}{U} counter target spell; +{3} create a
// token copy of target artifact/creature you control; +{2} draw two, discard
// one. (Central spree conformance lives in the spree convention test; this
// file exercises each mode standalone + all-three combined.)
import { MState, mtgCard, makeState, readyCreature, act, calculatePower, MtgCardInstance } from '../../tests/harness.js';

describe('Three Steps Ahead — spree modes', () => {
    it('rejects a bare cast with no modes (spree min 1)', () => {
        const s = makeState({
            floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('tsa', 'three_steps_ahead')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tsa', options: [] }).error).toMatch(/at least 1/i);
        // Counter mode without its target is rejected too.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tsa', options: ['counter'] }).error).toMatch(/target/i);
    });

    it('counter mode alone counters an opponent spell', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: 'UUC', player_2: 'R' },
            hand: { player_1: [mtgCard('tsa', 'three_steps_ahead')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tsa', options: ['counter'], targets: ['bolt'], optionTargets: { counter: ['bolt'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // TSA resolves → counter
        expect(s.fields.stack.some(c => c.id === 'bolt')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.counters.health.player_1).toBe(20); // bolt never resolved
    });

    it('copy mode alone mints a printed-values token copy of your creature', () => {
        let s = makeState({
            floating: { player_1: 'UUUU', player_2: '' },
            hand: { player_1: [mtgCard('tsa', 'three_steps_ahead')], player_2: [] },
            battlefield: { player_1: [readyCreature('gb', 'grizzly_bears')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tsa', options: ['copy'], targets: ['gb'], optionTargets: { copy: ['gb'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const copy = s.fields.battlefield.player_1!.find(c => c.entityId === 'grizzly_bears' && c.id !== 'gb');
        expect(copy).toBeDefined();
        expect((copy as { isToken?: boolean }).isToken).toBe(true);
        expect(calculatePower(s, copy as MtgCardInstance)).toBe(2);
    });

    it('draw mode alone draws two then posts a mandatory discard-one choice', () => {
        let s = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('tsa', 'three_steps_ahead')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tsa', options: ['draw'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1).toHaveLength(2); // drew two
        expect(s.fields.pending_choices).toHaveLength(1);
        const toss = s.fields.hand.player_1![0]!.id;
        const disc = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: [toss] } });
        expect(disc.error).toBeUndefined();
        s = disc.state;
        expect(s.fields.hand.player_1).toHaveLength(1);
        expect(s.fields.graveyard.player_1!.some(c => c.id === toss)).toBe(true);
    });

    it('all three modes in one cast: counter + copy + draw resolve in printed order', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: 'UUCCCCCC', player_2: 'R' },
            hand: { player_1: [mtgCard('tsa', 'three_steps_ahead')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')], player_2: [] },
            battlefield: { player_1: [readyCreature('gb', 'grizzly_bears')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'tsa', options: ['counter', 'copy', 'draw'],
            targets: ['bolt', 'gb'], optionTargets: { counter: ['bolt'], copy: ['gb'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves all three modes
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true); // countered
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'grizzly_bears')).toHaveLength(2); // copy
        expect(s.fields.hand.player_1).toHaveLength(2); // drew two
        expect(s.fields.pending_choices).toHaveLength(1); // discard choice
        const toss = s.fields.hand.player_1![0]!.id;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: [toss] } }).state;
        expect(s.fields.hand.player_1).toHaveLength(1);
        expect(s.counters.health.player_1).toBe(20);
    });
});
