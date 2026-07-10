// Per-card oracle test for Shifting Woodland. Clauses:
//   (1) enters tapped unless you control a Forest;
//   (2) {T}: add {G};
//   (3) Delirium — {2}{G}{G}: become a copy of a target permanent card in your
//       graveyard until end of turn (only with 4+ card types in your graveyard).
// Driver + toolkit from the harness barrel.
import { MState, makeState, mtgCard, act, passUntil } from '../../tests/harness.js';

const onLand = (id: string, tapped = false) => ({ ...mtgCard(id, 'shifting_woodland'), counters: { tapped } });
// A graveyard spanning four card types (creature/artifact/land/instant) → delirium on.
const deliriumBin = () => [
    mtgCard('g_cre', 'hired_claw'), mtgCard('g_art', 'mind_stone'),
    mtgCard('g_land', 'island'), mtgCard('g_inst', 'shock'),
];

describe('Shifting Woodland — enters tapped clause', () => {
    it('enters tapped with no Forest, untapped when you control one', () => {
        const noForest = makeState({ hand: { player_1: [mtgCard('w', 'shifting_woodland')], player_2: [] } });
        const rNo = act(noForest, 'PLAY_LAND', 'player_1', { cardId: 'w' });
        expect(rNo.error).toBeUndefined();
        expect(rNo.state.fields.battlefield.player_1!.find(c => c.id === 'w')!.counters!.tapped).toBe(true);

        const withForest = makeState({
            hand: { player_1: [mtgCard('w', 'shifting_woodland')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('f', 'forest'), counters: { tapped: false } }], player_2: [] },
        });
        const rYes = act(withForest, 'PLAY_LAND', 'player_1', { cardId: 'w' });
        expect(rYes.error).toBeUndefined();
        expect(rYes.state.fields.battlefield.player_1!.find(c => c.id === 'w')!.counters!.tapped).toBe(false);
    });

    it('{T}: add {G}', () => {
        const s = makeState({ battlefield: { player_1: [onLand('w', false)], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'w' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('G');
        expect(r.state.fields.battlefield.player_1!.find(c => c.id === 'w')!.counters!.tapped).toBe(true);
    });
});

describe('Shifting Woodland — Delirium copy ability', () => {
    it('delirium-gated: rejected with fewer than four card types in the graveyard', () => {
        const s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            graveyard: { player_1: [mtgCard('g_cre', 'hired_claw'), mtgCard('g_land', 'island'), mtgCard('g_inst', 'shock')], player_2: [] },
            battlefield: { player_1: [onLand('w', false)], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w', abilityKey: 'shift', targets: ['g_cre'] });
        expect(r.error).toMatch(/four or more card types/i);
    });

    it('target must be a permanent card in your graveyard (an instant is illegal)', () => {
        const s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            graveyard: { player_1: deliriumBin(), player_2: [] },
            battlefield: { player_1: [onLand('w', false)], player_2: [] },
        });
        const bad = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w', abilityKey: 'shift', targets: ['g_inst'] });
        expect(bad.error).toMatch(/permanent card/i);
    });

    it('becomes a copy of the graveyard permanent, reverting at end of turn', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            graveyard: { player_1: deliriumBin(), player_2: [] },
            battlefield: { player_1: [onLand('w', false)], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w', abilityKey: 'shift', targets: ['g_cre'] });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'w')!.entityId).toBe('hired_claw');
        s = passUntil(s, 'upkeep', 'player_2'); // cross the end-of-turn revert
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'w')!.entityId).toBe('shifting_woodland');
    });

    // BATCHED counter-writer: two Woodlands both wear a revertTo counter and BOTH
    // must revert in the SAME cleanup batch — a shared cleanup that must not miss
    // a sibling (simultaneity law §4.1a).
    it('two copied Woodlands both revert in one end-of-turn cleanup', () => {
        let s = makeState({
            floating: { player_1: 'GGGGGGGG', player_2: '' },
            graveyard: { player_1: deliriumBin(), player_2: [] },
            battlefield: { player_1: [onLand('w1', false), onLand('w2', false)], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
        });
        for (const [w, tgt] of [['w1', 'g_cre'], ['w2', 'g_art']] as const) {
            const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: w, abilityKey: 'shift', targets: [tgt] });
            expect(r.error).toBeUndefined();
            s = r.state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        }
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'w1')!.entityId).toBe('hired_claw');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'w2')!.entityId).toBe('mind_stone');
        s = passUntil(s, 'upkeep', 'player_2');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'w1')!.entityId).toBe('shifting_woodland');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'w2')!.entityId).toBe('shifting_woodland');
    });
});
