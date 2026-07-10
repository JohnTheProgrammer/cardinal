// Per-card oracle test for Memory Jar:
//   {T}, Sacrifice this artifact: Each player exiles all cards from their hand
//   face down and draws seven cards. At the beginning of the next end step, each
//   player discards their hand and returns to their hand each card they exiled
//   this way.
import { MState, mtgCard, makeState, act, drainStack, passUntil, MtgCardInstance } from '../../tests/harness.js';

const jar = (id: string): MtgCardInstance =>
    ({ ...mtgCard(id, 'memory_jar'), counters: { source: id, tapped: false, summoningSickness: false } });
const deckOf = (pid: string, n: number) => Array.from({ length: n }, (_, i) => mtgCard(`${pid}_d${i}`, 'island'));

describe('Memory Jar', () => {
    it('resolution: each player exiles their hand and draws seven', () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('p1a', 'island'), mtgCard('p1b', 'mountain')], player_2: [mtgCard('p2a', 'plains')] },
            deck: { player_1: deckOf('player_1', 10), player_2: deckOf('player_2', 10) },
            battlefield: { player_1: [jar('jar')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jar', abilityKey: 'shatter_memory' });
        expect(res.error).toBeUndefined();
        s = drainStack(act(res.state, 'EXCHANGE_PRIORITY', 'player_1').state);

        expect(s.fields.graveyard.player_1!.some(c => c.id === 'jar')).toBe(true); // sacrificed
        // Both players drew exactly seven; old hands exiled.
        expect(s.fields.hand.player_1!.length).toBe(7);
        expect(s.fields.hand.player_2!.length).toBe(7);
        expect(s.fields.exile.player_1!.some(c => c.id === 'p1a')).toBe(true);
        expect(s.fields.exile.player_1!.some(c => c.id === 'p1b')).toBe(true);
        expect(s.fields.exile.player_2!.some(c => c.id === 'p2a')).toBe(true);
        // The new hands are NOT the exiled cards.
        expect(s.fields.hand.player_1!.some(c => c.id === 'p1a')).toBe(false);
    });

    it('at the next end step: each player discards their drawn hand and gets their exiled cards back', () => {
        let s = makeState({
            phaseId: 'main1',
            hand: { player_1: [mtgCard('p1a', 'island'), mtgCard('p1b', 'mountain')], player_2: [mtgCard('p2a', 'plains')] },
            deck: { player_1: deckOf('player_1', 10), player_2: deckOf('player_2', 10) },
            battlefield: { player_1: [jar('jar')], player_2: [] },
        });
        s = drainStack(act(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jar', abilityKey: 'shatter_memory' }).state, 'EXCHANGE_PRIORITY', 'player_1').state);
        const drawnP1 = s.fields.hand.player_1!.map(c => c.id);

        // Advance to this turn's end step and resolve the delayed jar_return trigger.
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);

        // Exiled cards returned to hand; the seven drawn cards discarded.
        expect(s.fields.hand.player_1!.some(c => c.id === 'p1a')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'p1b')).toBe(true);
        expect(s.fields.hand.player_2!.some(c => c.id === 'p2a')).toBe(true);
        // None of the drawn cards remain in hand.
        for (const id of drawnP1) expect(s.fields.hand.player_1!.some(c => c.id === id)).toBe(false);
        // The exiled cards no longer sit in exile.
        expect(s.fields.exile.player_1!.some(c => c.id === 'p1a')).toBe(false);
    });

    it('BATCHED-per-event: the return trigger discards AND returns for BOTH players in one END_STEP firing', () => {
        // The jar_return handle emits DISCARD + returns for every player against
        // ONE settle snapshot — the two players' operations must not collide.
        let s = makeState({
            phaseId: 'main1',
            hand: { player_1: [mtgCard('p1a', 'island')], player_2: [mtgCard('p2a', 'plains'), mtgCard('p2b', 'forest')] },
            deck: { player_1: deckOf('player_1', 10), player_2: deckOf('player_2', 10) },
            battlefield: { player_1: [jar('jar')], player_2: [] },
        });
        s = drainStack(act(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jar', abilityKey: 'shatter_memory' }).state, 'EXCHANGE_PRIORITY', 'player_1').state);
        expect(s.fields.hand.player_1!.length).toBe(7);
        expect(s.fields.hand.player_2!.length).toBe(7);

        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);

        // Each player's original hand restored exactly, drawn cards gone.
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['p1a']);
        expect(s.fields.hand.player_2!.map(c => c.id).sort()).toEqual(['p2a', 'p2b']);
    });

    it('a player with an empty hand simply draws seven and later discards them', () => {
        let s = makeState({
            phaseId: 'main1',
            hand: { player_1: [], player_2: [] }, // empty hands (totality: nothing to exile)
            deck: { player_1: deckOf('player_1', 10), player_2: deckOf('player_2', 10) },
            battlefield: { player_1: [jar('jar')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jar', abilityKey: 'shatter_memory' });
        expect(res.error).toBeUndefined();
        s = drainStack(act(res.state, 'EXCHANGE_PRIORITY', 'player_1').state);
        expect(s.fields.hand.player_1!.length).toBe(7);
        expect(s.fields.exile.player_1!.length).toBe(0); // nothing exiled

        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.hand.player_1!.length).toBe(0); // seven discarded, nothing to return
    });
});
