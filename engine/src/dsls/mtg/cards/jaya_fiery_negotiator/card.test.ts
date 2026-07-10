// Per-card oracle test for Jaya, Fiery Negotiator (a planeswalker). Oracle:
//   +1: Create a 1/1 red Monk creature token with prowess.
//   −1: Exile the top two cards of your library. Choose one of them. You may
//       play that card this turn.
//   −2: Choose target creature an opponent controls. Whenever you attack this
//       turn, Jaya deals damage equal to the number of attacking creatures to
//       that creature.
//   −8: You get an emblem with "Whenever you cast a red instant or sorcery spell,
//       copy it twice. You may choose new targets for the copies."
// The shared loyalty latch/timing lives in jaya-loyalty-machinery.test.ts; here
// we pin each ability's effect, the impulse one-card branch, and the −2 delayed
// trigger's mark (dormant until stamped, damage = attacker count at declaration).
import { MState, mtgCard, makeState, readyCreature, act, passUntil, declareAttackers, drainStack, MtgCardInstance } from '../../tests/harness.js';

const walker = (id: string, loyalty: number) =>
    ({ ...mtgCard(id, 'jaya_fiery_negotiator'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const jayaOf = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'jaya');
const resolve = (s: MState) => {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    return drainStack(s);
};

describe('Jaya, Fiery Negotiator', () => {
    it('+1 creates a 1/1 red Monk token and lifts loyalty to 5', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [walker('jaya', 4)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'make_monk' });
        expect(a.error).toBeUndefined();
        s = a.state;
        expect(jayaOf(s)!.counters!.loyalty).toBe(5);
        s = resolve(s);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'monk_token')).toHaveLength(1);
    });

    it('−1 exiles the top two; the chosen card gains a this-turn play permission, the other is marooned', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('shk', 'shock'), mtgCard('mtn', 'mountain'), mtgCard('deep', 'island')], player_2: [] },
            battlefield: { player_1: [walker('jaya', 4)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'impulse_two' }).state;
        s = resolve(s);
        expect(s.fields.exile.player_1!.map(c => c.id).sort()).toEqual(['mtn', 'shk']);
        const pick = s.fields.pending_choices.find(c => c.entityId === 'jaya_fiery_negotiator_pick_impulse');
        expect(pick).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { play: 'mtn' } }).state; // keep the land
        const played = act(s, 'PLAY_LAND', 'player_1', { cardId: 'mtn' });
        expect(played.error).toBeUndefined();
        expect(played.state.fields.battlefield.player_1!.some(c => c.id === 'mtn')).toBe(true);
        // The unchosen Shock has no permission → cannot be cast from exile.
        expect(act(played.state, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).error).toBeTruthy();
    });

    it('−1 with a single-card library grants that card the permission directly — no choice to make', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('lone', 'mountain')], player_2: [] },
            battlefield: { player_1: [walker('jaya', 4)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'impulse_two' }).state;
        s = resolve(s);
        expect(s.fields.exile.player_1!.map(c => c.id)).toEqual(['lone']);
        expect(s.fields.pending_choices).toHaveLength(0); // nothing to choose
        expect(act(s, 'PLAY_LAND', 'player_1', { cardId: 'lone' }).error).toBeUndefined();
    });

    it('−8 mints the copy emblem into the command zone (loyalty 9 → 1)', () => {
        let s = makeState({
            deck: { player_1: [], player_2: [] },
            battlefield: { player_1: [walker('jaya', 9)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'emblem' });
        expect(a.error).toBeUndefined();
        s = a.state;
        expect(jayaOf(s)!.counters!.loyalty).toBe(1);
        s = resolve(s);
        expect(s.fields.command.player_1!.some(c => c.entityId === 'jaya_emblem')).toBe(true);
    });

    // −2 stamps a dormant delayed trigger that only bites once a mark exists,
    // dealing damage equal to the NUMBER OF ATTACKING CREATURES computed at the
    // DECLARE_ATTACKERS event (spec §4.1a: an ordinal read at emit, not a latch).
    it("−2's mark burns the target for the attacker count on the next attack — and is silent unmarked", () => {
        // Jaya must be CAST so its ambush trigger row is actually registered
        // (a hand-built board skips registerPrintedAbilities).
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('jaya', 'jaya_fiery_negotiator')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('sw1', 'monastery_swiftspear'), readyCreature('sw2', 'monastery_swiftspear')],
                player_2: [{ ...readyCreature('big', 'tempest_djinn'), counters: { tapped: false, summoningSickness: false, damage: 0 } }],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'jaya' }).state;
        s = resolve(s); // Jaya resolves; ambush trigger registered (dormant)

        // Unmarked: an attack deals no Jaya damage (dormant trigger returns []).
        let probe = passUntil(s, 'combat_attackers');
        probe = declareAttackers(probe, 'player_1', ['sw1']).state;
        probe = drainStack(probe);
        expect(probe.fields.battlefield.player_2!.find(c => c.id === 'big')!.counters!.damage ?? 0).toBe(0);

        // Now mark and attack with both: Jaya deals 2 (two attackers) to the mark.
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'mark_ambush', targets: ['big'] }).state;
        s = resolve(s);
        s = passUntil(s, 'combat_attackers');
        s = declareAttackers(s, 'player_1', ['sw1', 'sw2']).state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'big')!.counters!.damage).toBe(2);
    });

    it('the shared once-per-turn loyalty latch blocks a second activation', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [walker('jaya', 4)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'make_monk' }).state;
        s = resolve(s); // let the +1 leave the stack (sorcery-speed timing)
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'impulse_two' }).error)
            .toMatch(/already activated a loyalty ability/i);
    });
});
