// Per-card oracle test for Collective Brutality. Shared driver + toolkit come
// from the MTG test harness barrel (see src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, readyCreature, act, calculatePower } from '../../tests/harness.js';

// Resolve the stack by passing priority, stopping at the first pending choice.
const resolveStack = (s: MState): MState => {
    for (let i = 0; i < 30 && s.fields.stack.length > 0; i++) {
        if (s.fields.pending_choices.length > 0) break;
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};

describe('Collective Brutality — escalate modal sorcery', () => {
    it('drain mode alone: opponent loses 2 life, you gain 2 (no escalate discard needed)', () => {
        let s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: { player_1: [mtgCard('cb', 'collective_brutality')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cb', targets: ['player_2'], options: ['drain'], optionTargets: { drain: ['player_2'] } });
        expect(cast.error).toBeUndefined();
        s = resolveStack(cast.state);
        expect(s.counters.health.player_2).toBe(18);
        expect(s.counters.health.player_1).toBe(22);
    });

    it('wither mode: target creature gets -2/-2 until end of turn (a 2/2 dies)', () => {
        let s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: { player_1: [mtgCard('cb', 'collective_brutality')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('griz', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cb', targets: ['griz'], options: ['wither'], optionTargets: { wither: ['griz'] } });
        expect(cast.error).toBeUndefined();
        s = resolveStack(cast.state);
        // 2/2 → 0/0, state-based death.
        expect((s.fields.battlefield.player_2 || []).some(c => c.id === 'griz')).toBe(false);
        expect((s.fields.graveyard.player_2 || []).some(c => c.id === 'griz')).toBe(true);
    });

    it('expose mode: opponent reveals, you name an instant/sorcery, they discard it', () => {
        let s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: {
                player_1: [mtgCard('cb', 'collective_brutality')],
                player_2: [mtgCard('burn', 'shock'), mtgCard('dude', 'grizzly_bears')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cb', targets: ['player_2'], options: ['expose'], optionTargets: { expose: ['player_2'] } });
        expect(cast.error).toBeUndefined();
        s = resolveStack(cast.state);
        expect(s.fields.pending_choices[0]?.entityId).toBe('duress_pick');
        // A creature card does not qualify (instant/sorcery filter).
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'dude' } }).error).toMatch(/does not qualify/i);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'burn' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect((s.fields.graveyard.player_2 || []).some(c => c.id === 'burn')).toBe(true);
    });

    it('expose with no instant/sorcery in hand: the pick is declinable (totality)', () => {
        let s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: {
                player_1: [mtgCard('cb', 'collective_brutality')],
                player_2: [mtgCard('dude', 'grizzly_bears')],
            },
        });
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'cb', targets: ['player_2'], options: ['expose'], optionTargets: { expose: ['player_2'] } }).state);
        expect(s.fields.pending_choices[0]?.entityId).toBe('duress_pick');
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect((s.fields.graveyard.player_2 || []).length).toBe(0); // nothing discarded
    });

    it('escalate is enforced: two modes without the discard payment is rejected', () => {
        const s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: { player_1: [mtgCard('cb', 'collective_brutality'), mtgCard('fuel', 'shock')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('griz', 'grizzly_bears')] },
        });
        const bad = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'cb', targets: ['griz', 'player_2'], options: ['wither', 'drain'],
            optionTargets: { wither: ['griz'], drain: ['player_2'] },
        });
        expect(bad.error).toContain('payment.discard');
    });

    it('BATCHED two modes (wither + drain) resolve together off one cast: one discard, both effects land', () => {
        let s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: { player_1: [mtgCard('cb', 'collective_brutality'), mtgCard('fuel', 'shock')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('griz', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'cb', targets: ['griz', 'player_2'], options: ['wither', 'drain'],
            optionTargets: { wither: ['griz'], drain: ['player_2'] }, payment: { discard: ['fuel'] },
        });
        expect(cast.error).toBeUndefined();
        s = resolveStack(cast.state);
        expect((s.fields.graveyard.player_1 || []).some(c => c.id === 'fuel')).toBe(true); // escalate discard paid
        expect((s.fields.battlefield.player_2 || []).some(c => c.id === 'griz')).toBe(false); // wither killed it
        expect(s.counters.health.player_2).toBe(18); // drain
        expect(s.counters.health.player_1).toBe(22); // gain
    });
});
