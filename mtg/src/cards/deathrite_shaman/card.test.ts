// Per-card oracle test for Deathrite Shaman. All three abilities use the stack
// (the first targets a graveyard card, so none is a mana ability per CR 605.1a).
// {T} exile a land + add any color; {B}{T} exile instant/sorcery + each opp −2;
// {G}{T} exile creature + gain 2.
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

describe('Deathrite Shaman', () => {
    const resolveTop = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
    const drive = (s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState => {
        for (let i = 0; i < 30; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } break; }
            if (s.fields.stack.length > 0) { const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!); if (r.error) throw new Error(r.error); s = r.state; continue; }
            break;
        }
        return s;
    };

    it('{T} attune: exile a target land from a graveyard, then add one mana of the chosen color', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('drs', 'deathrite_shaman')], player_2: [] },
            graveyard: { player_1: [], player_2: [mtgCard('gl', 'island')] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'drs', abilityKey: 'attune', targets: ['gl'], payment: {} });
        expect(r.error).toBeUndefined();
        s = drive(r.state, (st, pc) => pc.entityId === 'deathrite_shaman_anycolor'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { color: 'G' } }).state : null);
        expect(s.fields.exile.player_2!.some(c => c.id === 'gl')).toBe(true); // land exiled
        expect(s.counters.floating_mana.player_1).toContain('G');            // one mana of chosen color
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'drs')!.counters!.tapped).toBe(true);
    });

    it('{T} attune rejects a non-land graveyard target', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('drs', 'deathrite_shaman')], player_2: [] },
            graveyard: { player_1: [], player_2: [mtgCard('gs', 'shock')] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'drs', abilityKey: 'attune', targets: ['gs'], payment: {} }).error)
            .toMatch(/land/i);
    });

    it('{B}{T} drain: exile an instant/sorcery from a graveyard; each opponent loses 2 life', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            battlefield: { player_1: [readyCreature('drs', 'deathrite_shaman')], player_2: [] },
            graveyard: { player_1: [mtgCard('gs', 'shock')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'drs', abilityKey: 'drain', targets: ['gs'], payment: {} });
        expect(r.error).toBeUndefined();
        s = resolveTop(r.state);
        expect(s.fields.exile.player_1!.some(c => c.id === 'gs')).toBe(true);
        expect(s.counters.health.player_2).toBe(18); // 20 − 2
        expect(s.counters.health.player_1).toBe(20); // controller unaffected
    });

    it('{G}{T} feast: exile a creature card from a graveyard; you gain 2 life', () => {
        let s = makeState({
            floating: { player_1: 'G', player_2: '' },
            health: { player_1: 15, player_2: 20 },
            battlefield: { player_1: [readyCreature('drs', 'deathrite_shaman')], player_2: [] },
            graveyard: { player_1: [], player_2: [mtgCard('gc', 'grizzly_bears')] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'drs', abilityKey: 'feast', targets: ['gc'], payment: {} });
        expect(r.error).toBeUndefined();
        s = resolveTop(r.state);
        expect(s.fields.exile.player_2!.some(c => c.id === 'gc')).toBe(true);
        expect(s.counters.health.player_1).toBe(17); // 15 + 2
    });

    it('{G}{T} feast rejects an instant graveyard target (wrong card type)', () => {
        const s = makeState({
            floating: { player_1: 'G', player_2: '' },
            battlefield: { player_1: [readyCreature('drs', 'deathrite_shaman')], player_2: [] },
            graveyard: { player_1: [mtgCard('gs', 'shock')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'drs', abilityKey: 'feast', targets: ['gs'], payment: {} }).error)
            .toMatch(/creature/i);
    });

    it('BATCHED: two Shamans each drain a graveyard card → the opponent loses 4 (relative counter writes stack)', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            battlefield: { player_1: [readyCreature('drs1', 'deathrite_shaman'), readyCreature('drs2', 'deathrite_shaman')], player_2: [] },
            graveyard: { player_1: [mtgCard('gs1', 'shock'), mtgCard('gs2', 'lightning_bolt')], player_2: [] },
        });
        // Both drain abilities land on the stack from one snapshot, then resolve.
        let r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'drs1', abilityKey: 'drain', targets: ['gs1'], payment: {} });
        expect(r.error).toBeUndefined();
        r = act(r.state, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'drs2', abilityKey: 'drain', targets: ['gs2'], payment: {} });
        expect(r.error).toBeUndefined();
        s = drive(r.state, () => null);
        expect(s.fields.exile.player_1!.map(c => c.id).sort()).toEqual(['gs1', 'gs2']);
        expect(s.counters.health.player_2).toBe(16); // 20 − 2 − 2, no lost write
    });
});
