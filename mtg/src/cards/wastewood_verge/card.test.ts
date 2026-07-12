// Per-card oracle test for Wastewood Verge — "{T}: Add {G}. {T}: Add {B}.
// Activate only if you control a Swamp or a Forest." The second (conditional)
// mana ability is gated on controlling one of those basic types.
import { mtgCard, makeState, act } from '../../tests/harness.js';

const untappedLand = (id: string, tpl: string) => ({ ...mtgCard(id, tpl), counters: { tapped: false } });

describe('Wastewood Verge — G always, B only while controlling a Swamp or Forest', () => {
    it('always taps for {G}', () => {
        const s = makeState({ battlefield: { player_1: [untappedLand('v', 'wastewood_verge')], player_2: [] } });
        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'v', abilityKey: 'g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
    });

    it('cannot tap for {B} with no Swamp or Forest in play', () => {
        const s = makeState({ battlefield: { player_1: [untappedLand('v', 'wastewood_verge')], player_2: [] } });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'v', abilityKey: 'b' }).error).toBeDefined();
    });

    it('taps for {B} while controlling a Swamp', () => {
        const s = makeState({ battlefield: { player_1: [untappedLand('v', 'wastewood_verge'), untappedLand('sw', 'swamp')], player_2: [] } });
        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'v', abilityKey: 'b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('B');
    });
});
