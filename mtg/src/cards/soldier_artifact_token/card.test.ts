import { makeState, mtgCard, act, drainStack, calculatePower, calculateToughness, currentTypes } from '../../tests/harness.js';

// Vanilla 1/1 colorless artifact-creature Soldier token, minted by Third
// Path Iconoclast's "whenever you cast a noncreature spell" trigger.
describe('Soldier (artifact) token — 1/1 colorless artifact creature Soldier', () => {
    it('has the printed stats, colorless, and is an artifact', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('sol', 'soldier_artifact_token'), counters: { tapped: false, summoningSickness: false, damage: 0 } }] },
        });
        const sol = s.fields.battlefield.player_1!.find(c => c.id === 'sol')!;
        expect(calculatePower(s, sol)).toBe(1);
        expect(calculateToughness(s, sol)).toBe(1);
        expect(currentTypes(s, sol)).toEqual(expect.arrayContaining(['artifact', 'creature']));
    });

    it('mints correctly through Third Path Iconoclast casting a noncreature spell', () => {
        let s = makeState({
            floating: { player_1: 'URR' },
            hand: { player_1: [mtgCard('tpi', 'third_path_iconoclast'), mtgCard('shk', 'shock')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tpi' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto battlefield

        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).state; // triggers dissent
        s = drainStack(s); // the reflexive dissent ability + shock both resolve

        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'soldier_artifact_token');
        expect(tokens).toHaveLength(1);
        expect(calculatePower(s, tokens[0]!)).toBe(1);
        expect(calculateToughness(s, tokens[0]!)).toBe(1);
    });
});
