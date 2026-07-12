// Factory-built via shockland('temple_garden', ..., ['Forest','Plains']).
// Reference pattern: hallowed_fountain/card.test.ts, breeding_pool/card.test.ts.
import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Temple Garden — Forest Plains shockland', () => {
    it('paying 2 life enters it untapped; declining enters it tapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('tg', 'temple_garden')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'tg' }).state;
        s = drainStack(s);
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(18);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tg')!.counters?.tapped).toBe(false);

        let t = makeState({ hand: { player_1: [mtgCard('tg2', 'temple_garden')], player_2: [] } });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'tg2' }).state;
        t = drainStack(t);
        t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } }).state;
        expect(t.counters.health.player_1).toBe(20);
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'tg2')!.counters?.tapped).toBe(true);
    });

    it('taps for G or W once on the battlefield', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('tg', 'temple_garden'), counters: { tapped: false } }], player_2: [] } });
        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tg', abilityKey: 'g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
        const w = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tg', abilityKey: 'w' });
        expect(w.error).toBeUndefined();
        expect(w.state.counters.floating_mana.player_1).toBe('W');
    });
});
