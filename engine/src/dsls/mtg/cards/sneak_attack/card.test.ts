// Per-card oracle test for Sneak Attack.
// "{R}: You may put a creature card from your hand onto the battlefield. That
//  creature gains haste. Sacrifice the creature at the beginning of the next
//  end step." — an activated ability that posts a hand-creature choice, grants
//  haste, and mints a per-put delayed doom trigger.
import { MState, mtgCard, makeState, act, passUntil, declareAttackers, drainStack, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

describe('Sneak Attack — {R} cheat a hasty, doomed creature into play', () => {
    // Cast the enchantment for real so its controller counter is set, then
    // return to a state ready to activate its {R} ability.
    const resolveEnchantment = (s: MState) => {
        let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sneak' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // Sneak Attack resolves onto the battlefield
        return t;
    };
    const activateAndPick = (s: MState, card: string | null) => {
        let t = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sneak', abilityKey: 'sneak' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves → pick choice
        const pick = t.fields.pending_choices.find(c => c.entityId === 'sneak_attack_pick');
        expect(pick).toBeDefined();
        return act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card } });
    };

    it('puts a creature in with haste and sacrifices it at the next end step', () => {
        let s = makeState({
            floating: { player_1: 'CCCRRR', player_2: '' },
            hand: { player_1: [mtgCard('sneak', 'sneak_attack'), mtgCard('bear', 'grizzly_bears')], player_2: [] },
        });
        s = activateAndPick(resolveEnchantment(s), 'bear').state;
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(bear).toBeDefined();
        expect(hasKeyword(s, bear, 'haste')).toBe(true); // gains haste

        // Hasty: it can attack the turn it arrives.
        s = passUntil(s, 'combat_attackers', 'player_1');
        expect(declareAttackers(s, 'player_1', ['bear']).error).toBeUndefined();

        // Doomed: gone at the beginning of the end step.
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s); // the doom sacrifice trigger resolves off the stack (CR 603.3)
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('bear');
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(false);
    });

    it('is a "you may" — declining puts nothing in, and a non-creature/absent card is rejected', () => {
        let s = makeState({
            floating: { player_1: 'CCCRR', player_2: '' },
            hand: { player_1: [mtgCard('sneak', 'sneak_attack'), mtgCard('bear', 'grizzly_bears'), mtgCard('ring', 'sol_ring')], player_2: [] },
        });
        s = resolveEnchantment(s);
        // A non-creature (Sol Ring) and an id not in hand are both rejected...
        let t = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sneak', abilityKey: 'sneak' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'ring' } }).error).toMatch(/not a creature/i);
        expect(act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'nope' } }).error).toMatch(/not a creature/i);
        // ...and declining (card:null) resolves cleanly, putting nothing in.
        const declined = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(declined.error).toBeUndefined();
        expect(declined.state.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(false);
        expect(declined.state.fields.hand.player_1!.some(c => c.id === 'bear')).toBe(true); // still in hand
    });

    it('BATCHED: two puts mint two distinct doom triggers; both die on one end step', () => {
        let s = makeState({
            floating: { player_1: 'CCCRRRR', player_2: '' },
            hand: { player_1: [mtgCard('sneak', 'sneak_attack'), mtgCard('bearA', 'grizzly_bears'), mtgCard('bearB', 'grizzly_bears')], player_2: [] },
        });
        s = resolveEnchantment(s);
        s = activateAndPick(s, 'bearA').state;
        s = activateAndPick(s, 'bearB').state;
        expect(s.fields.battlefield.player_1!.filter(c => c.id === 'bearA' || c.id === 'bearB')).toHaveLength(2);
        // Two distinct doom trigger rows (per-put instanceId, bug class b): no
        // ADD_TRIGGER collision when the second creature arrived.
        const doomRows = (s.effects ?? []).filter(e => e.kind === 'trigger' && e.key === 'doom');
        expect(doomRows).toHaveLength(2);

        s = passUntil(s, 'end', 'player_1');
        // Both doom triggers fire off ONE END_STEP_BEGAN → an order choice.
        expect(s.fields.pending_choices.some(c => c.entityId === 'order_triggers')).toBe(true);
        s = drainStack(s);
        expect(s.fields.graveyard.player_1!.filter(c => c.id === 'bearA' || c.id === 'bearB')).toHaveLength(2);
    });

    it('totality: activating with no creature in hand still posts a declinable choice', () => {
        let s = makeState({
            floating: { player_1: 'CCCRR', player_2: '' },
            hand: { player_1: [mtgCard('sneak', 'sneak_attack')], player_2: [] },
        });
        s = resolveEnchantment(s);
        let t = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sneak', abilityKey: 'sneak' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        const pick = t.fields.pending_choices.find(c => c.entityId === 'sneak_attack_pick');
        expect(pick).toBeDefined(); // choice still posts (the ability resolved)
        const declined = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }); // only legal answer
        expect(declined.error).toBeUndefined();
        expect(declined.state.fields.pending_choices).toHaveLength(0); // no deadlock
    });
});
