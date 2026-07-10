// Per-card oracle test for Magda, Brazen Outlaw.
//   anthem   — "Other Dwarves you control get +1/+0."
//   prospect — "Whenever a Dwarf you control becomes tapped, create a Treasure
//               token." (fires once per tapped Dwarf; batched taps must not
//               collide the token mint — each Treasure mints in its own stacked
//               ability resolution, uniq = firing index.)
//   grab     — "Sacrifice five Treasures: Search your library for an artifact
//               or Dragon, put it onto the battlefield, then shuffle."
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, drainStack, calculatePower, calculateToughness, MtgCardInstance } from '../../tests/harness.js';

const trigRow = (iid: string, src: string, key: string, order = 0) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'magda_brazen_outlaw', key, kind: 'trigger' as const, order });
const anthemRow = (src = 'magda') =>
    ({ instanceId: `anthem_${src}`, sourceInstanceId: src, sourceTemplateId: 'magda_brazen_outlaw', key: 'dwarf_anthem', kind: 'modifier' as const, order: 0 });
const treasures = (s: MState, pid = 'player_1') => (s.fields.battlefield[pid] ?? []).filter(c => c.entityId === 'treasure_token');
const treasureInstance = (id: string) => ({ ...mtgCard(id, 'treasure_token'), counters: { tapped: false } }) as MtgCardInstance;

describe('Magda, Brazen Outlaw', () => {
    it('anthem: other Dwarves get +1/+0, but Magda herself does not', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('magda', 'magda_brazen_outlaw'), readyCreature('grunt', 'dwarven_grunt')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), anthemRow()] } as MState;
        const grunt = s.fields.battlefield.player_1!.find(c => c.id === 'grunt')!;
        const magda = s.fields.battlefield.player_1!.find(c => c.id === 'magda')!;
        expect(calculatePower(s, grunt)).toBe(2); // 1/1 → 2/1
        expect(calculateToughness(s, grunt)).toBe(1);
        expect(calculatePower(s, magda)).toBe(2); // her printed 2/1, NOT self-buffed
    });

    it('prospect: a single Dwarf tapping (attacking) makes one Treasure', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('grunt', 'dwarven_grunt'), readyCreature('magda', 'magda_brazen_outlaw')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('p', 'magda', 'prospect')] } as MState;
        const r = declareAttackers(s, 'player_1', ['grunt']); // grunt taps → BECAME_TAPPED
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(treasures(s)).toHaveLength(1);
    });

    it('BATCHED: two Dwarves tapping in ONE declare-attackers batch make two distinct Treasures', () => {
        // Both attackers tap in the same dispatch → two BECAME_TAPPED events →
        // two prospect firings. Each mints its Treasure in its own stacked
        // ability resolution; a seq collision would drop one to a single token.
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('grunt', 'dwarven_grunt'), readyCreature('magda', 'magda_brazen_outlaw')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('p', 'magda', 'prospect')] } as MState;
        const r = declareAttackers(s, 'player_1', ['grunt', 'magda']); // both Dwarves tap
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const t = treasures(s);
        expect(t).toHaveLength(2); // two distinct tokens
        expect(new Set(t.map(x => x.id)).size).toBe(2);
    });

    it('prospect does NOT fire when a non-Dwarf taps', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears'), readyCreature('magda', 'magda_brazen_outlaw')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('p', 'magda', 'prospect')] } as MState;
        const r = declareAttackers(s, 'player_1', ['bear']); // non-Dwarf taps
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(treasures(s)).toHaveLength(0);
    });

    it('grab: sacrifice five Treasures to fetch an artifact/Dragon onto the battlefield', () => {
        let s = makeState({
            battlefield: { player_1: [
                readyCreature('magda', 'magda_brazen_outlaw'),
                treasureInstance('t1'), treasureInstance('t2'), treasureInstance('t3'), treasureInstance('t4'), treasureInstance('t5'),
            ], player_2: [] },
            deck: { player_1: [mtgCard('vault', 'mana_vault'), mtgCard('d1', 'island')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('p', 'magda', 'prospect')] } as MState;
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'magda', abilityKey: 'grab', targets: [], payment: { sacrifice: ['t1', 't2', 't3', 't4', 't5'] } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state, (st, pc) => pc.entityId === 'magda_brazen_outlaw_search'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'vault' } }).state : null);
        expect(treasures(s)).toHaveLength(0); // five Treasures sacrificed
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'vault')).toBe(true); // fetched onto battlefield
    });

    it('grab requires five Treasures — with four it is not payable', () => {
        const s = makeState({
            battlefield: { player_1: [
                readyCreature('magda', 'magda_brazen_outlaw'),
                treasureInstance('t1'), treasureInstance('t2'), treasureInstance('t3'), treasureInstance('t4'),
            ], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'magda', abilityKey: 'grab', targets: [], payment: { sacrifice: ['t1', 't2', 't3', 't4'] } });
        expect(r.error).toBeDefined(); // cannot pay the sacrifice-five cost with only four Treasures
    });
});
