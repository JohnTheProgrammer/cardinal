// Per-card oracle test for Death-Greeter's Champion — dash (alt cost + haste +
// next-end-step return), Backup 1 (ETB: +1/+1 on a target creature; another
// creature also gains double strike EOT), and printed double strike. Backup/dash
// triggers only register through the real entry path, so these tests CAST it.
import { MState, mtgCard, makeState, readyCreature, act, passUntil, handIds, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

describe("Death-Greeter's Champion", () => {
    const resolveTop = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
    const drive = (s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState => {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc) {
                if (pc.entityId === 'order_triggers') {
                    s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: (JSON.parse(pc.counters!.groups as string) as unknown[]).map((_, gi) => gi) } }).state; continue;
                }
                const n = onChoice(s, pc); if (n) { s = n; continue; } break;
            }
            if (s.fields.stack.length > 0) { const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!); if (r.error) throw new Error(r.error); s = r.state; continue; }
            break;
        }
        return s;
    };
    const champ = (s: MState) => s.fields.battlefield.player_1!.find(c => c.entityId === 'death_greeters_champion')!;

    it('enters as a 2/2 with printed double strike; Backup on itself only adds a +1/+1 counter', () => {
        let s = makeState({
            floating: { player_1: 'CCR', player_2: '' },
            hand: { player_1: [mtgCard('dgc', 'death_greeters_champion')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dgc' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        // Only creature on board → Backup must target the Champion itself.
        s = drive(s, (st, pc) => pc.entityId === 'death_greeters_champion_back'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: champ(st).id } }).state : null);
        const c = champ(s);
        expect(hasKeyword(s, c, 'doubleStrike')).toBe(true); // printed
        expect(c.counters!.plus1).toBe(1);                   // its own Backup counter
        expect(c.counters!.summoningSickness).toBe(true);    // hard-cast → no haste
    });

    it('Backup on ANOTHER creature grants that creature double strike until end of turn (plus the counter)', () => {
        let s = makeState({
            floating: { player_1: 'CCR', player_2: '' },
            hand: { player_1: [mtgCard('dgc', 'death_greeters_champion')], player_2: [] },
            battlefield: { player_1: [readyCreature('ally', 'grizzly_bears')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dgc' }).state;
        s = drive(s, (st, pc) => pc.entityId === 'death_greeters_champion_back'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ally' } }).state : null);
        const ally = s.fields.battlefield.player_1!.find(c => c.id === 'ally')!;
        expect(ally.counters!.plus1).toBe(1);
        expect(hasKeyword(s, ally, 'doubleStrike')).toBe(true); // Backup grant
    });

    it('Backup requires a creature target (a non-creature is rejected)', () => {
        let s = makeState({
            floating: { player_1: 'CCR', player_2: '' },
            hand: { player_1: [mtgCard('dgc', 'death_greeters_champion')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('rock', 'sol_ring'), counters: {} } as MtgCardInstance], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dgc' }).state;
        // Resolve the spell + backup trigger so the target choice is posted.
        s = drive(s, () => null); // stops at the un-answered back choice
        const pc = s.fields.pending_choices.find(c => c.entityId === 'death_greeters_champion_back')!;
        expect(pc).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'rock' } }).error).toMatch(/not a creature/i);
    });

    it('Dash: cast for its dash cost → haste, and returns to hand at the next end step', () => {
        let s = makeState({
            floating: { player_1: 'CCCR', player_2: '' }, // {3}{R}
            hand: { player_1: [mtgCard('dgc', 'death_greeters_champion')], player_2: [] },
            deck: { player_1: [mtgCard('dk', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dgc', method: 'dash' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = drive(s, (st, pc) => pc.entityId === 'death_greeters_champion_back'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: champ(st).id } }).state : null);
        const c = champ(s);
        expect(hasKeyword(s, c, 'haste')).toBe(true); // dashed in
        // Cross to the end step: the dash return sends it to its owner's hand.
        s = passUntil(s, 'end');
        s = drive(s, () => null);
        expect(handIds(s, 'player_1')).toContain(c.id);
        expect(s.fields.battlefield.player_1!.some(x => x.id === c.id)).toBe(false);
    });

    it('BATCHED: two dashed Champions both return to hand on ONE end-step event', () => {
        // Two dash-return delayed triggers keyed to the SAME END_STEP_BEGAN — the
        // batched two-sources-one-event case: both must fire, neither collide.
        let s = makeState({
            phaseId: 'main2',
            battlefield: { player_1: [
                { ...mtgCard('c1', 'death_greeters_champion'), owner: 'player_1', counters: { tapped: false, summoningSickness: false, damage: 0 } } as MtgCardInstance,
                { ...mtgCard('c2', 'death_greeters_champion'), owner: 'player_1', counters: { tapped: false, summoningSickness: false, damage: 0 } } as MtgCardInstance,
            ], player_2: [] },
        });
        s = { ...s, effects: [
            { instanceId: 'dash_return_c1', sourceInstanceId: 'c1', sourceTemplateId: 'death_greeters_champion', kind: 'trigger', key: 'dash_return', order: 0 },
            { instanceId: 'dash_return_c2', sourceInstanceId: 'c2', sourceTemplateId: 'death_greeters_champion', kind: 'trigger', key: 'dash_return', order: 0 },
        ] } as MState;
        s = passUntil(s, 'end');
        s = drive(s, () => null);
        expect(handIds(s, 'player_1').sort()).toEqual(['c1', 'c2']);
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0);
    });
});
