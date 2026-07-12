// Per-card oracle test for Malcolm, Alluring Scoundrel.
//   serenade — "Whenever Malcolm deals combat damage to a player, put a chorus
//               counter on it. Draw a card, then discard a card. If there are
//               four or more chorus counters on Malcolm, you may cast the
//               discarded card without paying its mana cost."
import { MState, mtgCard, makeState, act, declareAttackers, declareBlockers, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const trigRow = (iid: string, src: string, tpl: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger' as const, order: 0 });

function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null = () => null): MState {
    for (let i = 0; i < 60; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc && pc.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
            continue;
        }
        if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } break; }
        if (s.fields.stack.length > 0) { const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!); if (r.error) throw new Error(r.error); s = r.state; continue; }
        break;
    }
    return s;
}
const bf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;

// Walk Malcolm from a declared attack through the combat-damage step.
function toCombatDamage(s: MState, attackers: string[]): MState {
    s = declareAttackers(s, 'player_1', attackers).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
    s = declareBlockers(s, 'player_2', []).state;      // unblocked
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat damage
    return s;
}

describe('Malcolm, Alluring Scoundrel — combat-damage chorus loot', () => {
    it('deals combat damage → chorus counter + loot (draw then discard)', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('draw', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('pitch', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [onField('malc', 'malcolm_alluring_scoundrel')], player_2: [] } });
        s = { ...s, effects: [trigRow('s', 'malc', 'malcolm_alluring_scoundrel', 'serenade')] } as MState;
        s = toCombatDamage(s, ['malc']);
        s = drive(s, (st, pc) => pc.entityId === 'malcolm_alluring_scoundrel_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'pitch' } }).state : null);
        expect(s.counters.health.player_2).toBe(18); // Malcolm is 2 power
        expect(bf(s, 'malc').counters!.chorus).toBe(1); // one chorus counter
        // Loot: drew the top card, discarded the chosen one.
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'pitch')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'draw')).toBe(true);
        // Below four chorus → no free-cast grant on the discarded card.
        expect(s.fields.graveyard.player_1!.find(c => c.id === 'pitch')!.counters?.grantedCastCost).toBeUndefined();
    });

    it('at four chorus counters, the discarded card gets a free-cast grant', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('draw', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('pitch', 'grizzly_bears')], player_2: [] },
            // Malcolm already has three chorus counters — the combat hit adds the fourth.
            battlefield: { player_1: [onField('malc', 'malcolm_alluring_scoundrel', { tapped: false, summoningSickness: false, damage: 0, chorus: 3 })], player_2: [] } });
        s = { ...s, effects: [trigRow('s', 'malc', 'malcolm_alluring_scoundrel', 'serenade')] } as MState;
        s = toCombatDamage(s, ['malc']);
        s = drive(s, (st, pc) => pc.entityId === 'malcolm_alluring_scoundrel_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'pitch' } }).state : null);
        expect(bf(s, 'malc').counters!.chorus).toBe(4);
        const discarded = s.fields.graveyard.player_1!.find(c => c.id === 'pitch')!;
        expect(discarded.counters?.grantedCastCost).toBe('0'); // free cast granted at 4+
        expect(discarded.counters?.grantedCastTurn).toBe(s.turnState.turnNumber);
    });

    it('BATCHED guard: a second attacker in the same combat-damage batch does not add a chorus counter', () => {
        // Malcolm + a vanilla attacker both deal combat damage in one batch.
        // Only Malcolm's source (sourceId === malc) may fire serenade.
        let s = makeState({ phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('draw', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('pitch', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [onField('malc', 'malcolm_alluring_scoundrel'), onField('bear', 'grizzly_bears')], player_2: [] } });
        s = { ...s, effects: [trigRow('s', 'malc', 'malcolm_alluring_scoundrel', 'serenade')] } as MState;
        s = toCombatDamage(s, ['malc', 'bear']); // both hit the same DAMAGE_DEALT batch
        s = drive(s, (st, pc) => pc.entityId === 'malcolm_alluring_scoundrel_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'pitch' } }).state : null);
        expect(s.counters.health.player_2).toBe(16); // Malcolm 2 + bear 2
        expect(bf(s, 'malc').counters!.chorus).toBe(1); // exactly one — only Malcolm's source fired
    });

    it('does NOT fire on non-combat damage (only combat damage to a player)', () => {
        // Non-combat: no serenade trigger should post a toss choice.
        let s = makeState({
            battlefield: { player_1: [onField('malc', 'malcolm_alluring_scoundrel')], player_2: [] } });
        s = { ...s, effects: [trigRow('s', 'malc', 'malcolm_alluring_scoundrel', 'serenade')] } as MState;
        // A direct (non-combat) damage event to player_2.
        const r = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.pending_choices.some(c => c.entityId === 'malcolm_alluring_scoundrel_toss')).toBe(false);
        expect(bf(s, 'malc').counters?.chorus).toBeUndefined();
    });
});
