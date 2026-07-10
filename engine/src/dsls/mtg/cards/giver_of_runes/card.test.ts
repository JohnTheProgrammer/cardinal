// Per-card oracle test for Giver of Runes. Oracle:
//   {T}: Another target creature you control gains protection from colorless or
//        from the color of your choice until end of turn.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const protRows = (s: MState, targetId: string) =>
    (s.effects ?? []).filter(e => e.key === 'protection_from' && e.targetId === targetId);

// Resolve the whole stack, answering any Giver `hue` choice with `color`.
function resolveWithColor(s: MState, color: string): MState {
    return drainStack(s, (st, pc) => pc.entityId === 'giver_of_runes_hue'
        ? act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { color } }).state : null);
}

describe('Giver of Runes — {T}: protection from a chosen color/colorless', () => {
    it('grants protection-from-chosen-color to another creature you control', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('gr', 'giver_of_runes'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gr', abilityKey: 'shield', targets: ['bear'] });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'gr')!.counters!.tapped).toBe(true); // {T} cost paid
        s = resolveWithColor(s, 'R');
        const rows = protRows(s, 'bear');
        expect(rows).toHaveLength(1);
        expect(rows[0]!.counters!.color).toBe('R');
        expect(rows[0]!.counters!.untilEndOfTurn).toBe(true);
    });

    it('allows choosing colorless (allowColorless)', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('gr', 'giver_of_runes'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gr', abilityKey: 'shield', targets: ['bear'] }).state;
        s = resolveWithColor(s, 'C');
        expect(protRows(s, 'bear')[0]!.counters!.color).toBe('C');
    });

    it('cannot target itself — "Another target creature"', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('gr', 'giver_of_runes')], player_2: [] } });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gr', abilityKey: 'shield', targets: ['gr'] });
        expect(res.error).toBeDefined();
    });

    it('cannot target an opponent\'s creature — "a creature you control"', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('gr', 'giver_of_runes')], player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gr', abilityKey: 'shield', targets: ['foe'] });
        expect(res.error).toBeDefined();
    });

    // BATCHED: two Givers each grant protection to a distinct creature. Both
    // protection effects must land with DISTINCT instanceIds (mintFromSeq guard).
    it('two Givers grant two protection effects with distinct instanceIds', () => {
        let s = makeState({
            battlefield: { player_1: [
                readyCreature('g1', 'giver_of_runes'), readyCreature('g2', 'giver_of_runes'),
                readyCreature('b1', 'grizzly_bears'), readyCreature('b2', 'grizzly_bears'),
            ], player_2: [] },
        });
        // Put both abilities on the stack before resolving either.
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'g1', abilityKey: 'shield', targets: ['b1'] }).state;
        const a2 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'g2', abilityKey: 'shield', targets: ['b2'] });
        expect(a2.error).toBeUndefined();
        s = a2.state;
        s = resolveWithColor(s, 'W');
        const r1 = protRows(s, 'b1'); const r2 = protRows(s, 'b2');
        expect(r1).toHaveLength(1);
        expect(r2).toHaveLength(1);
        expect(r1[0]!.instanceId).not.toBe(r2[0]!.instanceId);
    });
});
