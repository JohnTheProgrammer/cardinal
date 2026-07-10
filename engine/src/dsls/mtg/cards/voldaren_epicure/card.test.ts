// Per-card oracle test, co-located with the card def.
// Oracle: "When this creature enters, it deals 1 damage to each opponent.
// Create a Blood token." (Blood: "{1}, {T}, Discard a card, Sacrifice this
// token: Draw a card.")
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Voldaren Epicure — ETB deals 1 to each opponent and creates a Blood token', () => {
    it('deals 1 damage to the opponent and mints exactly one Blood token on a real ETB', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('epi', 'voldaren_epicure')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'epi' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Epicure resolves onto the battlefield
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'epi')).toBe(true);
        s = drainStack(s); // the ETB trigger resolves off the stack (CR 603.3)
        expect(s.counters.health.player_2).toBe(19); // 20 - 1
        const bloods = s.fields.battlefield.player_1!.filter(c => c.entityId === 'blood_token');
        expect(bloods).toHaveLength(1);
    });

    it('minted Blood token matches its own card def: {1}, {T}, Discard a card, Sacrifice: Draw a card', () => {
        let s = makeState({
            floating: { player_1: 'R1', player_2: '' },
            deck: { player_1: [mtgCard('lib1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('epi', 'voldaren_epicure'), mtgCard('junk', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'epi' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        const blood = s.fields.battlefield.player_1!.find(c => c.entityId === 'blood_token')!;
        expect(blood).toBeDefined();
        // Blood enters untapped and can be activated at instant speed (it has no summoning-sickness-relevant type).
        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', {
            sourceId: blood.id, abilityKey: 'bleed', payment: { discard: ['junk'] },
        });
        expect(activate.error).toBeUndefined();
        s = activate.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === blood.id)).toBe(false); // sacrificed
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'junk')).toBe(true); // discarded
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // draw resolves
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['lib1']); // drew back to 1 (was 0 after discard)
    });

    // Regression style (per faerie_mastermind's Ephemerate pattern): an
    // immediate blink is exile+return under the SAME instance id in one
    // settle batch. Voldaren Epicure's trigger must fire again on the real
    // re-entry (a genuinely new object re-entering the battlefield), and
    // exactly once for that entry — no double-fire, no missing fire.
    it('fires again exactly once on a blink (Ephemerate) re-entry', () => {
        let s = makeState({
            floating: { player_1: 'RW', player_2: '' },
            hand: { player_1: [mtgCard('epi', 'voldaren_epicure'), mtgCard('eph', 'ephemerate')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'epi' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(19); // first ETB
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'blood_token')).toHaveLength(1);

        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eph', targets: ['epi'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const resolve = act(s, 'EXCHANGE_PRIORITY', 'player_2'); // Ephemerate resolves -> blink
        expect(resolve.error).toBeUndefined();
        s = resolve.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'epi')).toBe(true); // returned
        s = drainStack(s); // second ETB trigger resolves
        expect(s.counters.health.player_2).toBe(18); // 19 - 1, fired exactly once more
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'blood_token')).toHaveLength(2); // one more Blood
    });
});
