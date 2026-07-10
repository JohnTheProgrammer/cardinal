// Per-card oracle test for Brazen Borrower // Petty Theft.
// Oracle:
//   Creature face — "Flash. Flying. This creature can block only creatures with
//     flying."
//   Petty Theft (Adventure {1}{U}) — "Return target nonland permanent an
//     opponent controls to its owner's hand."
import { MState, mtgCard, makeState, readyCreature, act, hasKeyword, declareAttackers, declareBlockers, MtgCardInstance } from '../../tests/harness.js';

const bf = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Brazen Borrower // Petty Theft', () => {
    it('Petty Theft bounces an opponent nonland permanent, exiles the Borrower with a return ticket, then recasts as a 3/1 flyer', () => {
        let s = makeState({
            floating: { player_1: 'CCUUU' }, // Petty Theft {1}{U} then creature {1}{U}{U}
            hand: { player_1: [mtgCard('bb', 'brazen_borrower')] },
            battlefield: { player_2: [readyCreature('vic', 'spectral_sailor')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bb', method: 'adventure', targets: ['vic'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Petty Theft resolves
        expect(s.fields.hand.player_2!.some(c => c.id === 'vic')).toBe(true); // bounced to owner's hand
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'vic')).toBe(false);
        expect(s.fields.exile.player_1!.some(c => c.id === 'bb')).toBe(true); // exiled on its adventure

        const recast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bb' }); // creature face from exile
        expect(recast.error).toBeUndefined();
        s = recast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const body = s.fields.battlefield.player_1!.find(c => c.id === 'bb');
        expect(body).toBeDefined();
        expect(hasKeyword(s, body!, 'flying')).toBe(true);
    });

    it('Petty Theft targets a nonland permanent an OPPONENT controls: your own permanent and a land are illegal', () => {
        const s = makeState({
            floating: { player_1: 'CU' },
            hand: { player_1: [mtgCard('bb', 'brazen_borrower')] },
            battlefield: {
                player_1: [readyCreature('mine', 'spectral_sailor')], // yours — illegal
                player_2: [bf('land', 'island', { tapped: false })],  // a land — illegal
            },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bb', method: 'adventure', targets: ['mine'] }).error).toBeDefined();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bb', method: 'adventure', targets: ['land'] }).error).toBeDefined();
    });

    it('Flash: the creature face may be cast at instant speed on the opponent’s turn', () => {
        let s = makeState({
            floating: { player_2: 'CUU' },
            hand: { player_2: [mtgCard('bb', 'brazen_borrower')] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority to p2 during p1's turn
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bb' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bb')).toBe(true); // flashed in
    });

    // The blocker-side restriction "can block only creatures with flying" is
    // enforced via the `canBlockOnlyKeyword` field, checked in declare_blockers:
    // a flying Brazen Borrower cannot block a non-flying attacker.
    it('Brazen Borrower cannot block a non-flying attacker', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('ground', 'bonecrusher_giant')], // 4/3, no flying
                player_2: [readyCreature('bb', 'brazen_borrower')],
            },
        });
        s = declareAttackers(s, 'player_1', ['ground']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → declare blockers
        const block = declareBlockers(s, 'player_2', [{ blockerId: 'bb', attackerId: 'ground' }]);
        expect(block.error).toBeDefined(); // oracle-correct: illegal block
    });
});
