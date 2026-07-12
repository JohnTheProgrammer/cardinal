// Per-card oracle test for the (white) prowess Monk token. Minted by
// Cori-Steel Cutter's Flurry: "create a 1/1 white Monk creature token with
// prowess." Its own prowess trigger/ability/modifier are exercised through a
// REAL SPELL_CAST after the mint (registerPrintedAbilities only runs on a
// real battlefield entry, which the Flurry mint provides).
import { MState, mtgCard, makeState, act, drainStack, calculatePower, calculateToughness, instanceColors, currentTypes, currentSubtypes, MtgCardInstance } from '../../tests/harness.js';

const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

const withCutterRows = (s: MState, cutterId = 'cutter'): MState => ({
    ...s,
    effects: [
        ...(s.effects ?? []),
        { instanceId: `${cutterId}_flurry`, sourceInstanceId: cutterId, sourceTemplateId: 'cori_steel_cutter', kind: 'trigger', key: 'flurry', order: 0 },
    ] as NonNullable<MState['effects']>,
});

const resolveStack = (s: MState): MState => {
    for (let i = 0; i < 30 && s.fields.stack.length > 0; i++) {
        if (s.fields.pending_choices.length > 0) break;
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};

describe('Monk token with prowess (minted by Cori-Steel Cutter)', () => {
    it('Flurry mints a 1/1 white Monk with prowess (declining the attach)', () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock')], player_2: [] },
            battlefield: { player_1: [artifact('cutter', 'cori_steel_cutter')], player_2: [] },
        });
        s = withCutterRows(s);
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] }).state);
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['player_2'] }).state);
        expect(s.fields.pending_choices[0]?.entityId).toBe('cori_steel_cutter_attach');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { attach: false } }).state;

        const monk = s.fields.battlefield.player_1!.find(c => c.entityId === 'monk_prowess_token')! as MtgCardInstance;
        expect(monk).toBeDefined();
        expect(currentTypes(s, monk)).toEqual(['creature']);
        expect(currentSubtypes(s, monk)).toEqual(['Monk']);
        expect(calculatePower(s, monk)).toBe(1);
        expect(calculateToughness(s, monk)).toBe(1);
        expect(instanceColors(monk)).toEqual(['W']);
    });

    it("the token's own prowess triggers off a LATER noncreature spell this same turn, buffing itself +1/+1 until end of turn", () => {
        let s = makeState({
            floating: { player_1: 'RRRRRR', player_2: '' },
            hand: { player_1: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock'), mtgCard('s3', 'shock')], player_2: [] },
            battlefield: { player_1: [artifact('cutter', 'cori_steel_cutter')], player_2: [] },
        });
        s = withCutterRows(s);
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] }).state);
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['player_2'] }).state); // Flurry mints the Monk
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { attach: false } }).state;
        const monk = s.fields.battlefield.player_1!.find(c => c.entityId === 'monk_prowess_token')!;
        expect(calculatePower(s, monk)).toBe(1); // baseline, no spell cast since it entered

        // Third spell this turn is cast AFTER the Monk exists — the Monk's own
        // registered prowess trigger should see it and buff itself.
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's3', targets: ['player_2'] }).state);
        const monkAfter = s.fields.battlefield.player_1!.find(c => c.id === monk.id)!;
        expect(calculatePower(s, monkAfter)).toBe(2); // 1 base + 1 prowess
        expect(calculateToughness(s, monkAfter)).toBe(2);
    });

    // BATCHED (project convention): two Monk tokens on the battlefield must
    // BOTH get their own independent prowess trigger off the SAME spell cast —
    // no id collision between the two mintAbilityOnStack calls sharing one
    // firing pass (spec §4.1a).
    it('two prowess Monks on the battlefield both buff off the SAME spell cast, independently', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [artifact('m1', 'monk_prowess_token'), artifact('m2', 'monk_prowess_token')], player_2: [] },
        });
        s = {
            ...s,
            effects: [
                ...(s.effects ?? []),
                { instanceId: 'prowess_m1', sourceInstanceId: 'm1', sourceTemplateId: 'monk_prowess_token', kind: 'trigger', key: 'prowess', order: 0 },
                { instanceId: 'prowess_m2', sourceInstanceId: 'm2', sourceTemplateId: 'monk_prowess_token', kind: 'trigger', key: 'prowess', order: 0 },
            ] as NonNullable<MState['effects']>,
        };
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const m1 = s.fields.battlefield.player_1!.find(c => c.id === 'm1')!;
        const m2 = s.fields.battlefield.player_1!.find(c => c.id === 'm2')!;
        expect(calculatePower(s, m1)).toBe(2);
        expect(calculateToughness(s, m1)).toBe(2);
        expect(calculatePower(s, m2)).toBe(2); // BOTH buffed, not just the first
        expect(calculateToughness(s, m2)).toBe(2);
    });
});
