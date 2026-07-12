// Per-card oracle test for Squee, Goblin Nabob.
// "At the beginning of your upkeep, you may return this card from your
//  graveyard to your hand." — an inherited trigger that fires FROM the
//  graveyard (MTG_INHERITED_FIELDS), a "you may" choice, owner-scoped.
import { MState, mtgCard, makeState, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

describe('Squee, Goblin Nabob — recur from the graveyard each upkeep', () => {
    // Squee's persistence trigger is registered on the battlefield and kept
    // alive in the graveyard (inheritedFields). A hand-built graveyard board
    // never ran registerPrintedAbilities, so seed the trigger row by hand
    // (the harness-sanctioned "seed manual effects rows" path).
    const persistRow = (id: string) =>
        ({ instanceId: `persist_${id}`, sourceInstanceId: id, sourceTemplateId: 'squee_goblin_nabob', kind: 'trigger', key: 'persistence', order: 0 } as NonNullable<MState['effects']>[number]);
    const deck = () => ({
        player_1: Array.from({ length: 6 }, (_, i) => mtgCard(`d1_${i}`, 'island')),
        player_2: Array.from({ length: 6 }, (_, i) => mtgCard(`d2_${i}`, 'mountain')),
    });
    const withRows = (s: MState, ...ids: string[]): MState => ({ ...s, effects: [...(s.effects ?? []), ...ids.map(persistRow)] });
    // Reach player_1's next upkeep, then drain so the on-stack trigger resolves
    // and posts its return choice.
    const toOwnUpkeep = (s: MState) => passUntil(passUntil(s, 'upkeep', 'player_2'), 'upkeep', 'player_1');

    it("returns Squee on the owner's upkeep when they say yes", () => {
        let s = withRows(makeState({ deck: deck(), graveyard: { player_1: [mtgCard('squee', 'squee_goblin_nabob')], player_2: [] } }), 'squee');
        s = drainStack(toOwnUpkeep(s));
        const choice = s.fields.pending_choices.find(c => c.entityId === 'squee_goblin_nabob_return');
        expect(choice).toBeDefined();
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { return: true } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.hand.player_1!.some(c => c.id === 'squee')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'squee')).toBe(false);
    });

    it('is a "you may" — declining leaves Squee in the graveyard', () => {
        let s = withRows(makeState({ deck: deck(), graveyard: { player_1: [mtgCard('squee', 'squee_goblin_nabob')], player_2: [] } }), 'squee');
        s = drainStack(toOwnUpkeep(s));
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { return: false } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.hand.player_1!.some(c => c.id === 'squee')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'squee')).toBe(true);
    });

    it("only the owner's upkeep triggers it (not the opponent's)", () => {
        // Squee in player_1's graveyard; step through to player_2's upkeep.
        let s = withRows(makeState({ deck: deck(), graveyard: { player_1: [mtgCard('squee', 'squee_goblin_nabob')], player_2: [] } }), 'squee');
        s = drainStack(passUntil(s, 'upkeep', 'player_2'));
        expect(s.fields.pending_choices.some(c => c.entityId === 'squee_goblin_nabob_return')).toBe(false);
        expect(s.fields.stack.some(c => c.entityId === 'squee_goblin_nabob_return')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'squee')).toBe(true);
    });

    it('BATCHED: two Squees in the graveyard both fire; each choice returns its own card', () => {
        let s = withRows(makeState({ deck: deck(), graveyard: { player_1: [mtgCard('squeeA', 'squee_goblin_nabob'), mtgCard('squeeB', 'squee_goblin_nabob')], player_2: [] } }), 'squeeA', 'squeeB');
        s = toOwnUpkeep(s);
        // Two simultaneous upkeep triggers, same controller → an order choice
        // (drainStack auto-answers it), then each resolves its own return
        // choice keyed on counters.squee = self.id (bug class b / f).
        s = drainStack(s, (st, pc) => pc.entityId === 'squee_goblin_nabob_return'
            ? act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { return: true } }).state : null);
        expect(s.fields.hand.player_1!.filter(c => c.id === 'squeeA' || c.id === 'squeeB')).toHaveLength(2);
        expect(s.fields.graveyard.player_1!.filter(c => c.id === 'squeeA' || c.id === 'squeeB')).toHaveLength(0);
    });
});
