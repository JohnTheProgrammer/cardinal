// Per-card oracle test for Ursine Monstrosity. Oracle:
//   Trample
//   At the beginning of combat on your turn, mill a card and choose an opponent
//   at random. This creature attacks that player this combat if able. Until end
//   of turn, this creature gains indestructible and gets +1/+1 for each card
//   type among cards in your graveyard.
import { MState, mtgCard, makeState, readyCreature, act, passUntil, drainStack,
    calculatePower, calculateToughness, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const maulRow = (iid: string, src: string, order = 0) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'ursine_monstrosity', key: 'maul', kind: 'trigger' as const, order });
// A live feral modifier row, matching what registerModifier stamps at combat.
const feralRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'ursine_monstrosity', key: 'feral',
       kind: 'modifier' as const, order: 0, targetId: src, counters: { grantSeq: 1 } });
const bf = (s: MState, id: string, pid = 'player_1') => s.fields.battlefield[pid]!.find(c => c.id === id)!;

describe('Ursine Monstrosity — combat-start maul', () => {
    it('at the beginning of your combat: mills one card, gains indestructible + must-attack + the graveyard buff', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [readyCreature('bear', 'ursine_monstrosity')], player_2: [] },
            deck: { player_1: [mtgCard('m1', 'grizzly_bears'), mtgCard('m2', 'island')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'island')], player_2: [] }, // one type (land) pre-mill
        });
        s = { ...s, effects: [...(s.effects ?? []), maulRow('r', 'bear')] } as MState;
        s = passUntil(s, 'combat_start', 'player_1'); // COMBAT_BEGAN fires
        s = drainStack(s); // the deferred maul resolves

        // Milled exactly the top card (a creature) into the graveyard.
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'm1')).toBe(true);
        expect(s.fields.deck.player_1!.some(c => c.id === 'm1')).toBe(false);
        expect(s.fields.deck.player_1).toHaveLength(1); // m2 remains

        // Graveyard now has land + creature = 2 card types → +2/+2.
        const bear = bf(s, 'bear');
        expect(hasKeyword(s, bear, 'indestructible')).toBe(true);
        expect(hasKeyword(s, bear, 'mustAttack')).toBe(true);
        expect(calculatePower(s, bear)).toBe(5);     // 3 + 2 types
        expect(calculateToughness(s, bear)).toBe(5);
    });

    // BATCHED (spec §4.1a): two Monstrosities fire off ONE COMBAT_BEGAN. Each
    // maul trigger mints a stack ability that resolves separately (CR 603.3),
    // reading the top of library at RESOLUTION against LIVE state — so they mill
    // two DISTINCT cards (a fire-time `deck[controller][0]` read against one
    // shared snapshot captured the same id twice, re-milling a no-op). Each also
    // registers its own live feral buff.
    it('BATCHED: two Monstrosities fire off ONE COMBAT_BEGAN — two distinct mills, each buffed', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [readyCreature('b1', 'ursine_monstrosity'), readyCreature('b2', 'ursine_monstrosity')], player_2: [] },
            deck: { player_1: [mtgCard('m1', 'grizzly_bears'), mtgCard('m2', 'lightning_bolt'), mtgCard('m3', 'island')], player_2: [] },
            graveyard: { player_1: [], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), maulRow('r1', 'b1', 0), maulRow('r2', 'b2', 1)] } as MState;
        s = passUntil(s, 'combat_start', 'player_1');
        s = drainStack(s);

        // Two siblings reading the top at one snapshot must NOT mill the same
        // card — the graveyard must grow by TWO distinct cards.
        expect(s.fields.deck.player_1).toHaveLength(1);   // 3 → 1 (two milled)
        expect(s.fields.graveyard.player_1).toHaveLength(2);
        // Both got their own live feral buff (distinct modifier ids, no collision).
        expect(hasKeyword(s, bf(s, 'b1'), 'indestructible')).toBe(true);
        expect(hasKeyword(s, bf(s, 'b2'), 'indestructible')).toBe(true);
    });

    it("does NOT fire on the opponent's combat", () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_2',
            battlefield: { player_1: [readyCreature('bear', 'ursine_monstrosity')], player_2: [readyCreature('x', 'grizzly_bears')] },
            deck: { player_1: [mtgCard('m1', 'island')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), maulRow('r', 'bear')] } as MState;
        s = passUntil(s, 'combat_start', 'player_2');
        s = drainStack(s);
        expect(s.fields.deck.player_1!.some(c => c.id === 'm1')).toBe(true); // NOT milled
        expect(hasKeyword(s, bf(s, 'bear'), 'indestructible')).toBe(false);  // NOT buffed
    });

    it('empty library: the maul still grants the buff without milling anything', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [readyCreature('bear', 'ursine_monstrosity')], player_2: [] },
            deck: { player_1: [], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'island')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), maulRow('r', 'bear')] } as MState;
        s = passUntil(s, 'combat_start', 'player_1');
        const r = drainStack(s);
        expect(r.fields.deck.player_1).toHaveLength(0);
        expect(hasKeyword(r, bf(r, 'bear'), 'indestructible')).toBe(true);
        expect(calculatePower(r, bf(r, 'bear'))).toBe(4); // 3 + 1 type in graveyard
    });

    it('the buff is DYNAMIC: power tracks the live graveyard card-type count', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [readyCreature('bear', 'ursine_monstrosity')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'island')], player_2: [] }, // 1 type
        });
        s = { ...s, effects: [...(s.effects ?? []), feralRow('feral_bear', 'bear')] } as MState;
        expect(calculatePower(s, bf(s, 'bear'))).toBe(4); // 3 + 1

        // Adding a differently-typed card raises the count live (no re-trigger).
        s = { ...s, fields: { ...s.fields, graveyard: { ...s.fields.graveyard,
            player_1: [...s.fields.graveyard.player_1!, mtgCard('g2', 'lightning_bolt')] } } };
        expect(calculatePower(s, bf(s, 'bear'))).toBe(5); // 3 + 2 (land + instant)
    });

    it('indestructible: a seeded feral buff makes it survive Day of Judgment', () => {
        let s = makeState({
            phaseId: 'main1',
            floating: { player_1: 'CCWW', player_2: '' },
            hand: { player_1: [mtgCard('doj', 'day_of_judgment')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'ursine_monstrosity')], player_2: [readyCreature('chump', 'grizzly_bears')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), feralRow('feral_bear', 'bear')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'doj' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(true);   // indestructible survives
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'chump')).toBe(true);    // the vanilla bear dies
    });
});
