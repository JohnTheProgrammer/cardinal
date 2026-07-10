// Per-card oracle test, co-located with the card def.
// Oracle: {R} Instant — "Unholy Heat deals 2 damage to target creature or
// planeswalker. Delirium — deals 6 instead if 4+ card types among cards in
// your graveyard."
import { mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Unholy Heat', () => {
    it('deals 2 damage without delirium, killing a 1-toughness creature', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('uh', 'unholy_heat')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'elvish_mystic')] }, // 1/1
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'uh', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false); // dead via SBA
        expect(t.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
    });

    it('without delirium, only marks 2 damage on a tougher creature', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('uh', 'unholy_heat')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('titan', 'triplicate_titan')] }, // 9/9
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'uh', targets: ['titan'] });
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_2!.find(c => c.id === 'titan')!.counters?.damage).toBe(2);
    });

    it('with delirium (4+ card types in caster\'s graveyard), marks 6 damage instead', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('uh', 'unholy_heat')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('titan', 'triplicate_titan')] }, // 9/9
            graveyard: { player_1: [
                mtgCard('gy_land', 'mountain'),           // land
                mtgCard('gy_creature', 'elvish_mystic'),  // creature
                mtgCard('gy_instant', 'opt'),             // instant
                mtgCard('gy_artifact', 'expedition_map'), // artifact
            ], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'uh', targets: ['titan'] });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_2!.find(c => c.id === 'titan')!.counters?.damage).toBe(6);
    });

    it('rejects a target that is a player (not "any target")', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('uh', 'unholy_heat')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'uh', targets: ['player_2'] }).error).toBeDefined();
    });
});
