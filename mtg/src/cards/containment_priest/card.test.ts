// Per-card oracle test, co-located with the card def.
import { MState, makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Containment Priest — Flash; nontoken creatures that enter without being cast are exiled instead', () => {
    it('can be cast at instant speed', () => {
        const s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('cp', 'containment_priest')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cp' });
        expect(cast.error).toBeUndefined(); // legal on the opponent's turn
    });

    it('intercepts a reanimated (not-cast) creature entering, exiling it instead', () => {
        let s: MState = makeState({
            floating: { player_1: 'CB', player_2: '' },
            graveyard: { player_1: [mtgCard('corpse', 'hired_claw')], player_2: [] },
            hand: { player_1: [mtgCard('sg', 'shallow_grave')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('priest', 'containment_priest')] },
        });
        s = { ...s, effects: [
            { instanceId: 'cp', sourceInstanceId: 'priest', sourceTemplateId: 'containment_priest', kind: 'replacement', key: 'containment', order: 0 },
        ] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sg' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // reanimation intercepted
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0);
        expect(s.fields.exile.player_1!.some(c => c.id === 'corpse')).toBe(true);
    });

    it('a normally CAST creature still resolves onto the battlefield', () => {
        let s: MState = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('mystic', 'elvish_mystic')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('priest', 'containment_priest')] },
        });
        s = { ...s, effects: [
            { instanceId: 'cp', sourceInstanceId: 'priest', sourceTemplateId: 'containment_priest', kind: 'replacement', key: 'containment', order: 0 },
        ] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mystic' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mystic')).toBe(true);
    });
});
