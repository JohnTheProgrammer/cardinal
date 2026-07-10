// Per-card oracle test for Omnath, Locus of Creation. Oracle:
//   When Omnath enters, draw a card.
//   Landfall — Whenever a land you control enters, you gain 4 life if this is
//   the first time this ability has resolved this turn. If it's the second time,
//   add {R}{G}{W}{U}. If it's the third time, Omnath deals 4 damage to each
//   opponent and each planeswalker you don't control.
//
// NOTE on batching: the escalation ordinal is (correctly) computed at
// RESOLUTION, not at fire time (spec §4.1a class-a: two same-pass firings must
// not read one snapshot's landfall_n). A genuine two-firings-in-ONE-settle-pass
// batch is UNREACHABLE for Omnath in this pool — Omnath is Legendary (two can't
// coexist for the "two sources one event" form) and no card enters two lands in
// a single dispatch (the "one source two events" form). The strongest reachable
// coverage is two land ETBs across the same turn's resolutions, below, which
// exercises the resolution-time ordinal (each flow reads the landfall_n the
// previous flow wrote).
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const row = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'omnath_locus_of_creation', kind: 'trigger', key: 'landfall', order: 0 });
function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null = () => null): MState {
    for (let i = 0; i < 60; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc) {
            if (pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            const next = onChoice(s, pc);
            if (next) { s = next; continue; }
        }
        if (s.fields.stack.length > 0) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state; continue;
        }
        break;
    }
    return s;
}

describe('Omnath, Locus of Creation', () => {
    it('ETB: draws a card', () => {
        let s = makeState({
            floating: { player_1: 'RGWU', player_2: '' },
            hand: { player_1: [mtgCard('omn', 'omnath_locus_of_creation')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'forest'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'omn' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'omn')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true); // drew the top card
    });

    it('landfall first resolution: gain 4 life', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [readyCreature('omn', 'omnath_locus_of_creation')], player_2: [] },
        });
        s = { ...s, effects: [row('lf', 'omn')] } as MState;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' }).state;
        s = drive(s);
        expect(s.counters.health.player_1).toBe(24);
    });

    it('escalation across the turn: first land gains 4, a second land ETB (fetch) adds RGWU', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            deck: { player_1: [mtgCard('f2', 'forest')], player_2: [] },
            battlefield: { player_1: [readyCreature('omn', 'omnath_locus_of_creation'), onField('pv', 'prismatic_vista')], player_2: [] },
        });
        s = { ...s, effects: [row('lf', 'omn')] } as MState;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' }).state;
        s = drive(s);
        expect(s.counters.health.player_1).toBe(24); // first resolution
        const fetch = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'pv', abilityKey: 'fetch', targets: [], payment: {} });
        expect(fetch.error).toBeUndefined();
        s = drive(fetch.state, (st, pc) => pc.entityId === 'fetch_land_search'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'f2' } }).state : null);
        expect(s.counters.floating_mana.player_1).toContain('R'); // second resolution: RGWU added, no more life
        expect(s.counters.floating_mana.player_1).toContain('U');
        expect(s.counters.health.player_1).toBe(23); // 24, minus Prismatic Vista's 1-life fetch cost — the 2nd landfall grants mana, not life
    });

    it('landfall third resolution: 4 damage to each opponent (and not to you)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [
                onField('omn', 'omnath_locus_of_creation', { tapped: false, summoningSickness: false, damage: 0, landfall_turn: 2, landfall_n: 2 }),
            ], player_2: [] },
        });
        s = { ...s, effects: [row('lf', 'omn')] } as MState;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' }).state;
        s = drive(s);
        expect(s.counters.health.player_2).toBe(16); // 4 to the opponent
        expect(s.counters.health.player_1).toBe(20); // not you
    });

    it("only YOUR lands: an opponent's land ETB does not trigger your Omnath", () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            hand: { player_1: [], player_2: [mtgCard('ld', 'forest')] },
            battlefield: { player_1: [readyCreature('omn', 'omnath_locus_of_creation')], player_2: [] },
        });
        s = { ...s, effects: [row('lf', 'omn')] } as MState;
        s = act(s, 'PLAY_LAND', 'player_2', { cardId: 'ld' }).state;
        s = drive(s);
        expect(s.counters.health.player_1).toBe(20); // no landfall — not your land
    });
});
