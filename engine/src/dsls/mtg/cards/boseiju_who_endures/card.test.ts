// Per-card oracle test for Boseiju, Who Endures.
// Oracle:
//   "{T}: Add {G}."
//   "Channel — {1}{G}, Discard this card: Destroy target artifact, enchantment,
//    or nonbasic land an opponent controls. That player may search their library
//    for a land card with a basic land type, put it onto the battlefield, then
//    shuffle. This ability costs {1} less to activate for each legendary
//    creature you control."
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const bf = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Boseiju, Who Endures', () => {
    it('{T}: Add {G} — taps for green', () => {
        let s = makeState({ battlefield: { player_1: [bf('bose', 'boseiju_who_endures', { tapped: false })] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'bose' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toContain('G');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bose')!.counters!.tapped).toBe(true);
    });

    it('Channel: destroys an opponent nonbasic and offers THEM a basic-type search — the "may" decline arm', () => {
        let s = makeState({
            floating: { player_1: 'CG' }, // {1}{G}
            deck: { player_2: [mtgCard('comp', 'island')] }, // a basic-type land to fetch
            hand: { player_1: [mtgCard('bose', 'boseiju_who_endures')] },
            battlefield: { player_2: [bf('tun', 'tundra', { tapped: false })] },
        });
        const ch = act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'bose', targets: ['tun'] });
        expect(ch.error).toBeUndefined();
        s = ch.state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['bose']); // discard is the cost
        expect(s.fields.stack).toHaveLength(1); // respondable ability

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → destroy + post search
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('tun');
        const choice = s.fields.pending_choices[0]!;
        expect(choice.counters!.chooser).toBe('player_2'); // the DEFENDER searches

        // Decline ("may"): fail to find — the compensation land stays in the library.
        const declined = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { cardId: null } });
        expect(declined.error).toBeUndefined();
        s = declined.state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'comp')).toBe(false);
        expect(s.fields.deck.player_2!.some(c => c.id === 'comp')).toBe(true);
    });

    it('Channel target legality: not your own permanent, and not an opponent basic land', () => {
        const s = makeState({
            floating: { player_1: 'CG' },
            hand: { player_1: [mtgCard('bose', 'boseiju_who_endures')] },
            battlefield: {
                player_1: [bf('mine', 'tundra', { tapped: false })], // yours — illegal
                player_2: [bf('bas', 'island', { tapped: false })],  // basic land — illegal
            },
        });
        expect(act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'bose', targets: ['mine'] }).error).toBeDefined();
        expect(act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'bose', targets: ['bas'] }).error).toBeDefined();
    });

    it('Channel costs {1} less per legendary creature you control', () => {
        // One legendary creature reduces {1}{G} → {G}, payable with a lone {G}.
        const withLeg = makeState({
            floating: { player_1: 'G' },
            hand: { player_1: [mtgCard('bose', 'boseiju_who_endures')] },
            battlefield: { player_1: [readyCreature('leg', 'sheoldred')], player_2: [bf('tun', 'tundra', { tapped: false })] },
        });
        expect(act(withLeg, 'CHANNEL_CARD', 'player_1', { cardId: 'bose', targets: ['tun'] }).error).toBeUndefined();
        // Without a legendary creature, a lone {G} can't cover the full {1}{G}.
        const noLeg = makeState({
            floating: { player_1: 'G' },
            hand: { player_1: [mtgCard('bose', 'boseiju_who_endures')] },
            battlefield: { player_1: [], player_2: [bf('tun', 'tundra', { tapped: false })] },
        });
        expect(act(noLeg, 'CHANNEL_CARD', 'player_1', { cardId: 'bose', targets: ['tun'] }).error).toBeDefined();
    });

    it('BATCHED: two Boseijus channeled at two different nonbasics each post their own compensation search', () => {
        let s = makeState({
            floating: { player_1: 'CGCG' }, // two {1}{G} activations
            deck: { player_2: [mtgCard('c1', 'island'), mtgCard('c2', 'forest')] },
            hand: { player_1: [mtgCard('b1', 'boseiju_who_endures'), mtgCard('b2', 'boseiju_who_endures')] },
            battlefield: { player_2: [bf('t1', 'tundra', { tapped: false }), bf('t2', 'tundra', { tapped: false })] },
        });
        const c1 = act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'b1', targets: ['t1'] });
        expect(c1.error).toBeUndefined();
        s = c1.state;
        const c2 = act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'b2', targets: ['t2'] });
        expect(c2.error).toBeUndefined();
        s = c2.state;
        expect(s.fields.stack).toHaveLength(2); // two abilities, distinct target-keyed searches

        // Resolve everything, declining both compensation searches (bounded).
        s = drainStack(s, (st, pc) => {
            if (pc.entityId === 'fetch_land_search') {
                return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { cardId: null } }).state;
            }
            return null;
        });
        // Both nonbasics destroyed; neither search fired (declined), no id collision.
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['t1', 't2']);
        expect(s.fields.battlefield.player_2!.some(c => c.entityId === 'island' || c.entityId === 'forest')).toBe(false);
    });
});
