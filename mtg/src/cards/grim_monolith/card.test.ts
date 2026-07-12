import { MState, mtgCard, makeState, act, passUntil } from '../../tests/harness.js';

describe('Grim Monolith', () => {
    it('{T}: Add {C}{C}{C}', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('gm', 'grim_monolith'), counters: { tapped: false } }], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'gm' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('CCC');
        expect(res.state.fields.battlefield.player_1!.find(c => c.id === 'gm')!.counters?.tapped).toBe(true);
    });

    it('stays tapped through the controller\'s own untap step', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'end', // p2's end step; next untap is player_1's
            battlefield: { player_1: [{ ...mtgCard('gm', 'grim_monolith'), counters: { tapped: true } }], player_2: [] },
            deck: { player_1: Array.from({ length: 5 }, (_, i) => mtgCard(`d${i}`, 'island')), player_2: Array.from({ length: 5 }, (_, i) => mtgCard(`e${i}`, 'mountain')) },
        });
        s = passUntil(s, 'main1', 'player_1'); // crosses player_1's own untap step
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'gm')!.counters?.tapped).toBe(true); // still tapped
    });

    it("{4}: untap it manually", () => {
        let s = makeState({
            floating: { player_1: 'CCCC' },
            battlefield: { player_1: [{ ...mtgCard('gm', 'grim_monolith'), counters: { tapped: true } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gm', abilityKey: 'untap' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'gm')!.counters?.tapped).toBe(false);
    });
});
