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

    it('a wrong-type creature gets no rider', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('cav', 'cavern_of_souls'), counters: { tapped: false, chosenType: 'Human' } } as MtgCardInstance, { ...mtgCard('mtn', 'mountain'), counters: { tapped: false } } as MtgCardInstance], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.stack.find(c => c.id === 'bear')!.counters?.cantBeCountered ?? false).toBe(false);
    });
});
