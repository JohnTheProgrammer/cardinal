import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Badlands — Swamp Mountain dual, taps for B or R', () => {
    it('is a Swamp Mountain that taps for either color, untapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('bl', 'badlands')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'bl' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bl')!.counters?.tapped).toBe(false);
        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'bl', abilityKey: 'b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('B');
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'bl', abilityKey: 'r' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('R');
    });

    it('is fetchable by a Swamp/Mountain fetchland (Bloodstained Mire)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('bl', 'badlands')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('mire', 'bloodstained_mire'), counters: { tapped: false } }], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mire', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bl' } }).error).toBeUndefined();
    });
});
