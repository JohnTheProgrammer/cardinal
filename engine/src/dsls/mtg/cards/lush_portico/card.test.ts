import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Lush Portico — Forest/Plains dual, enters tapped, surveil 1 on entry', () => {
    it('enters tapped, then surveils the top card away', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('junk', 'shock'), mtgCard('keep', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('portico', 'lush_portico')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'portico' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'portico')!.counters?.tapped).toBe(true);
        s = drainStack(s); // the ETB trigger resolves off the stack (CR 603.3) before posting its choice
        expect(s.fields.pending_choices[0]!.entityId).toBe('surveil');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: true } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['junk']);
        expect(s.fields.deck.player_1![0]!.id).toBe('keep');
    });

    it('taps for G or W', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('portico', 'lush_portico'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'portico', abilityKey: 'g' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('G');
    });
});
