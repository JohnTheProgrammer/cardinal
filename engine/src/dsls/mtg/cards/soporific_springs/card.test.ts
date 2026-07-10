// Factory: hand-rolled land reusing the shared `shockland_entry` choice
// template with a custom life cost (3, not the shockland default 2).
// Reference pattern: godless_shrine/card.test.ts.
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Soporific Springs — pay 3 life or enters tapped, taps for U', () => {
    it('paying 3 life enters it untapped; declining enters it tapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('spr', 'soporific_springs')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'spr' }).state;
        s = drainStack(s);
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(17); // 20 - 3
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'spr')!.counters?.tapped).toBe(false);

        let t = makeState({ hand: { player_1: [mtgCard('spr2', 'soporific_springs')], player_2: [] } });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'spr2' }).state;
        t = drainStack(t);
        t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } }).state;
        expect(t.counters.health.player_1).toBe(20);
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'spr2')!.counters?.tapped).toBe(true);
    });

    it('cannot pay 3 life below 0 life, and only produces U', () => {
        let s = makeState({ health: { player_1: 2, player_2: 20 }, hand: { player_1: [mtgCard('spr', 'soporific_springs')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'spr' }).state;
        s = drainStack(s);
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } });
        expect(bad.error).toMatch(/cannot pay 3 life/i);

        const untapped = { ...mtgCard('spr3', 'soporific_springs'), counters: { tapped: false } };
        const u = makeState({ battlefield: { player_1: [untapped], player_2: [] } });
        const res = act(u, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'spr3' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('U');
    });
});
