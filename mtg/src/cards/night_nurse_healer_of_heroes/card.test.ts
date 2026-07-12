// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness barrel.
//   Night Nurse, Healer of Heroes — {1}{W} Legendary Creature, Flash, Lifelink.
//   ETB: choose target permanent card in your graveyard that was put there from
//   anywhere THIS turn. Return it to your hand.
import { MState, mtgCard, makeState, act, drainStack, hasKeyword, calculatePower, MtgCardInstance } from '../../tests/harness.js';

// A graveyard card carrying the "arrived this turn" stamp (turnNumber is 2 in
// makeState). `diedOnTurn` is stamped on EVERY graveyard arrival (from anywhere).
const binnedThisTurn = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { diedOnTurn: 2 } }) as MtgCardInstance;
const binnedLastTurn = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { diedOnTurn: 1 } }) as MtgCardInstance;

// Flash Night Nurse in during p1's own main and let it resolve onto the
// battlefield (a real cast registers the ETB trigger); returns post-resolution.
function castNurse(s: MState, nurseId: string): MState {
    s = act(s, 'CAST_SPELL', 'player_1', { cardId: nurseId }).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB onto the stack
    return s;
}

describe('Night Nurse, Healer of Heroes — ETB return-a-permanent-binned-this-turn', () => {
    it('is a 2/1 with Lifelink that returns a permanent card binned this turn', () => {
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('nn', 'night_nurse_healer_of_heroes')], player_2: [] },
            graveyard: { player_1: [binnedThisTurn('ga', 'grizzly_bears')], player_2: [] },
        });
        s = castNurse(s, 'nn');
        const nurse = s.fields.battlefield.player_1!.find(c => c.id === 'nn')!;
        expect(calculatePower(s, nurse)).toBe(2);
        expect(hasKeyword(s, nurse, 'lifelink')).toBe(true);
        // ETB trigger resolves → heal choice posted → return the Bear.
        s = drainStack(s, (st, pc) => pc.entityId === 'night_nurse_healer_of_heroes_heal'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ga' } }).state : null);
        expect(s.fields.hand.player_1!.some(c => c.id === 'ga')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ga')).toBe(false);
    });

    it('only permanent cards binned THIS turn are legal targets', () => {
        // Graveyard: an eligible permanent (creature, this turn), an instant (this
        // turn — not a permanent), and a permanent binned LAST turn.
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('nn', 'night_nurse_healer_of_heroes')], player_2: [] },
            graveyard: { player_1: [
                binnedThisTurn('good', 'grizzly_bears'),
                binnedThisTurn('bolt', 'lightning_bolt'), // instant — not a permanent
                binnedLastTurn('old', 'hullbreacher'),    // permanent but wrong turn
            ], player_2: [] },
        });
        s = castNurse(s, 'nn');
        s = drainStack(s, (st, pc) => {
            if (pc.entityId !== 'night_nurse_healer_of_heroes_heal') return null;
            // Illegal picks are rejected...
            expect(act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bolt' } }).error).toMatch(/not a permanent/i);
            expect(act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'old' } }).error).toMatch(/this turn/i);
            // ...only the eligible permanent works.
            return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'good' } }).state;
        });
        expect(s.fields.hand.player_1!.some(c => c.id === 'good')).toBe(true);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['bolt', 'old']); // the rest stay binned
    });

    it('TOTALITY: nothing eligible in the graveyard → no choice is posed', () => {
        // Only an instant (this turn) and a permanent binned last turn — nothing to return.
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('nn', 'night_nurse_healer_of_heroes')], player_2: [] },
            graveyard: { player_1: [binnedThisTurn('bolt', 'lightning_bolt'), binnedLastTurn('old', 'grizzly_bears')], player_2: [] },
        });
        s = castNurse(s, 'nn');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'nn')).toBe(true); // it still entered
        expect(s.fields.pending_choices).toHaveLength(0);                            // but posed no heal choice
    });

    it("only its controller's graveyard is eligible — an opponent's binned permanent is off-limits", () => {
        // p1's graveyard is empty of eligibles; p2 has a fresh permanent. No choice.
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('nn', 'night_nurse_healer_of_heroes')], player_2: [] },
            graveyard: { player_1: [], player_2: [binnedThisTurn('theirs', 'grizzly_bears')] },
        });
        s = castNurse(s, 'nn');
        s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'theirs')).toBe(true); // untouched
    });

    it('mandatory once an eligible target exists — with two eligibles you must pick exactly one, the other stays', () => {
        // The ETB has no decline arm (a target is mandatory when one exists); the
        // heal choice's uniq is the trigger firing `index`, so successive/parallel
        // firings never collide. A genuine two-nurse single-batch entry is
        // precluded here anyway (Legendary + spells enter one at a time).
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('nn', 'night_nurse_healer_of_heroes')], player_2: [] },
            graveyard: { player_1: [binnedThisTurn('ga', 'grizzly_bears'), binnedThisTurn('gb', 'hullbreacher')], player_2: [] },
        });
        s = castNurse(s, 'nn');
        s = drainStack(s, (st, pc) => pc.entityId === 'night_nurse_healer_of_heroes_heal'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'gb' } }).state : null);
        expect(s.fields.hand.player_1!.some(c => c.id === 'gb')).toBe(true);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['ga']); // the other eligible remains
        expect(s.fields.pending_choices).toHaveLength(0);
    });
});
