// Per-card oracle test, co-located with the card def.
// Oracle: "When this creature enters, target opponent reveals their hand and
// you choose a nonland card from it. Exile that card. When this creature
// leaves the battlefield, return the exiled card to its owner's hand." The
// exile is MANDATORY (unlike Deep-Cavern Bat's optional "may exile"), so
// declining must be illegal while a nonland card exists.
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Tidehollow Sculler — mandatory hand-exile jail', () => {
    it('ETB: mandatorily exiles the chosen nonland card from the opponent\'s hand', () => {
        let s = makeState({
            floating: { player_1: 'WB', player_2: '' },
            hand: { player_1: [mtgCard('ts', 'tidehollow_sculler')], player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('land', 'forest')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ts' }).state;
        s = drainStack(s, (t, pc) => pc.entityId === 'tidehollow_sculler_exile'
            ? act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } }).state : null);
        expect((s.fields.exile.player_2 || []).map(c => c.id)).toEqual(['bolt']);
        expect((s.fields.hand.player_2 || []).map(c => c.id)).toEqual(['land']); // land untouched
    });

    it('mandatory: declining is illegal while a nonland card exists in the opponent\'s hand', () => {
        let s = makeState({
            floating: { player_1: 'WB', player_2: '' },
            hand: { player_1: [mtgCard('ts', 'tidehollow_sculler')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ts' }).state;
        s = drainStack(s);
        const pc = s.fields.pending_choices.find(c => c.entityId === 'tidehollow_sculler_exile');
        expect(pc).toBeDefined();
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(bad.error).toBeTruthy(); // mandatory — can't decline while a nonland card exists
    });

    it('full lifecycle: when Tidehollow Sculler leaves the battlefield, the exiled card returns to its owner\'s hand', () => {
        let s = makeState({
            floating: { player_1: 'WBR', player_2: '' },
            hand: { player_1: [mtgCard('ts', 'tidehollow_sculler'), mtgCard('shock', 'shock')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ts' }).state;
        s = drainStack(s, (t, pc) => pc.entityId === 'tidehollow_sculler_exile'
            ? act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } }).state : null);
        expect(s.fields.exile.player_2!.some(c => c.id === 'bolt')).toBe(true);

        // Kill the 2/2 Sculler: Shock deals 2.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shock', targets: ['ts'] }).state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ts')).toBe(false);
        expect(s.fields.hand.player_2!.some(c => c.id === 'bolt')).toBe(true); // returned to owner's hand
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
    });
});
