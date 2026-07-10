// Per-card oracle test for Show and Tell:
//   "Each player may put an artifact, creature, enchantment, or land card from
//    their hand onto the battlefield."
// The resolveEffect posts a per-player choice (uniq `${instance.id}_${p}`) to
// every player holding an eligible card; each may decline.
import { makeState, mtgCard, act } from '../../tests/harness.js';

const castShowAndTell = (s: ReturnType<typeof makeState>) => {
    let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'snt' }).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolve → per-player choices posted
    return t;
};

describe('Show and Tell — each player may drop a permanent', () => {
    // BATCHED: one resolution posts a choice to BOTH players at once; both put a
    // permanent onto the battlefield — the two choices are simultaneous siblings.
    it('both players put a permanent onto the battlefield from one resolution', () => {
        let s = makeState({
            floating: { player_1: 'CCU', player_2: '' },
            hand: {
                player_1: [mtgCard('snt', 'show_and_tell'), mtgCard('gris', 'griselbrand')],
                player_2: [mtgCard('sheol', 'sheoldred')],
            },
        });
        s = castShowAndTell(s);
        expect(s.fields.pending_choices.filter(c => c.entityId.startsWith('show_and_tell'))).toHaveLength(2);

        const a1 = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'gris' } });
        expect(a1.error).toBeUndefined();
        const a2 = act(a1.state, 'SUBMIT_CHOICE', 'player_2', { answer: { card: 'sheol' } });
        expect(a2.error).toBeUndefined();
        s = a2.state;
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('gris');
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toContain('sheol');
        expect(s.fields.hand.player_1!.map(c => c.id)).not.toContain('gris');
    });

    it('a player may decline (card: null) — nothing enters for them', () => {
        let s = makeState({
            floating: { player_1: 'CCU', player_2: '' },
            hand: {
                player_1: [mtgCard('snt', 'show_and_tell'), mtgCard('gris', 'griselbrand')],
                player_2: [mtgCard('sheol', 'sheoldred')],
            },
        });
        s = castShowAndTell(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).state; // p1 declines
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { card: 'sheol' } }).state;
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0);
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('gris'); // kept in hand
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toContain('sheol');
    });

    it('only players holding a permanent card get a choice (nonpermanent hands are skipped)', () => {
        let s = makeState({
            floating: { player_1: 'CCU', player_2: '' },
            // p1 has Griselbrand; p2 holds only an instant → no choice for p2.
            hand: {
                player_1: [mtgCard('snt', 'show_and_tell'), mtgCard('gris', 'griselbrand')],
                player_2: [mtgCard('bolt', 'lightning_bolt')],
            },
        });
        s = castShowAndTell(s);
        const posted = s.fields.pending_choices.filter(c => c.entityId.startsWith('show_and_tell'));
        expect(posted).toHaveLength(1);
        expect(posted[0]!.counters!.chooser).toBe('player_1');
    });

    it('rejects putting a nonpermanent or a card not in hand', () => {
        let s = makeState({
            floating: { player_1: 'CCU', player_2: '' },
            hand: {
                player_1: [mtgCard('snt', 'show_and_tell'), mtgCard('gris', 'griselbrand'), mtgCard('bolt', 'lightning_bolt')],
                player_2: [],
            },
        });
        s = castShowAndTell(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } }).error).toMatch(/not a permanent/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'ghost' } }).error).toMatch(/not in your hand/i);
    });

    it('empty universe: no eligible card anywhere → the spell resolves posting no choices', () => {
        let s = makeState({
            floating: { player_1: 'CCU', player_2: '' },
            hand: { player_1: [mtgCard('snt', 'show_and_tell')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'snt' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const resolved = act(s, 'EXCHANGE_PRIORITY', 'player_2');
        expect(resolved.error).toBeUndefined();
        expect(resolved.state.fields.pending_choices.filter(c => c.entityId.startsWith('show_and_tell'))).toHaveLength(0);
        expect(resolved.state.fields.graveyard.player_1!.map(c => c.id)).toContain('snt'); // sorcery to graveyard
    });
});
