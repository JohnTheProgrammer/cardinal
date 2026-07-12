// Per-card oracle test for Jace, Vryn's Prodigy (front face, creature).
//   study {T} — "Draw a card, then discard a card. If there are five or more
//               cards in your graveyard, exile Jace, then return him to the
//               battlefield transformed" (→ Jace, Telepath Unbound).
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

const jace = (extra: Record<string, unknown> = {}) =>
    ({ ...mtgCard('jace', 'jace_vryns_prodigy'), counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;

function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null = () => null): MState {
    for (let i = 0; i < 40; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc && pc.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
            continue;
        }
        if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } break; }
        if (s.fields.stack.length > 0) { const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!); if (r.error) throw new Error(r.error); s = r.state; continue; }
        break;
    }
    return s;
}
const findJace = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'jace')!;
const gy = (n: number) => Array.from({ length: n }, (_, i) => mtgCard(`g${i}`, 'island'));

describe("Jace, Vryn's Prodigy — loot and flip", () => {
    it('study loots (draw then discard); with fewer than five in the graveyard he stays a creature', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('h1', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'lightning_bolt')], player_2: [] },
            graveyard: { player_1: gy(3), player_2: [] },
            battlefield: { player_1: [jace()], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'study' });
        expect(r.error).toBeUndefined();
        s = drive(r.state, (st, pc) => pc.entityId === 'jace_vryns_prodigy_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: 'h1' } }).state : null);
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);           // drew d1, discarded h1
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'h1')).toBe(true);
        expect(findJace(s).entityId).toBe('jace_vryns_prodigy');                  // 3+1 = 4 < 5 → no flip
        expect(findJace(s).types).toContain('creature');
    });

    it('BATCHED flip: reaching five graveyard cards exiles and returns him transformed as a planeswalker', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('h1', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'lightning_bolt')], player_2: [] },
            graveyard: { player_1: gy(4), player_2: [] }, // 4 + the discard = 5
            battlefield: { player_1: [jace()], player_2: [] } });
        s = drive(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'study' }).state,
            (st, pc) => pc.entityId === 'jace_vryns_prodigy_toss'
                ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: 'h1' } }).state : null);
        const flipped = findJace(s);
        expect(flipped.entityId).toBe('jace_telepath_unbound'); // same instance id, transformed
        expect(flipped.types).toContain('planeswalker');
        expect(flipped.counters!.loyalty).toBe(5);
        // The transform batch left no stale front-face effect rows behind.
        expect((s.effects ?? []).filter(e => e.sourceInstanceId === 'jace' && e.sourceTemplateId === 'jace_vryns_prodigy')).toHaveLength(0);
    });

    it('the graveyard threshold counts the pending discard — declining to discard keeps him at four and un-flipped', () => {
        // Empty hand at resolution: study draws the only card, so the discard is
        // forced onto it; here we instead verify the "discard null" decline arm
        // with an empty deck (nothing to draw), graveyard already at 4.
        let s = makeState({
            hand: { player_1: [], player_2: [] },
            deck: { player_1: [], player_2: [] },
            graveyard: { player_1: gy(4), player_2: [] },
            battlefield: { player_1: [jace()], player_2: [] } });
        s = drive(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'study' }).state,
            (st, pc) => pc.entityId === 'jace_vryns_prodigy_toss'
                ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: null } }).state : null);
        expect(findJace(s).entityId).toBe('jace_vryns_prodigy'); // no discard → gy stays 4 → no flip
    });

    it('study is a {T} ability: a summoning-sick Jace cannot activate it, and a tapped one cannot either', () => {
        const sick = makeState({ battlefield: { player_1: [jace({ summoningSickness: true })], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] } });
        expect(act(sick, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'study' }).error).toBeTruthy();
        const tapped = makeState({ battlefield: { player_1: [jace({ tapped: true })], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] } });
        expect(act(tapped, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'study' }).error).toBeTruthy();
    });
});
