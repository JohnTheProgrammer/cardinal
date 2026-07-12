// Per-card oracle test, co-located with the card def. Revealing Eye is the
// back face of Concealing Curtains (transform). Oracle: "Menace / When this
// creature transforms into Revealing Eye, target opponent reveals their
// hand. You may choose a nonland card from it. If you do, that player
// discards that card, then draws a card." 3/4, menace, no mana cost of its
// own (a transform back face). Front face (concealing_curtains, NOT in this
// batch — read-only cross-reference) is a 0/4 Defender that transforms for
// {2}{B}, sorcery speed.
import { MState, makeState, mtgCard, act, drainStack, calculatePower, calculateToughness, hasKeyword, currentTypes } from '../../tests/harness.js';
import { MtgCardInstance } from '../../types.js';

describe('Revealing Eye (Concealing Curtains transform)', () => {
    const creature = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0, ...counters } }) as MtgCardInstance;

    it('transforms into a 3/4 Menace creature and forces a discard+draw when a nonland card is chosen', () => {
        let s = makeState({
            floating: { player_1: 'BBB', player_2: '' },
            battlefield: { player_1: [creature('cc', 'concealing_curtains')], player_2: [] },
            hand: { player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('isl', 'island')], player_1: [] },
            deck: { player_2: [mtgCard('d1', 'mountain')], player_1: [] },
        });
        const open = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'open' });
        expect(open.error).toBeUndefined();
        s = open.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // transform resolves

        const eye = s.fields.battlefield.player_1!.find(c => c.id === 'cc')!;
        expect(eye.entityId).toBe('revealing_eye');
        expect(calculatePower(s, eye)).toBe(3);
        expect(calculateToughness(s, eye)).toBe(4);
        expect(hasKeyword(s, eye, 'menace')).toBe(true);
        expect(currentTypes(s, eye)).toContain('creature');

        // The "when this transforms" ability is itself a TRIGGER (CR 603.3):
        // it sits on the stack and needs priority passes to resolve before it
        // posts the extract choice.
        s = drainStack(s);
        expect(s.fields.pending_choices[0]!.entityId).toBe('concealing_curtains_extract');
        const answer = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } });
        expect(answer.error).toBeUndefined();
        s = answer.state;

        expect(s.fields.hand.player_2!.some(c => c.id === 'bolt')).toBe(false); // discarded
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.fields.hand.player_2!.some(c => c.id === 'd1')).toBe(true); // then drew
    });

    it('declining leaves the opponent\'s hand untouched (no forced discard)', () => {
        let s = makeState({
            floating: { player_1: 'BBB', player_2: '' },
            battlefield: { player_1: [creature('cc', 'concealing_curtains')], player_2: [] },
            hand: { player_2: [mtgCard('bolt', 'lightning_bolt')], player_1: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'open' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the "when this transforms" trigger resolves off the stack (CR 603.3)

        const answer = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(answer.error).toBeUndefined();
        s = answer.state;
        expect(s.fields.hand.player_2!.map(c => c.id)).toEqual(['bolt']); // untouched
    });
});
