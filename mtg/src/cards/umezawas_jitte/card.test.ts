// Per-card oracle test for Umezawa's Jitte. Shared driver + toolkit come from
// the MTG test harness barrel (src/dsls/mtg/tests/harness.ts).
//   Whenever equipped creature deals combat damage, put two charge counters on
//   Umezawa's Jitte.
//   Remove a charge counter: Choose one — equipped creature +2/+2; or target
//   creature −1/−1; or you gain 2 life.  Equip {2}.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, declareBlockers, calculatePower, calculateToughness, MtgCardInstance } from '../../tests/harness.js';

// A Jitte on the battlefield attached to `host` with `charge` counters. Trigger
// rows must be seeded (hand-built boards skip registerPrintedAbilities).
const jitte = (id: string, attachedTo: string, charge: number) =>
    ({ ...mtgCard(id, 'umezawas_jitte'), counters: { tapped: false, attachedTo, charge } }) as MtgCardInstance;
const chargeRow = (id: string) =>
    ({ instanceId: `charge_${id}`, sourceInstanceId: id, sourceTemplateId: 'umezawas_jitte', kind: 'trigger', key: 'charge_up', order: 0 });
const host = (id: string) => readyCreature(id, 'grizzly_bears') as MtgCardInstance;

const jitteOf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;

// Drive an unblocked attacker to the combat-damage step (mirrors black_widow's helper).
const toDamage = (s: MState, attackerIds: string[]): MState => {
    s = declareAttackers(s, 'player_1', attackerIds).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
    s = declareBlockers(s, 'player_2', []).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → damage
    return s;
};

describe("Umezawa's Jitte", () => {
    it('equipped creature dealing combat damage puts two charge counters on the Jitte', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [host('host'), jitte('jt', 'host', 0)], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), chargeRow('jt')] } as MState;
        s = drainStack(toDamage(s, ['host']));
        expect(s.counters.health.player_2).toBe(18); // 2 combat damage landed
        expect(jitteOf(s, 'jt').counters!.charge).toBe(2); // two charge counters
    });

    it('BATCHED: an equipped creature dealing combat damage to TWO blockers at once still charges only twice', () => {
        // The Jitte is Legendary (one per board), so the batch that arises is one
        // source, two combat-damage events (a multi-block). "Deals combat damage"
        // is a single event → exactly two charge counters, not four (per-recipient).
        const elf = (id: string) => readyCreature(id, 'llanowar_elves') as MtgCardInstance;
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [host('host'), jitte('jt', 'host', 1)], player_2: [elf('b1'), elf('b2')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), chargeRow('jt')] } as MState;
        s = declareAttackers(s, 'player_1', ['host']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = declareBlockers(s, 'player_2', [{ blockerId: 'b1', attackerId: 'host' }, { blockerId: 'b2', attackerId: 'host' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → assign combat damage
        for (let i = 0; i < 4 && s.fields.pending_choices[0]?.entityId === 'assign_combat_damage'; i++) {
            const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { assignments: { host: { b1: 1, b2: 1 } } } });
            expect(r.error).toBeUndefined();
            s = r.state;
        }
        s = drainStack(s);
        expect(jitteOf(s, 'jt').counters!.charge).toBe(3); // 1 + 2 (one event), NOT 1 + 4
    });

    it('pump mode: remove a charge counter → equipped creature gets +2/+2', () => {
        let s = makeState({
            floating: { player_1: '' },
            battlefield: { player_1: [host('host'), jitte('jt', 'host', 2)], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jt', abilityKey: 'pump' });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(jitteOf(s, 'jt').counters!.charge).toBe(1); // one counter spent
        const h = s.fields.battlefield.player_1!.find(c => c.id === 'host')!;
        expect(calculatePower(s, h)).toBe(4);     // 2 + 2
        expect(calculateToughness(s, h)).toBe(4); // 2 + 2
    });

    it('two pumps stack as independent modifier rows (no instanceId collision) → +4/+4', () => {
        let s = makeState({
            battlefield: { player_1: [host('host'), jitte('jt', 'host', 2)], player_2: [] },
        });
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jt', abilityKey: 'pump' }).state);
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jt', abilityKey: 'pump' }).state);
        expect(jitteOf(s, 'jt').counters!.charge).toBe(0);
        const h = s.fields.battlefield.player_1!.find(c => c.id === 'host')!;
        expect(calculatePower(s, h)).toBe(6);     // 2 + 2 + 2 — two rows applied
        const pumpRows = (s.effects ?? []).filter(e => e.kind === 'modifier' && (e as any).key === 'jitte_pump');
        expect(pumpRows.length).toBe(2);
        expect(new Set(pumpRows.map(e => e.instanceId)).size).toBe(2); // distinct ids
    });

    it('shrink mode: two −1/−1 on a 2/2 kills it (state-based), on distinct rows', () => {
        let s = makeState({
            battlefield: { player_1: [jitte('jt', 'host', 2)], player_2: [host('victim')] },
        });
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jt', abilityKey: 'shrink', targets: ['victim'] }).state);
        const v = s.fields.battlefield.player_2!.find(c => c.id === 'victim');
        expect(v).toBeDefined();
        expect(calculateToughness(s, v!)).toBe(1); // 2 − 1, still alive after one
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jt', abilityKey: 'shrink', targets: ['victim'] }).state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'victim')).toBe(false); // 2 − 2 = 0 → dies
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'victim')).toBe(true);
    });

    it('feast mode: remove a charge counter → gain 2 life', () => {
        let s = makeState({
            health: { player_1: 20, player_2: 20 },
            battlefield: { player_1: [jitte('jt', 'host', 1)], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jt', abilityKey: 'feast' });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.counters.health.player_1).toBe(22); // +2 life
        expect(jitteOf(s, 'jt').counters!.charge).toBe(0);
    });

    it('cannot activate any mode with no charge counters (the removal cost fails)', () => {
        const s = makeState({
            battlefield: { player_1: [host('host'), jitte('jt', 'host', 0)], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jt', abilityKey: 'pump' }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jt', abilityKey: 'feast' }).error).toBeTruthy();
    });
});
