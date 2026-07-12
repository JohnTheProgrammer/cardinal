import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Stomping Ground', () => {
    it('paying 2 life lets it enter untapped, producing R or G', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('sg', 'stomping_ground')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        const played = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sg' });
        expect(played.error).toBeUndefined();
        s = drainStack(played.state);
        const choice = s.fields.pending_choices[0]!;
        expect(choice.entityId).toBe('shockland_entry');
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(18);
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'sg')!;
        expect(land.counters?.tapped).not.toBe(true);

        const tapG = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sg', abilityKey: 'g' });
        expect(tapG.error).toBeUndefined();
        expect(tapG.state.counters.floating_mana.player_1).toContain('G');
    });

    it('declining the life payment makes it enter tapped', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('sg', 'stomping_ground')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        const played = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sg' });
        s = drainStack(played.state);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(20);
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'sg')!;
        expect(land.counters?.tapped).toBe(true);
    });
});
