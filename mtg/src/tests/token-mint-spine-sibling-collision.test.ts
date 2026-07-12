// The token-minting spine (dsls/shared.ts `mintTokens`) and its collision
// invariant: two reflexive-trigger token mints of the SAME template in ONE
// settle batch (two different source cards, one event) must NOT collide — each
// firing's ordinal (`uniq`) disambiguates the id BY CONSTRUCTION (spec §4.1a).
// A lone mint keeps the documented `token_<template>_<controller>_<base>` scheme.
import { MState, mtgCard, makeState, act, drainStack, mtgDsl, GameAction } from './harness.js';
import { mintCreatureTokens } from '../utils.js';

// Two DISTINCT synthetic source cards. Each is a 1/1 that, whenever its
// controller casts a spell, reflexively creates a Treasure token — passing its
// firing `index` as the spine's collision disambiguator. Both minting the SAME
// `treasure_token` template off one SPELL_CAST is the canonical collision.
const makerDef = (id: string) => ({
    id, name: id, types: ['creature'], manaCost: '', power: 1, toughness: 1,
    triggers: {
        make: {
            on: 'SPELL_CAST',
            handle: (state: MState, self: { id: string }, _action: GameAction, index: number): GameAction[] => {
                const loc = (state.fields.battlefield.player_1 || []).find(c => c.id === self.id)
                    ?? (state.fields.battlefield.player_2 || []).find(c => c.id === self.id);
                const controller = state.players.find(p => (state.fields.battlefield[p] || []).some(c => c.id === self.id));
                if (!loc || !controller) return [];
                // Reflexive mint — the hazard class. `uniq: index` makes siblings safe.
                return mintCreatureTokens(state, 'treasure_token', controller, 1, { uniq: index });
            },
        },
    },
});

describe('token-mint spine: sibling same-template mints are collision-proof', () => {
    beforeAll(() => {
        (mtgDsl.cards as Record<string, unknown>)['synth_tmaker_a'] = makerDef('synth_tmaker_a');
        (mtgDsl.cards as Record<string, unknown>)['synth_tmaker_b'] = makerDef('synth_tmaker_b');
        (mtgDsl.cards as Record<string, unknown>)['synth_noop'] = { id: 'synth_noop', name: 'Noop', types: ['instant'], manaCost: '' };
    });
    afterAll(() => {
        delete (mtgDsl.cards as Record<string, unknown>)['synth_tmaker_a'];
        delete (mtgDsl.cards as Record<string, unknown>)['synth_tmaker_b'];
        delete (mtgDsl.cards as Record<string, unknown>)['synth_noop'];
    });

    const treasures = (s: MState) => (s.fields.battlefield.player_1 || []).filter(c => c.entityId === 'treasure_token');

    it('two different sources minting one token template in one settle batch: both exist, distinct ids, no throw', () => {
        // Both makers already on the battlefield with their triggers registered
        // (cast + resolved), so a THIRD cast fires them SIMULTANEOUSLY.
        let s = makeState({
            hand: {
                player_1: [mtgCard('mA', 'synth_tmaker_a'), mtgCard('mB', 'synth_tmaker_b'), mtgCard('noop', 'synth_noop')],
                player_2: [],
            },
        });
        // Bring maker A into play (registers its SPELL_CAST trigger).
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mA' }).state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mA')).toBe(true);

        // Bring maker B into play. Casting B is itself a SPELL_CAST, so A fires
        // ONCE here (a lone mint) — established as a baseline of one Treasure.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mB' }).state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mB')).toBe(true);
        const before = treasures(s).length;

        // THE COLLISION SCENARIO: cast a third spell. Both A and B see the SAME
        // SPELL_CAST in ONE settle batch and each mints a Treasure against ONE
        // snapshot — the classic sibling-mint collision. Must not throw.
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'noop' });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);

        const after = treasures(s);
        // Exactly two Treasures were born in that one batch (A's + B's).
        expect(after.length).toBe(before + 2);
        // Distinct ids — no PLACE_ENTITY duplicate-id throw could have occurred.
        const ids = new Set(after.map(c => c.id));
        expect(ids.size).toBe(after.length);
    });
});

describe('token-mint spine: lone mint keeps the documented id scheme', () => {
    it('a single mint (no uniq) is exactly token_<template>_<controller>_<base>', () => {
        const s = makeState();               // entity_seq starts at 0
        const actions = mintCreatureTokens(s, 'treasure_token', 'player_1', 1);
        const place = actions.find(a => a.type === 'PLACE_ENTITY')!;
        const id = (place.payload as { entity: { id: string } }).entity.id;
        expect(id).toBe('token_treasure_token_player_1_0');
    });

    it('a reflexive-trigger mint appends the firing ordinal beyond the base scheme', () => {
        const s = makeState();
        const a0 = mintCreatureTokens(s, 'treasure_token', 'player_1', 1, { uniq: 0 });
        const a1 = mintCreatureTokens(s, 'treasure_token', 'player_1', 1, { uniq: 1 });
        const idOf = (acts: GameAction[]) => (acts.find(a => a.type === 'PLACE_ENTITY')!.payload as { entity: { id: string } }).entity.id;
        // Same snapshot (same base) — siblings — but distinct disambiguators.
        expect(idOf(a0)).toBe('token_treasure_token_player_1_0_0');
        expect(idOf(a1)).toBe('token_treasure_token_player_1_0_1');
        expect(idOf(a0)).not.toBe(idOf(a1));
    });
});
