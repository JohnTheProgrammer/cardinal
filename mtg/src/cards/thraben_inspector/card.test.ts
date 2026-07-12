// Per-card oracle test, co-located with the card def.
// Oracle: "When this creature enters, investigate." 1/2 W Human Soldier.
// Cross-checked against clue_token's own def/test: "{2}, Sacrifice this
// token: Draw a card."
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Thraben Inspector — ETB investigate (mint a Clue token)', () => {
    it('mints exactly one Clue token on ETB alongside the 1/2 body', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            hand: { player_1: [mtgCard('ti', 'thraben_inspector')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ti' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const body = s.fields.battlefield.player_1!.find(c => c.id === 'ti');
        expect(body).toBeDefined();
        expect(body!.types).toEqual(['creature']);
        const clues = s.fields.battlefield.player_1!.filter(c => c.entityId === 'clue_token');
        expect(clues).toHaveLength(1);
        expect(clues[0]!.types).toEqual(['artifact']);
    });

    it('full lifecycle: the minted Clue can be sacrificed for {2} to draw a card', () => {
        let s = makeState({
            floating: { player_1: 'WCC', player_2: '' },
            hand: { player_1: [mtgCard('ti', 'thraben_inspector')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
        });
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ti' }).state);
        const clue = s.fields.battlefield.player_1!.find(c => c.entityId === 'clue_token')!;
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: clue.id, abilityKey: 'solve' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === clue.id)).toBe(false); // sacrificed as the cost
        s = drainStack(s);
        expect(s.fields.hand.player_1!.some(c => c.id === 'top')).toBe(true);
    });
});
