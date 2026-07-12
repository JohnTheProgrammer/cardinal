import { MState, mtgCard, makeState, act, passUntil } from '../../tests/harness.js';

describe("Basalt Monolith — taps for CCC, doesn't untap normally, {3} untaps it", () => {
    it('taps for {C}{C}{C}', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('mono', 'basalt_monolith'), counters: { tapped: false } }], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mono' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('CCC');
        expect(res.state.fields.battlefield.player_1!.find(c => c.id === 'mono')!.counters?.tapped).toBe(true);
    });

    it('{3}: untaps it (goes through the stack — not a mana ability)', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('mono', 'basalt_monolith'), counters: { tapped: true } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mono', abilityKey: 'untap' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.stack).toHaveLength(1); // it's on the stack, not resolved immediately
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mono')!.counters?.tapped).toBe(false);
    });

    it("doesn't untap during its controller's untap step", () => {
        let s = makeState({
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')],
                    player_2: [mtgCard('qd1', 'island'), mtgCard('qd2', 'island')] },
            battlefield: { player_1: [{ ...mtgCard('mono', 'basalt_monolith'), counters: { tapped: true } }], player_2: [] },
        });
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1'); // through player_1's untap step
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mono')!.counters?.tapped).toBe(true);
    });
});
