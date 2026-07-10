// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Chromatic Star — sac for any color; draw when it dies from the battlefield', () => {
    it('{1}, {T}, Sacrifice: add one mana of any color', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('star', 'chromatic_star'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'star', abilityKey: 'r' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('R');
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0); // sacrificed
    });

    it('draws a card when put into the graveyard from the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('star', 'chromatic_star'), counters: { tapped: false } }], player_2: [] },
        });
        s = { ...s, effects: [
            ...(s.effects ?? []),
            { instanceId: 'shatter_spark_star', sourceInstanceId: 'star', sourceTemplateId: 'chromatic_star', kind: 'trigger', key: 'shatter_spark', order: 0 },
        ] } as typeof s;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'star', abilityKey: 'g' }).state;
        s = drainStack(s); // the "put into graveyard" trigger resolves off the stack
        expect(s.fields.hand.player_1!.some(c => c.id === 'top')).toBe(true);
    });
});
