// Per-card oracle test for Portal to Phyrexia. ETB: each opponent sacrifices
// three creatures of their choice (min(3, their creatures)); upkeep: reanimate a
// graveyard creature card under YOUR control with a permanent Phyrexian rider.
// Covers the sacrifice count/guard/validation, and the BATCHED upkeep — two
// Portals firing off ONE UPKEEP_BEGAN each reanimate a distinct creature (the
// stampTriggerTargets FIFO consume must not let both grab the same mint).
import { MState, mtgCard, makeState, readyCreature, act, passUntil, currentSubtypes, MtgCardInstance } from '../../tests/harness.js';

describe('Portal to Phyrexia — compleation ETB + upkeep reanimation', () => {
    const drive = (s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState => {
        for (let i = 0; i < 60; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc?.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } }
            if (s.fields.stack.length > 0) {
                const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            break;
        }
        return s;
    };

    // Answer a toll choice by sacrificing the chooser's first n creatures.
    const answerToll = (st: MState, pc: MtgCardInstance): MState | null => {
        if (pc.entityId !== 'portal_to_phyrexia_toll') return null;
        const chooser = pc.counters!.chooser as string;
        const n = pc.counters!.n as number;
        const ids = (st.fields.battlefield[chooser] || []).slice(0, n).map(c => c.id);
        return act(st, 'SUBMIT_CHOICE', chooser, { answer: { sacrifice: ids } }).state;
    };

    it('ETB: an opponent with 4 creatures sacrifices exactly three of their choice', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRRRRR' }, // {9}
            hand: { player_1: [mtgCard('portal', 'portal_to_phyrexia')] },
            battlefield: { player_1: [], player_2: ['c1', 'c2', 'c3', 'c4'].map(id => readyCreature(id, 'grizzly_bears')) },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'portal' });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, answerToll);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'portal')).toBe(true);
        expect(s.fields.battlefield.player_2!).toHaveLength(1); // c4 survives
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['c1', 'c2', 'c3']);
    });

    it('ETB: an opponent with only two creatures sacrifices both (min(3, creatures))', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRRRRR' },
            hand: { player_1: [mtgCard('portal', 'portal_to_phyrexia')] },
            battlefield: { player_1: [], player_2: [readyCreature('c1', 'grizzly_bears'), readyCreature('c2', 'llanowar_elves')] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'portal' });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, answerToll);
        expect(s.fields.battlefield.player_2 || []).toHaveLength(0); // both sacrificed
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['c1', 'c2']);
    });

    it('ETB: an opponent with no creatures is asked nothing (guard), and the artifact still resolves', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRRRRR' },
            hand: { player_1: [mtgCard('portal', 'portal_to_phyrexia')] },
            battlefield: { player_1: [], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'portal' });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, () => null);
        expect(s.fields.pending_choices.some(c => c.entityId === 'portal_to_phyrexia_toll')).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'portal')).toBe(true);
    });

    it('validate toll: rejects the wrong count, a duplicate, or a non-owned/non-creature id', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRRRRR' },
            hand: { player_1: [mtgCard('portal', 'portal_to_phyrexia')] },
            battlefield: { player_1: [], player_2: ['c1', 'c2', 'c3', 'c4'].map(id => readyCreature(id, 'grizzly_bears')) },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        // Drive to the toll choice, but do NOT answer it (leave it pending).
        s = drive(act(s, 'CAST_SPELL', 'player_1', { cardId: 'portal' }).state, () => null);
        const toll = s.fields.pending_choices.find(c => c.entityId === 'portal_to_phyrexia_toll')!;
        expect(toll.counters!.n).toBe(3);
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: ['c1', 'c2'] } }).error).toMatch(/distinct/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: ['c1', 'c1', 'c2'] } }).error).toMatch(/distinct/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: ['c1', 'c2', 'ghost'] } }).error).toMatch(/not a creature you control/i);
    });

    it('BATCHED upkeep: two Portals fire on one UPKEEP_BEGAN and reanimate two DISTINCT creatures, each made Phyrexian', () => {
        // Two harvest triggers, one event: each mints its own reanimate ability
        // (targetsPending) and posts its own pick. stampTriggerTargets consumes
        // the pending flag FIFO, so the two picks must stamp different mints —
        // both graveyard creatures come back, none lost to a shared-anchor grab.
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main2',
            battlefield: { player_1: [mtgCard('p1', 'portal_to_phyrexia'), mtgCard('p2', 'portal_to_phyrexia')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'grizzly_bears'), mtgCard('g2', 'llanowar_elves')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [mtgCard('e1', 'mountain'), mtgCard('e2', 'mountain')] },
        });
        const row = (src: string, order: number) => ({ instanceId: `harvest_${src}`, sourceInstanceId: src, sourceTemplateId: 'portal_to_phyrexia', kind: 'trigger', key: 'harvest', order });
        s = { ...s, effects: [...(s.effects ?? []), row('p1', 0), row('p2', 1)] } as MState;
        s = passUntil(s, 'upkeep', 'player_1');
        // Answer each pick with a still-in-graveyard creature card.
        const picks = ['g1', 'g2'];
        let pickIdx = 0;
        s = drive(s, (st, pc) => {
            if (pc.entityId !== 'portal_to_phyrexia_pick') return null;
            // pick whichever target is still in a graveyard (FIFO g1 then g2).
            const target = picks[pickIdx++]!;
            return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target } }).state;
        });
        const bf = s.fields.battlefield.player_1!.map(c => c.id);
        expect(bf).toEqual(expect.arrayContaining(['g1', 'g2'])); // both reanimated under p1's control
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'g1' || c.id === 'g2')).toBe(false); // neither left behind
        for (const id of ['g1', 'g2']) {
            const c = s.fields.battlefield.player_1!.find(x => x.id === id)!;
            expect(currentSubtypes(s, c)).toContain('Phyrexian'); // compleated rider
        }
    });

    it('upkeep guard: with no creature card in any graveyard, harvest does not fire', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main2',
            battlefield: { player_1: [mtgCard('p1', 'portal_to_phyrexia')], player_2: [] },
            graveyard: { player_1: [mtgCard('junk', 'lightning_bolt')], player_2: [] }, // instant, not a creature
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('e1', 'mountain')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), { instanceId: 'harvest_p1', sourceInstanceId: 'p1', sourceTemplateId: 'portal_to_phyrexia', kind: 'trigger', key: 'harvest', order: 0 }] } as MState;
        s = passUntil(s, 'upkeep', 'player_1');
        expect(s.fields.pending_choices.some(c => c.entityId === 'portal_to_phyrexia_pick')).toBe(false);
    });
});
