// Per-card oracle test, co-located with the card def. Complements wave-10m.
// Shared driver helpers come from the MTG test harness barrel.
//   Palantír of Orthanc — {3} Legendary Artifact. At the beginning of YOUR end
//   step: +1 influence counter and scry 2. Then target opponent MAY have you
//   draw a card. If they don't, you mill X (= influence counters on Palantír)
//   and that opponent loses life equal to the total mana value of those cards.
import { MState, mtgCard, makeState, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

const seeingRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'palantir_of_orthanc', key: 'seeing', kind: 'trigger' as const, order: 0 });
const palantir = (id: string, influence = 0) =>
    ({ ...mtgCard(id, 'palantir_of_orthanc'), counters: { influence } }) as MtgCardInstance;

// Answer the scry by KEEPING every revealed card on top in its current order,
// then answer the opponent's oracle choice with `letDraw`. Bounded via drainStack.
function drivePalantir(s: MState, letDraw: boolean): MState {
    return drainStack(s, (st, pc) => {
        if (pc.entityId === 'palantir_of_orthanc_scry') {
            const chooser = pc.counters!.chooser as string;
            const top = (st.fields.deck[chooser] || []).slice(0, pc.counters!.n as number).map(c => c.id);
            return act(st, 'SUBMIT_CHOICE', chooser, { answer: { toTop: top, toBottom: [] } }).state;
        }
        if (pc.entityId === 'palantir_of_orthanc_oracle') {
            return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { letDraw } }).state;
        }
        return null;
    });
}

describe('Palantír of Orthanc — end-step scry / draw-or-mill', () => {
    it('refuse arm: +1 influence, scry 2, then the opponent refuses → you mill 1 and they lose life = its MV', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('t1', 'lightning_bolt'), mtgCard('t2', 'grizzly_bears'), mtgCard('t3', 'island')], player_2: [] },
            battlefield: { player_1: [palantir('pal', 0)], player_2: [] },
        });
        s = { ...s, effects: [seeingRow('s1', 'pal')] } as MState;
        s = passUntil(s, 'end', 'player_1'); // your end step → trigger fires onto the stack
        s = drivePalantir(s, false);         // keep the scry order; opponent refuses
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'pal')!.counters!.influence).toBe(1);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['t1']); // milled X=1 from the top
        expect(s.counters.health.player_2).toBe(19); // Lightning Bolt MV 1 → -1 life
    });

    it('draw arm: the opponent has you draw instead → no mill, no life loss', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('t1', 'lightning_bolt'), mtgCard('t2', 'island')], player_2: [] },
            battlefield: { player_1: [palantir('pal', 0)], player_2: [] },
        });
        s = { ...s, effects: [seeingRow('s1', 'pal')] } as MState;
        s = passUntil(s, 'end', 'player_1');
        s = drivePalantir(s, true);
        expect(s.fields.hand.player_1!.some(c => c.id === 't1')).toBe(true); // drew the top card
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);           // nothing milled
        expect(s.counters.health.player_2).toBe(20);                        // no life loss
    });

    it('the scry reorder happens BEFORE the mill reads the top card', () => {
        // Bottom both scried cards; the mill then draws from the new top (t3, MV 0).
        let s = makeState({
            deck: { player_1: [mtgCard('t1', 'lightning_bolt'), mtgCard('t2', 'grizzly_bears'), mtgCard('t3', 'island')], player_2: [] },
            battlefield: { player_1: [palantir('pal', 0)], player_2: [] },
        });
        s = { ...s, effects: [seeingRow('s1', 'pal')] } as MState;
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s, (st, pc) => {
            if (pc.entityId === 'palantir_of_orthanc_scry') {
                const bottom = (st.fields.deck['player_1'] || []).slice(0, pc.counters!.n as number).map(c => c.id);
                return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { toTop: [], toBottom: bottom } }).state;
            }
            if (pc.entityId === 'palantir_of_orthanc_oracle') {
                return act(st, 'SUBMIT_CHOICE', 'player_2', { answer: { letDraw: false } }).state;
            }
            return null;
        });
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['t3']); // milled the post-scry top (island)
        expect(s.counters.health.player_2).toBe(20);                        // island MV 0 → no life loss
    });

    it('influence grows across turns → mills more (X reads live off Palantír)', () => {
        // Seed Palantír already at 2 influence; this end step bumps it to 3 and mills 3.
        let s = makeState({
            deck: { player_1: [mtgCard('m1', 'lightning_bolt'), mtgCard('m2', 'lightning_bolt'), mtgCard('m3', 'lightning_bolt'), mtgCard('m4', 'island')], player_2: [] },
            battlefield: { player_1: [palantir('pal', 2)], player_2: [] },
        });
        s = { ...s, effects: [seeingRow('s1', 'pal')] } as MState;
        s = passUntil(s, 'end', 'player_1');
        s = drivePalantir(s, false);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'pal')!.counters!.influence).toBe(3);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['m1', 'm2', 'm3']); // milled X=3
        expect(s.counters.health.player_2).toBe(17); // three MV-1 bolts → -3
    });

    it("does NOT trigger on the opponent's end step (\"your end step\" only)", () => {
        // p1 controls Palantír, but it's p2's turn → p2's end step must not fire it.
        let s = makeState({
            activePlayerId: 'player_2',
            deck: { player_1: [mtgCard('t1', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [palantir('pal', 0)], player_2: [] },
        });
        s = { ...s, effects: [seeingRow('s1', 'pal')] } as MState;
        s = passUntil(s, 'end', 'player_2');
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'pal')!.counters!.influence).toBe(0); // no counter added
    });

    // NOTE — no two-source BATCHED test: Palantír is Legendary and its trigger
    // fires only on ITS controller's end step, so two copies can never gather off
    // one END_STEP_BEGAN (the legend rule bins the second before it could). The
    // scry→oracle chain's mint uniqs are the source id / the scry choice id, which
    // stay distinct across firings; the growth test above covers the live-read.
});
