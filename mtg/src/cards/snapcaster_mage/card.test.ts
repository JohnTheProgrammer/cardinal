// Per-card oracle test for Snapcaster Mage ({1}{U} 2/1 Human Wizard, Flash):
//   ETB — target instant or sorcery card in your graveyard gains flashback until
//   end of turn; the flashback cost equals its mana cost (cast it from the
//   graveyard for that cost, then exile it).
import { MState, makeState, mtgCard, act, drainStack, passUntil } from '../../tests/harness.js';

/** Cast Snapcaster, resolve it, drain to (and reveal) the ETB grant choice. */
const castSnap = (s: MState, id = 'snap') => {
    let t = act(s, 'CAST_SPELL', 'player_1', { cardId: id }).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
    return drainStack(t); // ETB trigger resolves off the stack, posting the grant choice
};

describe('Snapcaster Mage — flashback grant', () => {
    it('grants flashback at mana cost; the granted spell resolves then exiles', () => {
        let s = makeState({
            floating: { player_1: 'CUR', player_2: '' },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            hand: { player_1: [mtgCard('snap', 'snapcaster_mage')], player_2: [] },
        });
        s = castSnap(s);
        const grant = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bolt' } });
        expect(grant.error).toBeUndefined();
        s = grant.state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', method: 'granted', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(17);
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('bolt'); // granted cast exiles
    });

    it('totality: with no instant/sorcery in the graveyard the trigger fizzles silently (no choice)', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            graveyard: { player_1: [mtgCard('cre', 'hired_claw')], player_2: [] }, // only a creature
            hand: { player_1: [mtgCard('snap', 'snapcaster_mage')], player_2: [] },
        });
        s = castSnap(s);
        expect(s.fields.pending_choices.filter(c => c.entityId.startsWith('snapcaster'))).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'snap')).toBe(true); // still resolved onto the field
    });

    it('grant validation: rejects a noninstant/nonsorcery target and a card not in your graveyard', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt'), mtgCard('cre', 'hired_claw')], player_2: [] },
            hand: { player_1: [mtgCard('snap', 'snapcaster_mage')], player_2: [] },
        });
        s = castSnap(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'cre' } }).error).toMatch(/not an instant or sorcery/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ghost' } }).error).toMatch(/not in your graveyard/i);
    });

    it('the grant is until end of turn: the flashback window is closed on a later turn', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            hand: { player_1: [mtgCard('snap', 'snapcaster_mage')], player_2: [] },
        });
        s = castSnap(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bolt' } }).state;
        // Move to the opponent's turn; the one-shot window (stamped to the grant
        // turn) no longer applies, so the granted method is unavailable.
        s = passUntil(s, 'upkeep', 'player_2');
        const late = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', method: 'granted', targets: ['player_2'] });
        expect(late.error).toBeTruthy();
    });

    // Two Snapcasters (a genuine one-batch co-entry of two ETB triggers is
    // unreachable — each is flash-cast singly), cast in sequence: each grant
    // writes counters on its OWN chosen graveyard card, so the two never collide
    // and both remain independently castable.
    it('two Snapcasters grant to two different graveyard cards without clobbering', () => {
        let s = makeState({
            floating: { player_1: 'UUUURRRR', player_2: '' },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt'), mtgCard('zap', 'shock')], player_2: [] },
            hand: { player_1: [mtgCard('snap1', 'snapcaster_mage'), mtgCard('snap2', 'snapcaster_mage')], player_2: [] },
        });
        s = castSnap(s, 'snap1');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bolt' } }).state;
        s = castSnap(s, 'snap2');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'zap' } }).state;

        const grave = s.fields.graveyard.player_1!;
        expect(grave.find(c => c.id === 'bolt')!.counters!.grantedCastCost).toBeDefined();
        expect(grave.find(c => c.id === 'zap')!.counters!.grantedCastCost).toBeDefined();
        // Both are independently castable from the graveyard.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', method: 'granted', targets: ['player_2'] }).error).toBeUndefined();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'zap', method: 'granted', targets: ['player_2'] }).error).toBeUndefined();
    });
});
