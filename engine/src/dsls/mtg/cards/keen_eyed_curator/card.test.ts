// Per-card oracle test for Keen-Eyed Curator. Oracle:
//   As long as there are four or more card types among cards exiled with this
//   creature, it gets +4/+4 and has trample.
//   {1}: Exile target card from a graveyard.
import { MState, mtgCard, makeState, readyCreature, act, calculatePower, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

/** A card sitting in exile, stamped as jailed by `by` (the jail-link idiom). */
const jailed = (id: string, entityId: string, by: string) =>
    ({ ...mtgCard(id, entityId), counters: { jailedBy: by } }) as MtgCardInstance;

// The `enrich` static is an AURA modifier (no targetId; beneficiaries chosen
// live by matchTarget). registerPrintedAbilities seeds this row on a real
// entry; a hand-built board must seed it by hand (one per Curator on the board).
const enrichRow = (src: string) =>
    ({ instanceId: `enrich_${src}`, sourceInstanceId: src, sourceTemplateId: 'keen_eyed_curator', kind: 'modifier', key: 'enrich', order: 0 });

function resolve(s: MState): MState {
    for (let i = 0; i < 20 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
}

describe('Keen-Eyed Curator', () => {
    it('{1}: exiles a target graveyard card, stamping it jailed by this creature (stamp + move siblings)', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            graveyard: { player_1: [], player_2: [{ ...mtgCard('gc', 'grizzly_bears'), owner: 'player_2' } as MtgCardInstance] },
            battlefield: { player_1: [readyCreature('cur', 'keen_eyed_curator')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cur', abilityKey: 'collect', targets: ['gc'] });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect(s.fields.graveyard.player_2 ?? []).toHaveLength(0);
        const exiled = s.fields.exile.player_2!.find(c => c.id === 'gc')!;
        expect(exiled).toBeDefined();
        expect(exiled.counters!.jailedBy).toBe('cur'); // linked to this Curator
    });

    it('{1}: totality — with no graveyard card the ability cannot be activated', () => {
        const s = makeState({
            floating: { player_1: 'R' },
            graveyard: { player_1: [], player_2: [] },
            battlefield: { player_1: [readyCreature('cur', 'keen_eyed_curator')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cur', abilityKey: 'collect', targets: [] }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cur', abilityKey: 'collect', targets: ['nope'] }).error).toBeTruthy();
    });

    it('static: below four card types among jailed cards it stays a plain 3/3 with no trample', () => {
        let s = makeState({
            // Three card types: creature, instant, sorcery.
            exile: { player_1: [
                jailed('e1', 'grizzly_bears', 'cur'),   // creature
                jailed('e2', 'lightning_bolt', 'cur'),  // instant
                jailed('e3', 'faithless_looting', 'cur'), // sorcery
            ], player_2: [] },
            battlefield: { player_1: [readyCreature('cur', 'keen_eyed_curator')], player_2: [] },
        });
        s = { ...s, effects: [...s.effects!, enrichRow('cur')] } as MState;
        const cur = s.fields.battlefield.player_1!.find(c => c.id === 'cur')!;
        expect(calculatePower(s, cur)).toBe(3);
        expect(hasKeyword(s, cur, 'trample')).toBe(false);
    });

    it('static: four card types among jailed cards give +4/+4 and trample', () => {
        let s = makeState({
            exile: { player_1: [
                jailed('e1', 'grizzly_bears', 'cur'),     // creature
                jailed('e2', 'lightning_bolt', 'cur'),    // instant
                jailed('e3', 'faithless_looting', 'cur'), // sorcery
                jailed('e4', 'sol_ring', 'cur'),          // artifact
            ], player_2: [] },
            battlefield: { player_1: [readyCreature('cur', 'keen_eyed_curator')], player_2: [] },
        });
        s = { ...s, effects: [...s.effects!, enrichRow('cur')] } as MState;
        const cur = s.fields.battlefield.player_1!.find(c => c.id === 'cur')!;
        expect(calculatePower(s, cur)).toBe(7);
        expect(hasKeyword(s, cur, 'trample')).toBe(true);
    });

    it('static isolation: each Curator counts only cards jailed by ITSELF, not a shared pool', () => {
        // Curator A holds a full 4-type jail; Curator B holds nothing. Only A pumps.
        let s = makeState({
            exile: { player_1: [
                jailed('e1', 'grizzly_bears', 'curA'),
                jailed('e2', 'lightning_bolt', 'curA'),
                jailed('e3', 'faithless_looting', 'curA'),
                jailed('e4', 'sol_ring', 'curA'),
            ], player_2: [] },
            battlefield: { player_1: [readyCreature('curA', 'keen_eyed_curator'), readyCreature('curB', 'keen_eyed_curator')], player_2: [] },
        });
        s = { ...s, effects: [...s.effects!, enrichRow('curA'), enrichRow('curB')] } as MState;
        const a = s.fields.battlefield.player_1!.find(c => c.id === 'curA')!;
        const b = s.fields.battlefield.player_1!.find(c => c.id === 'curB')!;
        expect(calculatePower(s, a)).toBe(7); // its own jail hits the threshold
        expect(calculatePower(s, b)).toBe(3); // no jail of its own → no bonus (not shared)
        expect(hasKeyword(s, b, 'trample')).toBe(false);
    });
});
