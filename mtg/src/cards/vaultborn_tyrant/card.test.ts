// Per-card oracle test for Vaultborn Tyrant:
//   Trample
//   "Whenever this creature or another creature you control with power 4 or
//    greater enters, you gain 3 life and draw a card."
//   "When this creature dies, if it's not a token, create a token that's a copy
//    of it, except it's an artifact in addition to its other types."
import { MState, mtgCard, makeState, act, drainStack, handIds, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
// Effect row a hand-built board would otherwise get from registerPrintedAbilities.
const bountyRow = (iid: string, src: string, order: number) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'vaultborn_tyrant', kind: 'trigger', key: 'bounty', order });

describe('Vaultborn Tyrant — power-4 landfall-of-creatures bounty + death copy', () => {
    it('own ETB (power 6 ≥ 4): gain 3 life and draw a card', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCGG', player_2: '' }, // {5}{G}{G}
            hand: { player_1: [mtgCard('vt', 'vaultborn_tyrant')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vt' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(23);
        expect(handIds(s, 'player_1')).toContain('d1'); // drew exactly one
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(1);
    });

    it('another creature you control with power ≥ 4 entering fires it; power < 4 does not', () => {
        // power < 4 arrival: Basking Rootwalla (1/1) — no bounty.
        let small = makeState({
            floating: { player_1: 'G', player_2: '' },
            hand: { player_1: [mtgCard('br', 'basking_rootwalla')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('vt', 'vaultborn_tyrant')], player_2: [] },
        });
        small = { ...small, effects: [bountyRow('b', 'vt', 0)] } as MState;
        const c1 = act(small, 'CAST_SPELL', 'player_1', { cardId: 'br' });
        expect(c1.error).toBeUndefined();
        small = act(c1.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        small = act(small, 'EXCHANGE_PRIORITY', 'player_2').state;
        small = drainStack(small);
        expect(small.counters.health.player_1).toBe(20); // no bounty (power 1 < 4)

        // power ≥ 4 arrival: Vengevine (4/3) — bounty fires.
        let big = makeState({
            floating: { player_1: 'CCGG', player_2: '' },
            hand: { player_1: [mtgCard('vv', 'vengevine')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('vt', 'vaultborn_tyrant')], player_2: [] },
        });
        big = { ...big, effects: [bountyRow('b', 'vt', 0)] } as MState;
        const c2 = act(big, 'CAST_SPELL', 'player_1', { cardId: 'vv' });
        expect(c2.error).toBeUndefined();
        big = act(c2.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        big = act(big, 'EXCHANGE_PRIORITY', 'player_2').state;
        big = drainStack(big);
        expect(big.counters.health.player_1).toBe(23); // gained 3
        expect(handIds(big, 'player_1')).toContain('d1');
    });

    it("an opponent's power-≥4 creature entering does NOT fire your Tyrant (control guard)", () => {
        // player_2's turn so they can hardcast a creature; Tyrant is player_1's.
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'CCGG' },
            hand: { player_1: [], player_2: [mtgCard('vv', 'vengevine')] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('vt', 'vaultborn_tyrant')], player_2: [] },
        });
        s = { ...s, effects: [bountyRow('b', 'vt', 0)] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'vv' });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(20); // Vengevine is player_2's — no bounty
        expect(handIds(s, 'player_1')).not.toContain('d1'); // did not draw
    });

    it('BATCHED: two Tyrants, one power-≥4 creature enters → both bounties fire (gain 6, draw 2)', () => {
        let s = makeState({
            floating: { player_1: 'CCGG', player_2: '' },
            hand: { player_1: [mtgCard('vv', 'vengevine')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [onField('t1', 'vaultborn_tyrant'), onField('t2', 'vaultborn_tyrant')], player_2: [] },
        });
        s = { ...s, effects: [bountyRow('b1', 't1', 0), bountyRow('b2', 't2', 1)] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vv' });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(26); // 20 + 3 + 3
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(2); // both drew
    });

    it('dies (not a token): creates an artifact copy token; a token Tyrant dying does not', () => {
        let s = makeState({
            battlefield: { player_1: [onField('vt', 'vaultborn_tyrant', { tapped: false, summoningSickness: false, damage: 6 })], player_2: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // lethal damage → SBA death
        s = drainStack(s);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'vt')).toBe(true);
        const copy = s.fields.battlefield.player_1!.find(c => c.entityId === 'vaultborn_tyrant' && c.isToken);
        expect(copy).toBeDefined();
        expect((copy as MtgCardInstance).types).toContain('artifact'); // "artifact in addition"
        expect((copy as MtgCardInstance).types).toContain('creature');

        // A TOKEN Tyrant dying makes no copy (the "if it's not a token" gate).
        let tok = makeState({
            battlefield: { player_1: [{ ...onField('tk', 'vaultborn_tyrant', { tapped: false, summoningSickness: false, damage: 6 }), isToken: true, owner: 'player_1' } as MtgCardInstance], player_2: [] },
        });
        tok = act(tok, 'EXCHANGE_PRIORITY', 'player_1').state;
        tok = drainStack(tok);
        expect(tok.fields.battlefield.player_1!.some(c => c.entityId === 'vaultborn_tyrant')).toBe(false); // no copy
    });

    it('BATCHED death: two non-token Tyrants die at once → two artifact copies (no id collision)', () => {
        let s = makeState({
            // A library: the copies entering legitimately re-fire the surviving
            // copy's bounty (a power-≥4 creature entering) — don't deck out on it.
            deck: { player_1: Array.from({ length: 8 }, (_, i) => mtgCard(`d${i}`, 'island')), player_2: [] },
            battlefield: { player_1: [
                onField('a', 'vaultborn_tyrant', { tapped: false, summoningSickness: false, damage: 6 }),
                onField('b', 'vaultborn_tyrant', { tapped: false, summoningSickness: false, damage: 6 }),
            ], player_2: [] },
        });
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1'); // both lethal → simultaneous SBA deaths
        expect(res.error).toBeUndefined(); // no duplicate-id throw
        s = drainStack(res.state);
        expect(s.fields.graveyard.player_1!.filter(c => c.entityId === 'vaultborn_tyrant').length).toBe(2);
        const copies = s.fields.battlefield.player_1!.filter(c => c.entityId === 'vaultborn_tyrant' && c.isToken);
        expect(copies).toHaveLength(2); // one per death, distinct ids
        expect(new Set(copies.map(c => c.id)).size).toBe(2);
    });
});
