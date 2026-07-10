import { makeState, mtgCard, act } from '../../tests/harness.js';

describe("Lion's Eye Diamond — discard hand, sacrifice: three mana of one color", () => {
    it('discards the whole hand, sacrifices itself, and adds three mana of the chosen color (no tap needed)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('h1', 'opt'), mtgCard('h2', 'opt')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('led', 'lions_eye_diamond'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'led', abilityKey: 'u' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('UUU');
        expect(s.fields.hand.player_1).toHaveLength(0); // whole hand discarded
        expect(s.fields.graveyard.player_1).toHaveLength(3); // 2 discarded cards + LED itself
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'led')).toBe(false); // sacrificed
    });

    it('cannot be activated while a decision is pending (instant-speed-only restriction)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('h1', 'opt')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('led', 'lions_eye_diamond'), counters: { tapped: false } }], player_2: [] },
        });
        // Fabricate a pending choice to simulate mid-resolution freeze.
        s = { ...s, fields: { ...s.fields, pending_choices: [{ id: 'pc', entityId: 'surveil', name: 'x', type: 'choice', counters: { chooser: 'player_1' } } as never] } };
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'led', abilityKey: 'b' }).error).toMatch(/instant/i);
    });
});
