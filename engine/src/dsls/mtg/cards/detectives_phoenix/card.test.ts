// Per-card oracle test for Detective's Phoenix — a bestow creature. Cast
// normally it is a 2/2 flyer with haste; bestowed (pay {R} + Collect evidence 6)
// it becomes an Aura granting the host +2/+2, flying, haste, and is castable
// from the graveyard via its bestow ability only.
import { MState, mtgCard, makeState, readyCreature, act, isCreatureNow, calculatePower, calculateToughness, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

describe("Detective's Phoenix", () => {
    const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
    const phx = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'phx')!;

    it('cast normally → a 2/2 creature with flying and haste, attached to nothing', () => {
        let s = makeState({
            floating: { player_1: 'CCR', player_2: '' }, // {2}{R}
            hand: { player_1: [mtgCard('phx', 'detectives_phoenix')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'phx' });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        const p = phx(s);
        expect(isCreatureNow(s, p)).toBe(true);
        expect(p.counters?.attachedTo ?? '').toBe('');
        expect(calculatePower(s, p)).toBe(2);
        expect(hasKeyword(s, p, 'flying')).toBe(true);
        expect(hasKeyword(s, p, 'haste')).toBe(true);
    });

    it('bestow ({R} + Collect evidence 6) → an Aura (not a creature) giving the host +2/+2, flying, haste; evidence exiled', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('phx', 'detectives_phoenix')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'worldspine_wurm')], player_2: [] }, // MV 11 ≥ 6
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'phx', method: 'bestow', targets: ['bear'], payment: { collectEvidence: ['g1'] } });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        const p = phx(s);
        expect(p.counters?.attachedTo).toBe('bear');
        expect(isCreatureNow(s, p)).toBe(false); // bestow strips the creature type while attached
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear)).toBe(4);
        expect(calculateToughness(s, bear)).toBe(4);
        expect(hasKeyword(s, bear, 'flying')).toBe(true);
        expect(hasKeyword(s, bear, 'haste')).toBe(true);
        expect(s.fields.exile.player_1!.some(c => c.id === 'g1')).toBe(true);
    });

    it('bestow with evidence below 6 is rejected', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('phx', 'detectives_phoenix')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'grizzly_bears')], player_2: [] }, // MV 2 < 6
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'phx', method: 'bestow', targets: ['bear'], payment: { collectEvidence: ['g1'] } }).error)
            .toMatch(/mana value/i);
    });

    it('bestow rejects a non-creature target', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('phx', 'detectives_phoenix')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'worldspine_wurm')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('rock', 'sol_ring'), counters: {} } as MtgCardInstance], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'phx', method: 'bestow', targets: ['rock'], payment: { collectEvidence: ['g1'] } }).error)
            .toMatch(/target one creature/i);
    });

    it('castable from the graveyard via its bestow ability', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            graveyard: { player_1: [mtgCard('phx', 'detectives_phoenix'), mtgCard('g1', 'worldspine_wurm')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'phx', method: 'bestow', targets: ['bear'], payment: { collectEvidence: ['g1'] } });
        expect(r.error).toBeUndefined();
        expect(r.state.fields.graveyard.player_1!.some(c => c.id === 'phx')).toBe(false); // left the yard
        expect(r.state.fields.stack.some(c => c.id === 'phx')).toBe(true);
    });

    it('when the enchanted creature leaves, the bestowed Phoenix stays as a 2/2 creature (704.5m)', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('phx', 'detectives_phoenix'), mtgCard('blt', 'lightning_bolt')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'worldspine_wurm')], player_2: [] },
            battlefield: { player_1: [readyCreature('host', 'llanowar_elves')], player_2: [] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'phx', method: 'bestow', targets: ['host'], payment: { collectEvidence: ['g1'] } }).state);
        expect(phx(s).counters?.attachedTo).toBe('host');
        // Bolt the host (a 1/1 pumped to 3/3) dead → the Aura detaches and becomes a creature.
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'blt', targets: ['host'] }).state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'host')).toBe(false);
        const p = phx(s);
        expect(p).toBeDefined();
        expect(isCreatureNow(s, p)).toBe(true);
        expect(p.counters?.attachedTo ?? '').toBe('');
    });
});
