// Per-card oracle test, co-located with the card def.
// Oracle: "When this creature enters, mill four cards. You may put a land
// card from among them into your hand. If you put a Town card into your
// hand this way, you gain 2 life." Rides the shared dig_bin template
// (dig_bin/card.ts). Town is a REAL subtype in this cube (starting_town),
// so the bonus check is live behavior, not dead code.
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Town Greeter — mill 4, may take a land, +2 life if it was a Town', () => {
    it('taking a Town-subtyped land triggers the 2-life bonus', () => {
        let s = makeState({
            floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('tg', 'town_greeter')], player_2: [] },
            deck: { player_1: [mtgCard('town1', 'starting_town'), mtgCard('f1', 'grizzly_bears'), mtgCard('f2', 'grizzly_bears'), mtgCard('f3', 'grizzly_bears')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tg' }).state;
        s = drainStack(s, (t, pc) => pc.entityId === 'dig_bin'
            ? act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'town1' } }).state : null);
        expect(s.fields.hand.player_1!.some(c => c.id === 'town1')).toBe(true);
        expect(s.counters.health.player_1).toBe(22); // Town bonus
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['f1', 'f2', 'f3']);
        expect(s.fields.deck.player_1 ?? []).toHaveLength(0);
    });

    it('taking a NON-Town land does not trigger the bonus', () => {
        let s = makeState({
            floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('tg', 'town_greeter')], player_2: [] },
            deck: { player_1: [mtgCard('plainland', 'forest'), mtgCard('f1', 'grizzly_bears'), mtgCard('f2', 'grizzly_bears'), mtgCard('f3', 'grizzly_bears')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tg' }).state;
        s = drainStack(s, (t, pc) => pc.entityId === 'dig_bin'
            ? act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'plainland' } }).state : null);
        expect(s.fields.hand.player_1!.some(c => c.id === 'plainland')).toBe(true);
        expect(s.counters.health.player_1).toBe(20); // no bonus — Forest has no Town subtype
    });

    it('declining is legal even when a land is among the milled cards (it\'s "may")', () => {
        let s = makeState({
            floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('tg', 'town_greeter')], player_2: [] },
            deck: { player_1: [mtgCard('town1', 'starting_town'), mtgCard('f1', 'grizzly_bears'), mtgCard('f2', 'grizzly_bears'), mtgCard('f3', 'grizzly_bears')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tg' }).state;
        s = drainStack(s, (t, pc) => pc.entityId === 'dig_bin'
            ? act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).state : null);
        expect(s.fields.hand.player_1!.some(c => c.id === 'town1')).toBe(false);
        expect(s.counters.health.player_1).toBe(20); // no bonus — nothing taken
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['f1', 'f2', 'f3', 'town1']);
    });
});
