// Per-card oracle test for Etali, Primal Conqueror — the ETB "each player
// exiles to a nonland (free for you)" trigger, trample, and the sorcery-speed
// transform. (The wave suite covers the phyrexian-payment matrix; this is
// card-focused.)
import { MState, mtgCard, makeState, readyCreature, act, drainStack, hasKeyword } from '../../tests/harness.js';

const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;

describe('Etali, Primal Conqueror', () => {
    it('BATCHED ETB: BOTH players\' libraries are walked in one resolution; each stopping nonland is {0}-castable by Etali\'s controller', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRRR', player_2: '' }, // {5}{R}{R}
            hand: { player_1: [mtgCard('etali', 'etali_primal_conqueror')], player_2: [] },
            deck: {
                player_1: [mtgCard('l1', 'island'), mtgCard('l2', 'mountain'), mtgCard('n1', 'shock'), mtgCard('rest1', 'island')],
                player_2: [mtgCard('l3', 'forest'), mtgCard('n2', 'llanowar_elves'), mtgCard('rest2', 'mountain')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'etali' });
        expect(cast.error).toBeUndefined();
        s = drainStack(resolve(cast.state));

        // player_1: two lands + the stopping nonland exiled; the rest stays in the library.
        expect(s.fields.exile.player_1!.map(c => c.id).sort()).toEqual(['l1', 'l2', 'n1']);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['rest1']);
        // player_2: one land + the stopping nonland exiled (walked in the SAME resolution).
        expect(s.fields.exile.player_2!.map(c => c.id).sort()).toEqual(['l3', 'n2']);
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['rest2']);

        // STRICT (the printed card): both stopping nonlands — even the
        // opponent's — are offered to player_1 DURING the resolution via the
        // window_cast pick, castable in any order.
        let pc = (s.fields.pending_choices ?? [])[0]!;
        expect(pc?.entityId).toBe('window_cast');
        // Cast the opponent's Llanowar Elves first ("any order"), for free.
        let r = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: { card: 'n2' } });
        expect(r.error).toBeUndefined();
        s = r.state;
        // The Elves sit ON THE STACK while the remainder pick pends (every
        // window cast happens during the resolution; they resolve after).
        expect(s.fields.stack.some(c => c.id === 'n2')).toBe(true);
        // DECLINE the Shock — the window closes; then everything resolves.
        pc = (s.fields.pending_choices ?? [])[0]!;
        expect(pc?.entityId).toBe('window_cast');
        r = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: {} });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('n2'); // cast under P1's control
        // NO lingering permission: the declined card is dead in exile — a
        // later 'granted' cast is refused (the pre-strict impulse divergence).
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'n1', method: 'granted', targets: ['player_2'] }).error).toBeTruthy();
    });

    it('ETB: a player whose top cards are all lands exiles their whole library with no free-cast grant', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRRR', player_2: '' },
            hand: { player_1: [mtgCard('etali', 'etali_primal_conqueror')], player_2: [] },
            deck: {
                player_1: [mtgCard('n1', 'shock')], // a nonland right away
                player_2: [mtgCard('l1', 'forest'), mtgCard('l2', 'mountain')], // all lands
            },
        });
        s = drainStack(resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'etali' }).state));
        expect(s.fields.exile.player_2!.map(c => c.id).sort()).toEqual(['l1', 'l2']);
        expect(s.fields.deck.player_2 ?? []).toHaveLength(0);
        for (const c of s.fields.exile.player_2!) {
            expect(c.counters?.grantedCastCost).toBeUndefined(); // no nonland reached → nothing stamped
        }
    });

    it('has trample', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('etali', 'etali_primal_conqueror')], player_2: [] } });
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'etali')!, 'trample')).toBe(true);
    });

    it('{9}{G/P}: transforms into the Primal Sickness back face (paid with green mana)', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCCCCG', player_2: '' }, // {9}{G}
            battlefield: { player_1: [readyCreature('etali', 'etali_primal_conqueror')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'etali', abilityKey: 'ascend' });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'etali')!.entityId).toBe('etali_primal_sickness');
    });

    it('"Activate only as a sorcery": ascend is rejected while the stack is non-empty', () => {
        const s = makeState({
            floating: { player_1: 'CCCCCCCCCG', player_2: '' },
            stack: [mtgCard('dummy', 'shock')],
            battlefield: { player_1: [readyCreature('etali', 'etali_primal_conqueror')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'etali', abilityKey: 'ascend' }).error).toBeTruthy();
    });
});
