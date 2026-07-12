// Per-card oracle test for Phlage, Titan of Fire's Fury. Shared driver + toolkit
// come from the MTG test harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, calculateToughness } from '../../tests/harness.js';

const helixRow = (id: string) =>
    ({ instanceId: `helix_${id}`, sourceInstanceId: id, sourceTemplateId: 'phlage', kind: 'trigger', key: 'helix', order: 0 });

// drainStack, answering Phlage's "aim" damage choice with a fixed target.
const answerAim = (target: string) => (s: MState, pc: any): MState | null =>
    pc.entityId?.includes('aim')
        ? act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target } }).state
        : null;

// Resolve the stack until the aim choice is pending (bound), without answering.
const untilAim = (s: MState): MState => {
    for (let i = 0; i < 30; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc?.entityId?.includes('aim')) return s;
        if (pc?.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
            continue;
        }
        if (pc) throw new Error(`unexpected pending choice '${pc.entityId}'`);
        if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
        throw new Error('reached empty stack without an aim choice');
    }
    throw new Error('untilAim exceeded its bound');
};

describe('Phlage, Titan of Fire\'s Fury — the enter/attack bolt, gain life, and escape', () => {
    it('BATCHED entry (cast from hand): the bolt AND the "sacrifice unless escaped" both fire from one entry', () => {
        // One PERMANENT_ENTERED → two triggers (helix + escape_or_die), each
        // minting distinct stack objects (uniq discipline). Cast for the printed
        // cost (not escaped) → the bolt lands, life is gained, then it sacrifices.
        let s = makeState({
            floating: { player_1: 'RWC' }, // {1}{R}{W}
            hand: { player_1: [mtgCard('ph', 'phlage')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ph' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, answerAim('player_2'));
        expect(s.counters.health.player_2).toBe(17); // 3 damage
        expect(s.counters.health.player_1).toBe(23); // gained 3
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ph')).toBe(true); // sacrificed (not escaped)
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ph')).toBe(false);
    });

    it('escaped from the graveyard: it stays (no sacrifice) and still bolts + gains life', () => {
        let s = makeState({
            floating: { player_1: 'RRWW' },
            graveyard: { player_1: [mtgCard('ph', 'phlage'), ...Array.from({ length: 5 }, (_, i) => mtgCard(`f${i}`, 'shock'))] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'ph', method: 'escape',
            payment: { exileFromGraveyard: ['f0', 'f1', 'f2', 'f3', 'f4'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.exile.player_1!).toHaveLength(5); // five others exiled as the cost
        s = drainStack(s, answerAim('player_2'));
        expect(s.counters.health.player_2).toBe(17);
        expect(s.counters.health.player_1).toBe(23);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ph')).toBe(true); // escaped → survives
    });

    it('attack trigger: attacking bolts any target and gains 3 life', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('ph', 'phlage')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), helixRow('ph')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['ph']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state, answerAim('player_2'));
        expect(s.counters.health.player_1).toBe(23); // +3 life from the attack bolt
        expect(s.counters.health.player_2).toBeLessThanOrEqual(17); // bolted (combat may add more)
    });

    it('the bolt can kill a creature; a player is always a legal target (totality)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('ph', 'phlage')],
                player_2: [{ ...readyCreature('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } } as any],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), helixRow('ph')] } as MState;
        s = untilAim(declareAttackers(s, 'player_1', ['ph']).state);
        // Illegal target (a land / nonexistent) is rejected; a creature and a player are legal.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'nope' } }).error).toBeDefined();
        const hit = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } });
        expect(hit.error).toBeUndefined();
        s = drainStack(hit.state);
        // 2/2 Bear took 3 → dead.
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
    });
});
