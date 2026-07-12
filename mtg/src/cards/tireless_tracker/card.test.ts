// Per-card oracle test for Tireless Tracker. Oracle:
//   Landfall — Whenever a land you control enters, investigate.
//   Whenever you sacrifice a Clue, put a +1/+1 counter on this creature.
// Hand-built boards skip registerPrintedAbilities, so we seed the trigger rows
// (the scythecat idiom) and drive with PLAY_LAND / clue cracking.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const tracker = (id: string) =>
    ({ ...readyCreature(id, 'tireless_tracker') }) as MtgCardInstance;
const clue = (id: string, controller = 'player_1') =>
    ({ ...mtgCard(id, 'clue_token'), counters: { tapped: false, controller } }) as MtgCardInstance;
const row = (iid: string, src: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'tireless_tracker', kind: 'trigger' as const, key, order: 0 });
const plus1 = (s: MState, id: string, pid = 'player_1') =>
    (s.fields.battlefield[pid]!.find(c => c.id === id)!.counters?.plus1 as number | undefined) ?? 0;
const clues = (s: MState, pid = 'player_1') =>
    (s.fields.battlefield[pid] || []).filter(c => c.entityId === 'clue_token');

describe('Tireless Tracker — landfall investigate + sacrifice-a-Clue growth', () => {
    it('landfall: a land entering makes one Clue (single Tracker)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [tracker('trk')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), row('snoop', 'trk', 'snoop')] } as MState;
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' });
        expect(play.error).toBeUndefined();
        s = drainStack(play.state);
        expect(clues(s)).toHaveLength(1);
    });

    // BATCHED: two Trackers, one land enters → both fire investigate. The
    // stacked-mint uniq (fire index) must keep the two Clue tokens distinct.
    it('landfall BATCHED: two Trackers on one land ETB make two DISTINCT Clues', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [tracker('t1'), tracker('t2')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), row('s1', 't1', 'snoop'), row('s2', 't2', 'snoop')] } as MState;
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' });
        expect(play.error).toBeUndefined();
        s = drainStack(play.state);
        const cl = clues(s);
        expect(cl).toHaveLength(2);
        expect(new Set(cl.map(c => c.id)).size).toBe(2); // no id collision
    });

    // BATCHED: two Trackers, crack one Clue → both grow by one (one event, two
    // sources). The additive counter is reflexive/batch-safe.
    it('sacrificing a Clue BATCHED: cracking one Clue grows both Trackers by +1/+1', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
            battlefield: { player_1: [tracker('t1'), tracker('t2'), clue('cl')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), row('r1', 't1', 'trophies'), row('r2', 't2', 'trophies')] } as MState;
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cl', abilityKey: 'solve' });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(plus1(s, 't1')).toBe(1);
        expect(plus1(s, 't2')).toBe(1);
        expect(clues(s)).toHaveLength(0); // the Clue was sacrificed
    });

    it("does not grow when an OPPONENT sacrifices their own Clue (\"you sacrifice\")", () => {
        let s = makeState({
            floating: { player_1: '', player_2: 'CC' },
            deck: { player_1: [], player_2: [mtgCard('top', 'mountain')] },
            battlefield: { player_1: [tracker('t1')], player_2: [clue('cl', 'player_2')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), row('r1', 't1', 'trophies')] } as MState;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass priority to p2
        const res = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'cl', abilityKey: 'solve' });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(plus1(s, 't1')).toBe(0); // your Tracker unmoved
    });

    it('landfall does NOT fire off a non-land permanent entering', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            hand: { player_1: [mtgCard('sr', 'sol_ring')], player_2: [] },
            battlefield: { player_1: [tracker('trk')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), row('snoop', 'trk', 'snoop')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sr' });
        expect(cast.error).toBeUndefined();
        s = drainStack(act(act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state);
        expect(clues(s)).toHaveLength(0); // Sol Ring is not a land
    });
});
