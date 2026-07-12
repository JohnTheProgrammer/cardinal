// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, currentSubtypes, MtgCardInstance } from '../../tests/harness.js';

// A registered trigger row (a hand-built board never runs registerPrintedAbilities).
const trigRow = (iid: string, src: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'ajani_nacatl_pariah', kind: 'trigger' as const, key, order: 0 });
// A Cat token instance already wounded to lethal (2/1, so 1 damage kills it on
// the next SBA sweep) — a clean single-batch death without staging combat.
const dyingCat = (id: string) => ({ ...readyCreature(id, 'cat_warrior_token'), counters: { tapped: false, summoningSickness: false, damage: 1 } });

describe('Ajani, Nacatl Pariah — the Cat token ETB and the vengeance flip', () => {
    it("first_friend: when Ajani enters, create a 2/1 white Cat Warrior token", () => {
        let s = makeState({
            floating: { player_1: '1W', player_2: '' },
            hand: { player_1: [mtgCard('ajani', 'ajani_nacatl_pariah')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ajani' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Ajani resolves → ETB trigger on the stack
        s = drainStack(s);                                  // the ETB trigger resolves and mints the token
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'cat_warrior_token');
        expect(tokens).toHaveLength(1);
        expect(calculatePower(s, tokens[0]!)).toBe(2);
        expect(calculateToughness(s, tokens[0]!)).toBe(1);
        expect(currentSubtypes(s, tokens[0]!)).toEqual(expect.arrayContaining(['Cat', 'Warrior']));
    });

    it('vengeance: another Cat dying lets you transform — accept flips Ajani to the Avenger (loyalty 3)', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('ajani', 'ajani_nacatl_pariah'), dyingCat('cat')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('v', 'ajani', 'vengeance')] } as MState;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // SBA kills the Cat → vengeance fires onto the stack
        s = drainStack(s);                                  // trigger resolves → posts the avenge choice
        expect(s.fields.pending_choices.filter(c => c.entityId === 'ajani_nacatl_pariah_avenge')).toHaveLength(1);
        const flip = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { transform: true } });
        expect(flip.error).toBeUndefined();
        s = flip.state;
        const avenger = s.fields.battlefield.player_1!.find(c => c.entityId === 'ajani_nacatl_avenger')!;
        expect(avenger).toBeDefined();
        expect(avenger.counters!.loyalty).toBe(3);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'ajani_nacatl_pariah')).toBe(false);
    });

    it('vengeance is a "may": declining leaves Ajani on the front face, unflipped', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('ajani', 'ajani_nacatl_pariah'), dyingCat('cat')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('v', 'ajani', 'vengeance')] } as MState;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = drainStack(s);
        expect(s.fields.pending_choices.filter(c => c.entityId === 'ajani_nacatl_pariah_avenge')).toHaveLength(1);
        const stay = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { transform: false } });
        expect(stay.error).toBeUndefined();
        s = stay.state;
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'ajani_nacatl_pariah')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'ajani_nacatl_avenger')).toBe(false);
    });

    it('BATCHED: two Cats dying in one SBA batch pose the flip exactly once (coalesceBatch)', () => {
        // "Whenever ONE OR MORE other Cats you control die" is one trigger per
        // death batch (CR 603.2a) — two simultaneous deaths must not queue two
        // avenge choices or an ordering prompt.
        let s = makeState({
            battlefield: { player_1: [readyCreature('ajani', 'ajani_nacatl_pariah'), dyingCat('cat1'), dyingCat('cat2')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('v', 'ajani', 'vengeance')] } as MState;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1'); // both Cats die in one batch
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.pending_choices.some(c => c.entityId === 'order_triggers')).toBe(false); // one firing, no ordering
        s = drainStack(s);
        expect(s.fields.pending_choices.filter(c => c.entityId === 'ajani_nacatl_pariah_avenge')).toHaveLength(1);
        expect(s.fields.graveyard.player_1!.filter(c => c.entityId === 'cat_warrior_token')).toHaveLength(2); // both dead
    });

    it('a dying NON-Cat does not pose the avenge choice', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('ajani', 'ajani_nacatl_pariah'),
                { ...readyCreature('nc', 'tempest_djinn'), counters: { tapped: false, summoningSickness: false, damage: 99 } } as MtgCardInstance], player_2: [] },
        });
        s = { ...s, effects: [trigRow('v', 'ajani', 'vengeance')] } as MState;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1'); // the non-Cat dies
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.pending_choices.filter(c => c.entityId === 'ajani_nacatl_pariah_avenge')).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'ajani_nacatl_pariah')).toBe(true); // stayed a creature
    });
});
