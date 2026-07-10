// Per-card oracle test. Oracle: Land.
// "{T}: Add {C}{C}{C}. Spend this mana only to cast artifact spells."
import { makeState, mtgCard, act, MtgCardInstance } from '../../tests/harness.js';

const land = (id: string) => ({ ...mtgCard(id, 'mishras_workshop'), counters: { tapped: false } } as MtgCardInstance);

describe("Mishra's Workshop", () => {
    it('{T}: Add {C}{C}{C}, restricted to artifact-only spending', () => {
        const s = makeState({ battlefield: { player_1: [land('shop')], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'shop' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana_artifact.player_1).toBe('CCC');
        expect(r.state.counters.floating_mana.player_1).toBe(''); // NOT unrestricted floating mana
    });

    it('the restricted CCC can pay for an artifact spell', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('mind', 'mind_stone')], player_2: [] },
            battlefield: { player_1: [land('shop')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'shop' }).state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mind' });
        expect(cast.error).toBeUndefined();
    });

    it("the restricted CCC cannot pay for a non-artifact spell", () => {
        let s = makeState({
            hand: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [land('shop')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'shop' }).state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' });
        expect(cast.error).toBeTruthy();
    });
});
