// Per-card oracle test for Teferi, Hero of Dominaria — +1 draw + delayed
// end-step untap, −3 tuck third-from-top, −8 exile emblem. Loyalty machinery
// (paid up front, one activation/turn) comes from the shared engine.
import { MState, mtgCard, makeState, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

const walker = (id: string, entityId: string, loyalty: number) =>
    ({ ...mtgCard(id, entityId), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const land = (id: string, entityId: string, tapped: boolean) =>
    ({ ...mtgCard(id, entityId), counters: { tapped } }) as MtgCardInstance;
const resolve = (s: MState) => {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
};

describe('Teferi, Hero of Dominaria — loyalty abilities', () => {
    it('+1 draws a card, bumps loyalty up front, and seeds the delayed end-step untap', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')], player_2: [] },
            battlefield: { player_1: [walker('tef', 'teferi_hero_of_dominaria', 4)], player_2: [] },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'foresee' });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tef')!.counters!.loyalty).toBe(5); // +1 paid at activation
        s = resolve(s);
        expect(s.fields.hand.player_1!).toHaveLength(1);        // drew
        expect(s.fields.deck.player_1!).toHaveLength(1);
        expect((s.effects ?? []).some(e => e.key === 'delayed_untap')).toBe(true); // delayed row live
    });

    // BATCHED — at the next end step the delayed trigger untaps up to TWO lands
    // in one choice resolution (two counter-writes in one batch).
    it('the delayed trigger untaps two tapped lands at the next end step', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('pd1', 'island')], player_2: [] },
            battlefield: { player_1: [walker('tef', 'teferi_hero_of_dominaria', 4),
                                      land('l1', 'island', true), land('l2', 'island', true)], player_2: [] },
        });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'foresee' }).state);
        s = passUntil(s, 'end');
        s = drainStack(s, (st, pc) => pc.entityId === 'teferi_hero_of_dominaria_untap'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { lands: ['l1', 'l2'] } }).state : null);
        const lands = s.fields.battlefield.player_1!.filter(c => c.id === 'l1' || c.id === 'l2');
        expect(lands.every(l => l.counters!.tapped === false)).toBe(true); // both untapped
        expect((s.effects ?? []).some(e => e.key === 'delayed_untap')).toBe(false); // one-shot row consumed
    });

    it('the delayed untap is "up to two" — declining ({lands: []}) untaps nothing', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('pd1', 'island')], player_2: [] },
            battlefield: { player_1: [walker('tef', 'teferi_hero_of_dominaria', 4), land('l1', 'island', true)], player_2: [] },
        });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'foresee' }).state);
        s = passUntil(s, 'end');
        s = drainStack(s, (st, pc) => pc.entityId === 'teferi_hero_of_dominaria_untap'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { lands: [] } }).state : null);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l1')!.counters!.tapped).toBe(true); // still tapped
    });

    it('with no tapped land at the end step the delayed trigger posts no choice (empty-universe totality)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('pd1', 'island')], player_2: [] },
            battlefield: { player_1: [walker('tef', 'teferi_hero_of_dominaria', 4), land('l1', 'island', false)], player_2: [] },
        });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'foresee' }).state);
        s = passUntil(s, 'end');
        s = drainStack(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'teferi_hero_of_dominaria_untap')).toBe(false);
        expect((s.effects ?? []).some(e => e.key === 'delayed_untap')).toBe(false); // row still consumed
    });

    it('−3 tucks a nonland permanent third from the top of its owner\'s library; guards a land target', () => {
        let s = makeState({
            deck: { player_1: [], player_2: [mtgCard('d0', 'island'), mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
            battlefield: {
                player_1: [walker('tef', 'teferi_hero_of_dominaria', 4)],
                player_2: [{ ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } } as MtgCardInstance,
                           land('opp_land', 'mountain', false)],
            },
        });
        // A land target is rejected.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'tuck', targets: ['opp_land'] }).error)
            .toMatch(/nonland/i);

        const t = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'tuck', targets: ['bear'] });
        expect(t.error).toBeUndefined();
        s = t.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tef')!.counters!.loyalty).toBe(1); // 4 − 3
        s = resolve(s);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false); // left the battlefield
        expect(s.fields.deck.player_2!.map(c => c.id)[2]).toBe('bear'); // third from the top
    });

    it('−8 mints the exile emblem into the command zone', () => {
        let s = makeState({
            battlefield: { player_1: [walker('tef', 'teferi_hero_of_dominaria', 8)], player_2: [] },
        });
        const e = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'chronomastery' });
        expect(e.error).toBeUndefined();
        s = resolve(e.state);
        expect(s.fields.command.player_1!.some(c => c.entityId === 'teferi_emblem')).toBe(true);
    });

    it('honors the one-loyalty-ability-per-turn latch', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')], player_2: [] },
            battlefield: { player_1: [walker('tef', 'teferi_hero_of_dominaria', 4)], player_2: [] },
        });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'foresee' }).state);
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'foresee' }).error)
            .toMatch(/already activated a loyalty ability/i);
    });
});
