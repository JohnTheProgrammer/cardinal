// Per-card oracle test for Leyline Binding: Flash, Domain cost reduction
// ({1} less per basic land type among lands you control, colored pip never
// reduced), and the jail pattern (exile target nonland permanent an opponent
// controls until this leaves the battlefield). Reference: the shared jail
// factory's coverage in tests/cube-wave-10c-white-batch-spot-checks.test.ts
// (Portable Hole / Cathar Commando).
import { MState, makeState, mtgCard, readyCreature, act, drainStack, castingCost } from '../../tests/harness.js';

describe('Leyline Binding — Domain cost reduction', () => {
    it('counts each basic land TYPE once (duplicates do not stack) and recomputes off the LIVE battlefield', () => {
        // Two Islands + one Swamp + one Plains among lands you control → 3
        // DISTINCT basic land types (Island, Swamp, Plains), not 4 lands.
        const s: MState = makeState({
            battlefield: {
                player_1: [
                    readyCreature('i1', 'island'), readyCreature('i2', 'island'),
                    readyCreature('sw', 'swamp'), readyCreature('pl', 'plains'),
                ],
                player_2: [],
            },
            hand: { player_1: [mtgCard('lb', 'leyline_binding')], player_2: [] },
        });
        const card = s.fields.hand.player_1![0]!;
        const cost = castingCost(s, card, 'player_1');
        // Base {5}{W}, reduced by 3 (distinct basics) → {2}{W}.
        expect(cost).toBe('2W');
    });

    it('reduction is capped at the generic portion — the {W} pip is never reduced even with all 5 basic types', () => {
        const s: MState = makeState({
            battlefield: {
                player_1: [
                    readyCreature('i1', 'island'), readyCreature('sw', 'swamp'),
                    readyCreature('pl', 'plains'), readyCreature('mt', 'mountain'),
                    readyCreature('fo', 'forest'),
                ],
                player_2: [],
            },
            hand: { player_1: [mtgCard('lb', 'leyline_binding')], player_2: [] },
        });
        const card = s.fields.hand.player_1![0]!;
        expect(castingCost(s, card, 'player_1')).toBe('W'); // {0}{W}, floored — not free
    });

    it('casts at Flash speed for the reduced cost and exiles the target on resolution', () => {
        let s: MState = makeState({
            floating: { player_1: 'W', player_2: '' },
            battlefield: {
                player_1: [
                    readyCreature('i1', 'island'), readyCreature('sw', 'swamp'),
                    readyCreature('pl', 'plains'), readyCreature('mt', 'mountain'),
                    readyCreature('fo', 'forest'),
                ],
                player_2: [readyCreature('foe', 'spectral_sailor')],
            },
            hand: { player_1: [mtgCard('lb', 'leyline_binding')], player_2: [] },
            priority: 'player_1',
        });
        // Only W floating (no generic) — would fail unreduced ({5}{W}), succeeds
        // only because domain dropped the cost to {W}. Also proves Flash: cast
        // during main1 while holding priority (not the active player's only window).
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lb' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Leyline Binding resolves onto the battlefield → entry trigger poses
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'lb')).toBe(true);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'foe' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // bind ability resolves
        expect(s.fields.exile.player_2!.some(c => c.id === 'foe')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'foe')).toBe(false);
    });

    it('release: destroying Leyline Binding returns the exiled permanent to the battlefield', () => {
        // Hand-built already-bound state (mirrors the Cathar Commando /
        // Portable Hole reference test) — leyline_binding on p1's battlefield
        // already jailing p2's creature, release trigger row registered.
        let s: MState = makeState({
            floating: { player_1: '1W', player_2: '' },
            battlefield: { player_1: [readyCreature('lb', 'leyline_binding')], player_2: [] },
            hand: { player_1: [mtgCard('gl', 'get_lost')], player_2: [] },
        });
        s = {
            ...s,
            fields: {
                ...s.fields,
                exile: { ...s.fields.exile, player_2: [{ ...mtgCard('cheap', 'spectral_sailor'), owner: 'player_2', counters: { jailedBy: 'lb' } } as never] },
            },
            effects: [
                ...(s.effects ?? []),
                { instanceId: 'rel', sourceInstanceId: 'lb', sourceTemplateId: 'leyline_binding', kind: 'trigger', key: 'release', order: 0 },
            ],
        } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gl', targets: ['lb'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Get Lost resolves → destroys lb → release (looksBack)
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'lb')).toBe(false); // Leyline Binding is gone
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'cheap')).toBe(true); // prisoner freed
    });

    // The oracle text restricts the target to "a nonland permanent an opponent
    // controls". `jailPickChoice` now takes the SAME `legal` filter the entry
    // trigger uses and re-applies it in `validateAnswer`, so SUBMIT_CHOICE
    // rejects an illegal answer (the caster's own land, or own creature) even
    // when a legal target exists elsewhere to have posted the choice.
    it('rejects a target that is not a nonland permanent an opponent controls', () => {
        let s: MState = makeState({
            floating: { player_1: 'WWWWWW' },
            battlefield: {
                player_1: [readyCreature('m1', 'mountain'), readyCreature('elf', 'llanowar_elves')], // own land + own creature
                player_2: [readyCreature('foe', 'spectral_sailor')], // a legal target exists elsewhere, so the choice posts
            },
            hand: { player_1: [mtgCard('lb', 'leyline_binding')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lb' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto the battlefield → entry trigger poses bind_pick
        expect(s.fields.pending_choices[0]?.entityId).toBe('leyline_binding_bind_pick');
        // Target the caster's OWN land — illegal on two counts (it's a land,
        // and it's controlled by the caster, not an opponent).
        const illegalLand = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'm1' } });
        expect(illegalLand.error).toBeDefined();
        // Target the caster's OWN creature — nonland, but not opponent-controlled.
        const illegalOwnCreature = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'elf' } });
        expect(illegalOwnCreature.error).toBeDefined();
    });
});
