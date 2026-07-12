// Per-card oracle test for Teferi, Time Raveler — the static "opponents cast at
// sorcery speed only", +1 sorceries-have-flash permission, and −3 bounce + draw.
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

const walker = (id: string, entityId: string, loyalty: number) =>
    ({ ...mtgCard(id, entityId), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const creature = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
const resolve = (s: MState) => {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
};

describe('Teferi, Time Raveler — rule-changing static + loyalty abilities', () => {
    it("static: an opponent can't cast an instant on your turn, but may at sorcery speed on their own", () => {
        // player_1 controls Teferi; player_2 tries to Bolt during player_1's turn.
        const onYourTurn = makeState({
            priority: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('blt', 'lightning_bolt')] },
            battlefield: { player_1: [walker('tef', 'teferi_time_raveler', 4)], player_2: [] },
        });
        expect(act(onYourTurn, 'CAST_SPELL', 'player_2', { cardId: 'blt', targets: ['player_1'] }).error)
            .toMatch(/sorcery/i);

        // Same Bolt on player_2's OWN main phase, stack empty → legal (sorcery speed).
        const onTheirTurn = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('blt', 'lightning_bolt')] },
            battlefield: { player_1: [walker('tef', 'teferi_time_raveler', 4)], player_2: [] },
        });
        expect(act(onTheirTurn, 'CAST_SPELL', 'player_2', { cardId: 'blt', targets: ['player_1'] }).error)
            .toBeUndefined();
    });

    it('+1 grants the controller a sorceries-have-flash permission and bumps loyalty', () => {
        let s = makeState({
            battlefield: { player_1: [walker('tef', 'teferi_time_raveler', 4)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'hasten' });
        expect(a.error).toBeUndefined();
        s = a.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tef')!.counters!.loyalty).toBe(5);
        s = resolve(s);
        expect((s.effects ?? []).some(e =>
            e.kind === 'permission' && e.key === 'sorceries_flash' && e.targetId === 'player_1')).toBe(true);
    });

    it('with the flash permission the controller may cast a sorcery on the opponent\'s turn; without it, it is illegal', () => {
        // player_2's turn; player_1 holds priority and a sorcery.
        const base = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('cl', 'chain_lightning')], player_2: [] },
            battlefield: { player_1: [walker('tef', 'teferi_time_raveler', 4)], player_2: [] },
        });
        // Control: no permission → sorcery timing rejects the cast.
        expect(act(base, 'CAST_SPELL', 'player_1', { cardId: 'cl', targets: ['player_2'] }).error)
            .toBeDefined();

        const permitted = { ...base, effects: [...(base.effects ?? []), {
            instanceId: 'sorcflash_player_1_test', sourceInstanceId: 'tef', sourceTemplateId: 'teferi_time_raveler',
            kind: 'permission', key: 'sorceries_flash', order: 0, targetId: 'player_1',
            counters: { expiresAfterTurn: 99 },
        }] } as MState;
        expect(act(permitted, 'CAST_SPELL', 'player_1', { cardId: 'cl', targets: ['player_2'] }).error)
            .toBeUndefined();
    });

    it('−3 bounces a creature to its owner\'s hand AND draws; a land target is rejected', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')], player_2: [] },
            battlefield: {
                player_1: [walker('tef', 'teferi_time_raveler', 4)],
                player_2: [creature('bear', 'grizzly_bears'),
                           { ...mtgCard('opp_land', 'mountain'), counters: { tapped: false } } as MtgCardInstance],
            },
        });
        // Land isn't an artifact/creature/enchantment → rejected.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'bounce_read', targets: ['opp_land'] }).error)
            .toMatch(/artifact, creature, or enchantment/i);

        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'bounce_read', targets: ['bear'] });
        expect(a.error).toBeUndefined();
        s = a.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tef')!.counters!.loyalty).toBe(1); // 4 − 3
        s = resolve(s);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.hand.player_2!.map(c => c.id)).toContain('bear'); // to owner's hand
        expect(s.fields.hand.player_1!).toHaveLength(1);                   // and Teferi's controller drew
    });

    it('−3 is "up to one" — with no target it just draws (decline arm)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('pd1', 'island')], player_2: [] },
            battlefield: { player_1: [walker('tef', 'teferi_time_raveler', 4)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'bounce_read', targets: [] });
        expect(a.error).toBeUndefined();
        s = resolve(a.state);
        expect(s.fields.hand.player_1!).toHaveLength(1); // drew, nothing bounced
        expect(s.fields.deck.player_1!).toHaveLength(0);
    });

    it('honors the one-loyalty-ability-per-turn latch', () => {
        let s = makeState({
            battlefield: { player_1: [walker('tef', 'teferi_time_raveler', 4)], player_2: [] },
        });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'hasten' }).state);
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tef', abilityKey: 'hasten' }).error)
            .toMatch(/already activated a loyalty ability/i);
    });
});
