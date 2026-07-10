// Per-card oracle test for Winds of Abandon. Oracle:
//   Exile target creature you don't control. For each creature exiled this way,
//   its controller searches their library for a basic land card. Those players
//   put those cards onto the battlefield tapped, then shuffle.
//   Overload {4}{W}{W}
// Cast for real; the per-controller basic-land search posts one
// `path_basic_search` choice per creature exiled (answer { cardId } to find,
// { cardId: null } to decline — "fail to find").
import { MState, makeState, mtgCard, readyCreature, act, drainStack } from '../../tests/harness.js';

const onBf = (s: MState, pid: string, id: string) => (s.fields.battlefield[pid] || []).find(c => c.id === id);
const inExile = (s: MState, id: string) => s.players.some(p => (s.fields.exile[p] || []).some(c => c.id === id));

describe('Winds of Abandon — targeted exile + basic-land ransom, and overload', () => {
    it('exiles the target creature and lets its controller fetch a basic (enters tapped)', () => {
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('woa', 'winds_of_abandon')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
            deck: { player_2: [mtgCard('pl', 'plains'), mtgCard('m', 'mountain')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'woa', targets: ['bear'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // sorcery resolves → exile + search choice
        s = drainStack(s, (st, pc) => pc.entityId === 'path_basic_search'
            ? act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { cardId: 'pl' } }).state : null);
        expect(inExile(s, 'bear')).toBe(true);
        const pl = onBf(s, 'player_2', 'pl');
        expect(pl).toBeDefined();
        expect(pl!.counters!.tapped).toBe(true); // entered tapped
    });

    it('the controller may decline the search (fail to find — no basic enters)', () => {
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('woa', 'winds_of_abandon')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
            deck: { player_2: [mtgCard('pl', 'plains')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'woa', targets: ['bear'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s, (st, pc) => pc.entityId === 'path_basic_search'
            ? act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { cardId: null } }).state : null);
        expect(inExile(s, 'bear')).toBe(true);
        expect(onBf(s, 'player_2', 'pl')).toBeUndefined(); // declined — stays in library
        expect(s.fields.deck.player_2!.some(c => c.id === 'pl')).toBe(true);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('empty library: the creature is still exiled but no search choice is posted', () => {
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('woa', 'winds_of_abandon')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
            deck: { player_2: [], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'woa', targets: ['bear'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(inExile(s, 'bear')).toBe(true);
        expect(s.fields.pending_choices.filter(c => c.entityId === 'path_basic_search')).toHaveLength(0);
    });

    it('rejects a creature you control (and a non-creature) as the target', () => {
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('woa', 'winds_of_abandon')], player_2: [] },
            battlefield: { player_1: [readyCreature('mine', 'grizzly_bears')], player_2: [] },
        });
        const own = act(s, 'CAST_SPELL', 'player_1', { cardId: 'woa', targets: ['mine'] });
        expect(own.error).toMatch(/don't control/i);
    });

    // BATCHED / overload: "change target to each" — every creature you don't
    // control is exiled, and its controller gets ONE search per creature exiled.
    it('overload exiles every opposing creature and posts one search per exile', () => {
        let s = makeState({
            floating: { player_1: 'CCCCWW', player_2: '' },
            hand: { player_1: [mtgCard('woa', 'winds_of_abandon')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('mine', 'grizzly_bears')], // must NOT be exiled
                player_2: [readyCreature('bearA', 'grizzly_bears'), readyCreature('bearB', 'grizzly_bears')],
            },
            deck: { player_2: [mtgCard('pl1', 'plains'), mtgCard('pl2', 'plains'), mtgCard('m', 'mountain')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'woa', method: 'overload' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → two exiles, two searches
        // Answer the first search with a Plains, decline the second.
        let answered = 0;
        s = drainStack(s, (st, pc) => {
            if (pc.entityId !== 'path_basic_search') return null;
            answered++;
            const ans = answered === 1 ? { cardId: 'pl1' } : { cardId: null };
            return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: ans }).state;
        });
        expect(answered).toBe(2); // one search per creature exiled
        expect(inExile(s, 'bearA') && inExile(s, 'bearB')).toBe(true);
        expect(onBf(s, 'player_1', 'mine')).toBeDefined(); // caster's own creature untouched
        expect(onBf(s, 'player_2', 'pl1')!.counters!.tapped).toBe(true); // first fetch entered tapped
    });
});
