// Per-card oracle test for Orcish Bowmasters. Shared driver + toolkit come from
// the MTG test harness barrel.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, currentSubtypes } from '../../tests/harness.js';

// The printed `volley` trigger row registerPrintedAbilities would add on entry —
// seeded manually for hand-built boards (see abhorrent_oculus trigRow).
const volleyRow = (src: string) =>
    ({ instanceId: `volley_${src}`, sourceInstanceId: src, sourceTemplateId: 'orcish_bowmasters', kind: 'trigger', key: 'volley', order: 0 });

// Pass priority to resolve the volley trigger(s) off the stack, answering each
// aim choice at `target`; volley_hit abilities resolve in turn. Bounded via
// drainStack. Returns once the stack + choices are empty.
const answerAimAt = (s: MState, chooser: string, target: string): MState =>
    drainStack(s, (st, pc) => {
        if (pc.entityId === 'orcish_bowmasters_aim') {
            const r = act(st, 'SUBMIT_CHOICE', chooser, { answer: { target } });
            if (r.error) throw new Error(r.error);
            return r.state;
        }
        return null;
    });

// Pass priority (auto-answering order_triggers) until the first aim choice is
// pending — the trigger resolves off the stack and posts its target choice.
const driveToAim = (s: MState): MState =>
    drainStack(s, (_st, pc) => (pc.entityId === 'orcish_bowmasters_aim' ? null : null));

describe('Orcish Bowmasters — ETB + opponent-draw ping and amass', () => {
    it('ETB (flash): deals 1 to the chosen target, then amass Orcs 1 (fresh Army token)', () => {
        let s = makeState({
            floating: { player_1: 'BB' },
            hand: { player_1: [mtgCard('ob', 'orcish_bowmasters')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ob' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto battlefield → ETB trigger on stack
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ob')).toBe(true);
        s = answerAimAt(s, 'player_1', 'player_2');
        expect(s.counters.health.player_2).toBe(19); // 1 damage
        // Amass Orcs 1: a fresh 0/0 Army token with a +1/+1 counter.
        const army = s.fields.battlefield.player_1!.find(c => currentSubtypes(s, c).includes('Army'));
        expect(army).toBeDefined();
        expect(army!.counters!.plus1).toBe(1);
    });

    it('fires when an OPPONENT draws outside their draw step', () => {
        // p1 controls Bowmasters. p2 casts Opt during p1's turn → p2 draws → fires.
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            floating: { player_1: '', player_2: 'U' },
            hand: { player_2: [mtgCard('opt', 'opt')] },
            deck: { player_1: [mtgCard('p1d', 'island')], player_2: [mtgCard('p2d', 'mountain'), mtgCard('p2e', 'mountain')] },
            battlefield: { player_1: [readyCreature('ob', 'orcish_bowmasters')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), volleyRow('ob')] } as MState;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass to p2
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'opt' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // opt resolves → scry choice
        expect(s.fields.pending_choices[0]!.entityId).toBe('opt_scry');
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { toBottom: false } }).state; // p2 draws → volley on stack
        expect(s.fields.stack.length).toBeGreaterThan(0); // trigger routed onto the stack
        s = answerAimAt(s, 'player_1', 'player_2');
        expect(s.counters.health.player_2).toBe(19);
    });

    it("does NOT fire on the controller's own draw", () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            floating: { player_1: 'U' },
            hand: { player_1: [mtgCard('opt', 'opt')] },
            deck: { player_1: [mtgCard('p1d', 'island'), mtgCard('p1e', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('ob', 'orcish_bowmasters')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), volleyRow('ob')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // opt resolves → scry
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state; // p1 draws own
        s = driveToAim(s); // nothing to resolve
        expect(s.fields.pending_choices.some(c => c.entityId === 'orcish_bowmasters_aim')).toBe(false);
        expect(s.counters.health.player_2).toBe(20);
    });

    it('BATCHED: two Bowmasters, one qualifying opponent draw → two independent pings + two amasses (no id collision)', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            floating: { player_1: '', player_2: 'U' },
            hand: { player_2: [mtgCard('opt', 'opt')] },
            deck: { player_1: [], player_2: [mtgCard('p2d', 'mountain'), mtgCard('p2e', 'mountain')] },
            battlefield: { player_1: [readyCreature('ob1', 'orcish_bowmasters'), readyCreature('ob2', 'orcish_bowmasters')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), volleyRow('ob1'), volleyRow('ob2')] } as MState;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'opt' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { toBottom: false } }).state; // one draw → both triggers
        // Two same-controller triggers batch through order_triggers / the stack.
        expect(s.fields.pending_choices.length + s.fields.stack.length).toBeGreaterThan(0);
        s = answerAimAt(s, 'player_1', 'player_2');
        expect(s.counters.health.player_2).toBe(18); // 1 + 1 — both resolved distinctly
        // One Army token accreted both amass +1/+1s (2nd amass adds to the 1st).
        const army = s.fields.battlefield.player_1!.find(c => currentSubtypes(s, c).includes('Army'));
        expect(army!.counters!.plus1).toBe(2);
    });

    it("first draw in the opponent's own draw step is EXCLUDED (no ping crossing into p2's turn)", () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'end',
            deck: { player_1: [mtgCard('p1d', 'island')], player_2: [mtgCard('p2d', 'mountain'), mtgCard('p2e', 'mountain')] },
            battlefield: { player_1: [readyCreature('ob', 'orcish_bowmasters')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), volleyRow('ob')] } as MState;
        for (let i = 0; i < 60; i++) {
            if (s.turnState.activePlayerId === 'player_2' && s.turnState.phaseId === 'main1') break;
            const pc = s.fields.pending_choices[0];
            expect(pc?.entityId).not.toBe('orcish_bowmasters_aim'); // p2's first draw never pings
            if (pc?.entityId === 'cleanup_discard') {
                const chooser = pc.counters!.chooser as string;
                const excess = pc.counters!.excess as number;
                const discard = (s.fields.hand[chooser] || []).slice(0, excess).map(c => c.id);
                s = act(s, 'SUBMIT_CHOICE', chooser, { answer: { discard } }).state; continue;
            }
            if (pc?.entityId === 'declare_attackers') { s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { attackerIds: [] } }).state; continue; }
            if (pc?.entityId === 'declare_blockers') { s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { blocks: [] } }).state; continue; }
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        expect(s.turnState.activePlayerId).toBe('player_2');
        expect(s.counters.health.player_2).toBe(20); // never pinged itself
    });

    it('aim choice rejects an illegal target but a player is always legal (totality)', () => {
        let s = makeState({
            floating: { player_1: 'BB' },
            hand: { player_1: [mtgCard('ob', 'orcish_bowmasters')] },
            deck: { player_1: [mtgCard('gc', 'island')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ob' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = driveToAim(s); // resolve the ETB trigger to post the aim choice
        const aim = s.fields.pending_choices.find(c => c.entityId === 'orcish_bowmasters_aim')!;
        expect(aim).toBeDefined();
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'gc' } }); // a library card
        expect(bad.error).toBeDefined();
        const good = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } });
        expect(good.error).toBeUndefined();
    });
});
