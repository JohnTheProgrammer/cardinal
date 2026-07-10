// Per-card oracle test, co-located with the card def. Oracle:
//   Lifelink
//   When this creature enters, return up to one target creature card from your
//   graveyard to the battlefield with a lifelink counter on it.
//   Miracle {1}{B}.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

// Cast Metamorphosis Fanatic ({4}{B}{B}) from float and resolve past its ETB
// so the "raise" choice (if any) is pending. Real entry path — a hand-built
// board would never register the ETB trigger.
const castFanatic = (grave: MtgCardInstance[]): MState => {
    let s = makeState({
        floating: { player_1: 'CCCCBB', player_2: '' },
        hand: { player_1: [mtgCard('mf', 'metamorphosis_fanatic')], player_2: [] },
        graveyard: { player_1: grave, player_2: [] },
    });
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mf' });
    expect(cast.error).toBeUndefined();
    s = cast.state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Fanatic resolves → ETB trigger on stack
    return drainStack(s);                              // ETB resolves → raise choice pending
};

const corpse = (id: string, entityId = 'grizzly_bears') => mtgCard(id, entityId);

describe('Metamorphosis Fanatic', () => {
    it('has lifelink as a printed keyword', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('mf', 'metamorphosis_fanatic')], player_2: [] } });
        expect(hasKeyword(s, s.fields.battlefield.player_1![0]!, 'lifelink')).toBe(true);
    });

    it('ETB: returns a chosen creature card from your graveyard with a lifelink counter (batched enter + counter)', () => {
        let s = castFanatic([corpse('gb'), corpse('el', 'elvish_mystic')]);
        expect(s.fields.pending_choices[0]!.name).toMatch(/Metamorphosis Fanatic/);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'gb' } });
        expect(res.error).toBeUndefined();
        s = res.state;
        const gb = s.fields.battlefield.player_1!.find(c => c.id === 'gb');
        expect(gb).toBeTruthy();                                  // moved to battlefield…
        expect(gb!.counters!.lifelinkCounter).toBe(true);        // …AND got the lifelink counter (same resolution batch)
        expect(hasKeyword(s, gb!, 'lifelink')).toBe(true);       // keyword counter grants lifelink
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'el')).toBe(true); // the other corpse untouched
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'gb')).toBe(false);
    });

    it('the raise choice is uniquified by its source instance (postChoice uniq = self.id)', () => {
        const s = castFanatic([corpse('gb')]);
        // The pending choice id carries the Fanatic instance so two Fanatics
        // entering in one batch could never share a choice id.
        expect(s.fields.pending_choices[0]!.id).toContain('mf');
    });

    it('decline arm ("up to one"): declining leaves the graveyard untouched', () => {
        let s = castFanatic([corpse('gb')]);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { decline: true } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'gb')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gb')).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mf')).toBe(true); // Fanatic itself resolved
    });

    it('rejects a non-creature graveyard card and a card that is not there', () => {
        const s = castFanatic([mtgCard('isl', 'island'), corpse('gb')]);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'isl' } }).error).toBeTruthy(); // land, not creature
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'nope' } }).error).toBeTruthy();
    });

    it('empty-universe (totality): no creature in the graveyard posts no choice and does not crash', () => {
        const s = castFanatic([mtgCard('isl', 'island')]); // only a land in the yard
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mf')).toBe(true);
    });

    it('miracle: unavailable when the card was not just drawn as the turn\'s first card', () => {
        const s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('mf', 'metamorphosis_fanatic')], player_2: [] },
        });
        // No miracle window stamp on the card → the miracle alt-cost gate rejects.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'mf', method: 'miracle' }).error).toMatch(/miracle/i);
    });
});
