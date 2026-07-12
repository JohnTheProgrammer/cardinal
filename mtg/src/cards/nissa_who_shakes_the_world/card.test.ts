// Per-card oracle test, co-located with the card def. Complements the wave
// coverage (wave-10n) with the mana-bonus subtype gate, +1 target guards /
// "up to one" no-op, and the −8 fetch totality + non-Forest rejection.
// Shared driver helpers come from the MTG test harness barrel.
import { MState, mtgCard, makeState, act, isCreatureNow, MtgCardInstance } from '../../tests/harness.js';

const walker = (id: string, loyalty: number) =>
    ({ ...mtgCard(id, 'nissa_who_shakes_the_world'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const land = (id: string, entityId: string, tapped = false) =>
    ({ ...mtgCard(id, entityId), counters: { tapped, summoningSickness: false, damage: 0 } }) as MtgCardInstance;

/** Resolve a loyalty ability off the stack, stopping at any pending choice. */
function resolveStack(s: MState): MState {
    for (let i = 0; i < 20 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
}

describe('Nissa, Who Shakes the World', () => {
    it('mana bonus is Forest-gated and applies per tap: two Forests → four {G}, a non-Forest land unaffected', () => {
        let s = makeState({ battlefield: { player_1: [
            walker('nissa', 5), land('f1', 'forest'), land('f2', 'forest'), land('isl', 'island'),
        ], player_2: [] } });
        // Non-Forest land: {U} only, no bonus.
        const isl = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'isl' });
        expect(isl.error).toBeUndefined();
        expect(isl.state.counters.floating_mana.player_1).toBe('U');
        // Each Forest tapped adds its {G} + Nissa's additional {G} to the same pool.
        s = act(isl.state, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'f1' }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'f2' }).state;
        expect(s.counters.floating_mana.player_1).toBe('UGGGG'); // U + (GG) + (GG)
    });

    it('+1 (terra) guards its target: not-a-land, an opponent-controlled land, and "up to one" no-op', () => {
        const s = makeState({ battlefield: {
            player_1: [walker('nissa', 5), land('mine', 'forest'), { ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } } as MtgCardInstance],
            player_2: [land('theirs', 'forest')],
        } });
        // A creature (non-land) is rejected.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'nissa', abilityKey: 'terra', targets: ['bear'], payment: {} }).error).toBeDefined();
        // An opponent's land is rejected.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'nissa', abilityKey: 'terra', targets: ['theirs'], payment: {} }).error).toBeDefined();
        // "Up to one": zero targets is legal — loyalty ticks up, nothing animates.
        const zero = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'nissa', abilityKey: 'terra', targets: [], payment: {} });
        expect(zero.error).toBeUndefined();
        const after = resolveStack(zero.state);
        expect(after.fields.battlefield.player_1!.find(c => c.id === 'nissa')!.counters!.loyalty).toBe(6);
        expect(isCreatureNow(after, after.fields.battlefield.player_1!.find(c => c.id === 'mine')!)).toBe(false);
    });

    it('−8 (cataclysm): rejects a non-Forest fetch and is answerable with the empty selection (totality)', () => {
        let s = makeState({
            battlefield: { player_1: [walker('nissa', 8), land('home', 'forest')], player_2: [] },
            deck: { player_1: [mtgCard('f1', 'forest'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
        });
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'nissa', abilityKey: 'cataclysm', targets: [], payment: {} }).state);
        const choice = s.fields.pending_choices.find(c => c.entityId === 'nissa_who_shakes_the_world_fetch_forests')!;
        expect(choice).toBeDefined();
        // A non-Forest library card can't be fetched.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['bolt'] } }).error).toBeDefined();
        // The empty selection is always a legal answer (search "any number").
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: [] } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.command.player_1!.some(c => c.entityId === 'nissa_emblem')).toBe(true); // emblem still minted
        expect(s.fields.deck.player_1!.some(c => c.id === 'f1')).toBe(true);   // Forest left in library
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'f1')).toBe(false);
    });

    it('−8 with an empty library still resolves (emblem minted, empty fetch)', () => {
        let s = makeState({
            battlefield: { player_1: [walker('nissa', 8), land('home', 'forest')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'nissa', abilityKey: 'cataclysm', targets: [], payment: {} }).state);
        const choice = s.fields.pending_choices.find(c => c.entityId === 'nissa_who_shakes_the_world_fetch_forests')!;
        expect(choice).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: [] } }).state;
        expect(s.fields.command.player_1!.some(c => c.entityId === 'nissa_emblem')).toBe(true);
    });
});
