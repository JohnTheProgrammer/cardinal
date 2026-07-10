// Per-card oracle test for Tear Asunder: "Kicker {1}{B}. Exile target
// artifact or enchantment. If this spell was kicked, exile target nonland
// permanent instead." Announce-time targeting is permissive (any nonland
// permanent — the bloodchiefs_thirst pattern); the mode restriction is
// enforced at resolution.
import { MState, mtgCard, makeState, readyCreature, act, drainStack } from '../../tests/harness.js';

const resolveIt = (s: MState) => {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
};

describe('Tear Asunder — exile an artifact/enchantment, or any nonland permanent if kicked', () => {
    it('unkicked: exiles a targeted artifact', () => {
        let s = makeState({
            floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('ta', 'tear_asunder')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('stone', 'mind_stone')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ta', targets: ['stone'] });
        expect(cast.error).toBeUndefined();
        s = resolveIt(cast.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'stone')).toBe(false);
        expect(s.fields.exile.player_2!.some(c => c.id === 'stone')).toBe(true);
    });

    it('unkicked: fizzles against a creature (not an artifact or enchantment)', () => {
        let s = makeState({
            floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('ta', 'tear_asunder')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ta', targets: ['bear'] }).state;
        s = resolveIt(s);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(true); // survives
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
    });

    it('kicked: exiles any nonland permanent, including a creature', () => {
        let s = makeState({
            floating: { player_1: 'CCGB', player_2: '' }, // {1}{G} + kicker {1}{B} = {2}{G}{B}
            hand: { player_1: [mtgCard('ta', 'tear_asunder')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ta', targets: ['bear'], options: ['kicked'] });
        expect(cast.error).toBeUndefined();
        s = resolveIt(cast.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.exile.player_2!.some(c => c.id === 'bear')).toBe(true);
    });

    it('rejects targeting a land, kicked or not', () => {
        const s = makeState({
            floating: { player_1: 'CCGB', player_2: '' },
            hand: { player_1: [mtgCard('ta', 'tear_asunder')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('isl', 'island')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ta', targets: ['isl'] }).error).toBeTruthy();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ta', targets: ['isl'], options: ['kicked'] }).error).toBeTruthy();
    });
});
