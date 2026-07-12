// Per-card oracle test: Oust.
//   "Put target creature into its owner's library second from the top. Its
//    controller gains 3 life."
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Oust', () => {
    it('puts the creature SECOND from the top of its OWNER\'s library (not top, not bottom) and its controller gains 3 life', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            hand: { player_1: [mtgCard('ou', 'oust')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
            deck: { player_1: [], player_2: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')] },
            health: { player_1: 20, player_2: 20 },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ou', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        // Off the battlefield.
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        // In player_2's (the owner's) library, at index 1 (second from the top).
        const deck = s.fields.deck.player_2!;
        expect(deck.map(c => c.id)).toEqual(['d1', 'bear', 'd2']);
        // NOT exiled, NOT destroyed to the graveyard.
        expect(s.fields.graveyard.player_2 ?? []).toHaveLength(0);
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
        // Its controller (player_2) gains 3 life.
        expect(s.counters.health.player_2).toBe(23);
        expect(s.counters.health.player_1).toBe(20); // caster does NOT gain life
    });

    it("EXILES nothing and doesn't route through destroy: an indestructible creature is ousted anyway", () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            hand: { player_1: [mtgCard('ou', 'oust')], player_2: [] },
            battlefield: {
                player_1: [],
                player_2: [{ ...readyCreature('indy', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0, indestructible: true } }],
            },
            deck: { player_1: [], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ou', targets: ['indy'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Indestructible is irrelevant to Oust (it's a library-put, not destroy) — still ousted.
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'indy')).toBe(false);
        expect(s.fields.deck.player_2!.some(c => c.id === 'indy')).toBe(true);
    });

    it('a controller who does not own the creature: it goes to the OWNER\'s library, but the CONTROLLER gains the life', () => {
        // A stolen permanent: player_1 controls it (battlefield.player_1) but
        // player_2 owns it (owner field) — Oust must route the move to the
        // owner's library while the life gain follows the controller.
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'W' },
            hand: { player_1: [], player_2: [mtgCard('ou', 'oust')] },
            battlefield: { player_1: [{ ...readyCreature('stolen', 'grizzly_bears'), owner: 'player_2' }], player_2: [] },
            deck: { player_1: [], player_2: [mtgCard('d1', 'island')] },
            health: { player_1: 20, player_2: 20 },
        });
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'ou', targets: ['stolen'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        // Owner (player_2)'s library gets the card, second from top.
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['d1', 'stolen']);
        // Controller (player_1) is the one who gains 3 life.
        expect(s.counters.health.player_1).toBe(23);
        expect(s.counters.health.player_2).toBe(20);
    });
});
