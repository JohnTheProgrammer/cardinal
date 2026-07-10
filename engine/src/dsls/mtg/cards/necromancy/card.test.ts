// Per-card oracle test, co-located with the card def. Oracle:
//   Cast as though it had flash. If cast when a sorcery couldn't be cast, the
//   permanent's controller sacrifices it at the next cleanup. ETB it becomes an
//   Aura enchanting the creature it reanimates: put target creature card from a
//   graveyard onto the battlefield under your control and attach to it. When
//   Necromancy leaves, that creature's controller sacrifices it.
import { MState, mtgCard, makeState, act, passUntil, drainStack, calculatePower, MtgCardInstance } from '../../tests/harness.js';

const corpse = (id: string, entityId = 'grizzly_bears') => mtgCard(id, entityId);
// Cast Necromancy ({2}{B}) targeting a graveyard creature and resolve.
const reanimate = (opts: { active?: string; priority?: string; target?: string; grave?: MtgCardInstance[] } = {}): MState => {
    let s = makeState({
        activePlayerId: opts.active ?? 'player_1',
        priority: opts.priority ?? 'player_1',
        floating: { player_1: 'CCB', player_2: '' },
        hand: { player_1: [mtgCard('nec', 'necromancy')], player_2: [] },
        graveyard: { player_2: opts.grave ?? [corpse('corpse')], player_1: [] },
    });
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'nec', targets: [opts.target ?? 'corpse'] });
    expect(cast.error).toBeUndefined();
    s = cast.state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Necromancy resolves → reanimates
    return s;
};

describe('Necromancy', () => {
    it('reanimates the target under your control with NO stat penalty (unlike Animate Dead)', () => {
        const s = reanimate();
        const corpseInst = s.fields.battlefield.player_1!.find(c => c.id === 'corpse');
        expect(corpseInst).toBeTruthy();                              // under YOUR control
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'corpse')).toBe(false);
        expect(calculatePower(s, corpseInst!)).toBe(2);              // full 2/2, no −1/−0
    });

    it('sorcery-speed cast: no self-sacrifice — Necromancy and the creature survive the end step', () => {
        let s = reanimate(); // player_1's own main, empty stack → sorcery speed
        s = passUntil(s, 'end', 'player_1');
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'nec')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'corpse')).toBe(true);
    });

    it('instant-speed cast: sacrifices itself at end step, dragging the reanimated creature down with it', () => {
        // Cast on the OPPONENT's turn (a sorcery couldn't be cast) → castAtInstantSpeed
        // stamps necro_doom, which bins Necromancy at the next end step; leaving
        // the battlefield then sacrifices the creature (sacrificeHostOnLeave).
        let s = reanimate({ active: 'player_2', priority: 'player_1' });
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'corpse')).toBe(true);
        s = drainStack(passUntil(s, 'end', 'player_2'));
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'nec')).toBe(false);     // Necromancy sacrificed
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'corpse')).toBe(false);  // creature dragged down
        const inGrave = s.fields.graveyard.player_1!.concat(s.fields.graveyard.player_2!).some(c => c.id === 'corpse');
        expect(inGrave).toBe(true);                                                       // sacrificed to a graveyard
    });

    it('requires a creature card in a graveyard as its target', () => {
        const s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('nec', 'necromancy')], player_2: [] },
            graveyard: { player_2: [mtgCard('bolt', 'lightning_bolt')], player_1: [] }, // instant, not a creature
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'nec', targets: ['bolt'] }).error).toBeTruthy();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'nec', targets: [] }).error).toBeTruthy();
    });
});
