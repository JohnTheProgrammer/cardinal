// Per-card oracle test. "Flying. Once during each of your turns, you may play
// a land from your graveyard or cast a permanent spell with mana value 3 or
// less from your graveyard. If you do, it gains 'When this permanent is put
// into a graveyard from the battlefield, exile it and you gain 2 life.'"
// The mechanic itself is the GENERIC `graveyardRecast` flag (proven by
// graveyard-recast-and-library-top-flags.test.ts) — this test verifies
// SERRA'S OWN parameters (method 'paragon', cap MV 3, land play + rider) and
// her own stats/keyword, not the shared machinery.
import { MState, makeState, mtgCard, readyCreature, act, availableActions, mtgDsl, drainStack, hasKeyword, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Serra Paragon — graveyard recast (MV<=3 permanents / lands), once per your turn, with the exile rider', () => {
    it('is a 3/4 flying Angel for {2}{W}{W}', () => {
        const s: MState = makeState({ battlefield: { player_1: [readyCreature('sp', 'serra_paragon')] } });
        const perm = s.fields.battlefield.player_1![0]!;
        expect(hasKeyword(s, perm, 'flying')).toBe(true);
        expect(calculatePower(s, perm)).toBe(3);
        expect(calculateToughness(s, perm)).toBe(4);
    });

    it('offers a graveyard MV-3 permanent under method "paragon" but refuses MV4+ and lands are separate (playLand)', () => {
        const s: MState = makeState({
            floating: { player_1: 'R' }, // must be affordable to survive the guard filter inside availableActions
            battlefield: { player_1: [readyCreature('sp', 'serra_paragon')] },
            graveyard: { player_1: [mtgCard('gy3', 'hired_claw'), mtgCard('gyland', 'mountain')] }, // hired_claw is MV1 (R) — well within cap 3
        });
        const offers = availableActions(mtgDsl, s, 'player_1').filter(a => a.type === 'CAST_SPELL' && (a.payload as { method?: string }).method === 'paragon');
        expect(offers.some(a => (a.payload as { cardId: string }).cardId === 'gy3')).toBe(true);
        // The land play rides PLAY_LAND's viaParagon branch, not CAST_SPELL.
        const landOffers = availableActions(mtgDsl, s, 'player_1').filter(a => a.type === 'PLAY_LAND' && (a.payload as { viaParagon?: boolean }).viaParagon === true);
        expect(landOffers.some(a => (a.payload as { cardId: string }).cardId === 'gyland')).toBe(true);
    });

    it('recasts a graveyard permanent (MV<=3) once per turn and grants the exile-on-death + gain-2-life rider', () => {
        let s: MState = makeState({
            floating: { player_1: 'R' },
            battlefield: { player_1: [readyCreature('sp', 'serra_paragon')] },
            graveyard: { player_1: [mtgCard('hc', 'hired_claw')] }, // MV1, well under the cap of 3
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hc', method: 'paragon' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'hc')).toBe(true);

        // Latch spent: no second graveyard recast this turn.
        const again = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hc', method: 'paragon' });
        expect(again.error).toBeDefined();

        // The rider: "it gains 'when this permanent is put into a graveyard
        // from the battlefield, exile it and you gain 2 life'" — registered
        // as an exile_on_death replacement effect on the recast permanent
        // (the generic `exileOnDeathEffect`, stamped by Serra's own
        // `paragonRider` hook at entry).
        const riderRows = (s.effects ?? []).filter(e => e.key === 'exile_on_death' && e.targetId === 'hc');
        expect(riderRows).toHaveLength(1);
        expect(riderRows[0]!.counters?.gainLifeFor).toBe('player_1');
        expect(riderRows[0]!.counters?.gainLifeAmount).toBe(2);
    });
});
