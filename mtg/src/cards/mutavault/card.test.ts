// Per-card oracle test for Mutavault — the animated body has ALL creature
// types (CR 702.73a, no Shapeshifter-only divergence): tribal anthems and
// tribal triggers see it.
import { MState, mtgCard, makeState, act, drainStack, readyCreature, calculatePower, currentSubtypes, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Mutavault — all creature types', () => {
    it('the animated body is every creature type: a Human anthem pumps it, a Dwarf watcher sees it', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: {
                player_1: [
                    onField('mv', 'mutavault'),
                    readyCreature('cop', 'coppercoat_vanguard'), // +1/+0 & ward to other HUMANS
                ],
                player_2: [],
            },
        });
        // The anthem needs its aura row registered (makeState registers no
        // statics) — seed the coppercoat row.
        s = { ...s, effects: [...(s.effects ?? []), {
            instanceId: 'cop_row', sourceInstanceId: 'cop', sourceTemplateId: 'coppercoat_vanguard',
            kind: 'modifier' as const, key: 'human_anthem', order: 0,
        }] };
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mv', abilityKey: 'animate' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const mv = () => s.fields.battlefield.player_1!.find(c => c.id === 'mv')!;
        const subs = currentSubtypes(s, mv());
        expect(subs).toContain('Human');   // tribal anthems see it
        expect(subs).toContain('Dwarf');   // Magda's watcher would too
        expect(subs).toContain('Werewolf');
        expect(calculatePower(s, mv())).toBe(3); // 2/2 + the Human anthem
    });

    it('unanimated it is just a land — no creature types, no anthem', () => {
        const s = makeState({ battlefield: { player_1: [onField('mv', 'mutavault')], player_2: [] } });
        const mv = s.fields.battlefield.player_1!.find(c => c.id === 'mv')!;
        expect(currentSubtypes(s, mv)).toEqual([]);
    });
});
