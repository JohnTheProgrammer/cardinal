// Per-card oracle test for the Tezzeret Robot emblem — at the beginning of
// combat on your turn, three +1/+1 counters on a target artifact you control;
// if it isn't a creature it becomes a 0/0 Robot artifact creature.
import { MState, mtgCard, makeState, act, passUntil, drainStack, calculatePower, calculateToughness, currentTypes, currentSubtypes, MtgCardInstance } from '../../tests/harness.js';

const emblem = (id: string, owner: string) =>
    ({ id, entityId: 'tezzeret_emblem', name: 'Emblem — Tezzeret', types: ['emblem'], owner }) as unknown as MtgCardInstance;
const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const trigRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'tezzeret_emblem', key: 'animus', kind: 'trigger', order: 0 });

/** Seed `emblems` in the command zone (each with its animus trigger row) plus a
 *  battlefield, active for `activePlayer`, then advance into the combat step so
 *  COMBAT_BEGAN fires. */
function atCombat(opts: { emblems: string[]; battlefield: Record<string, MtgCardInstance[]>; activePlayer?: string }): MState {
    const active = opts.activePlayer ?? 'player_1';
    let s = makeState({ activePlayerId: active, battlefield: opts.battlefield });
    s = { ...s,
        fields: { ...s.fields, command: { ...s.fields.command, player_1: opts.emblems.map(id => emblem(id, 'player_1')) } },
        effects: [...(s.effects ?? []), ...opts.emblems.map(id => trigRow(`animus_${id}`, id))],
    } as MState;
    return passUntil(s, 'combat_start', active);
}

describe('Emblem — Tezzeret: beginning-of-combat artifact pump', () => {
    it('a non-creature artifact gains three counters AND becomes a 0/0 Robot artifact creature (3/3)', () => {
        let s = atCombat({ emblems: ['emb1'], battlefield: { player_1: [onField('mox', 'mox_jet', { tapped: false })], player_2: [] } });
        s = drainStack(s, (st, pc) => pc.entityId === 'tezzeret_emblem_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'mox' } }).state : null);
        const mox = s.fields.battlefield.player_1!.find(c => c.id === 'mox')!;
        expect(mox.counters!.plus1).toBe(3);
        expect(currentTypes(s, mox)).toContain('creature');   // roboticized
        expect(currentSubtypes(s, mox)).toContain('Robot');
        expect(calculatePower(s, mox)).toBe(3);               // 0 base + 3 counters
        expect(calculateToughness(s, mox)).toBe(3);
    });

    it('an artifact that is ALREADY a creature just gains three counters (no re-type)', () => {
        let s = atCombat({ emblems: ['emb1'], battlefield: { player_1: [onField('strix', 'baleful_strix')], player_2: [] } });
        s = drainStack(s, (st, pc) => pc.entityId === 'tezzeret_emblem_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'strix' } }).state : null);
        const strix = s.fields.battlefield.player_1!.find(c => c.id === 'strix')!;
        expect(strix.counters!.plus1).toBe(3);
        expect(currentSubtypes(s, strix)).not.toContain('Robot');
        expect(calculatePower(s, strix)).toBe(4); // printed 1/1 + 3
    });

    // BATCHED — two emblems fire at the same COMBAT_BEGAN; each aim resolves in
    // turn (the `index` uniq keeps the two choices distinct), stacking to +6.
    it('BATCHED — two emblems each pump the same artifact, stacking to +6/+6', () => {
        let s = atCombat({ emblems: ['emb1', 'emb2'], battlefield: { player_1: [onField('mox', 'mox_jet', { tapped: false })], player_2: [] } });
        s = drainStack(s, (st, pc) => pc.entityId === 'tezzeret_emblem_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'mox' } }).state : null);
        const mox = s.fields.battlefield.player_1!.find(c => c.id === 'mox')!;
        expect(mox.counters!.plus1).toBe(6);
        expect(currentTypes(s, mox)).toContain('creature');
        expect(calculatePower(s, mox)).toBe(6);
    });

    it('does not fire when you control no artifact (empty-universe totality)', () => {
        let s = atCombat({ emblems: ['emb1'], battlefield: { player_1: [onField('bear', 'grizzly_bears')], player_2: [] } });
        s = drainStack(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'tezzeret_emblem_aim')).toBe(false);
    });

    it('does not fire on the opponent\'s combat (it is "on YOUR turn")', () => {
        // Emblem owned by player_1, but it is player_2's turn/combat.
        let s = atCombat({ activePlayer: 'player_2', emblems: ['emb1'],
            battlefield: { player_1: [onField('mox', 'mox_jet', { tapped: false })], player_2: [] } });
        s = drainStack(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'tezzeret_emblem_aim')).toBe(false);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mox')!.counters?.plus1 ?? 0).toBe(0);
    });
});
