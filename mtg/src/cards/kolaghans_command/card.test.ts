// Per-card oracle test for Kolaghan's Command. Oracle: Choose two —
//   • Return target creature card from your graveyard to your hand.
//   • Target player discards a card.
//   • Destroy target artifact.
//   • Kolaghan's Command deals 2 damage to any target.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const artifact = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;

describe("Kolaghan's Command — choose two", () => {
    it('bolt + smash (siblings): 2 damage to a player AND destroy an artifact, both from one resolution', () => {
        let s = makeState({
            floating: { player_1: 'BRR' }, // {1}{B}{R}
            hand: { player_1: [mtgCard('kc', 'kolaghans_command')] },
            battlefield: { player_2: [artifact('stone', 'mind_stone')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'kc', options: ['bolt', 'smash'], targets: ['player_2', 'stone'],
            optionTargets: { bolt: ['player_2'], smash: ['stone'] },
        });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.counters.health.player_2).toBe(18);                              // bolt landed
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);              // artifact destroyed
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'stone')).toBe(true);
    });

    it('reclaim + disrupt: returns a creature card from my graveyard and makes a player discard', () => {
        let s = makeState({
            floating: { player_1: 'BRR' },
            hand: { player_1: [mtgCard('kc', 'kolaghans_command')] },
            graveyard: { player_1: [mtgCard('dead', 'grizzly_bears')] },
        });
        // The disrupt target (player_2) needs a card to pitch.
        s = { ...s, fields: { ...s.fields, hand: { ...s.fields.hand, player_2: [mtgCard('h2', 'shock')] } } } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'kc', options: ['reclaim', 'disrupt'], targets: ['dead', 'player_2'],
            optionTargets: { reclaim: ['dead'], disrupt: ['player_2'] },
        });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.hand.player_1!.some(c => c.id === 'dead')).toBe(true);   // reclaimed to hand
        // disrupt posts a discard choice to player_2 (Liliana's toss).
        const pc = s.fields.pending_choices[0];
        expect(pc?.entityId).toBe('liliana_of_the_veil_toss');
        expect(pc?.counters!.chooser).toBe('player_2');
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { discard: 'h2' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'h2')).toBe(true);
    });

    it('exactly two modes: one or three modes is rejected', () => {
        const s = makeState({
            floating: { player_1: 'BRR' },
            hand: { player_1: [mtgCard('kc', 'kolaghans_command')] },
            battlefield: { player_2: [artifact('stone', 'mind_stone')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'kc', options: ['bolt'], targets: ['player_2'], optionTargets: { bolt: ['player_2'] } }).error).toBeDefined();
        expect(act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'kc', options: ['bolt', 'smash', 'disrupt'], targets: ['player_2', 'stone'],
            optionTargets: { bolt: ['player_2'], smash: ['stone'], disrupt: ['player_2'] },
        }).error).toBeDefined();
    });

    it('mode legality: reclaim needs a creature card in MY graveyard, smash needs an artifact', () => {
        const s = makeState({
            floating: { player_1: 'BRR' },
            hand: { player_1: [mtgCard('kc', 'kolaghans_command')] },
            graveyard: { player_1: [mtgCard('spell', 'lightning_bolt')] }, // not a creature card
            battlefield: { player_2: [readyCreature('bear', 'grizzly_bears')] }, // creature, not artifact
        });
        // reclaim on a noncreature card in gy → illegal
        expect(act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'kc', options: ['reclaim', 'bolt'], targets: ['spell', 'player_2'],
            optionTargets: { reclaim: ['spell'], bolt: ['player_2'] },
        }).error).toMatch(/creature/i);
        // smash on a non-artifact creature → illegal
        expect(act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'kc', options: ['smash', 'bolt'], targets: ['bear', 'player_2'],
            optionTargets: { smash: ['bear'], bolt: ['player_2'] },
        }).error).toMatch(/artifact/i);
    });

    it('BATCHED: two Kolaghan bolts on the stack together each deal 2 to the same creature (4 total)', () => {
        let s = makeState({
            floating: { player_1: 'BBBBRRRR' },
            hand: { player_1: [mtgCard('k1', 'kolaghans_command'), mtgCard('k2', 'kolaghans_command')] },
            graveyard: { player_1: [mtgCard('d1', 'grizzly_bears'), mtgCard('d2', 'grizzly_bears')] },
            battlefield: { player_2: [readyCreature('ogre', 'grizzly_bears')] }, // 2/2 — dies to 4
        });
        // Each Kolaghan chooses bolt (at the ogre) + reclaim (a distinct gy creature).
        let cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'k1', options: ['bolt', 'reclaim'], targets: ['ogre', 'd1'],
            optionTargets: { bolt: ['ogre'], reclaim: ['d1'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'k2', options: ['bolt', 'reclaim'], targets: ['ogre', 'd2'],
            optionTargets: { bolt: ['ogre'], reclaim: ['d2'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.stack.filter(c => c.entityId === 'kolaghans_command')).toHaveLength(2);
        s = drainStack(s);
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0); // 2 + 2 = 4 kills the 2/2
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'ogre')).toBe(true);
        // Both reclaims resolved to distinct cards in hand.
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2']);
    });
});
