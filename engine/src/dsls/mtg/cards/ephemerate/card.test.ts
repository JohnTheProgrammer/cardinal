// Per-card oracle test for Ephemerate — blink a creature you control, plus
// Rebound (exiles as it resolves; a free recast window next upkeep).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, passUntil } from '../../tests/harness.js';

const resolve = (s: MState) => {
    const r1 = act(s, 'EXCHANGE_PRIORITY', 'player_1');
    expect(r1.error).toBeUndefined();
    const r2 = act(r1.state, 'EXCHANGE_PRIORITY', 'player_2');
    expect(r2.error).toBeUndefined();
    return r2.state;
};

describe('Ephemerate', () => {
    it('blinks a creature you control: it returns as a fresh (summoning-sick) object', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            hand: { player_1: [mtgCard('eph', 'ephemerate')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'llanowar_elves')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eph', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(resolve(cast.state));
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(bear).toBeDefined();                          // returned to the battlefield
        expect(bear.counters!.summoningSickness).toBe(true); // a new object
        expect(s.fields.exile.player_1!.some(c => c.id === 'eph')).toBe(true); // rebounded to exile, not graveyard
    });

    it('targets only a creature YOU control (an opponent\'s creature is illegal)', () => {
        const s = makeState({
            floating: { player_1: 'W', player_2: '' },
            hand: { player_1: [mtgCard('eph', 'ephemerate')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('foe', 'llanowar_elves')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'eph', targets: ['foe'] }).error).toBeTruthy();
    });

    it('BATCHED re-entry: blinking a creature with an ETB re-fires it exactly once (Eternal Witness)', () => {
        let s = makeState({
            floating: { player_1: 'GGGWW', player_2: '' },
            hand: { player_1: [mtgCard('ew', 'eternal_witness'), mtgCard('eph', 'ephemerate')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock')], player_2: [] },
        });
        // Real entry so EW's recall trigger is registered; decline the first ETB.
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ew' }).state);
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state);
        // Blink EW: the exile+return batch re-runs the entry chokepoint.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eph', targets: ['ew'] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state); // resolve error-checks each dispatch internally
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ew')).toBe(true);
        // Exactly one fresh recall choice — not zero (dropped), not two (doubled).
        expect(s.fields.pending_choices.filter(c => c.entityId === 'eternal_witness_pick')).toHaveLength(1);
    });

    it('Rebound: cast from hand exiles the spell; DECLINING next upkeep\'s window leaves it in exile', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            hand: { player_1: [mtgCard('eph', 'ephemerate')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'llanowar_elves')], player_2: [] },
        });
        s = drainStack(resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'eph', targets: ['bear'] }).state));
        expect(s.fields.exile.player_1!.some(c => c.id === 'eph')).toBe(true);
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);

        // Advance to the caster's next upkeep → the free recast window opens.
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1');
        s = drainStack(s);
        const window = s.fields.pending_choices.find(c => c.entityId === 'ephemerate_rebound_window')!;
        expect(window).toBeDefined();
        // "You MAY cast" — decline: it stays exiled and is not recast.
        const declined = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cast: null } });
        expect(declined.error).toBeUndefined();
        s = declined.state;
        expect(s.fields.exile.player_1!.some(c => c.id === 'eph')).toBe(true);
        expect(s.fields.stack.some(c => c.id === 'eph')).toBe(false);
    });
});
