// Per-card oracle test for Flickerwisp — Flying; "When this creature enters,
// exile another target permanent. Return that card to the battlefield under its
// owner's control at the beginning of the next end step."
import { MState, mtgCard, makeState, readyCreature, act, drainStack, passUntil, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

// Cast Flickerwisp (1WW) and let it resolve onto the battlefield; the blink
// trigger then posts the `pick` choice.
const resolveEnter = (s: MState) => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fw' });
    expect(cast.error).toBeUndefined();
    let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → PERMANENT_ENTERED → pick choice
    return t;
};
const answerPick = (target: string) => (s: MState, pc: MtgCardInstance) =>
    pc.entityId === 'flickerwisp_pick' ? act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target } }).state : null;

describe('Flickerwisp', () => {
    it('static: it has flying on the battlefield', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('fw', 'flickerwisp')], player_2: [] } });
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'fw')!, 'flying')).toBe(true);
    });

    it('ETB exiles a target permanent, which RETURNS under its owner\'s control at the next end step', () => {
        let s = makeState({
            floating: { player_1: '1WW', player_2: '' },
            hand: { player_1: [mtgCard('fw', 'flickerwisp')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        s = resolveEnter(s);
        s = drainStack(s, answerPick('foe'));
        // Exiled now, off the battlefield.
        expect(s.fields.exile.player_2!.some(c => c.id === 'foe')).toBe(true);
        expect((s.fields.battlefield.player_2 || []).some(c => c.id === 'foe')).toBe(false);

        // Advance to this turn's end step → it returns to the OWNER (player_2).
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'foe')).toBe(true); // back on the battlefield
        expect((s.fields.exile.player_2 || []).some(c => c.id === 'foe')).toBe(false);
        // A fresh object: summoning sick again.
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'foe')!.counters!.summoningSickness).toBe(true);
    });

    it('"another target permanent": it cannot target itself', () => {
        let s = makeState({
            floating: { player_1: '1WW', player_2: '' },
            hand: { player_1: [mtgCard('fw', 'flickerwisp')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        s = resolveEnter(s);
        // pick choice pending; Flickerwisp itself is the only permanent — targeting it is illegal.
        const pc = s.fields.pending_choices.find(c => c.entityId === 'flickerwisp_pick');
        if (pc) {
            expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'fw' } }).error).toMatch(/ANOTHER/i);
        } else {
            // No other permanent → trigger correctly declined to post a choice.
            expect(s.fields.pending_choices).toHaveLength(0);
        }
    });

    it('EMPTY UNIVERSE (totality): entering with no OTHER permanent posts no choice', () => {
        let s = makeState({
            floating: { player_1: '1WW', player_2: '' },
            hand: { player_1: [mtgCard('fw', 'flickerwisp')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        s = resolveEnter(s);
        s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0);                      // no legal target → silent
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'fw')).toBe(true);
    });

    it('BATCHED: two exiled cards both return on ONE END_STEP_BEGAN', () => {
        // Two permanents already blinked (in exile with their own return_home
        // delayed triggers). One end step → both return in the same batch: no id
        // collision, neither dropped.
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main2',
            battlefield: { player_1: [readyCreature('anchor', 'grizzly_bears')], player_2: [] },
            exile: {
                player_1: [{ ...mtgCard('a', 'grizzly_bears'), owner: 'player_1' } as MtgCardInstance],
                player_2: [{ ...mtgCard('b', 'grizzly_bears'), owner: 'player_2' } as MtgCardInstance],
            },
        });
        s = {
            ...s,
            effects: [
                ...(s.effects ?? []),
                { instanceId: 'flick_return_a', sourceInstanceId: 'a', sourceTemplateId: 'flickerwisp', kind: 'trigger', key: 'return_home', order: 0 },
                { instanceId: 'flick_return_b', sourceInstanceId: 'b', sourceTemplateId: 'flickerwisp', kind: 'trigger', key: 'return_home', order: 1 },
            ],
        } as MState;
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'a')).toBe(true); // returned to owner p1
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'b')).toBe(true); // returned to owner p2
        expect((s.fields.exile.player_1 || [])).toHaveLength(0);
        expect((s.fields.exile.player_2 || [])).toHaveLength(0);
    });
});
