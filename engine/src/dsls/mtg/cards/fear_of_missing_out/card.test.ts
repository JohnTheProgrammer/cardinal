// Per-card oracle test for Fear of Missing Out. Shared driver + toolkit come
// from the MTG test harness barrel (see src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, passUntil, handIds, MtgCardInstance } from '../../tests/harness.js';

// {1}{R} Enchantment Creature 2/3 Nightmare:
//  ETB — discard a card, then draw a card.
//  Delirium — whenever it attacks for the first time each turn, if 4+ card
//  types among your graveyard, untap target creature; after this phase there is
//  an additional combat phase. (Untap + extra combat share ONE stack ability →
//  single-target fizzle takes both.)
const deliriumYard = (): MtgCardInstance[] => [
    mtgCard('gy1', 'spectral_sailor'),  // creature
    mtgCard('gy2', 'shock'),            // instant
    mtgCard('gy3', 'obliterating_bolt'),// sorcery
    mtgCard('gy4', 'coveted_jewel'),    // artifact
];
const attackRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'fear_of_missing_out', kind: 'trigger', key: 'fomo_attack', order: 0 });
const tapped = (id: string, entityId: string) =>
    ({ ...readyCreature(id, entityId), counters: { tapped: true, summoningSickness: false, damage: 0 } }) as MtgCardInstance;

describe('Fear of Missing Out — ETB loot + delirium attack', () => {
    it('ETB: discard a card, THEN draw a card (order matters — the draw is the replacement)', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('fear', 'fear_of_missing_out'), mtgCard('junk', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('fresh', 'lightning_bolt')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fear' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // ETB trigger resolves off the stack, then posts loot choice
        const loot = s.fields.pending_choices.find(c => c.entityId === 'fear_of_missing_out_loot');
        expect(loot).toBeDefined();
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: 'junk' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'junk')).toBe(true);
        expect(handIds(s, 'player_1')).toContain('fresh');
        expect(handIds(s, 'player_1')).not.toContain('junk');
    });

    it('ETB with an empty hand skips the (unsatisfiable) discard and just draws (totality)', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('fear', 'fear_of_missing_out')], player_2: [] },
            deck: { player_1: [mtgCard('fresh', 'lightning_bolt')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fear' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'fear_of_missing_out_loot')).toBe(false);
        expect(handIds(s, 'player_1')).toContain('fresh');
    });

    it('delirium attack: untaps target creature and grants an additional combat phase', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('fear', 'fear_of_missing_out'), tapped('ally', 'grizzly_bears')], player_2: [] },
            graveyard: { player_1: deliriumYard(), player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), attackRow('fomo_a', 'fear')] } as MState;
        s = declareAttackers(s, 'player_1', ['fear']).state;
        const pick = s.fields.pending_choices.find(c => c.entityId === 'fear_of_missing_out_pick');
        expect(pick).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ally' } }).state;
        s = drainStack(s); // untap ability resolves
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ally')!.counters!.tapped).toBe(false);
        expect(s.counters.extra_combats.player_1).toBe(1);
        s = passUntil(s, 'combat_start', 'player_1'); // the extra combat debits the counter
        expect(s.counters.extra_combats.player_1).toBe(0);
    });

    it('no delirium: the first attack still burns the once-per-turn latch but does nothing else', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('fear', 'fear_of_missing_out')], player_2: [] },
            graveyard: { player_1: [mtgCard('gy2', 'shock')], player_2: [] }, // 1 type only
        });
        s = { ...s, effects: [...(s.effects ?? []), attackRow('fomo_a', 'fear')] } as MState;
        s = declareAttackers(s, 'player_1', ['fear']).state;
        s = drainStack(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'fear_of_missing_out_pick')).toBe(false);
        expect(s.counters.extra_combats.player_1).toBe(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'fear')!.counters!.activations_fomo).toBe(1);
    });

    it('single-target fizzle: killing the untap target in response loses the extra combat too', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [readyCreature('fear', 'fear_of_missing_out'), tapped('ally', 'grizzly_bears')], player_2: [] },
            graveyard: { player_1: deliriumYard(), player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), attackRow('fomo_a', 'fear')] } as MState;
        s = declareAttackers(s, 'player_1', ['fear']).state;
        expect(s.fields.pending_choices.some(c => c.entityId === 'fear_of_missing_out_pick')).toBe(true);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ally' } }).state;
        // The untap ability is on the stack targeting 'ally'. Shock it in response.
        const shockCast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['ally'] });
        expect(shockCast.error).toBeUndefined();
        s = drainStack(shockCast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ally')).toBe(false); // died to Shock
        expect(s.counters.extra_combats.player_1).toBe(0); // ability fizzled → no extra combat
    });

    it('BATCHED: two Fear of Missing Out attacking in ONE DECLARE_ATTACKERS → two untaps, two extra combats, no id collision', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('fear1', 'fear_of_missing_out'), readyCreature('fear2', 'fear_of_missing_out'),
                    tapped('a1', 'grizzly_bears'), tapped('a2', 'grizzly_bears')],
                player_2: [],
            },
            graveyard: { player_1: deliriumYard(), player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), attackRow('fomo_a1', 'fear1'), attackRow('fomo_a2', 'fear2')] } as MState;
        s = declareAttackers(s, 'player_1', ['fear1', 'fear2']).state;
        // drainStack auto-answers the order_triggers choice; we answer each pick
        // FIFO (targets stamp the first-pending untap ability), then both untap
        // abilities resolve off the stack.
        const allies = ['a1', 'a2'];
        s = drainStack(s, (st, pc) => {
            if (pc.entityId !== 'fear_of_missing_out_pick') return null;
            const res = act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: allies.shift()! } });
            if (res.error) throw new Error(res.error);
            return res.state;
        });
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'a1')!.counters!.tapped).toBe(false);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'a2')!.counters!.tapped).toBe(false);
        expect(s.counters.extra_combats.player_1).toBe(2); // both extra combats granted, no overwrite
    });
});
