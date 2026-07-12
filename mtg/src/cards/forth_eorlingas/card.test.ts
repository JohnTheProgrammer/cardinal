// Per-card oracle test for Forth Eorlingas! — "Create X 2/2 red Human Knight
// creature tokens with trample and haste. Whenever one or more creatures you
// control deal combat damage to one or more players this turn, you become the
// monarch."
import { MState, mtgCard, makeState, readyCreature, act, drainStack, passUntil, declareAttackers, hasKeyword, calculatePower, calculateToughness, settleState, mtgDsl, MtgCardInstance } from '../../tests/harness.js';

const knights = (s: MState) => (s.fields.battlefield.player_1 || []).filter(c => c.entityId === 'knight_token');
const monarchRow = (anchor = 'player_1', src = 'fe') =>
    ({ instanceId: `eorlingas_monarch_${src}`, sourceInstanceId: anchor, sourceTemplateId: 'forth_eorlingas', kind: 'trigger', key: 'eorlingas_monarch', order: 0, counters: { untilEndOfTurn: true } });

// Cast Forth Eorlingas! for the given X and resolve it.
const castFor = (s: MState, x: number) => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fe', x });
    expect(cast.error).toBeUndefined();
    let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
    return drainStack(t);
};

describe('Forth Eorlingas!', () => {
    it('X=2: creates two 2/2 red Human Knights with trample and haste + arms the monarch trigger', () => {
        let s = makeState({
            floating: { player_1: '11RW', player_2: '' }, // {2}{R}{W} at X=2
            hand: { player_1: [mtgCard('fe', 'forth_eorlingas')], player_2: [] },
        });
        s = castFor(s, 2);
        const k = knights(s);
        expect(k).toHaveLength(2);
        expect(new Set(k.map(t => t.id)).size).toBe(2); // distinct token ids
        k.forEach(t => {
            expect(calculatePower(s, t)).toBe(2);
            expect(calculateToughness(s, t)).toBe(2);
            expect(hasKeyword(s, t, 'trample')).toBe(true);
            expect(hasKeyword(s, t, 'haste')).toBe(true);
        });
        expect((s.effects ?? []).some(e => e.key === 'eorlingas_monarch')).toBe(true);
    });

    it('X=0: no tokens, but the monarch trigger is still armed', () => {
        let s = makeState({
            floating: { player_1: 'RW', player_2: '' },
            hand: { player_1: [mtgCard('fe', 'forth_eorlingas')], player_2: [] },
        });
        s = castFor(s, 0);
        expect(knights(s)).toHaveLength(0);
        expect((s.effects ?? []).some(e => e.key === 'eorlingas_monarch')).toBe(true);
    });

    it('monarch: your creature dealing combat damage to a player crowns you', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), monarchRow()] } as MState;
        s = declareAttackers(s, 'player_1', ['bear']).state;
        s = passUntil(s, 'combat_damage', 'player_1'); // unblocked → 2 to the face
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(18);
        expect(s.counters.monarch).toBe('player_1'); // crowned
    });

    it('BATCHED: two of your attackers connecting in ONE combat-damage batch crown you exactly once', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('a1', 'grizzly_bears'), readyCreature('a2', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), monarchRow()] } as MState;
        s = declareAttackers(s, 'player_1', ['a1', 'a2']).state;
        s = passUntil(s, 'combat_damage', 'player_1');
        // ONE firing per damage batch (coalesceBatch — dogfood batch 3): two
        // connecting attackers must NOT spawn a trigger-order choice of N
        // identical monarch entries.
        expect(s.fields.pending_choices.filter(c => c.entityId.includes('order_triggers'))).toHaveLength(0);
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(16);       // both connected (2 + 2)
        expect(s.counters.monarch).toBe('player_1');        // crowned — idempotent across the batch
        // No duplicate crown_steal row minted by the double firing.
        const crownSteals = (s.effects ?? []).filter(e => e.key === 'crown_steal');
        expect(crownSteals.length).toBeLessThanOrEqual(1);
    });

    it('an OPPONENT\'s creature dealing combat damage does NOT crown you', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2', phaseId: 'combat_attackers',
            battlefield: { player_1: [], player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        // Your Forth Eorlingas trigger is armed (anchored to you), but the dealer is the opponent.
        s = { ...s, effects: [...(s.effects ?? []), monarchRow('player_1')] } as MState;
        s = declareAttackers(s, 'player_2', ['foe']).state;
        s = passUntil(s, 'combat_damage', 'player_2');
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(18); // you took the hit
        expect(s.counters.monarch).toBe('');          // not crowned — only YOUR creatures crown you
    });

    it('game over VOIDS pending choices (no post-game soft-lock)', () => {
        // Dogfood batch 3: lethal mid-combat left the trigger-order choice up;
        // its CONFIRM toasted "the game is over" forever. The settle now
        // removes every pending choice once game_over is latched (systemic —
        // any choice template, not just this card's).
        let s = makeState({});
        s = {
            ...s,
            counters: { ...s.counters, game_over: true, winner: 'player_1' },
            fields: {
                ...s.fields,
                pending_choices: [
                    { id: 'stuck1', entityId: 'surveil', counters: { chooser: 'player_1' } } as unknown as MtgCardInstance,
                ],
            },
        } as MState;
        const settled = settleState(mtgDsl, s).state;
        expect(settled.fields.pending_choices).toHaveLength(0);
    });
});
