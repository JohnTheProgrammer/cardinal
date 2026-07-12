import { MState, mtgCard, makeState, act, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Animate Dead — reanimate under your control with -1/-0, sac on leave', () => {
    it('returns the target graveyard creature to the battlefield under the caster\'s control with -1/-0', () => {
        let s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: { player_1: [mtgCard('ad', 'animate_dead')], player_2: [] },
            graveyard: { player_2: [mtgCard('corpse', 'hired_claw')], player_1: [] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ad', targets: ['corpse'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // aura resolves, reanimates
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'corpse')).toBe(false);
        const corpse = s.fields.battlefield.player_1!.find(c => c.id === 'corpse')!;
        expect(corpse).toBeDefined();
        const aura = s.fields.battlefield.player_1!.find(c => c.id === 'ad')!;
        expect(aura.counters?.attachedTo).toBe('corpse');
        // Base hired_claw is 1/2 — reanimated under Animate Dead (-1/-0) it's 0/2.
        expect(calculatePower(s, corpse)).toBe(0);
        expect(calculateToughness(s, corpse)).toBe(2);
    });

    it('sacrifices the reanimated creature when the Aura itself is destroyed (leaves the battlefield)', () => {
        // Reanimate, then destroy the AURA directly (Cathar Commando's demolish
        // ability targets artifacts/enchantments) — sacrificeHostOnLeave must
        // drag the reanimated creature down with it.
        let s = makeState({
            floating: { player_1: 'CCBWC', player_2: '' }, // {1}{B} Animate Dead + {1}{W} Commando + {1} demolish
            hand: { player_1: [mtgCard('ad', 'animate_dead'), mtgCard('cc', 'cathar_commando')], player_2: [] },
            graveyard: { player_2: [mtgCard('corpse', 'hired_claw')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ad', targets: ['corpse'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // reanimated
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'corpse')).toBe(true);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cc' }).state; // flash in the Commando
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'cc')).toBe(true);
        const demolish = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'demolish', targets: ['ad'] });
        expect(demolish.error).toBeUndefined();
        s = demolish.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // demolish resolves → Aura destroyed
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ad')).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'corpse')).toBe(false); // sacrificed with it
    });
});
