// Per-card oracle test for Once Upon a Time. Oracle:
//   If this spell is the first spell you've cast this game, you may cast it
//   without paying its mana cost.
//   Look at the top five cards of your library. You may reveal a creature or
//   land card from among them and put it into your hand. Put the rest on the
//   bottom of your library in a random order.
//
// NOTE on batching: Once Upon a Time is a one-shot spell (a resolveEffect + a
// single dig choice keyed by the resolving instance id — postChoice uniq =
// instance.id). Spells resolve one at a time off the stack, so there is no
// same-pass firing batch to collide; two copies posting two digs get distinct
// choice ids by construction. Decline arm, validity, and the totality
// (short/empty library) cases are the load-bearing coverage.
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

// Top-five spread: creature, land, instant, and two fillers.
const spread = () => [
    mtgCard('claw', 'hired_claw'), mtgCard('forest', 'forest'), mtgCard('shk', 'shock'),
    mtgCard('i1', 'island'), mtgCard('i2', 'island'), mtgCard('deep', 'mountain'),
];
function resolveToDig(s: MState): MState {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    return s;
}

describe('Once Upon a Time', () => {
    it('free as your first spell of the game: dig top five, take a creature into hand', () => {
        let s = makeState({
            deck: { player_1: spread(), player_2: [] },
            hand: { player_1: [mtgCard('ouat', 'once_upon_a_time')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ouat', method: 'free' });
        expect(cast.error).toBeUndefined();
        s = resolveToDig(cast.state);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'claw' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('claw');
        expect(s.fields.deck.player_1!.some(c => c.id === 'claw')).toBe(false);
    });

    it('not free once you have already cast a spell this game', () => {
        let s = makeState({
            deck: { player_1: spread(), player_2: [] },
            hand: { player_1: [mtgCard('ouat', 'once_upon_a_time')], player_2: [] },
        });
        s = { ...s, counters: { ...s.counters, spells_cast_this_game: { player_1: 1, player_2: 0 } } } as MState;
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ouat', method: 'free' }).error).toMatch(/first spell/i);
    });

    it('decline arm ({ card: null }): nothing enters hand; the top five leave for the bottom', () => {
        let s = makeState({
            deck: { player_1: spread(), player_2: [] },
            hand: { player_1: [mtgCard('ouat', 'once_upon_a_time')], player_2: [] },
        });
        s = resolveToDig(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ouat', method: 'free' }).state);
        const top5 = ['claw', 'forest', 'shk', 'i1', 'i2'];
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.hand.player_1!.some(c => top5.includes(c.id))).toBe(false); // took nothing
        expect(s.fields.deck.player_1!).toHaveLength(6); // all five back in library (nothing drawn)
    });

    it('validity: the taken card must be a creature or land — an instant among the five is illegal', () => {
        let s = makeState({
            deck: { player_1: spread(), player_2: [] },
            hand: { player_1: [mtgCard('ouat', 'once_upon_a_time')], player_2: [] },
        });
        s = resolveToDig(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ouat', method: 'free' }).state);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'shk' } }).error).toBeTruthy(); // instant
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'deep' } }).error).toBeTruthy(); // 6th card, not in top five
    });

    it('totality: an empty library resolves cleanly with no dig choice', () => {
        let s = makeState({
            deck: { player_1: [], player_2: [] },
            hand: { player_1: [mtgCard('ouat', 'once_upon_a_time')], player_2: [] },
        });
        s = resolveToDig(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ouat', method: 'free' }).state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'once_upon_a_time_dig')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ouat')).toBe(true);
    });

    it('short library (fewer than five): looks at what is there and can take from it', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('claw', 'hired_claw'), mtgCard('shk', 'shock')], player_2: [] },
            hand: { player_1: [mtgCard('ouat', 'once_upon_a_time')], player_2: [] },
        });
        s = resolveToDig(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ouat', method: 'free' }).state);
        const dig = s.fields.pending_choices.find(c => c.entityId === 'once_upon_a_time_dig');
        expect(dig!.counters!.n).toBe(2); // Math.min(5, 2)
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'claw' } });
        expect(done.error).toBeUndefined();
        expect(done.state.fields.hand.player_1!.some(c => c.id === 'claw')).toBe(true);
    });
});
