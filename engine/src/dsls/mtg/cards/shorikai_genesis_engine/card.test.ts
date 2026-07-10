// Per-card oracle test for Shorikai, Genesis Engine. Shared driver + toolkit
// come from the MTG test harness (src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, isCreatureNow, MtgCardInstance } from '../../tests/harness.js';

const vehicle = (id: string) =>
    ({ ...mtgCard(id, 'shorikai_genesis_engine'), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;

describe('Shorikai, Genesis Engine', () => {
    it('engine: {1},{T} draws two, mints a Pilot, then posts the discard choice', () => {
        let s = makeState({
            floating: { player_1: 'WW', player_2: '' },
            hand: { player_1: [], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [vehicle('shk')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'shk', abilityKey: 'engine' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state); // ability resolves → draw 2 + Pilot, then stash choice pends
        expect(s.fields.hand.player_1).toHaveLength(2);                                          // drew two
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'pilot_token')).toBe(true); // Pilot minted
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'shk')!.counters!.tapped).toBe(true); // {T} paid
        const stash = s.fields.pending_choices.find(c => c.entityId === 'shorikai_genesis_engine_stash');
        expect(stash).toBeDefined();
        const disc = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: s.fields.hand.player_1![0]!.id } });
        expect(disc.error).toBeUndefined();
        expect(disc.state.fields.hand.player_1).toHaveLength(1); // net +1 card (draw 2, discard 1)
    });

    // The discard choice is always satisfiable (you just drew two, so the hand
    // is non-empty), but it must reject a card that isn't in hand — poster honesty.
    it('engine: the discard choice rejects a card that is not in hand', () => {
        let s = makeState({
            floating: { player_1: 'WW', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [vehicle('shk')], player_2: [] },
        });
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'shk', abilityKey: 'engine' }).state);
        const stash = s.fields.pending_choices.find(c => c.entityId === 'shorikai_genesis_engine_stash');
        expect(stash).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: 'not_in_hand' } }).error).toBeTruthy();
        // A real hand card is accepted.
        const ok = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: s.fields.hand.player_1![0]!.id } });
        expect(ok.error).toBeUndefined();
    });

    // Shorikai is a Legendary artifact — you can never control two, so there is
    // no sibling-firing batch for the Pilot mint. This guards the single-mint
    // path instead: exactly one Pilot, a fresh id, and the draw-2 counter lands.
    it('engine: a single activation mints exactly one Pilot with a fresh id', () => {
        let s = makeState({
            floating: { player_1: 'WW', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [vehicle('shk')], player_2: [] },
        });
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'shk', abilityKey: 'engine' }).state);
        const pilots = s.fields.battlefield.player_1!.filter(c => c.entityId === 'pilot_token');
        expect(pilots).toHaveLength(1);
        expect(pilots[0]!.id).not.toBe('shk');
    });

    it('crew 8: tapping creatures with total power ≥ 8 makes Shorikai a creature', () => {
        let s = makeState({
            battlefield: { player_1: [vehicle('shk'),
                readyCreature('b1', 'grizzly_bears'), readyCreature('b2', 'grizzly_bears'),
                readyCreature('b3', 'grizzly_bears'), readyCreature('b4', 'grizzly_bears')], player_2: [] },
        });
        expect(isCreatureNow(s, s.fields.battlefield.player_1!.find(c => c.id === 'shk')!)).toBe(false); // artifact only
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'shk', abilityKey: 'crew', payment: { tapCreatures: ['b1', 'b2', 'b3', 'b4'] } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(isCreatureNow(s, s.fields.battlefield.player_1!.find(c => c.id === 'shk')!)).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'b1')!.counters!.tapped).toBe(true);
    });

    it('crew 8: insufficient total power is rejected', () => {
        const s = makeState({
            battlefield: { player_1: [vehicle('shk'),
                readyCreature('b1', 'grizzly_bears'), readyCreature('b2', 'grizzly_bears'), readyCreature('b3', 'grizzly_bears')], player_2: [] },
        }); // three 2/2s = power 6 < 8
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'shk', abilityKey: 'crew', payment: { tapCreatures: ['b1', 'b2', 'b3'] } }).error).toBeTruthy();
    });
});
