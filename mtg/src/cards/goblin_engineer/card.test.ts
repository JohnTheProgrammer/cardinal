// Per-card oracle test for Goblin Engineer. Oracle:
//   When this creature enters, you may search your library for an artifact card,
//     put it into your graveyard, then shuffle.
//   {R}, {T}, Sacrifice an artifact: Return target artifact card with mana value
//     3 or less from your graveyard to the battlefield.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

function resolveSearch(s: MState, cardId: string | null): MState {
    return drainStack(s, (st, pc) => pc.entityId === 'goblin_engineer_search'
        ? act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { cardId } }).state : null);
}

describe('Goblin Engineer — ETB entomb + artifact reanimation', () => {
    it('ETB may tutor an artifact card to the graveyard (and shuffles library)', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('eng', 'goblin_engineer')], player_2: [] },
            deck: { player_1: [mtgCard('ring', 'sol_ring'), mtgCard('tree', 'forest')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eng' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = resolveSearch(s, 'ring');
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ring')).toBe(true);
        expect(s.fields.deck.player_1!.some(c => c.id === 'ring')).toBe(false);
        expect(s.fields.deck.player_1!.some(c => c.id === 'tree')).toBe(true); // non-match stays
    });

    it('ETB is a "may" — declining leaves the library intact', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('eng', 'goblin_engineer')], player_2: [] },
            deck: { player_1: [mtgCard('ring', 'sol_ring'), mtgCard('tree', 'forest')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eng' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = resolveSearch(s, null);
        expect(s.fields.graveyard.player_1 || []).toHaveLength(0);
        expect(s.fields.deck.player_1!.length).toBe(2);
    });

    it('rebuild: {R},{T}, sac an artifact returns an MV≤3 artifact from graveyard', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            battlefield: { player_1: [onField('eng', 'goblin_engineer'), onField('feed', 'mind_stone')], player_2: [] },
            graveyard: { player_1: [mtgCard('dead', 'sol_ring')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'eng', abilityKey: 'rebuild', targets: ['dead'], payment: { sacrifice: ['feed'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'dead')).toBe(true);   // reanimated
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'feed')).toBe(true);     // artifact sacrificed
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'dead')).toBe(false);
    });

    it('rebuild rejects an artifact of mana value greater than 3', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            battlefield: { player_1: [onField('eng', 'goblin_engineer'), onField('feed', 'mind_stone')], player_2: [] },
            graveyard: { player_1: [mtgCard('big', 'coveted_jewel')], player_2: [] }, // MV 6
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'eng', abilityKey: 'rebuild', targets: ['big'], payment: { sacrifice: ['feed'] } });
        expect(res.error).toBeDefined();
    });

    it('rebuild rejects a non-artifact graveyard card', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            battlefield: { player_1: [onField('eng', 'goblin_engineer'), onField('feed', 'mind_stone')], player_2: [] },
            graveyard: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'eng', abilityKey: 'rebuild', targets: ['bear'], payment: { sacrifice: ['feed'] } });
        expect(res.error).toBeDefined();
    });

    // BATCHED: two Engineers each reanimate a distinct artifact; both abilities
    // resolve and land distinct permanents (no PLACE_ENTITY id collision).
    it('two Engineers reanimate two distinct artifacts', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            battlefield: { player_1: [
                onField('e1', 'goblin_engineer'), onField('e2', 'goblin_engineer'),
                onField('f1', 'mind_stone'), onField('f2', 'mind_stone'),
            ], player_2: [] },
            graveyard: { player_1: [mtgCard('d1', 'sol_ring'), mtgCard('d2', 'sol_ring')], player_2: [] },
        });
        const r1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'e1', abilityKey: 'rebuild', targets: ['d1'], payment: { sacrifice: ['f1'] } });
        expect(r1.error).toBeUndefined();
        const r2 = act(r1.state, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'e2', abilityKey: 'rebuild', targets: ['d2'], payment: { sacrifice: ['f2'] } });
        expect(r2.error).toBeUndefined();
        s = drainStack(r2.state);
        expect(s.fields.battlefield.player_1!.filter(c => c.id === 'd1' || c.id === 'd2')).toHaveLength(2);
    });
});
