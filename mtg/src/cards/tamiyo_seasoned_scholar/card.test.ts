// Per-card oracle test for Tamiyo, Seasoned Scholar (planeswalker).
// +2: Until your next turn, whenever a creature attacks you or a planeswalker
//     you control, it gets -1/-0 until end of turn.
// −3: Return target instant/sorcery from your graveyard to hand. If it's green,
//     add one mana of any color.
// −7: Draw cards equal to half your library (rounded up); emblem "no maximum
//     hand size."
import { MState, mtgCard, readyCreature, makeState, act, passUntil, declareAttackers, drainStack, calculatePower } from '../../tests/harness.js';
import { MtgCardInstance } from '../../tests/harness.js';

/** Hand-built battlefield planeswalker (printed loyalty, latch clear). */
const walker = (id: string, loyalty: number): MtgCardInstance =>
    ({ ...mtgCard(id, 'tamiyo_seasoned_scholar'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const tam = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'tam')!;

describe('Tamiyo, Seasoned Scholar — loyalty abilities', () => {
    it('+2 pays up front (2→4) and deters the opponent\'s attackers -1/-0 — BATCHED over two attackers', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('e1', 'mountain')] },
            battlefield: {
                player_1: [walker('tam', 2)],
                player_2: [readyCreature('a1', 'grizzly_bears'), readyCreature('a2', 'grizzly_bears')],
            },
        });
        const plus = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'discourage' });
        expect(plus.error).toBeUndefined();
        s = plus.state;
        expect(tam(s).counters!.loyalty).toBe(4); // +2 paid at activation
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves → dynamic trigger registered

        // Cross into player_2's turn and have BOTH creatures attack in one batch.
        s = passUntil(s, 'combat_attackers', 'player_2');
        const dec = declareAttackers(s, 'player_2', ['a1', 'a2']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state); // discourage trigger fires once, deterring both attackers
        const a1 = s.fields.battlefield.player_2!.find(c => c.id === 'a1')!;
        const a2 = s.fields.battlefield.player_2!.find(c => c.id === 'a2')!;
        expect(calculatePower(s, a1)).toBe(1); // 2 - 1
        expect(calculatePower(s, a2)).toBe(1); // 2 - 1 (distinct modifier id, spec §4.1a)
    });

    it('+2 is "until your next turn": the deter trigger row expires by the intervening cleanup', () => {
        let s = makeState({
            deck: { player_1: Array.from({ length: 12 }, (_, i) => mtgCard(`p${i}`, 'island')),
                    player_2: Array.from({ length: 12 }, (_, i) => mtgCard(`q${i}`, 'mountain')) },
            battlefield: { player_1: [walker('tam', 2)], player_2: [readyCreature('a1', 'grizzly_bears')] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'discourage' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect((s.effects ?? []).some(e => e.key === 'discourage')).toBe(true); // dynamic trigger registered
        // It stays live through player_2's turn (where it deters), then the
        // end-of-turn cleanup retires it before player_1's next turn.
        s = passUntil(s, 'combat_attackers', 'player_2');
        s = passUntil(s, 'main1', 'player_1');
        expect((s.effects ?? []).some(e => e.key === 'discourage')).toBe(false); // over-persistence fixed
    });

    it("the deter trigger ignores Tamiyo's controller's own attacks", () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('e1', 'mountain')] },
            battlefield: {
                player_1: [walker('tam', 2), readyCreature('mine', 'grizzly_bears')],
                player_2: [],
            },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'discourage' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = passUntil(s, 'combat_attackers', 'player_1'); // still player_1's turn combat next cycle
        s = drainStack(declareAttackers(s, 'player_1', ['mine']).state);
        const mine = s.fields.battlefield.player_1!.find(c => c.id === 'mine')!;
        expect(calculatePower(s, mine)).toBe(2); // own attacker unaffected
    });

    it('−3 returns a target instant/sorcery from the graveyard to hand (nongreen: no mana rider)', () => {
        let s = makeState({
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt'), mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [walker('tam', 5)], player_2: [] },
        });
        // A creature card is not a legal −3 target.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'recall', targets: ['bear'] }).error)
            .toMatch(/not an instant or sorcery/i);
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'recall', targets: ['bolt'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(tam(s).counters!.loyalty).toBe(2); // 5 − 3
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.fields.pending_choices).toHaveLength(0); // no mana rider for a red spell
    });

    it('−3 on a GREEN spell adds one mana of any color (the attune rider)', () => {
        let s = makeState({
            graveyard: { player_1: [mtgCard('chan', 'channel')], player_2: [] },
            battlefield: { player_1: [walker('tam', 5)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'recall', targets: ['chan'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'chan')).toBe(true);
        const attune = s.fields.pending_choices[0];
        expect(attune?.entityId).toBe('the_legend_of_roku_attune');
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { color: 'G' } });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toContain('G'); // one green added
    });

    it('−7 draws half the library (rounded up) and grants the no-max-hand emblem', () => {
        let s = makeState({
            deck: { player_1: Array.from({ length: 6 }, (_, i) => mtgCard(`d${i}`, 'island')), player_2: [] },
            battlefield: { player_1: [walker('tam', 8)], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'revelation' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(tam(s).counters!.loyalty).toBe(1); // 8 − 7 (survives)
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1).toHaveLength(3); // ceil(6 / 2)
        expect(s.fields.deck.player_1).toHaveLength(3);
        expect((s.effects ?? []).some(e => e.key === 'no_max_hand' && e.targetId === 'player_1')).toBe(true);
    });

    it('minus abilities demand the loyalty to pay them', () => {
        const s = makeState({
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [walker('tam', 2)], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'recall', targets: ['bolt'] }).error)
            .toMatch(/insufficient loyalty/i); // −3 from 2
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'revelation' }).error)
            .toMatch(/insufficient loyalty/i); // −7 from 2
    });
});
