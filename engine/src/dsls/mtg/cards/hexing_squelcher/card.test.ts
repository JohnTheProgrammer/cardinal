import { MState, mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

// A hand-built board never runs registerPrintedAbilities, so the team_ward
// AURA-style static modifier must be seeded as an effect row (mirrors
// cori_steel_cutter / lion_sash's aura modifiers — no targetId needed).
const teamWardRow = (sourceId: string) =>
    ({ instanceId: `team_ward_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: 'hexing_squelcher',
       kind: 'modifier' as const, key: 'team_ward', order: 0 });
const withTeamWard = (s: MState, sourceId: string): MState =>
    ({ ...s, effects: [...(s.effects ?? []), teamWardRow(sourceId)] } as MState);

describe('Hexing Squelcher', () => {
    it("Hexing Squelcher itself has Ward — Pay 2 life (targeting it demands the ransom)", () => {
        const s = makeState({
            priority: 'player_2',
            floating: { player_2: 'R' },
            battlefield: { player_1: [readyCreature('hs', 'hexing_squelcher')], player_2: [] },
            hand: { player_2: [mtgCard('shock', 'shock')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shock', targets: ['hs'] });
        expect(cast.error).toBeUndefined();
        const pc = cast.state.fields.pending_choices.find(c => c.entityId === 'ward_ransom');
        expect(pc).toBeDefined();
        expect(pc!.counters?.chooser).toBe('player_2'); // the ACTOR pays the ransom
        expect(pc!.counters?.life).toBe(true);
        expect(pc!.counters?.amount).toBe(2);
    });

    it('team ward: OTHER creatures you control also gain "Ward—Pay 2 life"', () => {
        let s = makeState({
            priority: 'player_2',
            floating: { player_2: 'R' },
            battlefield: { player_1: [readyCreature('hs', 'hexing_squelcher'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
            hand: { player_2: [mtgCard('shock', 'shock')] },
        });
        s = withTeamWard(s, 'hs');
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shock', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        const pc = cast.state.fields.pending_choices.find(c => c.entityId === 'ward_ransom');
        expect(pc).toBeDefined();
        expect(pc!.counters?.life).toBe(true);
        expect(pc!.counters?.amount).toBe(2);
    });

    it("does NOT grant ward to the opponent's own creatures", () => {
        let s = makeState({
            floating: { player_1: 'R' },
            battlefield: { player_1: [readyCreature('hs', 'hexing_squelcher')], player_2: [readyCreature('bear', 'grizzly_bears')] },
            hand: { player_1: [mtgCard('shock', 'shock')] },
        });
        s = withTeamWard(s, 'hs');
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shock', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        expect(cast.state.fields.pending_choices.some(c => c.entityId === 'ward_ransom')).toBe(false);
    });

    it("other spells you control can't be countered while Hexing Squelcher is out", () => {
        let s = makeState({
            priority: 'player_2',
            floating: { player_2: 'UU' },
            battlefield: { player_1: [readyCreature('hs', 'hexing_squelcher')], player_2: [] },
            hand: { player_2: [mtgCard('cs', 'counterspell')] },
        });
        const bolt = { ...mtgCard('bolt', 'lightning_strike'), counters: { controller: 'player_1' } };
        s = { ...s, fields: { ...s.fields, stack: [bolt] } };
        const res = act(s, 'CAST_SPELL', 'player_2', { cardId: 'cs', targets: ['bolt'] });
        expect(res.error).toBeDefined();
        expect(res.error).toMatch(/countered/i);
    });
});
