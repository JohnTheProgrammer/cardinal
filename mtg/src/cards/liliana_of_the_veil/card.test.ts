// Per-card oracle test for Liliana of the Veil. Oracle:
//   +1: Each player discards a card.
//   −2: Target player sacrifices a creature.
//   −6: Separate all permanents target player controls into two piles. That
//       player sacrifices all permanents in the pile of their choice.
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

const lili = (id: string, loyalty: number) =>
    ({ ...mtgCard(id, 'liliana_of_the_veil'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const bear = (id: string) => readyCreature(id, 'grizzly_bears');
const land = (id: string) => ({ ...mtgCard(id, 'island'), counters: { tapped: false } }) as MtgCardInstance;

/** Resolve the loyalty ability on the stack, stopping at the first pending choice. */
function resolve(s: MState): MState {
    for (let i = 0; i < 20 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
}

describe('Liliana of the Veil', () => {
    // ── +1: each player discards (BATCHED choice-poster) ─────────────────────
    it('+1: posts a discard choice to EACH player with a hand — two firings, distinct ids', () => {
        let s = makeState({
            hand: {
                player_1: [mtgCard('a1', 'island'), mtgCard('a2', 'shock')],
                player_2: [mtgCard('b1', 'mountain'), mtgCard('b2', 'shock')],
            },
            battlefield: { player_1: [lili('lil', 3)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lil', abilityKey: 'drain_minds' }).state;
        s = resolve(s);
        // Both players simultaneously have a toss choice — distinct ids (uniq
        // = `${instance}_${player}`), so neither erased the other.
        const toss = s.fields.pending_choices.filter(c => c.entityId?.includes('toss'));
        expect(toss).toHaveLength(2);
        expect(new Set(toss.map(c => c.id)).size).toBe(2);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'lil')!.counters!.loyalty).toBe(4); // +1

        // Answer both discards.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: 'a1' } }).state;
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { discard: 'b1' } }).state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['a2']);
        expect(s.fields.hand.player_2!.map(c => c.id)).toEqual(['b2']);
    });

    it('+1: a player with an empty hand is not asked to discard (totality)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('a1', 'island')], player_2: [] },
            battlefield: { player_1: [lili('lil', 3)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lil', abilityKey: 'drain_minds' }).state;
        s = resolve(s);
        const toss = s.fields.pending_choices.filter(c => c.entityId?.includes('toss'));
        expect(toss).toHaveLength(1);
        expect(toss[0]!.counters!.chooser).toBe('player_1');
    });

    // ── −2: target player sacrifices a creature ──────────────────────────────
    it('−2: the victim must sacrifice a CREATURE — a land cannot answer the edict', () => {
        let s = makeState({
            battlefield: {
                player_1: [lili('lil', 3)],
                player_2: [bear('b'), land('l')],
            },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lil', abilityKey: 'edict', targets: ['player_2'] }).state;
        s = resolve(s);
        const pick = s.fields.pending_choices.find(c => c.entityId?.includes('pick'));
        expect(pick).toBeDefined();
        // The land is NOT a legal sacrifice (mode nontoken_or_token = creature).
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 'l' } }).error).toBeTruthy();
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 'b' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'b')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'b')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'l')).toBe(true); // land survives
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'lil')!.counters!.loyalty).toBe(1); // 3 − 2
    });

    it('−2: a victim with no creature posts no choice and does not deadlock (totality)', () => {
        let s = makeState({
            battlefield: { player_1: [lili('lil', 3)], player_2: [land('l')] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lil', abilityKey: 'edict', targets: ['player_2'] }).state;
        s = resolve(s);
        expect(s.fields.pending_choices.filter(c => c.entityId?.includes('pick'))).toHaveLength(0);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'l')).toBe(true);
    });

    // ── −6: two piles, they sacrifice one ────────────────────────────────────
    it('−6: split into piles → the victim sacrifices the pile they choose', () => {
        let s = makeState({
            battlefield: {
                player_1: [lili('lil', 6)],
                player_2: [bear('c1'), bear('c2'), land('c3')],
            },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lil', abilityKey: 'sunder', targets: ['player_2'] }).state;
        s = resolve(s);
        // Liliana's controller separates the permanents.
        const split = s.fields.pending_choices.find(c => c.entityId?.includes('split'));
        expect(split).toBeDefined();
        expect(split!.counters!.chooser).toBe('player_1');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pile: ['c1', 'c3'] } }).state;
        // Now the VICTIM chooses which pile to sacrifice.
        const condemn = s.fields.pending_choices.find(c => c.entityId?.includes('condemn_pile'));
        expect(condemn).toBeDefined();
        expect(condemn!.counters!.chooser).toBe('player_2');
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 1 } }).state; // pile 1 = [c1, c3]
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'c1')).toBe(false); // creature died
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'c3')).toBe(false); // land sacrificed
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'c2')).toBe(true);  // pile 2 kept
    });

    // ── Loyalty gating ───────────────────────────────────────────────────────
    it('−6 cannot be activated below 6 loyalty; only one loyalty ability per turn', () => {
        let s = makeState({ battlefield: { player_1: [lili('lil', 3)], player_2: [bear('b')] } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lil', abilityKey: 'sunder', targets: ['player_2'] }).error).toBeTruthy();
        // Use the +1 this turn, then a second loyalty activation is illegal.
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lil', abilityKey: 'drain_minds' }).state;
        s = resolve(s);
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lil', abilityKey: 'edict', targets: ['player_2'] }).error).toBeTruthy();
    });
});
