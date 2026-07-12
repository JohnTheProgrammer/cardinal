// Per-card oracle test for The Wandering Emperor, co-located with card.ts.
// Oracle: Flash. "As long as [she] entered this turn, you may activate her
// loyalty abilities any time you could cast an instant."
//   +1: +1/+1 counter on up to one target creature; it gains first strike.
//   −1: Create a 2/2 white Samurai with vigilance.
//   −2: Exile target tapped creature. You gain 2 life.
import { MState, mtgCard, makeState, readyCreature, act, calculatePower, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

describe('The Wandering Emperor — flash + instant-speed loyalty', () => {
    // Flash her in during the OPPONENT's turn: pass priority to p1, then cast.
    const flashInOnOpponentTurn = (over: Parameters<typeof makeState>[0] = {}) => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'WWWW', player_2: '' },
            hand: { player_1: [mtgCard('emp', 'the_wandering_emperor')], player_2: [] },
            ...over,
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // priority → p1
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'emp' });
        expect(cast.error).toBeUndefined(); // Flash: legal at instant speed
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Emperor resolves onto p1's battlefield
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // hand priority back to p1 (still opp's turn)
        return s;
    };
    const emp = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'emp')!;
    // Resolve the just-activated ability, then hand priority back to p1.
    const resolveTop = (s: MState) => {
        let t = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        return act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // priority → p1
    };

    it('enters via Flash on the opponent turn with printed loyalty 3', () => {
        const s = flashInOnOpponentTurn();
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'emp')).toBe(true);
        expect(emp(s).counters!.loyalty).toBe(3);
        expect(emp(s).counters!.enteredOnTurn).toBe(s.turnState.turnNumber);
    });

    it('+1 (instant speed, entered this turn): counter + first strike on a creature', () => {
        let s = flashInOnOpponentTurn({
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'emp', abilityKey: 'bolster', targets: ['bear'] });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        expect(emp(s).counters!.loyalty).toBe(4); // +1 paid up front
        s = resolveTop(s);
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(bear.counters!.plus1).toBe(1);
        expect(calculatePower(s, bear)).toBe(3); // 2/2 + counter
        expect(hasKeyword(s, bear, 'firstStrike')).toBe(true);
    });

    it('+1 DECLINE arm: "up to one" — no target still resolves and raises loyalty', () => {
        let s = flashInOnOpponentTurn();
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'emp', abilityKey: 'bolster', targets: [] });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        expect(emp(s).counters!.loyalty).toBe(4);
        s = resolveTop(s); // resolves harmlessly (no target)
        expect(emp(s).counters!.loyalty).toBe(4);
    });

    it('−1 mints a 2/2 white Samurai with vigilance', () => {
        let s = flashInOnOpponentTurn();
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'emp', abilityKey: 'muster' });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        expect(emp(s).counters!.loyalty).toBe(2);
        s = resolveTop(s);
        const samurai = s.fields.battlefield.player_1!.find(c => c.entityId === 'samurai_token');
        expect(samurai).toBeDefined();
        expect(hasKeyword(s, samurai as MtgCardInstance, 'vigilance')).toBe(true);
    });

    it('−2 exiles a TAPPED creature and gains 2 life; rejects an untapped target', () => {
        let s = flashInOnOpponentTurn({
            battlefield: {
                player_1: [],
                player_2: [
                    { ...readyCreature('tap', 'grizzly_bears'), counters: { tapped: true, summoningSickness: false, damage: 0 } },
                    readyCreature('up', 'grizzly_bears'),
                ],
            },
        });
        // Untapped target is illegal.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'emp', abilityKey: 'condemn', targets: ['up'] }).error)
            .toMatch(/untapped/i);
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'emp', abilityKey: 'condemn', targets: ['tap'] });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        expect(emp(s).counters!.loyalty).toBe(1); // −2 from 3
        s = resolveTop(s);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'tap')).toBe(false);
        expect(s.fields.exile.player_2!.some(c => c.id === 'tap')).toBe(true);
        expect(s.counters.health.player_1).toBe(22); // gained 2
    });

    it('one loyalty ability per turn — the shared latch (CR 606.3)', () => {
        let s = flashInOnOpponentTurn();
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'emp', abilityKey: 'muster' }).state;
        s = resolveTop(s);
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'emp', abilityKey: 'bolster', targets: [] }).error)
            .toMatch(/already activated a loyalty ability/i);
    });

    it('once she did NOT enter this turn, loyalty follows sorcery timing (own turn only)', () => {
        // Seed her already on the battlefield, entered on a prior turn.
        const s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            battlefield: {
                player_1: [{ ...mtgCard('emp', 'the_wandering_emperor'),
                    counters: { loyalty: 3, activations_loyalty: 0, enteredOnTurn: 1 } }],
                player_2: [],
            },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'emp', abilityKey: 'muster' }).error)
            .toMatch(/own turn/i);
    });
});
