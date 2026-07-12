// Per-card oracle test for Phyrexian Dragon Engine. Complements the central
// wave-10g graveyard-ability coverage: this file drives the reborn wheel's
// decline arm, the from-graveyard vs from-hand provenance gate, and the BATCHED
// end-step self-exile (two unearthed engines, one END_STEP_BEGAN). Shared driver
// comes from the harness barrel.
import { MState, mtgCard, makeState, readyCreature, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

describe('Phyrexian Dragon Engine — reborn wheel + unearth self-exile', () => {
    // Resolve the stack, answering order_triggers (identity) and delegating any
    // other pending choice to onChoice (null ⇒ leave it, fall through).
    const drive = (s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState => {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'order_triggers') {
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

    const answerWheel = (go: boolean) => (st: MState, pc: MtgCardInstance) =>
        pc.entityId === 'phyrexian_dragon_engine_wheel'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { go } }).state : null;

    it('reborn (enter from graveyard via Unearth): discards hand, then draws three', () => {
        let s = makeState({
            floating: { player_1: 'RRRRR' },
            hand: { player_1: [mtgCard('junk', 'shock')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'forest'), mtgCard('d3', 'mountain'), mtgCard('d4', 'island')] },
            graveyard: { player_1: [mtgCard('pde', 'phyrexian_dragon_engine')] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'pde', abilityKey: 'unearth', payment: {} });
        expect(res.error).toBeUndefined();
        s = drive(res.state, answerWheel(true));
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'pde')).toBe(true);
        expect((s.fields.hand.player_1 || []).map(c => c.id).sort()).toEqual(['d1', 'd2', 'd3']); // junk discarded, drew 3
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'junk')).toBe(true);
    });

    it('reborn DECLINE (go:false): keeps the hand, draws nothing', () => {
        let s = makeState({
            floating: { player_1: 'RRRRR' },
            hand: { player_1: [mtgCard('junk', 'shock')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'forest'), mtgCard('d3', 'mountain')] },
            graveyard: { player_1: [mtgCard('pde', 'phyrexian_dragon_engine')] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'pde', abilityKey: 'unearth', payment: {} });
        expect(res.error).toBeUndefined();
        s = drive(res.state, answerWheel(false));
        expect((s.fields.hand.player_1 || []).map(c => c.id)).toEqual(['junk']); // untouched
        expect(s.fields.deck.player_1 || []).toHaveLength(3); // no draw
    });

    it('reborn stays silent when it enters from HAND (not the graveyard)', () => {
        let s = makeState({
            floating: { player_1: 'RRR' },
            hand: { player_1: [mtgCard('pde', 'phyrexian_dragon_engine')] },
            deck: { player_1: [mtgCard('d1', 'island')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pde' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'pde')).toBe(true);
        expect(s.fields.pending_choices.some(c => c.entityId === 'phyrexian_dragon_engine_wheel')).toBe(false);
        expect((s.fields.deck.player_1 || []).some(c => c.id === 'd1')).toBe(true); // no wheel draw
        expect(s.fields.hand.player_1 || []).toHaveLength(0);
    });

    it('wheel with an EMPTY hand still draws three (discards zero)', () => {
        let s = makeState({
            floating: { player_1: 'RRRRR' },
            hand: { player_1: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'forest'), mtgCard('d3', 'mountain'), mtgCard('d4', 'island')] },
            graveyard: { player_1: [mtgCard('pde', 'phyrexian_dragon_engine')] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'pde', abilityKey: 'unearth', payment: {} });
        expect(res.error).toBeUndefined();
        s = drive(res.state, answerWheel(true));
        expect(s.fields.hand.player_1 || []).toHaveLength(3);
        expect(s.fields.graveyard.player_1 || []).toHaveLength(0); // nothing to discard
    });

    it('BATCHED: two unearthed engines both self-exile on one END_STEP_BEGAN (rows keyed by source, no collision)', () => {
        // The unearth_exile row is anchored to its OWN sourceInstanceId, so two
        // engines' end-step triggers must each grab their own row — not both the
        // first. Seed both rows and cross one end step.
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: { player_1: [readyCreature('e1', 'phyrexian_dragon_engine'), readyCreature('e2', 'phyrexian_dragon_engine')], player_2: [] },
        });
        const row = (src: string) => ({ instanceId: `unearth_exile_${src}`, sourceInstanceId: src, sourceTemplateId: 'phyrexian_dragon_engine', kind: 'trigger', key: 'unearth_exile', order: 0 });
        s = { ...s, effects: [...(s.effects ?? []), row('e1'), row('e2')] } as MState;
        s = passUntil(s, 'end');
        s = drive(s, () => null);
        expect(s.fields.exile.player_1!.some(c => c.id === 'e1')).toBe(true);
        expect(s.fields.exile.player_1!.some(c => c.id === 'e2')).toBe(true);
        expect(s.fields.battlefield.player_1 || []).toHaveLength(0); // both left
        expect((s.effects ?? []).filter(e => e.key === 'unearth_exile')).toHaveLength(0); // both rows retired
    });
});
