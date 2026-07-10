// Per-card oracle test, co-located with the card def. Raucous Theater is a
// `surveilLand(...)` instantiation (BR) — Swamp Mountain subtypes, enters
// tapped, {T}: Add B/R, "When this land enters, surveil 1."
import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';
import { MtgCardInstance } from '../../types.js';

describe('Raucous Theater', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('enters tapped and surveils 1, putting the surveilled card in the graveyard on request', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('junk', 'shock'), mtgCard('keep', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('rt', 'raucous_theater')], player_2: [] },
        });
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: 'rt' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'rt')!.counters?.tapped).toBe(true);
        s = drainStack(s); // the entry trigger resolves off the stack (CR 603.3) before posting surveil
        expect(s.fields.pending_choices[0]!.entityId).toBe('surveil');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: true } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['junk']);
        expect(s.fields.deck.player_1![0]!.id).toBe('keep');
    });

    it('taps for B or R (and nothing else)', () => {
        for (const [key, color] of [['b', 'B'], ['r', 'R']] as const) {
            const s = makeState({ battlefield: { player_1: [artifact('rt', 'raucous_theater')], player_2: [] } });
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rt', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
        const s = makeState({ battlefield: { player_1: [artifact('rt', 'raucous_theater')], player_2: [] } });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rt', abilityKey: 'w' }).error).toBeDefined();
    });
});
