// Per-card oracle test for Ragavan, Nimble Pilferer.
//   pilfer  — "Whenever Ragavan deals combat damage to a player, create a
//              Treasure token and exile the top card of that player's library.
//              Until end of turn, you may cast that card."
//   dash    — "Dash {1}{R}" (haste + return to hand at the next end step).
// A wave file (wave-10f-red-impulse-batch…) also touches Ragavan; this co-located
// tier adds the BATCHED source-discrimination arm, the empty-library totality
// arm, and the dash-vs-normal split. pilfer now mints a stack ability so the
// top-of-library read resolves against LIVE state (CR 603.3) — the class-B
// shared-snapshot fix; a two-Ragavan double-read is defended against even though
// the legend rule keeps it unreachable in normal play.
import { MState, mtgCard, makeState, act, declareAttackers, declareBlockers, passUntil, handIds, drainStack, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const trigRow = (iid: string, src: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'ragavan_nimble_pilferer', key, kind: 'trigger' as const, order: 0 });

// Walk one or more declared attackers, unblocked, through the combat-damage step.
function toCombatDamage(s: MState, attackers: string[]): MState {
    s = declareAttackers(s, 'player_1', attackers).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
    s = declareBlockers(s, 'player_2', []).state;      // no blocks
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat damage; pilfer fires
    return drainStack(s);
}
const treasures = (s: MState) => (s.fields.battlefield.player_1 ?? []).filter(c => c.entityId === 'treasure_token');

describe('Ragavan, Nimble Pilferer', () => {
    it('pilfer: combat damage to a player makes a Treasure and impulses that player\'s top card', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [mtgCard('loot', 'lightning_bolt'), mtgCard('under', 'shock')] },
            battlefield: { player_1: [onField('rag', 'ragavan_nimble_pilferer')], player_2: [] } });
        s = { ...s, effects: [trigRow('p', 'rag', 'pilfer')] } as MState;
        s = toCombatDamage(s, ['rag']);
        expect(s.counters.health.player_2).toBe(18);            // 2 combat damage
        expect(treasures(s)).toHaveLength(1);                    // one Treasure
        const looted = (s.fields.exile.player_2 ?? []).find(c => c.id === 'loot')!;
        expect(looted).toBeDefined();                            // top card exiled to OWNER's exile
        expect(looted.counters!.impulsePlayableBy).toBe('player_1'); // castable by Ragavan's controller
        expect(looted.counters!.impulseTurn).toBe(s.turnState.turnNumber);
        expect((s.fields.deck.player_2 ?? []).map(c => c.id)).toEqual(['under']); // only the top left
    });

    it('pilfer TOTALITY: an empty library still makes a Treasure and never throws', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [] },
            battlefield: { player_1: [onField('rag', 'ragavan_nimble_pilferer')], player_2: [] } });
        s = { ...s, effects: [trigRow('p', 'rag', 'pilfer')] } as MState;
        s = toCombatDamage(s, ['rag']);
        expect(treasures(s)).toHaveLength(1);        // Treasure still created
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0); // nothing to impulse
    });

    it('pilfer BATCHED: only Ragavan\'s own combat-damage event fires it (source discrimination)', () => {
        // Ragavan + a vanilla bear both deal combat damage in the SAME batch. Only
        // the sourceId === rag event may fire pilfer → exactly one Treasure.
        let s = makeState({ phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [mtgCard('loot', 'lightning_bolt')] },
            battlefield: { player_1: [onField('rag', 'ragavan_nimble_pilferer'), onField('bear', 'grizzly_bears')], player_2: [] } });
        s = { ...s, effects: [trigRow('p', 'rag', 'pilfer')] } as MState;
        s = toCombatDamage(s, ['rag', 'bear']);
        expect(s.counters.health.player_2).toBe(16);  // 2 (rag) + 2 (bear)
        expect(treasures(s)).toHaveLength(1);          // ONE Treasure — only Ragavan fired
        expect((s.fields.exile.player_2 ?? []).map(c => c.id)).toEqual(['loot']);
    });

    it('pilfer does NOT fire on non-combat damage', () => {
        // No combat: crossing priority in main1 must not conjure a Treasure.
        let s = makeState({
            deck: { player_1: [], player_2: [mtgCard('loot', 'lightning_bolt')] },
            battlefield: { player_1: [onField('rag', 'ragavan_nimble_pilferer')], player_2: [] } });
        s = { ...s, effects: [trigRow('p', 'rag', 'pilfer')] } as MState;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(treasures(s)).toHaveLength(0);
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
    });

    it('dash: cast for its dash cost gains haste and returns to hand at the end step', () => {
        let s = makeState({ floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('rag', 'ragavan_nimble_pilferer')], player_2: [] } });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rag', method: 'dash' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Ragavan enters
        s = drainStack(s);                                  // dash ETB resolves off the stack
        const rag = s.fields.battlefield.player_1!.find(c => c.entityId === 'ragavan_nimble_pilferer')!;
        expect(hasKeyword(s, rag, 'haste')).toBe(true);
        expect((s.effects ?? []).some(e => e.key === 'dash_return' && e.sourceInstanceId === rag.id)).toBe(true);
        s = passUntil(s, 'end');
        s = drainStack(s);
        expect(handIds(s, 'player_1')).toContain(rag.id); // returned to hand
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'ragavan_nimble_pilferer')).toBe(false);
    });

    it('cast normally: no dash-return trigger arms and Ragavan stays through the end step', () => {
        let s = makeState({ floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('rag', 'ragavan_nimble_pilferer')], player_2: [] } });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rag' }); // no dash
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // enters
        s = drainStack(s);
        expect((s.effects ?? []).some(e => e.key === 'dash_return')).toBe(false); // dash never armed
        s = passUntil(s, 'end');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'ragavan_nimble_pilferer')).toBe(true); // stayed
    });
});
