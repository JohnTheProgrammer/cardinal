// Per-card oracle test for Psychic Frog.
//   pilfer — "Whenever this creature deals combat damage to a player or
//             planeswalker, draw a card." (stacked, not reflexive — see card.ts)
//   gorge  — "Discard a card: Put a +1/+1 counter on this creature."
//   slip   — "Exile three cards from your graveyard: gains flying until EOT."
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, declareBlockers, drainStack, calculatePower, calculateToughness, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const pilferRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'psychic_frog', key: 'pilfer', kind: 'trigger' as const, order: 0 });

function toCombatDamage(s: MState, attackers: string[]): MState {
    s = declareAttackers(s, 'player_1', attackers).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
    s = declareBlockers(s, 'player_2', []).state;      // no blocks
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat damage; pilfer mints draws onto the stack
    return drainStack(s);
}
const frogOf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;

describe('Psychic Frog', () => {
    it('pilfer: dealing combat damage to a player draws a card', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [onField('frog', 'psychic_frog')], player_2: [] } });
        s = { ...s, effects: [pilferRow('p', 'frog')] } as MState;
        s = toCombatDamage(s, ['frog']);
        expect(s.counters.health.player_2).toBe(19);            // frog is 1/2 → 1 combat damage (20 → 19)
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(1);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true);
    });

    it('pilfer BATCHED: two Frogs dealing combat damage in one batch draw SEPARATELY (index uniq — no shared top card)', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('f1', 'psychic_frog'), onField('f2', 'psychic_frog')], player_2: [] } });
        s = { ...s, effects: [pilferRow('p1', 'f1'), pilferRow('p2', 'f2')] } as MState;
        s = toCombatDamage(s, ['f1', 'f2']);
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(2); // two draws, not one
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2']); // top two, distinct
    });

    it('pilfer does NOT fire on non-combat damage', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('frog', 'psychic_frog')], player_2: [] } });
        s = { ...s, effects: [pilferRow('p', 'frog')] } as MState;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // no combat → no draw
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(0);
        expect(s.fields.hand.player_1 ?? []).toHaveLength(0);
    });

    it('gorge: discard a card puts a +1/+1 counter on the Frog', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('junk', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('frog', 'psychic_frog')], player_2: [] } });
        expect(calculatePower(s, frogOf(s, 'frog'))).toBe(1);
        expect(calculateToughness(s, frogOf(s, 'frog'))).toBe(2);
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'frog', abilityKey: 'gorge', payment: { discard: ['junk'] } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'junk')).toBe(true); // discarded as a cost
        expect(frogOf(s, 'frog').counters!.plus1).toBe(1);
        expect(calculatePower(s, frogOf(s, 'frog'))).toBe(2);   // 1 + 1
        expect(calculateToughness(s, frogOf(s, 'frog'))).toBe(3); // 2 + 1
    });

    it('slip: exiling three graveyard cards grants flying until end of turn', () => {
        let s = makeState({
            graveyard: { player_1: [mtgCard('g1', 'island'), mtgCard('g2', 'mountain'), mtgCard('g3', 'forest')], player_2: [] },
            battlefield: { player_1: [readyCreature('frog', 'psychic_frog')], player_2: [] } });
        expect(hasKeyword(s, frogOf(s, 'frog'), 'flying')).toBe(false);
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'frog', abilityKey: 'slip', payment: { exileFromGraveyard: ['g1', 'g2', 'g3'] } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.exile.player_1!).toHaveLength(3); // the three left the graveyard
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(hasKeyword(s, frogOf(s, 'frog'), 'flying')).toBe(true);
    });

    it('slip requires three graveyard cards — fewer is illegal', () => {
        const s = makeState({
            graveyard: { player_1: [mtgCard('g1', 'island'), mtgCard('g2', 'mountain')], player_2: [] }, // only two
            battlefield: { player_1: [readyCreature('frog', 'psychic_frog')], player_2: [] } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'frog', abilityKey: 'slip', payment: { exileFromGraveyard: ['g1', 'g2'] } }).error)
            .toBeTruthy();
    });
});
