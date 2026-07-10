// The Phyrexian Germ token (0/0 black) is only ever minted by a Living Weapon
// permanent, which immediately attaches to give it a positive power/toughness
// (else it would die to state-based actions as a 0/0). Exercised through
// Nettlecyst's Living Weapon trigger — see nettlecyst/card.ts.
import { MState, mtgCard, makeState, act, drainStack, calculatePower, calculateToughness, instanceColors, currentSubtypes } from '../../tests/harness.js';

describe('Phyrexian Germ token — 0/0 black, minted (and immediately equipped) by Living Weapon', () => {
    it('Nettlecyst creates the Germ, attaches, and the equip bonus keeps it alive as a 1/1+', () => {
        let s = makeState({
            floating: { player_1: 'CCC' },
            hand: { player_1: [mtgCard('nc', 'nettlecyst')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'nc' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const germ = s.fields.battlefield.player_1!.find(c => c.entityId === 'germ_token');
        expect(germ).toBeDefined(); // survived (didn't die as a bare 0/0)
        expect(instanceColors(germ!)).toEqual(['B']);
        expect(currentSubtypes(s, germ!)).toEqual(['Phyrexian', 'Germ']);
        // Nettlecyst itself is 1 artifact you control -> +1/+1, so a lone Germ is 1/1.
        expect(calculatePower(s, germ!)).toBeGreaterThanOrEqual(1);
        expect(calculateToughness(s, germ!)).toBeGreaterThanOrEqual(1);
        const nc = s.fields.battlefield.player_1!.find(c => c.id === 'nc');
        expect(nc!.counters?.attachedTo).toBe(germ!.id); // attached to the Germ
    });
});
