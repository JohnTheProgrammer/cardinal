// Per-card oracle test for Questing Beast.
//   keyword bundle — vigilance, deathtouch, haste
//   block restriction — "can't be blocked by creatures with power 2 or less"
//   quest — "Whenever Questing Beast deals combat damage to an opponent, it
//            deals that much damage to target planeswalker that player controls."
// (The "combat damage can't be prevented" clauses are vacuous in this pool.)
import { MState, mtgCard, makeState, act, declareAttackers, declareBlockers, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const questRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'questing_beast', key: 'quest', kind: 'trigger' as const, order: 0 });
const pw = (id: string, loyalty: number) =>
    ({ ...mtgCard(id, 'ajani_nacatl_avenger'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;

// Walk declared attackers, unblocked, through the combat-damage step.
function toCombatDamage(s: MState, attackers: string[]): MState {
    s = declareAttackers(s, 'player_1', attackers).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
    s = declareBlockers(s, 'player_2', []).state;      // no blocks
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat damage; quest fires onto the stack
    return s;
}
// Answer every 'strike' choice at the named planeswalker, resolving off the stack.
function driveStrikeAt(s: MState, pwId: string): MState {
    for (let i = 0; i < 30; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc?.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc?.entityId === 'questing_beast_strike') {
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target: pwId } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc) break;
        if (s.fields.stack.length > 0) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        break;
    }
    return s;
}
const loyaltyOf = (s: MState, id: string) => s.fields.battlefield.player_2!.find(c => c.id === id)!.counters!.loyalty;

describe('Questing Beast', () => {
    it('carries vigilance, deathtouch and haste', () => {
        const s = makeState({ battlefield: { player_1: [onField('qb', 'questing_beast')], player_2: [] } });
        const qb = s.fields.battlefield.player_1!.find(c => c.id === 'qb')!;
        expect(hasKeyword(s, qb, 'vigilance')).toBe(true);
        expect(hasKeyword(s, qb, 'deathtouch')).toBe(true);
        expect(hasKeyword(s, qb, 'haste')).toBe(true);
    });

    it("can't be blocked by a power-2-or-less creature, but a power-3 creature may block", () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [onField('qb', 'questing_beast')],
                player_2: [onField('weak', 'grizzly_bears'), onField('strong', 'grizzly_bears', { tapped: false, summoningSickness: false, damage: 0, plus1: 1 })] } });
        s = declareAttackers(s, 'player_1', ['qb']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        // 2/2 bear is power 2 → illegal block.
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'weak', attackerId: 'qb' }]).error)
            .toMatch(/power 2 or less/i);
        // 3/3 bear (a +1/+1 counter) is power 3 → legal.
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'strong', attackerId: 'qb' }]).error).toBeUndefined();
    });

    it('quest: combat damage to an opponent hits a planeswalker they control for that much', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [onField('qb', 'questing_beast')], player_2: [pw('aj', 8)] } });
        s = { ...s, effects: [questRow('q', 'qb')] } as MState;
        s = toCombatDamage(s, ['qb']);
        s = driveStrikeAt(s, 'aj');
        expect(s.counters.health.player_2).toBe(16); // 4 combat damage to the player
        expect(loyaltyOf(s, 'aj')).toBe(4);           // and 4 to the planeswalker (8 − 4)
    });

    it('quest TOTALITY: no trigger when the opponent controls no planeswalker', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [onField('qb', 'questing_beast')], player_2: [] } });
        s = { ...s, effects: [questRow('q', 'qb')] } as MState;
        s = toCombatDamage(s, ['qb']);
        expect(s.fields.pending_choices.some(c => c.entityId === 'questing_beast_strike')).toBe(false);
        expect(s.counters.health.player_2).toBe(16); // just the 4 face damage
    });

    it('quest BATCHED: only Questing Beast\'s own combat-damage event fires it (source discrimination)', () => {
        // QB + a vanilla bear both deal combat damage in ONE batch. Only the
        // sourceId === qb event may fire quest → exactly one strike (4, not 6).
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [onField('qb', 'questing_beast'), onField('bear', 'grizzly_bears')], player_2: [pw('aj', 8)] } });
        s = { ...s, effects: [questRow('q', 'qb')] } as MState;
        s = toCombatDamage(s, ['qb', 'bear']);
        s = driveStrikeAt(s, 'aj');
        expect(s.counters.health.player_2).toBe(14); // 4 (QB) + 2 (bear) to the face
        expect(loyaltyOf(s, 'aj')).toBe(4);           // only QB's 4 reached the planeswalker
        expect(s.fields.pending_choices.some(c => c.entityId === 'questing_beast_strike')).toBe(false);
    });

    it('strike rejects a target that is not a planeswalker the damaged player controls', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [onField('qb', 'questing_beast'), pw('mine', 5)], player_2: [pw('aj', 8)] } });
        s = { ...s, effects: [questRow('q', 'qb')] } as MState;
        s = toCombatDamage(s, ['qb']);
        // Advance until the strike choice posts.
        for (let i = 0; i < 20 && !s.fields.pending_choices.some(c => c.entityId === 'questing_beast_strike'); i++) {
            const pc = s.fields.pending_choices[0];
            if (pc?.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state; continue;
            }
            s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state;
        }
        const strike = s.fields.pending_choices.find(c => c.entityId === 'questing_beast_strike')!;
        expect(strike).toBeDefined();
        // 'mine' is a planeswalker the ATTACKER controls, not the victim → illegal.
        expect(act(s, 'SUBMIT_CHOICE', strike.counters!.chooser as string, { answer: { target: 'mine' } }).error)
            .toMatch(/planeswalker that player controls/i);
    });
});
