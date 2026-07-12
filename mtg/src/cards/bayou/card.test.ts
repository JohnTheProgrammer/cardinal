import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Bayou — Swamp Forest dual, taps for B or G', () => {
    it('taps for B or G, untapped on entry', () => {
        let s = makeState({ hand: { player_1: [mtgCard('by', 'bayou')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'by' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'by')!.counters?.tapped).toBe(false);
        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'by', abilityKey: 'b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('B');
        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'by', abilityKey: 'g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
    });

    it('is a Swamp Forest — fetchable by Bloodstained Mire (Swamp) alone', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('by', 'bayou')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('mire', 'bloodstained_mire'), counters: { tapped: false } }], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mire', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'by' } }).error).toBeUndefined();
    });
});
