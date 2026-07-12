import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Infernal Grasp — destroy target creature, you lose 2 life', () => {
    it('destroys the target creature and costs its caster 2 life', () => {
        let s = makeState({
            floating: { player_1: '1B', player_2: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('grasp', 'infernal_grasp')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('elf', 'llanowar_elves')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'grasp', targets: ['elf'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'elf')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'elf')).toBe(true);
        expect(s.counters.health.player_1).toBe(18); // caster lost 2 life
    });

    it('does NOT destroy an indestructible creature (CR 702.12) — routes through destroyPermanent', () => {
        let s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: { player_1: [mtgCard('grasp', 'infernal_grasp')], player_2: [] },
            // hasKeyword's keyword-counter path (CR 122.3) folds an
            // `indestructibleCounter` flag into the printed baseline — the
            // simplest way to hand-build an indestructible creature without a
            // live modifier row.
            battlefield: { player_1: [], player_2: [{ ...readyCreature('elf', 'llanowar_elves'), counters: { tapped: false, summoningSickness: false, damage: 0, indestructibleCounter: true } }] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'grasp', targets: ['elf'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves — but indestructible survives
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'elf')).toBe(true); // still alive
        expect(s.counters.health.player_1).toBe(18); // life loss still happens (unconditional)
    });
});
