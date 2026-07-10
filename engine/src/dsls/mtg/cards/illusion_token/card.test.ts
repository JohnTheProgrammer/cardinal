// Minted by Skyclave Apparition: "the exiled card's owner creates an X/X
// blue Illusion creature token, where X is the mana value of the exiled
// card." Exercised end to end here.
import { MState, mtgCard, makeState, act, drainStack, calculatePower, calculateToughness, instanceColors } from '../../tests/harness.js';

describe('Illusion token — X/X blue', () => {
    it("Skyclave Apparition's leaves-the-battlefield trigger creates an X/X Illusion sized to the exiled card's mana value", () => {
        let s = makeState({
            floating: { player_1: 'CWW' },
            hand: { player_1: [mtgCard('sa', 'skyclave_apparition')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: false } }] }, // MV 2
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sa' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'skyclave_apparition_seize'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } }).state : null);
        expect(s.fields.exile.player_2!.some(c => c.id === 'bear')).toBe(true); // exiled by the ETB

        // Kill the Apparition (4 damage to a 2/2) to trigger its leaves-the-battlefield clause.
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'R', player_2: '' } },
              fields: { ...s.fields, hand: { ...s.fields.hand, player_1: [mtgCard('fs', 'flame_slash')] } } };
        const kill = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs', targets: ['sa'] });
        expect(kill.error).toBeUndefined();
        s = drainStack(kill.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sa')).toBe(false); // died

        const illusion = s.fields.battlefield.player_2!.find(c => c.entityId === 'illusion_token');
        expect(illusion).toBeDefined();
        expect(calculatePower(s, illusion!)).toBe(2);
        expect(calculateToughness(s, illusion!)).toBe(2);
        expect(instanceColors(illusion!)).toEqual(['U']);
    });
});
