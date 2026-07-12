// Per-card oracle test for Cori-Steel Cutter. Shared driver + toolkit come
// from the MTG test harness (see src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

// Register the equipment's static boost + flurry trigger by hand (a hand-placed
// permanent skips the entry pipeline that would register them in a real game).
const withCutterRows = (s: MState, cutterId = 'cutter'): MState => ({
    ...s,
    effects: [
        ...(s.effects ?? []),
        { instanceId: `${cutterId}_boost`, sourceInstanceId: cutterId, sourceTemplateId: 'cori_steel_cutter', kind: 'modifier', key: 'equipped_boost', order: 0 },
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

describe('Cori-Steel Cutter', () => {
    it('Equip {1}{R}: equipped creature gets +1/+1, trample, and haste', () => {
        let s = makeState({
            floating: { player_1: 'CR', player_2: '' },
            battlefield: { player_1: [artifact('cutter', 'cori_steel_cutter'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = withCutterRows(s);
        const eq = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cutter', abilityKey: 'equip', targets: ['bear'] });
        expect(eq.error).toBeUndefined();
        s = resolveStack(eq.state);
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cutter')!.counters?.attachedTo).toBe('bear');
        expect(calculatePower(s, bear)).toBe(3);   // 2 +1
        expect(calculateToughness(s, bear)).toBe(3); // 2 +1
        expect(hasKeyword(s, bear, 'trample')).toBe(true);
        expect(hasKeyword(s, bear, 'haste')).toBe(true);
    });

    it('Flurry: the second spell each turn makes a 1/1 Monk and offers to attach the Equipment', () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock')], player_2: [] },
            battlefield: { player_1: [artifact('cutter', 'cori_steel_cutter')], player_2: [] },
        });
        s = withCutterRows(s);
        // First spell: no Flurry.
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] }).state);
        expect(s.counters.spells_cast_this_turn.player_1).toBe(1);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'monk_prowess_token')).toBe(false);

        // Second spell: Flurry fires → Monk token + attach choice.
        const cast2 = act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['player_2'] });
        expect(cast2.error).toBeUndefined();
        s = resolveStack(cast2.state);
        expect(s.fields.pending_choices[0]?.entityId).toBe('cori_steel_cutter_attach');
        const monk = s.fields.battlefield.player_1!.find(c => c.entityId === 'monk_prowess_token')!;
        expect(monk).toBeDefined();
        // Accept the attach.
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { attach: true } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cutter')!.counters?.attachedTo).toBe(monk.id);
    });

    it('Flurry decline arm: the Monk still enters but the Equipment stays where it was', () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock')], player_2: [] },
            battlefield: { player_1: [artifact('cutter', 'cori_steel_cutter')], player_2: [] },
        });
        s = withCutterRows(s);
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] }).state);
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['player_2'] }).state);
        expect(s.fields.pending_choices[0]?.entityId).toBe('cori_steel_cutter_attach');
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { attach: false } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'monk_prowess_token')).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cutter')!.counters?.attachedTo ?? '').toBe(''); // not attached
    });

    it('Flurry does not fire on the third spell (only the second)', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRR', player_2: '' },
            hand: { player_1: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock'), mtgCard('s3', 'shock')], player_2: [] },
            battlefield: { player_1: [artifact('cutter', 'cori_steel_cutter')], player_2: [] },
        });
        s = withCutterRows(s);
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] }).state);
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['player_2'] }).state);
        // Decline the second-spell attach so the third cast can proceed cleanly.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { attach: false } }).state;
        const beforeTokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'monk_prowess_token').length;
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's3', targets: ['player_2'] }).state);
        expect(s.counters.spells_cast_this_turn.player_1).toBe(3);
        // No new attach choice, no new Monk from the third cast.
        expect(s.fields.pending_choices.some(c => c.entityId === 'cori_steel_cutter_attach')).toBe(false);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'monk_prowess_token').length).toBe(beforeTokens);
    });

    it('BATCHED: two Cori-Steel Cutters each fire Flurry on the same second spell → two Monks, two attach choices', () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock')], player_2: [] },
            battlefield: { player_1: [artifact('cutterA', 'cori_steel_cutter'), artifact('cutterB', 'cori_steel_cutter')], player_2: [] },
        });
        s = withCutterRows(withCutterRows(s, 'cutterA'), 'cutterB');
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] }).state);
        // The second spell fires BOTH Flurry triggers off one SPELL_CAST event.
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['player_2'] }).state);
        // drainStack auto-orders the two simultaneous triggers; we accept each
        // attach choice as it's posted (distinct choice ids, no collision).
        let attachChoices = 0;
        s = drainStack(s, (st, pc) => {
            if (pc.entityId !== 'cori_steel_cutter_attach') return null;
            attachChoices++;
            const r = act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { attach: true } });
            if (r.error) throw new Error(r.error);
            return r.state;
        });
        expect(attachChoices).toBe(2); // two distinct attach choices, no id collision
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'monk_prowess_token').length).toBe(2); // two Monks
    });
});
