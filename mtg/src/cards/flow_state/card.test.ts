// Modeled on the equivalent scenario already proven in
// src/dsls/mtg/tests/wave-10c-blue-batch.test.ts (dig_hand_bottom answer shape
// {hand:[...], bottom:[...]}).
import { MState, mtgCard, makeState, act, drainStack, handIds, MtgCardInstance } from '../../tests/harness.js';

describe('Flow State', () => {
    it('with no instant+sorcery in the graveyard, keeps one of the top three, bottoms the rest', () => {
        let s = makeState({
            floating: { player_1: 'UU' },
            hand: { player_1: [mtgCard('fs', 'flow_state')], player_2: [] },
            deck: { player_1: ['a', 'b', 'c'].map(x => mtgCard(x, 'island')), player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'dig_hand_bottom'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: ['a'], bottom: ['b', 'c'] } }).state : null);
        expect(handIds(s, 'player_1')).toEqual(['a']);
        expect(s.fields.deck.player_1!.slice(-2).map(c => c.id)).toEqual(['b', 'c']);
    });

    it('with both an instant AND a sorcery in the graveyard, keeps two of the top three', () => {
        const gy: MtgCardInstance[] = [mtgCard('i', 'lightning_bolt'), mtgCard('so', 'demonic_tutor')];
        let s = makeState({
            floating: { player_1: 'UU' },
            hand: { player_1: [mtgCard('fs', 'flow_state')], player_2: [] },
            deck: { player_1: ['a', 'b', 'c'].map(x => mtgCard(x, 'island')), player_2: [] },
            graveyard: { player_1: gy, player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs' });
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'dig_hand_bottom'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: ['a', 'b'], bottom: ['c'] } }).state : null);
        expect(handIds(s, 'player_1').sort()).toEqual(['a', 'b']);
    });

    it('an instant WITHOUT a sorcery in the graveyard still only keeps one', () => {
        const gy: MtgCardInstance[] = [mtgCard('i', 'lightning_bolt')];
        let s = makeState({
            floating: { player_1: 'UU' },
            hand: { player_1: [mtgCard('fs', 'flow_state')], player_2: [] },
            deck: { player_1: ['a', 'b', 'c'].map(x => mtgCard(x, 'island')), player_2: [] },
            graveyard: { player_1: gy, player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs' });
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'dig_hand_bottom'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: ['a'], bottom: ['b', 'c'] } }).state : null);
        expect(handIds(s, 'player_1')).toEqual(['a']);
    });
});
