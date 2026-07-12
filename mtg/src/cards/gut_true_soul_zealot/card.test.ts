// Per-card oracle test for Gut, True Soul Zealot. "Whenever you attack, you may
// sacrifice another creature or an artifact. If you do, create a 4/1 black
// Skeleton token with menace that's tapped and attacking." Hand-built boards
// skip registerPrintedAbilities, so the printed raid trigger is seeded by hand.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, mtgDsl } from '../../tests/harness.js';

describe('Gut, True Soul Zealot', () => {
    const raidRow = (id: string) => ({ instanceId: `raid_${id}`, sourceInstanceId: id, sourceTemplateId: 'gut_true_soul_zealot',
                                       kind: 'trigger' as const, key: 'raid', order: 0 });

    it('sacrificing another creature makes a 4/1 menace Skeleton tapped and attacking', () => {
        let s = makeState({ phaseId: 'combat_attackers', battlefield: {
            player_1: [readyCreature('gut', 'gut_true_soul_zealot'), readyCreature('fodder', 'grizzly_bears')], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), raidRow('gut')] } as MState;
        s = declareAttackers(s, 'player_1', ['gut']).state;
        s = drainStack(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('gut_true_soul_zealot_raid');
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { sacrifice: 'fodder' } });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fodder')).toBe(true);
        const skel = s.fields.battlefield.player_1!.find(c => c.entityId === 'skeleton_token')!;
        expect(skel).toBeDefined();
        expect(skel.counters!.tapped).toBe(true);
        expect(skel.counters!.attacking).toBe(true);
        expect(mtgDsl.cards!.skeleton_token!.power).toBe(4);
        expect(mtgDsl.cards!.skeleton_token!.menace).toBe(true);
    });

    it('an artifact is also a legal sacrifice', () => {
        let s = makeState({ phaseId: 'combat_attackers', battlefield: {
            player_1: [readyCreature('gut', 'gut_true_soul_zealot'), { ...mtgCard('art', 'sol_ring'), counters: { tapped: false } }], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), raidRow('gut')] } as MState;
        s = declareAttackers(s, 'player_1', ['gut']).state;
        s = drainStack(s);
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { sacrifice: 'art' } });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'art')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'skeleton_token')).toBe(true);
    });

    it('declining the optional sacrifice makes no token (the fodder survives)', () => {
        let s = makeState({ phaseId: 'combat_attackers', battlefield: {
            player_1: [readyCreature('gut', 'gut_true_soul_zealot'), readyCreature('fodder', 'grizzly_bears')], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), raidRow('gut')] } as MState;
        s = declareAttackers(s, 'player_1', ['gut']).state;
        s = drainStack(s);
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { decline: true } });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'skeleton_token')).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'fodder')).toBe(true);
    });

    it('rejects sacrificing Gut itself ("ANOTHER creature")', () => {
        let s = makeState({ phaseId: 'combat_attackers', battlefield: {
            player_1: [readyCreature('gut', 'gut_true_soul_zealot'), readyCreature('fodder', 'grizzly_bears')], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), raidRow('gut')] } as MState;
        s = declareAttackers(s, 'player_1', ['gut']).state;
        s = drainStack(s);
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { sacrifice: 'gut' } });
        expect(r.error).toMatch(/another/i);
    });

    it('does not offer the choice when Gut has no other creature or artifact to sacrifice', () => {
        // Gut alone: the optional "may" has no legal arm, so no prompt is posted.
        let s = makeState({ phaseId: 'combat_attackers', battlefield: {
            player_1: [readyCreature('gut', 'gut_true_soul_zealot')], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), raidRow('gut')] } as MState;
        s = declareAttackers(s, 'player_1', ['gut']).state;
        s = drainStack(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'gut_true_soul_zealot_raid')).toBe(false);
    });

    // Gut is Legendary, so a genuine two-source batch (two Guts one attack) is
    // precluded by the legend rule — there is no simultaneity gap to exercise
    // (the mint lives in the lone SUBMIT_CHOICE dispatch). Instead, exercise the
    // AUTHORED enumerator directly: it must offer a decline arm plus one answer
    // per eligible sacrifice, and every answer it offers must validate (TOTALITY).
    it('the raid enumerator offers decline + each eligible permanent, all valid', () => {
        const def = mtgDsl.cards!['gut_true_soul_zealot_raid'] as unknown as {
            enumerateAnswers?: (s: MState, c: any, pid: string) => unknown[];
            validateAnswer: (s: MState, c: any, a: unknown, pid: string) => true | string;
        };
        expect(typeof def.enumerateAnswers).toBe('function'); // authored, not generic
        const s = makeState({ battlefield: {
            player_1: [readyCreature('gut', 'gut_true_soul_zealot'), readyCreature('f1', 'grizzly_bears'),
                       { ...mtgCard('art', 'sol_ring'), counters: { tapped: false } }], player_2: [] } });
        const choice = { id: 'c', entityId: 'gut_true_soul_zealot_raid', counters: { source: 'gut', chooser: 'player_1' } };
        const answers = def.enumerateAnswers!(s, choice, 'player_1');
        // decline + f1 + art (Gut itself excluded).
        expect(answers).toContainEqual({ decline: true });
        expect(answers).toContainEqual({ sacrifice: 'f1' });
        expect(answers).toContainEqual({ sacrifice: 'art' });
        expect(answers.some(a => (a as any).sacrifice === 'gut')).toBe(false);
        const rejects = answers.map(a => def.validateAnswer(s, choice, a, 'player_1')).filter(v => v !== true);
        expect(rejects).toEqual([]);
    });
});
