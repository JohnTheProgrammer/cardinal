// Per-card oracle test for Minsc & Boo, Timeless Heroes — co-located with card.ts.
// Oracle:
//   When Minsc & Boo enters and at the beginning of your upkeep, you may create
//     Boo, a legendary 1/1 red Hamster creature token with trample and haste.
//   +1: Put three +1/+1 counters on up to one target creature with trample or haste.
//   −2: Sacrifice a creature. When you do, Minsc & Boo deals X damage to any
//     target, where X is that creature's power. If the sacrificed creature was a
//     Hamster, draw X cards.
import { MState, mtgCard, makeState, act, drainStack, calculatePower, hasKeyword, currentSubtypes, MtgCardInstance } from '../../tests/harness.js';

const walker = (id: string, loyalty = 3) =>
    ({ ...mtgCard(id, 'minsc_and_boo'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const onField = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0, ...counters } }) as MtgCardInstance;

/** Resolve the stack (loyalty ability / reflexive trigger), auto-answering
 *  order_triggers, delegating other choices to `onChoice`. Bounded + error-checked. */
function drive(s: MState, onChoice?: (s: MState, pc: MtgCardInstance) => MState | null): MState {
    for (let i = 0; i < 40; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc && pc.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc) { const n = onChoice?.(s, pc) ?? null; if (n) { s = n; continue; } break; }
        if (s.fields.stack.length > 0) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        break;
    }
    return s;
}

describe('Minsc & Boo, Timeless Heroes', () => {
    // ── ETB "you may create Boo" ──────────────────────────────────────────────
    it('ETB create arm: casting Minsc makes a legendary 1/1 red Hamster with trample + haste', () => {
        let s = makeState({
            floating: { player_1: 'RRGG', player_2: '' },
            hand: { player_1: [mtgCard('minsc', 'minsc_and_boo')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'minsc' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → enters → hamster_time trigger
        s = drive(s, (st, pc) => act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { create: true } }).state);
        const boo = s.fields.battlefield.player_1!.find(c => c.entityId === 'boo_token');
        expect(boo).toBeDefined();
        expect(calculatePower(s, boo!)).toBe(1);
        expect(hasKeyword(s, boo!, 'trample')).toBe(true);
        expect(hasKeyword(s, boo!, 'haste')).toBe(true);
        expect(currentSubtypes(s, boo!)).toContain('Hamster');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'minsc')!.counters!.loyalty).toBe(3);
    });

    it('ETB decline arm ("you MAY"): declining makes no Boo, no crash', () => {
        let s = makeState({
            floating: { player_1: 'RRGG', player_2: '' },
            hand: { player_1: [mtgCard('minsc', 'minsc_and_boo')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'minsc' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (st, pc) => act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { create: false } }).state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'boo_token')).toBe(false);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    // ── +1: three +1/+1 counters on a trample/haste creature ──────────────────
    it('+1: puts three +1/+1 counters on a trampler and raises loyalty by 1', () => {
        let s = makeState({ battlefield: { player_1: [walker('minsc', 3), onField('boo', 'boo_token')], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'minsc', abilityKey: 'go_for_eyes', targets: ['boo'] });
        expect(r.error).toBeUndefined();
        s = drive(r.state);
        const boo = s.fields.battlefield.player_1!.find(c => c.id === 'boo')!;
        expect(boo.counters!.plus1).toBe(3);
        expect(calculatePower(s, boo)).toBe(4); // 1 + 3
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'minsc')!.counters!.loyalty).toBe(4);
    });

    it('+1 targeting: a creature with neither trample nor haste is rejected; "up to one" allows an empty target', () => {
        const s = makeState({ battlefield: { player_1: [walker('minsc', 3), onField('bear', 'grizzly_bears')], player_2: [] } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'minsc', abilityKey: 'go_for_eyes', targets: ['bear'] }).error).toBeTruthy();
        // Up-to-one: legal to activate with no target (just the +1 loyalty).
        const empty = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'minsc', abilityKey: 'go_for_eyes', targets: [] });
        expect(empty.error).toBeUndefined();
        const after = drive(empty.state);
        expect(after.fields.battlefield.player_1!.find(c => c.id === 'minsc')!.counters!.loyalty).toBe(4);
    });

    // ── −2: sacrifice → deal X (its power) to any target; Hamster → draw X ─────
    it('−2 with a Hamster (Boo): sacrifice deals X = power to a target AND draws X cards', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island')], player_2: [] },
            battlefield: { player_1: [walker('minsc', 3), onField('boo', 'boo_token', { plus1: 2 })], player_2: [] }, // Boo is a 3/3
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'minsc', abilityKey: 'favored_snack' });
        expect(r.error).toBeUndefined();
        s = drive(r.state, (st, pc) => {
            if (pc.entityId.endsWith('_throw')) return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { sacrifice: 'boo' } }).state;
            if (pc.entityId.endsWith('_aim_hurl')) return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target: 'player_2' } }).state;
            return null;
        });
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'boo')).toBe(true); // sacrificed
        expect(s.counters.health.player_2).toBe(17);          // 3 damage (Boo's power)
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(3); // Hamster → draw X = 3
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'minsc')!.counters!.loyalty).toBe(1); // 3 − 2
    });

    it('−2 with a non-Hamster: deals X damage but draws NOTHING', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [walker('minsc', 3), onField('bear', 'grizzly_bears')], player_2: [] }, // 2/2, not a Hamster
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'minsc', abilityKey: 'favored_snack' });
        expect(r.error).toBeUndefined();
        s = drive(r.state, (st, pc) => {
            if (pc.entityId.endsWith('_throw')) return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { sacrifice: 'bear' } }).state;
            if (pc.entityId.endsWith('_aim_hurl')) return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target: 'player_2' } }).state;
            return null;
        });
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bear')).toBe(true);
        expect(s.counters.health.player_2).toBe(18);              // 2 damage (Grizzly's power)
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(0); // NOT a Hamster → no draw
    });

    it('−2 totality: with no creature to sacrifice, the ability posts no throw choice', () => {
        let s = makeState({ battlefield: { player_1: [walker('minsc', 3)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'minsc', abilityKey: 'favored_snack' });
        expect(r.error).toBeUndefined();
        s = drive(r.state);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'minsc')!.counters!.loyalty).toBe(1); // still paid −2
    });

    // NOTE (batched): a genuine same-batch double-firing of hamster_time is
    // infeasible — Minsc is a single Legendary planeswalker and both its trigger
    // arms (ETB, your-upkeep) are controller-scoped and never co-occur in one
    // settle. The choice is uniq-keyed on the firing `index` regardless.
    it('once-per-turn loyalty latch: a second loyalty activation the same turn is illegal', () => {
        let s = makeState({ battlefield: { player_1: [walker('minsc', 3), onField('boo', 'boo_token')], player_2: [] } });
        s = drive(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'minsc', abilityKey: 'go_for_eyes', targets: [] }).state);
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'minsc', abilityKey: 'favored_snack' }).error).toBeTruthy();
    });
});
