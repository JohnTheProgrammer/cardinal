import { MState, makeState, mtgCard, readyCreature, act, declareAttackers } from '../../tests/harness.js';

describe('Sylvan Caryatid — 0/3 Defender, hexproof, any-color mana dork', () => {
    it('cannot be declared as an attacker (Defender)', () => {
        const s: MState = makeState({ phaseId: 'combat_attackers', battlefield: { player_1: [readyCreature('syl', 'sylvan_caryatid')], player_2: [] } });
        const res = declareAttackers(s, 'player_1', ['syl']);
        expect(res.error).toBeDefined();
        expect(res.error).toMatch(/defender/i);
    });

    it("is an illegal target for an opponent's targeted spell (hexproof)", () => {
        let s: MState = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('syl', 'sylvan_caryatid')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['syl'] });
        expect(res.error).toBeDefined();
        expect(res.error).toMatch(/hexproof/i);
    });

    it('taps for one mana of any color (e.g. {B})', () => {
        let s: MState = makeState({ battlefield: { player_1: [readyCreature('syl', 'sylvan_caryatid')], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'syl', abilityKey: 'b' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('B');
    });
});
