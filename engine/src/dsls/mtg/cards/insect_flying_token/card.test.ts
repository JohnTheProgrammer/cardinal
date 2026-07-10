// Per-card oracle test for the (white, flying) Insect token. Minted by
// Overlord of the Mistmoors: "Whenever this permanent enters or attacks,
// create two 2/1 white Insect creature tokens with flying."
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, declareBlockers, calculatePower, calculateToughness, hasKeyword, instanceColors, currentTypes, currentSubtypes } from '../../tests/harness.js';

describe('Insect token with flying (minted by Overlord of the Mistmoors)', () => {
    it('the ETB swarm trigger creates two 2/1 white flying Insects', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCWW', player_2: '' }, // {5}{W}{W}
            hand: { player_1: [mtgCard('mm', 'overlord_of_the_mistmoors')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mm' });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB swarm trigger on stack
        s = drainStack(s);

        const bugs = s.fields.battlefield.player_1!.filter(c => c.entityId === 'insect_flying_token');
        expect(bugs).toHaveLength(2);
        expect(new Set(bugs.map(b => b.id)).size).toBe(2); // distinct ids
        bugs.forEach(b => {
            expect(currentTypes(s, b)).toEqual(['creature']);
            expect(currentSubtypes(s, b)).toEqual(['Insect']);
            expect(calculatePower(s, b)).toBe(2);
            expect(calculateToughness(s, b)).toBe(1);
            expect(hasKeyword(s, b, 'flying')).toBe(true);
            expect(instanceColors(b)).toEqual(['W']);
        });
    });

    it('flying lets it evade a ground creature (no flying/reach can\'t block it)', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('bug', 'insect_flying_token')],
                player_2: [readyCreature('grounded', 'hired_claw')],
            },
        });
        s = declareAttackers(s, 'player_1', ['bug']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // -> declare blockers
        const block = declareBlockers(s, 'player_2', [{ blockerId: 'grounded', attackerId: 'bug' }]);
        expect(block.error).toMatch(/flying|reach/i);
    });
});
