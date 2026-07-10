// Per-card oracle test for Robber of the Rich. Attack trigger `heist`: if the
// defending player has MORE cards in hand than you, exile the top card of their
// library (impulse-castable by Robber's controller this turn). The wave-10f
// batch covers the single happy path + the not-flooded guard; this file adds the
// boundary (equal hands), the empty-library totality, and the BATCHED case where
// two Robbers attack and each steals a DISTINCT top card off the serial stack.
import { MState, mtgCard, makeState, act, drainStack, declareAttackers, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
const heistRow = (id: string) =>
    ({ instanceId: `heist_${id}`, sourceInstanceId: id, sourceTemplateId: 'robber_of_the_rich', kind: 'trigger' as const, key: 'heist', order: 0 });

describe('Robber of the Rich — attack impulse when the defender is hand-flooded', () => {
    it('steals the defender\'s top card when they have more cards in hand than you', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [], player_2: [mtgCard('h1', 'shock'), mtgCard('h2', 'shock')] },
            deck: { player_1: [], player_2: [mtgCard('steal', 'lightning_bolt')] },
            battlefield: { player_1: [onField('rob', 'robber_of_the_rich')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), heistRow('rob')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['rob']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        const stolen = s.fields.exile.player_2!.find(c => c.id === 'steal'); // exiled to owner's pile
        expect(stolen).toBeDefined();
        expect(stolen!.counters!.impulsePlayableBy).toBe('player_1');
        expect(stolen!.counters!.impulseTurn).toBe(s.turnState.turnNumber);
    });

    it('does not steal when hands are EQUAL (strictly "more" is required)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('mine', 'shock')], player_2: [mtgCard('theirs', 'shock')] }, // equal
            deck: { player_1: [], player_2: [mtgCard('steal', 'lightning_bolt')] },
            battlefield: { player_1: [onField('rob', 'robber_of_the_rich')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), heistRow('rob')] } as MState;
        s = drainStack(declareAttackers(s, 'player_1', ['rob']).state);
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
        expect(s.fields.deck.player_2!.some(c => c.id === 'steal')).toBe(true);
    });

    it('empty library — a flooded defender with no cards to exile is a clean no-op', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [], player_2: [mtgCard('h1', 'shock')] }, // flooded but…
            deck: { player_1: [], player_2: [] },                       // …nothing to steal
            battlefield: { player_1: [onField('rob', 'robber_of_the_rich')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), heistRow('rob')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['rob']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
    });

    // BATCHED: two Robbers attack the same flooded opponent. Both heist triggers
    // fire off one DECLARE_ATTACKERS; each resolves separately off the stack, so
    // the second reads the NEW top card — two distinct cards get stolen.
    it('BATCHED: two attacking Robbers each steal a distinct top card', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [], player_2: [mtgCard('h1', 'shock'), mtgCard('h2', 'shock'), mtgCard('h3', 'shock')] },
            deck: { player_1: [], player_2: [mtgCard('top1', 'lightning_bolt'), mtgCard('top2', 'lightning_bolt')] },
            battlefield: { player_1: [onField('rob1', 'robber_of_the_rich'), onField('rob2', 'robber_of_the_rich')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), heistRow('rob1'), heistRow('rob2')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['rob1', 'rob2']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        const exiled = (s.fields.exile.player_2 ?? []).map(c => c.id).sort();
        expect(exiled).toEqual(['top1', 'top2']); // both stolen, no double-steal of one card
        for (const c of s.fields.exile.player_2!) expect(c.counters!.impulsePlayableBy).toBe('player_1');
        expect(s.fields.deck.player_2 ?? []).toHaveLength(0);
    });
});
