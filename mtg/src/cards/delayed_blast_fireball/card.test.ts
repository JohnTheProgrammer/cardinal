// Per-card oracle test, co-located with the card def.
import { MState, makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Delayed Blast Fireball — 2 dmg to each opponent + their creatures (5 if cast from exile); Foretell {4}{R}{R}', () => {
    const onField = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } });
    const deferred = (id: string, entityId: string, cost: string, fromTurn: number) =>
        ({ ...mtgCard(id, entityId), counters: { grantedCastCost: cost, grantedCastMethod: 'granted', grantedCastPersistent: true, grantedCastTurn: fromTurn } });
    const atTurn = (s: MState, n: number) => ({ ...s, turnState: { ...s.turnState, turnNumber: n } }) as MState;

    it('deals 2 damage to each opponent and their creatures when cast from hand', () => {
        let s = makeState({
            floating: { player_1: 'CRR', player_2: '' },
            hand: { player_1: [mtgCard('dbf', 'delayed_blast_fireball')], player_2: [] },
            battlefield: { player_1: [], player_2: [onField('bear', 'etali_primal_sickness')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dbf' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(18);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'bear')!.counters!.damage).toBe(2);
    });

    it('deals 5 instead of 2 when cast from exile (foretold)', () => {
        let s = makeState({
            floating: { player_1: 'CCCCRR', player_2: '' },
            battlefield: { player_1: [], player_2: [onField('bear', 'etali_primal_sickness')] },
        });
        s = atTurn(s, 3);
        s = { ...s, fields: { ...s.fields, exile: { player_1: [deferred('dbf', 'delayed_blast_fireball', '4RR', 3)], player_2: [] } } } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dbf', method: 'granted' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(15);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'bear')!.counters!.damage).toBe(5);
    });

    it('FORETELL_CARD pays {2} and exiles it face down with a later-turn recast grant', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('dbf', 'delayed_blast_fireball')], player_2: [] },
        });
        const f = act(s, 'FORETELL_CARD', 'player_1', { cardId: 'dbf' });
        expect(f.error).toBeUndefined();
        s = f.state;
        const ex = s.fields.exile.player_1!.find(c => c.id === 'dbf')!;
        expect(ex.visibility).toEqual(['player_1']); // face down
        expect(ex.counters!.grantedCastCost).toBe('4RR');
        expect(ex.counters!.grantedCastTurn).toBe(s.turnState.turnNumber + 1);
        expect(s.counters.floating_mana.player_1).toBe(''); // {2} spent
    });
});
