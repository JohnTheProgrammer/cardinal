import { MState, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Swamp — basic black source', () => {
    it('taps for {B} and is a Basic Swamp', () => {
        let s: MState = makeState({ battlefield: { player_1: [readyCreature('sw', 'swamp')], player_2: [] } });
        const card = s.fields.battlefield.player_1![0]!;
        expect(card.types).toContain('land');
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sw' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('B');
        expect(s.fields.battlefield.player_1![0]!.counters?.tapped).toBe(true);
    });

    it('cannot be tapped twice without untapping', () => {
        let s: MState = makeState({ battlefield: { player_1: [readyCreature('sw', 'swamp')], player_2: [] } });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sw' }).state;
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sw' });
        expect(res.error).toBeDefined();
    });
});
