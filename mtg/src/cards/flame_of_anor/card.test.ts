// Per-card oracle test for Flame of Anor. Shared driver + toolkit come from the
// MTG test harness barrel (see src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, readyCreature, act, handIds, MtgCardInstance } from '../../tests/harness.js';

// {1}{U}{R} Instant — "Choose one. If you control a Wizard as you cast this
// spell, you may choose two instead. • Target player draws two cards. • Destroy
// target artifact. • Flame of Anor deals 5 damage to target creature."
const rock = (id: string) => ({ ...mtgCard(id, 'sol_ring'), counters: { tapped: false } }) as MtgCardInstance;
const resolve = (s: MState): MState => {
    let t = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // Flame resolves + SBA
    return t;
};

describe('Flame of Anor — choose one (two with a Wizard)', () => {
    it('burn mode alone: 5 damage kills a creature (no Wizard needed for one mode)', () => {
        let s = makeState({
            floating: { player_1: '1UR', player_2: '' },
            hand: { player_1: [mtgCard('fa', 'flame_of_anor')], player_2: [] },
            battlefield: { player_2: [readyCreature('bear', 'grizzly_bears')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fa', options: ['burn'], optionTargets: { burn: ['bear'] }, targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
    });

    it('draw mode: the target player draws two cards', () => {
        let s = makeState({
            floating: { player_1: '1UR', player_2: '' },
            hand: { player_1: [mtgCard('fa', 'flame_of_anor')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fa', options: ['draw'], optionTargets: { draw: ['player_1'] }, targets: ['player_1'] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(handIds(s, 'player_1')).toEqual(['d1', 'd2']); // drew exactly two
    });

    it('choosing two modes without controlling a Wizard is illegal', () => {
        const s = makeState({
            floating: { player_1: '1UR', player_2: '' },
            hand: { player_1: [mtgCard('fa', 'flame_of_anor')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [rock('r1')] },
        });
        const bad = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'fa', options: ['smash', 'burn'],
            optionTargets: { smash: ['r1'], burn: ['bear'] }, targets: ['r1', 'bear'],
        });
        expect(bad.error).toMatch(/Wizard/i);
    });

    it('BATCHED: with a Wizard, choose two — draw two AND destroy an artifact in one resolution', () => {
        let s = makeState({
            floating: { player_1: '1UR', player_2: '' },
            hand: { player_1: [mtgCard('fa', 'flame_of_anor')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('wiz', 'dark_confidant')], player_2: [rock('r1')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'fa', options: ['draw', 'smash'],
            optionTargets: { draw: ['player_1'], smash: ['r1'] }, targets: ['player_1', 'r1'],
        });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(handIds(s, 'player_1')).toEqual(['d1', 'd2']); // drew two
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'r1')).toBe(false); // artifact destroyed
    });

    it('with a Wizard, choose two damage+destroy: both effects land on distinct victims', () => {
        let s = makeState({
            floating: { player_1: '1UR', player_2: '' },
            hand: { player_1: [mtgCard('fa', 'flame_of_anor')], player_2: [] },
            battlefield: { player_1: [readyCreature('wiz', 'dark_confidant')], player_2: [readyCreature('wurm', 'worldspine_wurm'), rock('r1')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'fa', options: ['burn', 'smash'],
            optionTargets: { burn: ['wurm'], smash: ['r1'] }, targets: ['wurm', 'r1'],
        });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'wurm')!.counters!.damage).toBe(5);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'r1')).toBe(false);
    });

    it('burn mode rejects a non-creature target', () => {
        const s = makeState({
            floating: { player_1: '1UR', player_2: '' },
            hand: { player_1: [mtgCard('fa', 'flame_of_anor')], player_2: [] },
            battlefield: { player_2: [rock('r1')], player_1: [] },
        });
        const bad = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fa', options: ['burn'], optionTargets: { burn: ['r1'] }, targets: ['r1'] });
        expect(bad.error).toBeDefined();
    });
});
