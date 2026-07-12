// Per-card oracle test for Parallax Wave. Shared driver + toolkit come from the
// MTG test harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, act, drainStack } from '../../tests/harness.js';

// A seeded trigger row (hand-built boards never run registerPrintedAbilities).
const trigRow = (waveId: string, key: string, order: number) =>
    ({ instanceId: `${key}_${waveId}`, sourceInstanceId: waveId, sourceTemplateId: 'parallax_wave', kind: 'trigger', key, order });

// Cross into `pid`'s upkeep, auto-answering routine crossing choices (bound).
const advanceToUpkeep = (s: MState, pid: string): MState => {
    for (let i = 0; i < 300; i++) {
        if (s.turnState.phaseId === 'upkeep' && s.turnState.activePlayerId === pid) return s;
        const pc = s.fields.pending_choices[0];
        if (pc?.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc?.entityId === 'cleanup_discard') {
            const chooser = pc.counters!.chooser as string, excess = pc.counters!.excess as number;
            const discard = (s.fields.hand[chooser] || []).slice(0, excess).map(c => c.id);
            const r = act(s, 'SUBMIT_CHOICE', chooser, { answer: { discard } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc?.entityId === 'declare_attackers') {
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { attackerIds: [] } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc?.entityId === 'declare_blockers') {
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { blocks: [] } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc) throw new Error(`unexpected pending choice '${pc.entityId}'`);
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error); s = r.state;
    }
    throw new Error(`advanceToUpkeep exceeded its bound (${pid})`);
};

describe('Parallax Wave — fading, the exile ability, and the return-on-leave', () => {
    it('Fading 5: enters with five fade counters (set as it enters)', () => {
        let s = makeState({
            floating: { player_1: 'WWWW' },
            hand: { player_1: [mtgCard('w', 'parallax_wave')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'w' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state); // resolve the spell + the enters-with-counters trigger
        const wave = s.fields.battlefield.player_1!.find(c => c.id === 'w')!;
        expect(wave).toBeDefined();
        expect(wave.counters?.fade).toBe(5);
    });

    it('BATCHED: two Waves each remove one fade counter on their controller\'s upkeep (no cross-write)', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main2',
            battlefield: { player_1: [
                { ...mtgCard('w1', 'parallax_wave'), counters: { fade: 3 }, owner: 'player_1' } as any,
                { ...mtgCard('w2', 'parallax_wave'), counters: { fade: 5 }, owner: 'player_1' } as any,
            ], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('w1', 'fade_out', 0), trigRow('w2', 'fade_out', 1)] } as MState;
        s = advanceToUpkeep(s, 'player_1');
        s = drainStack(s); // resolve both upkeep triggers off the stack
        const w1 = s.fields.battlefield.player_1!.find(c => c.id === 'w1')!;
        const w2 = s.fields.battlefield.player_1!.find(c => c.id === 'w2')!;
        expect(w1.counters?.fade).toBe(2); // each dropped exactly one, independently
        expect(w2.counters?.fade).toBe(4);
    });

    it('can\'t remove a fade counter (0 left) → sacrificed on upkeep; its prisoners return, others stay', () => {
        // w1 has 0 fade → sacrifices this upkeep. It holds two prisoners; a third
        // in exile is jailedBy a DIFFERENT wave (w9) and must NOT come back.
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main2',
            battlefield: { player_1: [{ ...mtgCard('w1', 'parallax_wave'), counters: { fade: 0 }, owner: 'player_1' } as any], player_2: [] },
            exile: {
                player_1: [{ ...readyCreature('mine', 'llanowar_elves'), owner: 'player_1', counters: { jailedBy: 'w1' } } as any],
                player_2: [
                    { ...readyCreature('theirs', 'llanowar_elves'), owner: 'player_2', counters: { jailedBy: 'w1' } } as any,
                    { ...readyCreature('other', 'llanowar_elves'), owner: 'player_2', counters: { jailedBy: 'w9' } } as any,
                ],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('w1', 'fade_out', 0), trigRow('w1', 'release', 1)] } as MState;
        s = advanceToUpkeep(s, 'player_1');
        s = drainStack(s);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'w1')).toBe(true); // sacrificed
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mine')).toBe(true); // returned
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'theirs')).toBe(true); // returned to owner
        expect(s.fields.exile.player_2!.some(c => c.id === 'other')).toBe(true); // a different wave's prisoner stays
    });

    it('activated ability: remove a fade counter, exile target creature and stamp jailedBy', () => {
        let s = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('w1', 'parallax_wave'), counters: { fade: 3 }, owner: 'player_1' } as any],
                player_2: [readyCreature('bear', 'llanowar_elves')],
            },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w1', abilityKey: 'wave', targets: ['bear'] });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        const wave = s.fields.battlefield.player_1!.find(c => c.id === 'w1')!;
        expect(wave.counters?.fade).toBe(2); // the counter is the cost — paid at activation
        s = drainStack(s); // ability resolves → exile
        expect(s.fields.exile.player_2!.some(c => c.id === 'bear')).toBe(true);
        const bear = s.fields.exile.player_2!.find(c => c.id === 'bear')!;
        expect(bear.counters?.jailedBy).toBe('w1');
    });

    it('totality: the ability is illegal with no fade counter and rejects a non-creature target', () => {
        // No fade counters → the removeSourceCounter cost cannot be paid.
        const zero = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('w1', 'parallax_wave'), counters: { fade: 0 }, owner: 'player_1' } as any],
                player_2: [readyCreature('bear', 'llanowar_elves')],
            },
        });
        expect(act(zero, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w1', abilityKey: 'wave', targets: ['bear'] }).error).toBeDefined();
        // A fade counter present, but the target isn't a creature on the battlefield.
        const withFade = makeState({
            battlefield: { player_1: [{ ...mtgCard('w1', 'parallax_wave'), counters: { fade: 2 }, owner: 'player_1' } as any], player_2: [] },
        });
        expect(act(withFade, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w1', abilityKey: 'wave', targets: ['nope'] }).error).toBeDefined();
    });
});
