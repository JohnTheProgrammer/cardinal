// ─── Kumano Faces Kakkazan // Etching of Kumano — the first transform saga ───
// Tests authored from the oracle text, independently of the implementation.
import { mtgCard, makeState, act, drainStack, passUntil, readyCreature, MtgCardInstance, calculatePower } from './harness.js';

const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Kumano Faces Kakkazan — chapters I → II → III (transform)', () => {
    it('walks the saga: opponent burn, +1/+1 stamp on the next creature, then transforms', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('kumano', 'kumano_faces_kakkazan'), mtgCard('mage', 'soul_scar_mage')], player_2: [] },
            // A Mountain pays for the turn-2 creature (floats die between turns).
            battlefield: { player_1: [artifact('mtn', 'mountain', {})], player_2: [] },
            // Real libraries: the turn cycle includes draw steps.
            deck: {
                player_1: Array.from({ length: 8 }, (_, i) => mtgCard(`d1_${i}`, 'island')),
                player_2: Array.from({ length: 8 }, (_, i) => mtgCard(`d2_${i}`, 'island')),
            },
        });
        // Cast + resolve: chapter I — 1 damage to each opponent.
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'kumano' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.counters.health.player_2).toBe(19);

        // Next main1: chapter II — stamp, then cast a creature: it enters +1/+1.
        s = passUntil(s, 'main2', 'player_1'); // leave main1 so the NEXT one fires
        s = passUntil(s, 'main1', 'player_1'); // lore 2
        s = drainStack(s);
        expect(s.counters.pending_creature_entry_counters.player_1).toBe(1);
        r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mage' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const mage = s.fields.battlefield.player_1!.find(c => c.id === 'mage')!;
        expect(mage.counters?.plus1).toBe(1); // 2/3 Soul-Scar Mage
        expect(calculatePower(s, mage)).toBe(2);
        expect(s.counters.pending_creature_entry_counters.player_1).toBe(0); // consumed

        // Next main1: chapter III — exile & return transformed.
        s = passUntil(s, 'main2', 'player_1');
        s = passUntil(s, 'main1', 'player_1'); // lore 3
        s = drainStack(s);
        const etching = s.fields.battlefield.player_1!.find(c => c.id === 'kumano')!;
        expect(etching.entityId).toBe('etching_of_kumano');
        expect(calculatePower(s, etching)).toBe(2);
    });
});

describe('Etching of Kumano — your damage this turn makes deaths exiles', () => {
    it('a creature shocked by you dies to exile, not the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'RRR', player_2: '' },
            hand: { player_1: [mtgCard('sh1', 'shock'), mtgCard('sh2', 'shock')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('etch', 'etching_of_kumano')],
                player_2: [readyCreature('liz', 'magebane_lizard')], // 1/4
            },
        });
        // Back faces are never cast, so the replacement row that entry would
        // register is seeded directly (the crown-steal row idiom).
        s = {
            ...s,
            effects: [...(s.effects ?? []), {
                instanceId: 'etch_row', sourceInstanceId: 'etch',
                sourceTemplateId: 'etching_of_kumano', kind: 'replacement' as const,
                key: 'etching_exile', order: 0,
            }],
        };
        // Two shocks: 2+2 marked = lethal on the 1/4; provenance stamped by us.
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh1', targets: ['liz'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh2', targets: ['liz'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('liz');   // exiled instead
        expect(s.fields.graveyard.player_2!.map(c => c.id)).not.toContain('liz');
    });

    it("deaths WITHOUT your damage provenance still hit the graveyard", () => {
        let s = makeState({
            floating: { player_2: 'RRRR', player_1: '' },
            hand: { player_2: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock')], player_1: [] },
            battlefield: {
                player_1: [readyCreature('etch', 'etching_of_kumano'), readyCreature('liz', 'magebane_lizard')],
                player_2: [],
            },
        });
        // The OPPONENT kills my lizard — my Etching must not exile it.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        let r = act(s, 'CAST_SPELL', 'player_2', { cardId: 's1', targets: ['liz'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        r = act(s, 'CAST_SPELL', 'player_2', { cardId: 's2', targets: ['liz'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('liz');
    });
});
