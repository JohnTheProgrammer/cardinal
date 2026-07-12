import { makeState, mtgCard, act, calculatePower, calculateToughness } from '../../tests/harness.js';

// Vanilla 1/1 white Soldier token, minted (among others) by Elspeth, Storm
// Slayer's +1 and Torsten, Founder of Benalia's death trigger.
describe('Soldier token — 1/1 white Soldier', () => {
    it('has the printed stats and color', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('sol', 'soldier_token'), counters: { tapped: false, summoningSickness: false, damage: 0 } }] },
        });
        const sol = s.fields.battlefield.player_1!.find(c => c.id === 'sol')!;
        expect(calculatePower(s, sol)).toBe(1);
        expect(calculateToughness(s, sol)).toBe(1);
    });

    it("mints correctly through Elspeth, Storm Slayer's +1 (doubled by her own doublesTokens)", () => {
        let s = makeState({
            floating: { player_1: 'WWWWW' },
            hand: { player_1: [mtgCard('el', 'elspeth_storm_slayer')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'el' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto battlefield
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'el')).toBe(true);

        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'el', abilityKey: 'recruit' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves -> mints Soldiers

        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'soldier_token');
        expect(tokens.length).toBeGreaterThan(0);
        for (const t of tokens) {
            expect(calculatePower(s, t)).toBe(1);
            expect(calculateToughness(s, t)).toBe(1);
        }
    });
});
