// Per-card oracle test. Scalding Tarn: "{T}, Pay 1 life, Sacrifice this land:
// Search your library for an Island or Mountain card, put it onto the
// battlefield, then shuffle." No basic-land restriction (unlike Prismatic
// Vista) — an ISLAND or MOUNTAIN, not necessarily basic ones.
import { MState, makeState, mtgCard, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Scalding Tarn — fetch an Island or Mountain, paying 1 life', () => {
    it('taps, pays 1 life, sacrifices itself, and puts a fetched Mountain onto the battlefield', () => {
        let s: MState = makeState({
            health: { player_1: 20, player_2: 20 },
            battlefield: { player_1: [readyCreature('st', 'scalding_tarn')], player_2: [] },
            deck: { player_1: [mtgCard('mt1', 'mountain'), mtgCard('fo1', 'forest')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'st', abilityKey: 'fetch' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.health.player_1).toBe(19); // paid 1 life
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'st')).toBe(false); // sacrificed
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'st')).toBe(true);
        s = drainStack(s); // the activated ability resolves off the stack (CR 602.2/603.3)

        // Fail-to-find search choice — CR 701.19 quality-restricted, but a
        // matching Mountain exists, so answer it.
        const pc = s.fields.pending_choices[0];
        expect(pc?.entityId).toBe('fetch_land_search');
        const found = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'mt1' } });
        expect(found.error).toBeUndefined();
        s = found.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mt1')).toBe(true);
        expect(s.fields.deck.player_1!.some(c => c.id === 'mt1')).toBe(false);
    });

    it('a Forest does NOT satisfy the search filter (Island or Mountain only)', () => {
        let s: MState = makeState({
            health: { player_1: 20, player_2: 20 },
            battlefield: { player_1: [readyCreature('st', 'scalding_tarn')], player_2: [] },
            deck: { player_1: [mtgCard('fo1', 'forest')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'st', abilityKey: 'fetch' }).state;
        s = drainStack(s);
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'fo1' } });
        expect(bad.error).toMatch(/does not match/i);
    });
});
