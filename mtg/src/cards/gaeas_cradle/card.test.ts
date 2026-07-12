import { MState, mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe("Gaea's Cradle — {T}: Add {G} for each creature you control", () => {
    it('produces zero mana with no creatures', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('gc', 'gaeas_cradle'), counters: { tapped: false } }], player_2: [] } });
        // Cannot activate — 0 mana isn't a valid tap-for-nothing option, but if it
        // is offered it must add zero G. Either way, no G should ever appear.
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'gc' });
        if (!res.error) expect(res.state.counters.floating_mana.player_1).toBe('');
    });

    it('produces G for each creature you control (3 creatures -> GGG)', () => {
        const s = makeState({
            battlefield: {
                player_1: [
                    { ...mtgCard('gc', 'gaeas_cradle'), counters: { tapped: false } },
                    readyCreature('c1', 'grizzly_bears'),
                    readyCreature('c2', 'grizzly_bears'),
                    readyCreature('c3', 'grizzly_bears'),
                ],
                player_2: [],
            },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'gc' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('GGG');
    });

    it("only counts the controller's own creatures, not the opponent's", () => {
        const s = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('gc', 'gaeas_cradle'), counters: { tapped: false } }, readyCreature('c1', 'grizzly_bears')],
                player_2: [readyCreature('c2', 'grizzly_bears'), readyCreature('c3', 'grizzly_bears')],
            },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'gc' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('G'); // just p1's one bear
    });
});
