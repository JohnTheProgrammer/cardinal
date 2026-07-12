// Per-card oracle test. "Vigilance. Whenever this creature enters or attacks,
// create a Map token."
import { MState, makeState, mtgCard, act, drainStack, declareAttackers, hasKeyword } from '../../tests/harness.js';

describe('Sentinel of the Nameless City — Map token on ETB and on attack', () => {
    it('creates a Map token when it enters the battlefield', () => {
        let s: MState = makeState({
            floating: { player_1: 'CCG' },
            hand: { player_1: [mtgCard('sen', 'sentinel_of_the_nameless_city')] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sen' });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the ETB trigger resolves off the stack (CR 603.3)

        const sentinel = s.fields.battlefield.player_1!.find(c => c.id === 'sen')!;
        expect(hasKeyword(s, sentinel, 'vigilance')).toBe(true);
        const maps = s.fields.battlefield.player_1!.filter(c => c.entityId === 'map_token');
        expect(maps).toHaveLength(1);
    });

    it('creates ANOTHER Map token when it attacks, and does not tap (vigilance)', () => {
        let s: MState = makeState({
            floating: { player_1: 'CCG' },
            hand: { player_1: [mtgCard('sen', 'sentinel_of_the_nameless_city')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sen' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'map_token')).toHaveLength(1);

        // Clear summoning sickness for the attack step (real turn state would
        // pass a full round; we only need to test the attack trigger itself).
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: s.fields.battlefield.player_1!.map(c => c.id === 'sen'
                ? { ...c, counters: { ...c.counters, summoningSickness: false } } : c) } },
            turnState: { ...s.turnState, phaseId: 'combat_attackers' } };

        const d = declareAttackers(s, 'player_1', ['sen']);
        expect(d.error).toBeUndefined();
        s = d.state;
        s = drainStack(s); // the attack trigger resolves off the stack

        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sen')!.counters?.tapped).toBe(false); // vigilance
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'map_token')).toHaveLength(2); // a second Map
    });
});
