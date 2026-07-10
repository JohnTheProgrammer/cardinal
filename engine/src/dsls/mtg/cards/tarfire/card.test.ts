// Per-card oracle test for Tarfire: "Tarfire deals 2 damage to any target."
// (Kindred Instant — Goblin.) "Any target" = a player, creature, or
// planeswalker (targetCreatureOrPlayer — the shared "any target" helper).
import { MState, mtgCard, makeState, readyCreature, act, drainStack } from '../../tests/harness.js';

const resolveIt = (s: MState) => {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
};

describe('Tarfire — 2 damage to any target, Kindred Instant Goblin', () => {
    it('deals 2 damage to a targeted player', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('tf', 'tarfire')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tf', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = resolveIt(cast.state);
        expect(s.counters.health.player_2).toBe(18);
    });

    it('deals 2 damage to a targeted creature, killing a 2-toughness body', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('tf', 'tarfire')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] }, // 2/2
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tf', targets: ['bear'] }).state;
        s = resolveIt(s);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
    });

    it('rejects a non-target (e.g. a land) and requires exactly one target', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('tf', 'tarfire')], player_2: [] },
            battlefield: { player_1: [readyCreature('isl', 'island')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tf', targets: ['isl'] }).error).toBeTruthy();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tf', targets: [] }).error).toBeTruthy();
    });

    it('is a Kindred Instant — Goblin, castable for {R}', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('tf', 'tarfire')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tf', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        expect(cast.state.counters.floating_mana.player_1).toBe('');
        expect(cast.state.fields.stack).toHaveLength(1);
    });
});
