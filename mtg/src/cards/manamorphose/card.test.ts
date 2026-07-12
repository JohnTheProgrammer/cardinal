// Per-card oracle test for Manamorphose: "Add two mana in any combination of
// colors. Draw a card." (oracle.json has NO discard clause — the net card
// count change is exactly the draw). Verifies the two mana can be split
// across two DIFFERENT colors, not forced identical, and that exactly one
// card is drawn (no discard step anywhere in resolution).
import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Manamorphose — add two mana (any color split) and draw a card, no discard', () => {
    it('adds two DIFFERENT chosen colors and draws exactly one card', () => {
        let s: MState = makeState({
            floating: { player_1: 'CG', player_2: '' }, // pays {1}{R/G}: 1 generic + the hybrid pip via G
            hand: { player_1: [mtgCard('mm', 'manamorphose')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mm' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state); // resolves onto the stack → posts the fix choice
        const choice = s.fields.pending_choices[0];
        expect(choice).toBeDefined();
        // A malformed answer (one letter, not two) is rejected.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { mana: 'U' } }).error).toBeTruthy();
        const answer = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { mana: 'UB' } });
        expect(answer.error).toBeUndefined();
        s = drainStack(answer.state);
        // Floating pool started empty (all spent casting) then got exactly 'UB'
        // — two mana units, two DIFFERENT chosen colors, not forced identical.
        expect([...s.counters.floating_mana.player_1!].sort().join('')).toBe('BU');
        // Exactly one card drawn — no discard: hand has only the drawn card
        // (the spell itself left the hand to the stack/graveyard).
        expect(s.fields.hand.player_1!).toHaveLength(1);
        expect(s.fields.hand.player_1![0]!.id).toBe('d1');
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mm')).toBe(true); // resolved instant → GY, not discarded
    });

    it('can choose the SAME color twice — two units of that color land in the pool', () => {
        let s: MState = makeState({
            floating: { player_1: 'RG', player_2: '' }, // pays {1}{R/G} exactly
            hand: { player_1: [mtgCard('mm', 'manamorphose')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'mm' }).state);
        const answer = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { mana: 'WW' } });
        expect(answer.error).toBeUndefined();
        s = drainStack(answer.state);
        expect(s.counters.floating_mana.player_1).toBe('WW');
        expect(s.fields.hand.player_1!).toHaveLength(1);
        expect(s.fields.hand.player_1![0]!.id).toBe('d1');
    });
});
