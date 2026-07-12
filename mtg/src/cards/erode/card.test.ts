// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Erode — destroy target creature or planeswalker; its controller may fetch a basic land, tapped', () => {
    it('destroys the target and offers its controller a tapped basic-land ransom', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            deck: { player_1: [], player_2: [mtgCard('mtn', 'mountain'), mtgCard('isl', 'island')] },
            hand: { player_1: [mtgCard('er', 'erode')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('mystic', 'elvish_mystic')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'er', targets: ['mystic'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'mystic')).toBe(true);
        expect(s.fields.pending_choices[0]!.entityId).toBe('path_basic_search');
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_2'); // the victim's controller
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { cardId: 'mtn' } }).state;
        const mtn = s.fields.battlefield.player_2!.find(c => c.id === 'mtn')!;
        expect(mtn.counters?.tapped).toBe(true); // enters TAPPED
    });

    it('the ransom is optional — declining is legal', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            deck: { player_1: [], player_2: [mtgCard('mtn', 'mountain')] },
            hand: { player_1: [mtgCard('er', 'erode')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('mystic', 'elvish_mystic')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'er', targets: ['mystic'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { cardId: null } }).error).toBeUndefined();
    });

    it('also legally targets a planeswalker', () => {
        const s = makeState({
            floating: { player_1: 'W', player_2: '' },
            hand: { player_1: [mtgCard('er', 'erode')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('pw', 'chandra_torch_of_defiance'), counters: { loyalty: 4 } }] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'er', targets: ['pw'] }).error).toBeUndefined();
    });
});
