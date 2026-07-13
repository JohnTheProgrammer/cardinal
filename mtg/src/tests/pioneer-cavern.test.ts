// ─── Cavern of Souls — attunement, typed mana, the uncounterable rider ───────
// Tests authored from the oracle text, independently of the implementation.
import { mtgCard, makeState, act, drainStack, MtgCardInstance } from './harness.js';

describe('Cavern of Souls', () => {
    it('chooses a type on entry; plan-tapped casts of that type cannot be countered', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('cav', 'cavern_of_souls'), mtgCard('mage', 'soul_scar_mage')], player_2: [mtgCard('cs', 'counterspell')] },
            floating: { player_2: 'UU', player_1: '' },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'cav' }).state;
        s = drainStack(s);
        const attune = (s.fields.pending_choices ?? [])[0]!;
        expect(attune).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: attune.id, answer: { type: 'Human' } }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cav')!.counters?.chosenType).toBe('Human');

        // Cast the Human Wizard with no float: the plan taps the Cavern.
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mage' });
        expect(r.error).toBeUndefined();
        s = r.state;
        const onStack = s.fields.stack.find(c => c.id === 'mage')!;
        expect(onStack.counters?.cantBeCountered).toBe(true);

        // The opponent's Counterspell bounces off.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'cs', targets: ['mage'] }).error)
            .toContain("can't be countered");
    });

    it("a wrong-type creature CANNOT be paid with the chosen-type mana at all", () => {
        let s = makeState({
            hand: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('cav', 'cavern_of_souls'), counters: { tapped: false, chosenType: 'Human' } } as MtgCardInstance, { ...mtgCard('mtn', 'mountain'), counters: { tapped: false } } as MtgCardInstance], player_2: [] },
        });
        // {1}{G} with only Human-typed colored mana + a Mountain: the Bear
        // (not a Human) can't touch the typed mana — the cast is unpayable.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' }).error).toBeTruthy();
    });

    it('FLOATED chosen-type mana keeps both the spend restriction and the rider', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('mage', 'soul_scar_mage'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('cav', 'cavern_of_souls'), counters: { tapped: false, chosenType: 'Human' } } as MtgCardInstance], player_2: [] },
        });
        // Float {R} off the Cavern (the 'r' key), tagged Human.
        const m = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cav', abilityKey: 'r' });
        expect(m.error).toBeUndefined();
        s = m.state;
        expect(s.counters.floating_mana_typed.player_1).toBe('Human:R');
        // The floated mana cannot pay for a NON-creature spell.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] }).error).toBeTruthy();
        // It pays for the Human — and the rider survives the float.
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mage' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana_typed.player_1).toBe('');
        expect(s.fields.stack.find(c => c.id === 'mage')!.counters?.cantBeCountered).toBe(true);
    });
});
