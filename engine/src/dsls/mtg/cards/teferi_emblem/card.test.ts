// Per-card oracle test for the Teferi, Hero of Dominaria emblem.
// Oracle: "Whenever you draw a card, exile target permanent an opponent
// controls."
import { MState, mtgCard, readyCreature, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

/** A command-zone emblem for `owner`, plus its erase trigger row registered by
 *  hand (the documented hand-built-permanent convention). */
const seedEmblem = (s: MState, id: string, owner: string): MState => ({
    ...s,
    fields: { ...s.fields, command: { ...s.fields.command, [owner]: [...(s.fields.command[owner] || []), { ...mtgCard(id, 'teferi_emblem'), owner } as MtgCardInstance] } },
    effects: [...(s.effects ?? []), { instanceId: `erase_${id}`, sourceInstanceId: id, sourceTemplateId: 'teferi_emblem', kind: 'trigger', key: 'erase', order: 0 }],
});

/** player_1 casts Opt and keeps the top card → the draw that arms the emblem. */
const optDraw = (s: MState): MState => {
    let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt' }).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;      // Opt resolves → scry choice
    t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state; // keep → draw
    return drainStack(t);                                    // erase trigger resolves → aim choice
};

describe('Teferi emblem — draw-triggered exile of an opposing permanent', () => {
    it('minted by Teferi\'s −8, it exiles an opposing permanent on the next draw', () => {
        // The real registration path (mintEmblem → registerPrintedAbilities).
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('opt', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')], player_2: [] },
            battlefield: {
                player_1: [{ ...mtgCard('tef', 'teferi_hero_of_dominaria'), counters: { loyalty: 8, activations_loyalty: 0 } } as MtgCardInstance],
                player_2: [readyCreature('vic', 'grizzly_bears')],
            },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'chronomastery' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // −8 resolves → emblem minted
        expect(s.fields.command.player_1!.some(c => c.entityId === 'teferi_emblem')).toBe(true);

        s = optDraw(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('teferi_emblem_aim');
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'vic' } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.exile.player_2!.some(c => c.id === 'vic')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'vic')).toBe(false);
    });

    it('BATCHED: two emblems both fire off one draw — both trigger abilities resolve, no id collision', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('opt', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('v1', 'grizzly_bears'), readyCreature('v2', 'grizzly_bears')] },
        });
        s = seedEmblem(seedEmblem(s, 'temb1', 'player_1'), 'temb2', 'player_1');
        s = optDraw(s);
        // Each emblem's erase is its OWN triggered ability on the stack (CR 603.3),
        // so they resolve one at a time; answer each aim as it surfaces. If the two
        // firings shared a minted id (spec §4.1a), the second would collide/vanish.
        const seen: string[] = [];
        for (let i = 0; i < 4 && s.fields.pending_choices.some(c => c.entityId === 'teferi_emblem_aim'); i++) {
            const aim = s.fields.pending_choices.find(c => c.entityId === 'teferi_emblem_aim')!;
            const victim = s.fields.battlefield.player_2!.find(c => !seen.includes(c.id))!;
            seen.push(victim.id);
            const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: victim.id } });
            expect(res.error).toBeUndefined();
            s = drainStack(res.state);
        }
        expect(s.fields.exile.player_2!.map(c => c.id).sort()).toEqual(['v1', 'v2']); // both emblems fired
    });

    it('with no opposing permanent, the draw posts no choice (totality)', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('opt', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('mine', 'grizzly_bears')], player_2: [] },
        });
        s = seedEmblem(s, 'temb', 'player_1');
        s = optDraw(s);
        expect(s.fields.pending_choices).toHaveLength(0); // opponent controls nothing to exile
    });

    it('your OWN permanent is not a legal exile target', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('opt', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('mine', 'grizzly_bears')], player_2: [readyCreature('vic', 'grizzly_bears')] },
        });
        s = seedEmblem(s, 'temb', 'player_1');
        s = optDraw(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('teferi_emblem_aim');
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'mine' } }).error).toMatch(/not an opposing permanent/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'vic' } }).error).toBeUndefined();
    });

    it('only the emblem OWNER\'s draws arm it — an opponent\'s draw does nothing', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_2: 'U', player_1: '' },
            hand: { player_2: [mtgCard('opt', 'opt')], player_1: [] },
            deck: { player_2: [mtgCard('qd1', 'mountain'), mtgCard('qd2', 'mountain')], player_1: [] },
            battlefield: { player_1: [readyCreature('mine', 'grizzly_bears')], player_2: [] },
        });
        s = seedEmblem(s, 'temb', 'player_1'); // player_1 owns the emblem
        // player_2 (the opponent) draws off their own Opt.
        let t = act(s, 'CAST_SPELL', 'player_2', { cardId: 'opt' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'SUBMIT_CHOICE', 'player_2', { answer: { toBottom: false } }).state;
        t = drainStack(t);
        expect(t.fields.pending_choices.some(c => c.entityId === 'teferi_emblem_aim')).toBe(false);
        expect(t.fields.battlefield.player_1!.some(c => c.id === 'mine')).toBe(true);
    });
});
