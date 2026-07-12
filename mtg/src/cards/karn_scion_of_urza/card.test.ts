// Per-card oracle test for Karn, Scion of Urza. Oracle:
//   +1: Reveal the top two cards of your library. An opponent chooses one of
//       them. Put that card into your hand and exile the other with a silver
//       counter on it.
//   −1: Put a card you own with a silver counter on it from exile into your hand.
//   −2: Create a 0/0 colorless Construct artifact creature token with "This
//       token gets +1/+1 for each artifact you control."
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

const karn = (id: string, loyalty = 5) =>
    ({ ...mtgCard(id, 'karn_scion_of_urza'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;

/** Resolve the loyalty ability off the stack, bounded, stopping at a pending choice. */
function resolve(s: MState): MState {
    for (let i = 0; i < 20 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
}

describe('Karn, Scion of Urza', () => {
    it('+1 (probe): BATCHED siblings — opponent picks one revealed card to my hand, the other is exiled with a silver counter', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('t1', 'island'), mtgCard('t2', 'mountain'), mtgCard('t3', 'forest')], player_2: [] },
            battlefield: { player_1: [karn('k')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'k', abilityKey: 'probe' });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        // The opponent (player_2) chooses which of the two revealed cards goes to my hand.
        const pc = s.fields.pending_choices[0]!;
        expect(pc.entityId).toBe('karn_scion_of_urza_judge');
        expect(pc.counters!.chooser).toBe('player_2');
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { card: 't1' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        // Picked → my hand; other → my exile with a silver counter (siblings applied serially).
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('t1');
        const exiled = s.fields.exile.player_1!.find(c => c.id === 't2')!;
        expect(exiled).toBeDefined();
        expect(exiled.counters!.silverBy).toBe('player_1');
        // The untouched third card stays on top of the library.
        expect(s.fields.deck.player_1!.some(c => c.id === 't3')).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'k')!.counters!.loyalty).toBe(6);
    });

    it('+1 (probe): the opponent may only pick one of the two revealed cards', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('t1', 'island'), mtgCard('t2', 'mountain')], player_2: [] },
            battlefield: { player_1: [karn('k')], player_2: [] },
        });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'k', abilityKey: 'probe' }).state);
        // A card that was not revealed is not a legal pick.
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { card: 'not_revealed' } }).error).toBeTruthy();
    });

    it('+1 (probe): totality — an empty library posts no choice and is not a deadlock', () => {
        let s = makeState({
            deck: { player_1: [], player_2: [] },
            battlefield: { player_1: [karn('k')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'k', abilityKey: 'probe' });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect(s.fields.pending_choices).toHaveLength(0);
        // Loyalty still ticked up (the ability resolved with no reveal).
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'k')!.counters!.loyalty).toBe(6);
    });

    it('−1 (reclaim): returns a silver-countered exile I own to my hand, clearing the counter', () => {
        let s = makeState({
            exile: { player_1: [{ ...mtgCard('jailed', 'lightning_bolt'), counters: { silverBy: 'player_1' } } as MtgCardInstance], player_2: [] },
            battlefield: { player_1: [karn('k')], player_2: [] },
        });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'k', abilityKey: 'reclaim' }).state);
        const pc = s.fields.pending_choices[0]!;
        expect(pc.entityId).toBe('karn_scion_of_urza_retrieve');
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'jailed' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'jailed')).toBe(true);
        expect(s.fields.exile.player_1 ?? []).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'k')!.counters!.loyalty).toBe(4);
    });

    it('−1 (reclaim): with no silver-countered exile the ability resolves but posts no choice', () => {
        let s = makeState({
            exile: { player_1: [{ ...mtgCard('plain', 'lightning_bolt'), counters: {} } as MtgCardInstance], player_2: [] },
            battlefield: { player_1: [karn('k')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'k', abilityKey: 'reclaim' });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.hand.player_1 ?? []).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'k')!.counters!.loyalty).toBe(4);
    });

    it('−2 (assemble): creates a Construct artifact creature token', () => {
        let s = makeState({ battlefield: { player_1: [karn('k')], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'k', abilityKey: 'assemble' });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'construct_token')).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'k')!.counters!.loyalty).toBe(3);
    });

    it('only one loyalty ability per turn (CR 606.3 latch)', () => {
        let s = makeState({ battlefield: { player_1: [karn('k')], player_2: [] } });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'k', abilityKey: 'assemble' }).state);
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'k', abilityKey: 'probe' }).error).toBeTruthy();
    });
});
