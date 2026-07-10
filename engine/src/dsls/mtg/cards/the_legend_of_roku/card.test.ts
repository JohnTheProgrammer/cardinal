// Per-card oracle test for The Legend of Roku (Saga), co-located with card.ts.
// Chapters: I — exile top three cards; you may play them until the end of your
// next turn. II — add one mana of any color. III — exile this Saga, then return
// it transformed (Avatar Roku).
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

describe('The Legend of Roku — Saga chapters', () => {
    const progressRow = (src: string) =>
        ({ instanceId: `sp_${src}`, sourceInstanceId: src, sourceTemplateId: 'the_legend_of_roku', kind: 'trigger', key: 'saga_progress', order: 0 });

    // Cross turns to the controller's (player_1) next main1, answering the
    // chapter-II attune choice and any incidental turn-based choices en route.
    const advanceToMyMain1 = (s: MState, onChoice?: (st: MState, pc: MtgCardInstance) => MState | null): MState => {
        for (let i = 0; i < 300; i++) {
            if (s.turnState.phaseId === 'main1' && s.turnState.activePlayerId === 'player_1') {
                // We're at the target phase, but the MAIN1_BEGAN saga trigger is
                // still on the stack — drain it (and answer its attune choice).
                return drainStack(s, onChoice ? (st, pc) => onChoice(st, pc) : undefined);
            }
            const pc = s.fields.pending_choices[0];
            if (pc) {
                if (onChoice) { const next = onChoice(s, pc); if (next) { s = next; continue; } }
                if (pc.entityId === 'order_triggers') {
                    const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                    s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                    continue;
                }
                if (pc.entityId === 'cleanup_discard') {
                    const chooser = pc.counters!.chooser as string; const excess = pc.counters!.excess as number;
                    const discard = (s.fields.hand[chooser] || []).slice(0, excess).map(c => c.id);
                    s = act(s, 'SUBMIT_CHOICE', chooser, { answer: { discard } }).state; continue;
                }
                if (pc.entityId === 'declare_attackers') { s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { attackerIds: [] } }).state; continue; }
                if (pc.entityId === 'declare_blockers') { s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { blocks: [] } }).state; continue; }
                throw new Error(`unexpected pending choice ${pc.entityId}`);
            }
            const res = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (res.error) throw new Error(res.error);
            s = res.state;
        }
        throw new Error('never reached player_1 main1');
    };

    it('Chapter I: cast exiles the top three and stamps them impulse-playable', () => {
        let s = makeState({
            floating: { player_1: 'CCRR', player_2: '' },
            deck: { player_1: ['d1', 'd2', 'd3', 'd4', 'd5'].map(id => mtgCard(id, 'island')), player_2: [] },
            hand: { player_1: [mtgCard('saga', 'the_legend_of_roku')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'saga' });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → onto battlefield, chapter-I trigger onto stack
        s = drainStack(s);
        const saga = s.fields.battlefield.player_1!.find(c => c.id === 'saga')!;
        expect(saga.counters!.lore).toBe(1);
        const exiled = s.fields.exile.player_1!;
        expect(exiled.map(c => c.id).sort()).toEqual(['d1', 'd2', 'd3']);
        for (const c of exiled) {
            expect(c.counters!.impulsePlayableBy).toBe('player_1');
            expect(c.counters!.impulseTurn).toBe(s.turnState.turnNumber + 2); // "until end of your NEXT turn"
        }
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['d4', 'd5']);
    });

    it('Chapter II: adds one mana of the chosen color; rejects an illegal color', () => {
        // Seed a lore-1 Saga on the battlefield with its progress trigger, then
        // cross into p1's next main1 → lore 2 → the attune choice.
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main2',
            deck: {
                player_1: Array.from({ length: 6 }, (_, i) => mtgCard(`d${i}`, 'island')),
                player_2: Array.from({ length: 6 }, (_, i) => mtgCard(`q${i}`, 'island')),
            },
            battlefield: { player_1: [{ ...mtgCard('saga', 'the_legend_of_roku'), counters: { lore: 1 } } as MtgCardInstance], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), progressRow('saga')] } as MState;
        // First reach the pending attune choice, verifying an illegal color is rejected.
        let reached: MState | null = null;
        s = advanceToMyMain1(s, (st, pc) => {
            if (pc.entityId === 'the_legend_of_roku_attune') {
                if (!reached) {
                    reached = st;
                    expect(act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { color: 'Z' } }).error).toMatch(/W\|U\|B\|R\|G/);
                }
                return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { color: 'G' } }).state;
            }
            return null;
        });
        expect(reached).not.toBeNull();
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'saga')!.counters!.lore).toBe(2);
        expect(s.counters.floating_mana.player_1).toContain('G');
    });

    it('Chapter III: exiles the Saga and returns it transformed into Avatar Roku', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main2',
            deck: {
                player_1: Array.from({ length: 6 }, (_, i) => mtgCard(`d${i}`, 'island')),
                player_2: Array.from({ length: 6 }, (_, i) => mtgCard(`q${i}`, 'island')),
            },
            battlefield: { player_1: [{ ...mtgCard('saga', 'the_legend_of_roku'), counters: { lore: 2 } } as MtgCardInstance], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), progressRow('saga')] } as MState;
        s = advanceToMyMain1(s);
        const perm = s.fields.battlefield.player_1!.find(c => c.id === 'saga');
        expect(perm).toBeDefined();
        expect(perm!.entityId).toBe('avatar_roku'); // transformed (same id, new face)
        expect(perm!.types).toContain('creature');
    });
});
