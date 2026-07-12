// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Path to Exile — exile target creature; its controller may fetch a tapped basic', () => {
    it('exiles the target — even an INDESTRUCTIBLE one (Path exiles, it never destroys)', () => {
        // Blightsteel Colossus is printed indestructible; if this card ever
        // routed through a destroy-style move it would wrongly survive.
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            deck: { player_1: [], player_2: [] },
            hand: { player_1: [mtgCard('path', 'path_to_exile')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bc', 'blightsteel_colossus')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'path', targets: ['bc'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bc')).toBe(false);
        expect(s.fields.exile.player_2!.some(c => c.id === 'bc')).toBe(true);
        // No basics in the victim's library — the ransom choice never posts.
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it("offers the victim's controller a TAPPED basic-land ransom, and declining is legal", () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            deck: { player_1: [], player_2: [mtgCard('basic', 'forest'), mtgCard('extra', 'shock')] },
            hand: { player_1: [mtgCard('path', 'path_to_exile')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('victim', 'hired_claw')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'path', targets: ['victim'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.exile.player_2!.some(c => c.id === 'victim')).toBe(true);
        expect(s.fields.pending_choices[0]!.entityId).toBe('path_basic_search');
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_2'); // the VICTIM'S controller chooses
        // Decline is legal.
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { cardId: null } }).error).toBeUndefined();
        // Fetching enters tapped.
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { cardId: 'basic' } }).state;
        const land = s.fields.battlefield.player_2!.find(c => c.id === 'basic')!;
        expect(land.counters!.tapped).toBe(true);
    });

    it('rejects a nonexistent / noncreature target', () => {
        const s = makeState({
            floating: { player_1: 'W', player_2: '' },
            hand: { player_1: [mtgCard('path', 'path_to_exile')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('rock', 'mind_stone'), counters: {} }], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'path', targets: ['rock'] }).error).toBeDefined();
    });
});
