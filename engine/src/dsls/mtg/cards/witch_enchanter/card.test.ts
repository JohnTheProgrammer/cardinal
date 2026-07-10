// Per-card oracle test for Witch Enchanter // Witch-Blessed Meadow (modal DFC).
//   Front (creature) ETB: destroy target artifact or enchantment an OPPONENT
//     controls (targeted destroy through destroyPermanent).
//   Back (land): enters tapped unless you pay 3 life ({T}: add {W}).
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const withTapped = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;

// Cast the creature face ({3}{W}) and let its ETB trigger resolve off the stack.
const castCreature = (s: MState): MState => {
    let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'we' }).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB fires
    return drainStack(t); // trigger resolves off the stack, then posts its choice
};

describe('Witch Enchanter (front) — ETB destroy an opponent artifact/enchantment', () => {
    it('destroys a targeted opponent artifact via destroyPermanent', () => {
        let s = makeState({ floating: { player_1: 'CCCW', player_2: '' },
            hand: { player_1: [mtgCard('we', 'witch_enchanter')], player_2: [] },
            battlefield: { player_2: [withTapped('sr', 'sol_ring')] } });
        s = castCreature(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('witch_enchanter_dispel');
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'sr' } });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sr')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sr')).toBe(true);
    });

    it('destroys a targeted opponent enchantment', () => {
        let s = makeState({ floating: { player_1: 'CCCW', player_2: '' },
            hand: { player_1: [mtgCard('we', 'witch_enchanter')], player_2: [] },
            battlefield: { player_2: [withTapped('gb', 'goblin_bombardment')] } });
        s = castCreature(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('witch_enchanter_dispel');
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'gb' } });
        expect(r.error).toBeUndefined();
        expect(r.state.fields.graveyard.player_2!.some(c => c.id === 'gb')).toBe(true);
    });

    it('class/ownership guard: cannot target your OWN artifact, nor an opponent creature', () => {
        let s = makeState({ floating: { player_1: 'CCCW', player_2: '' },
            hand: { player_1: [mtgCard('we', 'witch_enchanter')], player_2: [] },
            battlefield: {
                player_1: [withTapped('mine', 'sol_ring')], // my own artifact — off limits
                player_2: [
                    withTapped('sr', 'sol_ring'),
                    { ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } } as MtgCardInstance,
                ] } });
        s = castCreature(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('witch_enchanter_dispel');
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'mine' } }).error).toBeDefined(); // yours
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } }).error).toBeDefined(); // creature
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'sr' } }).error).toBeUndefined();  // legal
    });

    it('totality: opponent controls no artifact/enchantment → no choice, creature enters clean', () => {
        let s = makeState({ floating: { player_1: 'CCCW', player_2: '' },
            hand: { player_1: [mtgCard('we', 'witch_enchanter')], player_2: [] },
            battlefield: { player_2: [{ ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } } as MtgCardInstance] } });
        s = castCreature(s);
        expect(s.fields.pending_choices.length).toBe(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'we')).toBe(true);
    });

    it('indestructible opponent artifact survives the destroy (CR 702.12)', () => {
        let s = makeState({ floating: { player_1: 'CCCW', player_2: '' },
            hand: { player_1: [mtgCard('we', 'witch_enchanter')], player_2: [] },
            battlefield: { player_2: [{ ...mtgCard('sr', 'sol_ring'), counters: { tapped: false, indestructibleCounter: true } } as MtgCardInstance] } });
        s = castCreature(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('witch_enchanter_dispel');
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'sr' } });
        expect(r.error).toBeUndefined();
        expect(r.state.fields.battlefield.player_2!.some(c => c.id === 'sr')).toBe(true); // survived
    });
});

describe('Witch-Blessed Meadow (back) — the land face', () => {
    it('paying 3 life enters it untapped; declining enters it tapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('wm', 'witch_enchanter')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'wm', face: 'back' }).state;
        s = drainStack(s); // the toll ETB trigger resolves off the stack, posts its choice
        expect(s.fields.pending_choices[0]?.entityId).toBe('shockland_entry');
        const paid = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } });
        expect(paid.error).toBeUndefined();
        expect(paid.state.counters.health.player_1).toBe(17); // 20 − 3
        const land = paid.state.fields.battlefield.player_1!.find(c => c.id === 'wm')!;
        expect(land.entityId).toBe('witch_blessed_meadow'); // transformed to the land face
        expect(land.counters?.tapped).toBe(false);

        let t = makeState({ hand: { player_1: [mtgCard('wm2', 'witch_enchanter')], player_2: [] } });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'wm2', face: 'back' }).state;
        t = drainStack(t);
        const declined = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } });
        expect(declined.error).toBeUndefined();
        expect(declined.state.counters.health.player_1).toBe(20); // no life paid
        expect(declined.state.fields.battlefield.player_1!.find(c => c.id === 'wm2')!.counters?.tapped).toBe(true);
    });

    it('taps for {W} once on the battlefield', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('wm', 'witch_blessed_meadow'), counters: { tapped: false } } as MtgCardInstance], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'wm', abilityKey: 'w' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('W');
    });
});
