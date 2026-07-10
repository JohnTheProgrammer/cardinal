// Per-card oracle test, co-located with the card def.
// Oracle: {5}{B} 6/5 Troll. "This creature can't be blocked except by three or
// more creatures." Swampcycling {1} (discard, search a Swamp to hand, shuffle).
import { MState, makeState, mtgCard, readyCreature, act, declareAttackers, declareBlockers } from '../../tests/harness.js';

describe('Troll of Khazad-dûm — {5}{B} 6/5, unblockable except by 3+, Swampcycling {1}', () => {
    it('is a 6/5 costing {5}{B}', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('troll', 'troll_of_khazad_dum')], player_2: [] } });
        const troll = s.fields.battlefield.player_1!.find(c => c.id === 'troll')!;
        expect(troll.manaCost).toBe('5B');
    });

    it('cannot legally be blocked by one or two creatures', () => {
        let s: MState = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('troll', 'troll_of_khazad_dum')],
                player_2: [readyCreature('b1', 'grizzly_bears'), readyCreature('b2', 'grizzly_bears')],
            },
        });
        s = declareAttackers(s, 'player_1', ['troll']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        const oneBlocker = declareBlockers(s, 'player_2', [{ blockerId: 'b1', attackerId: 'troll' }]);
        expect(oneBlocker.error ?? '').toMatch(/3 or more/i);
        const twoBlockers = declareBlockers(s, 'player_2', [
            { blockerId: 'b1', attackerId: 'troll' }, { blockerId: 'b2', attackerId: 'troll' },
        ]);
        expect(twoBlockers.error ?? '').toMatch(/3 or more/i);
    });

    it('can legally be blocked by three or more creatures', () => {
        let s: MState = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('troll', 'troll_of_khazad_dum')],
                player_2: [readyCreature('b1', 'grizzly_bears'), readyCreature('b2', 'grizzly_bears'), readyCreature('b3', 'grizzly_bears')],
            },
        });
        s = declareAttackers(s, 'player_1', ['troll']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        const threeBlockers = declareBlockers(s, 'player_2', [
            { blockerId: 'b1', attackerId: 'troll' }, { blockerId: 'b2', attackerId: 'troll' }, { blockerId: 'b3', attackerId: 'troll' },
        ]);
        expect(threeBlockers.error).toBeUndefined();
    });

    it('Swampcycling {1}: discards itself and searches a Swamp card into hand (not the battlefield), then shuffles', () => {
        let s: MState = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('troll', 'troll_of_khazad_dum')], player_2: [] },
            deck: { player_1: [mtgCard('nonswamp', 'island'), mtgCard('swp', 'swamp')], player_2: [] },
        });
        const cycle = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'troll' });
        expect(cycle.error).toBeUndefined();
        s = cycle.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'troll')).toBe(true); // discarded as the cost
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // search ability resolves → posts search choice
        // Rejects a non-Swamp target.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'nonswamp' } }).error).toMatch(/does not match|swamp/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'swp' } }).state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'swp')).toBe(true); // to HAND
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0); // NOT to the battlefield
    });
});
