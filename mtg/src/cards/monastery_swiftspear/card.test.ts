// Per-card oracle test: Haste + Prowess. Prowess is a per-cast trigger that
// mints its own stack object (CR 603.3) — the historical bug class here is a
// single-firing test missing a STACKING failure, so this drives two
// noncreature casts in one turn and checks the buff compounds.
//
// NOTE: Monastery Swiftspear must enter through a REAL cast (not
// `readyCreature` hand-placement) — its prowess trigger is a printed
// triggered ability, and `makeState` hand-placement bypasses
// `registerPrintedAbilities` entirely (harness.ts doc comment). A
// hand-placed Swiftspear never has a `prowess` trigger row, so its prowess
// silently never fires — that was the bug in this file's previous revision.
import { MState, makeState, mtgCard, act, drainStack, calculatePower, calculateToughness, hasKeyword, declareAttackers } from '../../tests/harness.js';

describe('Monastery Swiftspear — prowess', () => {
    const castOpt = (state: MState, id: string) => {
        const cast = act(state, 'CAST_SPELL', 'player_1', { cardId: id });
        expect(cast.error).toBeUndefined();
        return drainStack(cast.state, (st, pc) => pc.entityId === 'opt_scry'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state
            : null);
    };

    it('gets +1/+1 per noncreature spell cast this turn, stacking across two casts', () => {
        let s = makeState({
            floating: { player_1: 'RUU' },
            hand: { player_1: [mtgCard('ss', 'monastery_swiftspear'), mtgCard('o1', 'opt'), mtgCard('o2', 'opt')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ss' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const swift = (t: MState) => t.fields.battlefield.player_1!.find(c => c.id === 'ss')!;
        expect(swift(s)).toBeDefined();
        expect(calculatePower(s, swift(s))).toBe(1); // printed 1/2, no buff yet
        expect(calculateToughness(s, swift(s))).toBe(2);

        s = castOpt(s, 'o1');
        expect(calculatePower(s, swift(s))).toBe(2); // one prowess trigger resolved

        s = castOpt(s, 'o2');
        expect(calculatePower(s, swift(s))).toBe(3); // TWO trigger rows now stacking
        expect(calculateToughness(s, swift(s))).toBe(4); // toughness stacks too (+1/+1, not +1/+0)
    });

    it('does not trigger on a creature spell', () => {
        let s = makeState({
            floating: { player_1: 'RG' },
            hand: { player_1: [mtgCard('ss', 'monastery_swiftspear'), mtgCard('bear', 'llanowar_elves')] },
        });
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ss' }).state);
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const swift = s.fields.battlefield.player_1!.find(c => c.id === 'ss')!;
        expect(calculatePower(s, swift)).toBe(1); // no buff — creature spell doesn't trigger prowess
    });

    it('is a 1/2 with haste — can attack the turn it enters', () => {
        let s = makeState({
            phaseId: 'main1', activePlayerId: 'player_1', priority: 'player_1',
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('ss', 'monastery_swiftspear')] },
        });
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ss' }).state);
        const base = s.fields.battlefield.player_1!.find(c => c.id === 'ss')!;
        expect(base.counters?.summoningSickness).toBe(true); // just entered — sick
        expect(hasKeyword(s, base, 'haste')).toBe(true);
        s = { ...s, turnState: { ...s.turnState, phaseId: 'combat_declaration' } } as MState;
        const res = declareAttackers(s, 'player_1', ['ss']);
        expect(res.error).toBeUndefined(); // summoning-sick but hasty — legal attacker
        s = res.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ss')!.counters!.attacking).toBe(true);
    });
});
