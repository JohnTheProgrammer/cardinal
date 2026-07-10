// Per-card oracle test for Chrome Mox. Oracle:
//   Imprint — When this artifact enters, you may exile a nonartifact, nonland
//     card from your hand.
//   {T}: Add one mana of any of the exiled card's colors.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

/** Cast Chrome Mox from hand with extra cards, resolve so its ETB imprint
 *  choice (if any) is pending for player_1. */
function castMox(alsoInHand: MtgCardInstance[]): MState {
    let s = makeState({ floating: { player_1: '', player_2: '' },
        hand: { player_1: [mtgCard('cmox', 'chrome_mox'), ...alsoInHand], player_2: [] } });
    s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cmox' }).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    return drainStack(s); // ETB trigger resolves off the stack (CR 603.3), posts the imprint choice
}

describe('Chrome Mox', () => {
    it('imprints a monocolored card and taps only for that color', () => {
        let s = castMox([mtgCard('bolt', 'lightning_bolt')]); // red
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.exile.player_1!.some(c => c.id === 'bolt')).toBe(true); // exiled from hand
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cmox')!.counters!.imprintedColors).toBe('R');
        // Taps for R; the other four colors are illegal.
        for (const k of ['w', 'u', 'b', 'g']) {
            expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cmox', abilityKey: k }).error).toBeTruthy();
        }
        const tap = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cmox', abilityKey: 'r' });
        expect(tap.error).toBeUndefined();
        expect(tap.state.counters.floating_mana.player_1).toBe('R');
    });

    it('a multicolored imprint offers each of its colors and nothing else', () => {
        let s = castMox([mtgCard('kcmd', 'kolaghans_command')]); // {1}{B}{R}
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'kcmd' } }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cmox')!.counters!.imprintedColors).toBe('BR');
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cmox', abilityKey: 'b' }).error).toBeUndefined();
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cmox', abilityKey: 'r' }).error).toBeUndefined();
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cmox', abilityKey: 'w' }).error).toBeTruthy();
    });

    it('declining the imprint (the "may") leaves a dead rock and keeps the card in hand', () => {
        let s = castMox([mtgCard('bolt', 'lightning_bolt')]);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'bolt')).toBe(true); // not exiled
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cmox')!.counters!.imprintedColors ?? '').toBe('');
        for (const k of ['w', 'u', 'b', 'r', 'g']) {
            expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cmox', abilityKey: k }).error).toBeTruthy();
        }
    });

    it('rejects imprinting an artifact or land card (must be nonartifact, nonland)', () => {
        const s = castMox([mtgCard('sol', 'sol_ring'), mtgCard('forest', 'forest')]);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'sol' } }).error).toBeTruthy();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'forest' } }).error).toBeTruthy();
    });

    it('with no eligible card in hand, posts no imprint choice (totality — no empty-pool choice)', () => {
        // Besides the Mox, only a land — nothing legal to imprint.
        let s = makeState({ floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('cmox', 'chrome_mox'), mtgCard('forest', 'forest')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cmox' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'cmox')).toBe(true);
    });

    // Two independently-imprinted Chrome Moxes must keep SEPARATE imprintedColors
    // counters — each taps for only its own imprint (no cross-contamination).
    // (Chrome Mox's ETB is a per-permanent imprint; two Moxes enter via separate
    // casts, so a single-batch double-entry isn't constructible — this asserts
    // the per-source counter isolation the imprint writer relies on.)
    it('two Moxes imprinted on different cards keep independent colors', () => {
        const a = { ...mtgCard('mA', 'chrome_mox'), counters: { tapped: false, summoningSickness: false, damage: 0, imprintedColors: 'U' } } as MtgCardInstance;
        const b = { ...mtgCard('mB', 'chrome_mox'), counters: { tapped: false, summoningSickness: false, damage: 0, imprintedColors: 'G' } } as MtgCardInstance;
        let s = makeState({ battlefield: { player_1: [a, b], player_2: [] } });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mA', abilityKey: 'u' }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mB', abilityKey: 'g' }).state;
        expect(s.counters.floating_mana.player_1).toBe('UG');
        // Cross-taps are illegal (mA can't make G, mB can't make U).
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mA', abilityKey: 'g' }).error).toBeTruthy();
    });
});
