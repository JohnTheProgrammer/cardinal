import { makeState, mtgCard, act } from '../../tests/harness.js';

describe("Jennifer Walters — opponents can't cast on her controller's turn; {3}{G}{W}{W}: transform (sorcery-speed)", () => {
    it("prevents an opponent from casting during Jennifer's controller's turn, but not their own", () => {
        let s = makeState({
            activePlayerId: 'player_1',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'lightning_bolt')] },
            battlefield: { player_1: [{ ...mtgCard('jen', 'jennifer_walters'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass to p2
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).error)
            .toMatch(/can't cast spells/i);

        // On p2's own turn, they may cast freely.
        let t = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'lightning_bolt')] },
            battlefield: { player_1: [{ ...mtgCard('jen', 'jennifer_walters'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        const res = act(t, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] });
        expect(res.error).toBeUndefined();
    });

    it('transforms into The Sensational She-Hulk for {3}{G}{W}{W}, sorcery-speed only', () => {
        let s = makeState({
            floating: { player_1: 'CCCGWW', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('jen', 'jennifer_walters'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        const cast = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jen', abilityKey: 'hulk_out' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        const jen = s.fields.battlefield.player_1!.find(c => c.id === 'jen')!;
        expect(jen.entityId).toBe('sensational_she_hulk');
    });

    it('rejects the transform ability outside a main phase (sorcery-speed only)', () => {
        const s = makeState({
            phaseId: 'combat_start',
            floating: { player_1: 'CCCGWW', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('jen', 'jennifer_walters'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jen', abilityKey: 'hulk_out' }).error).toBeDefined();
    });
});
