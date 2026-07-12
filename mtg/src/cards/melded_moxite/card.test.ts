// Per-card oracle test for Melded Moxite:
//   When this artifact enters, you may discard a card. If you do, draw two cards.
//   {3}, Sacrifice this artifact: Create a tapped 2/2 colorless Robot artifact
//   creature token.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const moxite = (id: string): MtgCardInstance =>
    ({ ...mtgCard(id, 'melded_moxite'), counters: { source: id, tapped: false, summoningSickness: false } });

// Cast Moxite from hand for real (fires the registered ETB trigger), stopping
// at the pending rummage choice.
const castMoxite = (s: MState, id: string): MState => {
    const res = act(s, 'CAST_SPELL', 'player_1', { cardId: id });
    if (res.error) throw new Error(`cast ${id}: ${res.error}`);
    return drainStack(res.state);
};
const answerRummage = (s: MState, discardId: string | null) => {
    const pc = s.fields.pending_choices.find(c => c.entityId!.includes('rummage'))!;
    return act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { discard: discardId } });
};

describe('Melded Moxite', () => {
    it('ETB: discard a card to draw two', () => {
        let s = makeState({
            floating: { player_1: 'CR', player_2: '' },
            hand: { player_1: [mtgCard('mox', 'melded_moxite'), mtgCard('spare', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'plains')], player_2: [] },
        });
        s = castMoxite(s, 'mox');
        expect(s.fields.pending_choices.some(c => c.entityId!.includes('rummage'))).toBe(true);
        s = drainStack(answerRummage(s, 'spare').state);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'spare')).toBe(true); // discarded
        expect(s.fields.hand.player_1!.length).toBe(2); // drew two (d1, d2)
    });

    it('ETB: decline (discard null) draws nothing', () => {
        let s = makeState({
            floating: { player_1: 'CR', player_2: '' },
            hand: { player_1: [mtgCard('mox', 'melded_moxite'), mtgCard('spare', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')], player_2: [] },
        });
        s = castMoxite(s, 'mox');
        s = drainStack(answerRummage(s, null).state);
        expect(s.fields.hand.player_1!.some(c => c.id === 'spare')).toBe(true); // still there
        expect(s.fields.hand.player_1!.length).toBe(1); // no draw
    });

    it('ETB choice is skipped entirely when the hand is empty', () => {
        let s = makeState({
            floating: { player_1: 'CR', player_2: '' },
            hand: { player_1: [mtgCard('mox', 'melded_moxite')], player_2: [] }, // only the spell
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = castMoxite(s, 'mox'); // hand empty after cast → no discard possible
        expect(s.fields.pending_choices.some(c => c.entityId!.includes('rummage'))).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mox')).toBe(true);
    });

    it('{3}, Sacrifice: creates a tapped 2/2 Robot token', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            battlefield: { player_1: [moxite('mox')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mox', abilityKey: 'assemble' });
        expect(res.error).toBeUndefined();
        s = drainStack(act(res.state, 'EXCHANGE_PRIORITY', 'player_1').state);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mox')).toBe(true); // sacrificed
        const robot = s.fields.battlefield.player_1!.find(c => c.entityId === 'robot_2_2_token');
        expect(robot).toBeDefined();
        expect(robot!.counters!.tapped).toBe(true); // enters tapped
    });

    it('BATCHED: two Moxites cast in sequence each post & resolve their own choice', () => {
        // ETBs cannot batch on one event (each keys on its own entityId), but the
        // two firings must still mint distinct pending-choice ids (postChoice uniq).
        let s = makeState({
            floating: { player_1: 'CRCR', player_2: '' },
            hand: { player_1: [mtgCard('m1', 'melded_moxite'), mtgCard('m2', 'melded_moxite'), mtgCard('a', 'island'), mtgCard('b', 'mountain')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'plains'), mtgCard('d4', 'forest'), mtgCard('d5', 'swamp')], player_2: [] },
        });
        s = castMoxite(s, 'm1');
        s = drainStack(answerRummage(s, 'a').state);
        s = castMoxite(s, 'm2');
        s = drainStack(answerRummage(s, 'b').state);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'a')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'b')).toBe(true);
        // Two draws of two, minus the two discarded, plus leftover: hand ends non-empty
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'melded_moxite').length).toBe(2);
    });
});
