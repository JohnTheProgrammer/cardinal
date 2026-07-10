import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Steam Vents', () => {
    it('paying 2 life lets it enter untapped, producing U or R', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('sv', 'steam_vents')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        const played = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sv' });
        expect(played.error).toBeUndefined();
        s = drainStack(played.state); // resolve the entry trigger onto the shockland_entry choice
        const choice = s.fields.pending_choices[0]!;
        expect(choice.entityId).toBe('shockland_entry');
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(18);
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'sv')!;
        expect(land.counters?.tapped).not.toBe(true);

        const tapU = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sv', abilityKey: 'u' });
        expect(tapU.error).toBeUndefined();
        expect(tapU.state.counters.floating_mana.player_1).toContain('U');
    });

    it('declining the life payment makes it enter tapped', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('sv', 'steam_vents')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        const played = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sv' });
        s = drainStack(played.state);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(20); // no life paid
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'sv')!;
        expect(land.counters?.tapped).toBe(true);
    });
});
