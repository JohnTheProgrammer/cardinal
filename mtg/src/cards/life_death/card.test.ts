// Per-card oracle test for Life // Death (split sorcery). Oracle:
//   Life {G}: All lands you control become 1/1 creatures until end of turn.
//             They're still lands.
//   Death {1}{B}: Return target creature card from your graveyard to the
//             battlefield. You lose life equal to its mana value.
//
// cube-wave-8 covers the single-land / single-reanimate happy paths; this file
// adds the BATCHED multi-land animation (one modifier row per land — sibling
// mints must not collide, spec §4.1a), the "still lands" clause, life loss = MV,
// and the empty-universe / illegal-target totality cases.
import { MState, mtgCard, makeState, readyCreature, act, currentTypes, calculatePower } from '../../tests/harness.js';

const land = (id: string) => ({ ...mtgCard(id, 'island'), counters: { tapped: false } });

describe('Life // Death', () => {
    it('requires a chosen method (split card, no default face)', () => {
        const s = makeState({ hand: { player_1: [mtgCard('ld', 'life_death')], player_2: [] } });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ld' }).error).toBeTruthy();
    });

    // ── Life ─────────────────────────────────────────────────────────────────
    it('Life: BATCHED — every land you control becomes a 1/1 creature, still a land, with distinct rows', () => {
        let s = makeState({
            floating: { player_1: 'G', player_2: '' },
            hand: { player_1: [mtgCard('ld', 'life_death')], player_2: [] },
            battlefield: { player_1: [land('l1'), land('l2'), land('l3')], player_2: [land('opp')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ld', method: 'life' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;

        for (const id of ['l1', 'l2', 'l3']) {
            const l = s.fields.battlefield.player_1!.find(c => c.id === id)!;
            const types = currentTypes(s, l);
            expect(types).toContain('creature'); // now a creature
            expect(types).toContain('land');     // "They're still lands."
            expect(calculatePower(s, l)).toBe(1);
        }
        // The opponent's land is untouched (only lands YOU control).
        const opp = s.fields.battlefield.player_2!.find(c => c.id === 'opp')!;
        expect(currentTypes(s, opp)).not.toContain('creature');

        // Sibling mints did not collide: one distinct living_lands row per land.
        const rows = (s.effects ?? []).filter(e => e.key === 'living_lands');
        expect(rows).toHaveLength(3);
        expect(new Set(rows.map(r => r.instanceId)).size).toBe(3);
    });

    it('Life: no lands means no rows and no error (empty universe)', () => {
        let s = makeState({
            floating: { player_1: 'G', player_2: '' },
            hand: { player_1: [mtgCard('ld', 'life_death')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ld', method: 'life' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect((s.effects ?? []).filter(e => e.key === 'living_lands')).toHaveLength(0);
    });

    // ── Death ────────────────────────────────────────────────────────────────
    it('Death: reanimates the targeted creature and you lose life equal to its mana value', () => {
        let s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: { player_1: [mtgCard('ld', 'life_death')], player_2: [] },
            graveyard: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] }, // MV 2
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ld', method: 'death', targets: ['bear'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bear')).toBe(false);
        expect(s.counters.health.player_1).toBe(18); // 20 − MV 2
    });

    it('Death: the target must be a creature card in YOUR graveyard', () => {
        const s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: { player_1: [mtgCard('ld', 'life_death')], player_2: [] },
            graveyard: {
                player_1: [mtgCard('bolt', 'lightning_bolt')],       // not a creature
                player_2: [mtgCard('theirs', 'grizzly_bears')],      // not yours
            },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ld', method: 'death', targets: ['bolt'] }).error).toBeTruthy();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ld', method: 'death', targets: ['theirs'] }).error).toBeTruthy();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ld', method: 'death', targets: [] }).error).toBeTruthy();
    });
});
