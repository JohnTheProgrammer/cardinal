// ─── CR 302.6 at THE mana chokepoint (dogfood batch 11 H) ─────────────────────
// A summoning-sick creature's {T} mana abilities are illegal. The guard
// rejected a DIRECT tap, but manaOptionsFor (which the auto-payment planner,
// the enumerator, and the client's affordances all read) still listed sick
// creatures — planManaPayment tapped a fresh Sylvan Caryatid to pay a cycling
// cost. The filter now lives in manaOptionsFor itself; these lock every angle.
import { makeState, mtgCard, act, MtgCardInstance } from './harness.js';
import { manaOptionsFor, planManaPayment, hasKeyword } from '../utils.js';

const caryatid = (sick: boolean, extra: Record<string, unknown> = {}): MtgCardInstance =>
    ({ ...mtgCard('cary', 'sylvan_caryatid'), counters: { tapped: false, summoningSickness: sick, damage: 0, ...extra } });

describe('CR 302.6 — summoning-sick creature mana abilities', () => {
    it('a sick Caryatid offers NO mana options; a settled one does', () => {
        const sickState = makeState({ battlefield: { player_1: [caryatid(true)], player_2: [] } });
        expect(Object.keys(manaOptionsFor(sickState, sickState.fields.battlefield.player_1![0]!))).toEqual([]);
        const readyState = makeState({ battlefield: { player_1: [caryatid(false)], player_2: [] } });
        expect(Object.keys(manaOptionsFor(readyState, readyState.fields.battlefield.player_1![0]!)).length).toBeGreaterThan(0);
    });

    it('planManaPayment refuses to tap a sick Caryatid (the cycling-payment hole)', () => {
        const s = makeState({ battlefield: { player_1: [caryatid(true)], player_2: [] } });
        expect(planManaPayment(s, 'player_1', '1')).toBeNull();
    });

    it('haste lifts the restriction (keyword counter)', () => {
        const s = makeState({ battlefield: { player_1: [caryatid(true, { hasteCounter: true })], player_2: [] } });
        const perm = s.fields.battlefield.player_1![0]!;
        expect(hasKeyword(s, perm, 'haste')).toBe(true);
        expect(Object.keys(manaOptionsFor(s, perm)).length).toBeGreaterThan(0);
        expect(planManaPayment(s, 'player_1', '1')).not.toBeNull();
    });

    it('a sick LAND still taps (302.6 is creature-only)', () => {
        const land = { ...mtgCard('mt', 'mountain'), counters: { tapped: false, summoningSickness: true } } as MtgCardInstance;
        const s = makeState({ battlefield: { player_1: [land], player_2: [] } });
        expect(Object.keys(manaOptionsFor(s, s.fields.battlefield.player_1![0]!)).length).toBeGreaterThan(0);
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mt' });
        expect(res.error).toBeUndefined();
    });

    it('direct ACTIVATE_MANA_ABILITY on a sick Caryatid is rejected', () => {
        const s = makeState({ battlefield: { player_1: [caryatid(true)], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cary' });
        expect(res.error).toBeTruthy();
    });
});
