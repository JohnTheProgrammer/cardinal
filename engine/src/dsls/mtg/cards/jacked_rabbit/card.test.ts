import { MState, makeState, mtgCard, act, drainStack, declareAttackers } from '../../tests/harness.js';

describe('Jacked Rabbit — Ravenous (X +1/+1 counters, draw if X≥5), attack trigger mints Rabbits = power', () => {
    it('enters with X +1/+1 counters and draws a card when X is 5 or more', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCW', player_2: '' }, // X=5: {6} generic + {W}
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('rab', 'jacked_rabbit')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rab', x: 5 });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto the battlefield
        s = drainStack(s); // the Ravenous ETB trigger resolves off the stack
        const rab = s.fields.battlefield.player_1!.find(c => c.id === 'rab')!;
        expect(rab.counters?.plus1).toBe(5);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true); // drew a card (X ≥ 5)
    });

    it('attacking mints Rabbit tokens equal to its power', () => {
        let s = makeState({
            phaseId: 'combat_start',
            battlefield: {
                player_1: [{ ...mtgCard('rab', 'jacked_rabbit'), counters: { tapped: false, summoningSickness: false, damage: 0, plus1: 2 } }],
                player_2: [],
            },
        });
        // Hand-built boards skip registerPrintedAbilities — seed the attack
        // trigger row manually so it actually fires.
        s = { ...s, effects: [
            { instanceId: 'multiply_rab', sourceInstanceId: 'rab', sourceTemplateId: 'jacked_rabbit', kind: 'trigger', key: 'multiply', order: 0 },
        ] } as MState;
        // power = 1 (base) + 2 (+1/+1 counters) = 3
        s = declareAttackers(s, 'player_1', ['rab']).state;
        s = drainStack(s as MState);
        const rabbits = s.fields.battlefield.player_1!.filter(c => c.entityId === 'rabbit_token');
        expect(rabbits).toHaveLength(3);
    });
});
