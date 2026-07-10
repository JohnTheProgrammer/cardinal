// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const trigRow = (iid: string, src: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'appa_steadfast_guardian', kind: 'trigger' as const, key, order: 0 });
// A card sitting in exile with the standing airbend grant (castable for {2}).
const airbent = (id: string, entityId: string, owner: string) =>
    ({ ...mtgCard(id, entityId), counters: { grantedCastCost: '2', impulseTurn: 9999, impulsePlayableBy: owner } }) as MtgCardInstance;

describe('Appa, Steadfast Guardian — airbend ETB + cast-from-exile rally', () => {
    it('ETB: airbend a chosen nonland permanent you control — it is exiled, castable for {2}', () => {
        let s = makeState({
            floating: { player_1: 'CCWW', player_2: '' }, // {2}{W}{W}
            hand: { player_1: [mtgCard('appa', 'appa_steadfast_guardian')], player_2: [] },
            battlefield: { player_1: [readyCreature('pal', 'tempest_djinn')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'appa' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Appa resolves → ETB trigger
        s = drainStack(s);                                  // trigger resolves → posts the lift choice
        expect(s.fields.pending_choices[0]?.entityId).toBe('appa_steadfast_guardian_lift');
        const pick = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: ['pal'] } });
        expect(pick.error).toBeUndefined();
        s = pick.state;
        const exiled = s.fields.exile.player_1!.find(c => c.id === 'pal')!;
        expect(exiled).toBeDefined();
        expect(exiled.counters!.grantedCastCost).toBe('2');
        expect(exiled.counters!.impulsePlayableBy).toBe('player_1');
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'pal')).toBe(false); // left the battlefield
    });

    it('airbend is "any number ... or none": submitting an empty list exiles nothing', () => {
        let s = makeState({
            floating: { player_1: 'CCWW', player_2: '' },
            hand: { player_1: [mtgCard('appa', 'appa_steadfast_guardian')], player_2: [] },
            battlefield: { player_1: [readyCreature('pal', 'tempest_djinn')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'appa' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('appa_steadfast_guardian_lift');
        const decline = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: [] } });
        expect(decline.error).toBeUndefined();
        s = decline.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'pal')).toBe(true); // still there
        expect(s.fields.exile.player_1 ?? []).toHaveLength(0);
    });

    it('TOTALITY: with no other nonland permanent to airbend, the ETB poses no choice', () => {
        let s = makeState({
            floating: { player_1: 'CCWW', player_2: '' },
            hand: { player_1: [mtgCard('appa', 'appa_steadfast_guardian')], player_2: [] },
            battlefield: { player_1: [readyCreature('land', 'island')], player_2: [] }, // only a land you control
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'appa' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'appa_steadfast_guardian_lift')).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'appa_steadfast_guardian')).toBe(true);
    });

    it('rally: casting a spell from exile creates a 1/1 white Ally token', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [readyCreature('appa', 'appa_steadfast_guardian')], player_2: [] },
            exile: { player_1: [airbent('sailor', 'spectral_sailor', 'player_1')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('r', 'appa', 'rally')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sailor', method: 'granted' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state); // spell resolves; rally trigger resolves → mints the token
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'ally_token');
        expect(tokens).toHaveLength(1);
    });

    it('a spell cast from HAND does NOT trigger rally', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            hand: { player_1: [mtgCard('sailor', 'spectral_sailor')], player_2: [] },
            battlefield: { player_1: [readyCreature('appa', 'appa_steadfast_guardian')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('r', 'appa', 'rally')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sailor' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'ally_token')).toBe(false);
    });

    it('BATCHED: two rally sources both see one cast-from-exile — two Ally tokens, distinct ids', () => {
        // Appa is Legendary (two copies would trip the legend rule), so the
        // second rally source is a separate permanent carrying an Appa rally row
        // — a genuine two-source/one-event batch off a single SPELL_CAST.
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [readyCreature('appa', 'appa_steadfast_guardian'), readyCreature('echo', 'tempest_djinn')], player_2: [] },
            exile: { player_1: [airbent('sailor', 'spectral_sailor', 'player_1')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('r1', 'appa', 'rally'), trigRow('r2', 'echo', 'rally')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sailor', method: 'granted' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'ally_token');
        expect(tokens).toHaveLength(2);
        expect(new Set(tokens.map(t => t.id)).size).toBe(2); // no id collision under the batch
    });
});
