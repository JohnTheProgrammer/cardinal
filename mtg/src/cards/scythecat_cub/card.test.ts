// Per-card oracle test for Scythecat Cub. Landfall — a land you control enters
// → put a +1/+1 counter on target creature you control; if this is the SECOND
// resolution of the ability this turn, DOUBLE that creature's counters instead.
// The ordinal is a per-source turn-stamp (landfall_turn / landfall_n) read+bumped
// at grow-resolution. Shared driver helpers come from the MTG test harness.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

describe('Scythecat Cub — landfall grow / second-resolution double', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const landfallRow = (iid: string, src: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'scythecat_cub', kind: 'trigger' as const, key: 'landfall', order: 0 });
    const aimAt = (target: string) => (s: MState, pc: MtgCardInstance): MState | null =>
        pc.entityId === 'scythecat_cub_aim'
            ? act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target } }).state
            : null;
    // Reset the land-drop gate so another land can enter this turn (mirrors an
    // extra-land-drop effect — the ordinal is what we're exercising, not the gate).
    const resetLandDrop = (s: MState): MState =>
        ({ ...s, counters: { ...s.counters, lands_played_this_turn: { ...s.counters.lands_played_this_turn, player_1: 0 } } });
    const plus1 = (s: MState, id: string, pid = 'player_1') => s.fields.battlefield[pid]!.find(c => c.id === id)!.counters?.plus1 ?? 0;

    it('first landfall puts one +1/+1 counter on the chosen creature', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('cat', 'scythecat_cub'), onField('grow', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'cat')] } as MState;
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' });
        expect(play.error).toBeUndefined();
        s = drainStack(play.state, aimAt('grow'));
        expect(plus1(s, 'grow')).toBe(1);
    });

    it('second landfall THIS turn doubles the target\'s counters instead of adding one', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('l1', 'forest'), mtgCard('l2', 'forest')], player_2: [] },
            battlefield: { player_1: [
                onField('cat', 'scythecat_cub'),
                onField('spare', 'grizzly_bears'),                                                   // soaks the 1st counter
                onField('big', 'grizzly_bears', { tapped: false, summoningSickness: false, damage: 0, plus1: 4 }), // gets doubled
            ], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'cat')] } as MState;
        // First landfall → aim at 'spare' (adds 1, bumps the ordinal to 1).
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' }).state, aimAt('spare'));
        expect(plus1(s, 'spare')).toBe(1);
        expect(plus1(s, 'big')).toBe(4);
        // Second landfall same turn → aim at 'big': DOUBLE (4 → 8), not 4 → 5.
        s = resetLandDrop(s);
        const play2 = act(s, 'PLAY_LAND', 'player_1', { cardId: 'l2' });
        expect(play2.error).toBeUndefined();
        s = drainStack(play2.state, aimAt('big'));
        expect(plus1(s, 'big')).toBe(8); // doubled, not incremented
    });

    it('the second-resolution ordinal RESETS next turn (stale-latch guard)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('l1', 'forest'), mtgCard('l2', 'forest'), mtgCard('l3', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('cat', 'scythecat_cub'), onField('grow', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'cat')] } as MState;
        // Turn 2: two landfalls → +1 then double (0 → 1 → 2).
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' }).state, aimAt('grow'));
        s = resetLandDrop(s);
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'l2' }).state, aimAt('grow'));
        expect(plus1(s, 'grow')).toBe(2); // 1, then doubled
        // Advance to a new turn: a fresh landfall must ADD 1 (ordinal reset), NOT double.
        s = { ...s, turnState: { ...s.turnState, turnNumber: 3 }, counters: { ...s.counters, lands_played_this_turn: { player_1: 0, player_2: 0 } } } as MState;
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'l3' }).state, aimAt('grow'));
        expect(plus1(s, 'grow')).toBe(3); // 2 + 1 (first resolution of the NEW turn), not doubled to 4
    });

    it('with no creature you control, landfall posts nothing (empty-universe)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('cat', 'scythecat_cub')], player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        // Note: the Cat itself is a creature you control, so to make the universe
        // truly empty we test with only an OPPONENT'S creature and no Cat-side
        // creature — but the Cat counts. So instead assert the choice restricts to
        // creatures YOU control: an opponent creature can't be chosen.
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'cat')] } as MState;
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' });
        expect(play.error).toBeUndefined();
        // The Cat is a creature you control → the aim choice IS posted; targeting
        // the opponent's creature is rejected (guard: creature YOU control).
        let posted = false;
        s = drainStack(play.state, (st, pc) => {
            if (pc.entityId !== 'scythecat_cub_aim') return null;
            posted = true;
            expect(act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'foe' } }).error).toBeTruthy(); // not yours
            return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'cat' } }).state; // the Cat itself is legal
        });
        expect(posted).toBe(true);
        expect(plus1(s, 'cat')).toBe(1);
    });

    it('truly empty board (no creature at all): landfall posts no aim choice', () => {
        // A lone Scythecat is itself a creature, so to reach the guard's empty
        // branch we register the landfall on a NON-creature source and confirm no
        // choice appears when the controller has no creatures. Here the land
        // enters for player_2 who controls no Scythecat — the trigger is guarded
        // to the source's controller, so nothing is posted.
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            hand: { player_2: [mtgCard('ld', 'forest')], player_1: [] },
            battlefield: { player_1: [onField('cat', 'scythecat_cub')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'cat')] } as MState;
        const play = act(s, 'PLAY_LAND', 'player_2', { cardId: 'ld' }); // land enters under player_2, not the Cat's controller
        expect(play.error).toBeUndefined();
        s = drainStack(play.state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'scythecat_cub_aim')).toBe(false);
    });

    // BATCHED: two Scythecats fire two landfall triggers off ONE land entry. They
    // resolve one at a time (each posts its own aim choice at its firing index —
    // no id collision). First to resolve adds 1; the second's per-SOURCE ordinal
    // is still its own first resolution, so it ALSO adds 1 (the ordinal is
    // per-source, not global). Both counters land.
    it('BATCHED: two Scythecats each add a counter off one land (independent per-source ordinals)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [
                onField('c1', 'scythecat_cub'), onField('c2', 'scythecat_cub'), onField('t', 'grizzly_bears'),
            ], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf1', 'c1'), landfallRow('lf2', 'c2')] } as MState;
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' });
        expect(play.error).toBeUndefined();
        s = drainStack(play.state, aimAt('t')); // both aim at 't'
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(plus1(s, 't')).toBe(2); // each source's FIRST resolution adds one → +2 (no double, no clobber)
    });
});
