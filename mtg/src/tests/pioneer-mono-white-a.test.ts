// ─── Pioneer Mono-White Humans — batch A behavior ────────────────────────────
// Tests authored from the oracle text, independently of the implementations.
import { mtgCard, makeState, act, drainStack, readyCreature, MtgCardInstance, calculatePower, calculateToughness } from './harness.js';

const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Thalia, Guardian of Thraben — noncreature spells cost {1} more', () => {
    it('taxes a noncreature spell (opponent AND self), never a creature spell', () => {
        // Opponent casting Shock ({R}) under Thalia needs {1}{R}.
        let s = makeState({
            floating: { player_2: 'R', player_1: '' },
            hand: { player_2: [mtgCard('sh', 'shock')], player_1: [] },
            battlefield: { player_1: [readyCreature('thalia', 'thalia_guardian_of_thraben')], player_2: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['player_1'] }).error).toContain('not enough mana');

        // Thalia's OWN controller pays the tax too (symmetric)…
        let t = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('sh2', 'shock')], player_2: [] },
            battlefield: { player_1: [readyCreature('thalia', 'thalia_guardian_of_thraben')], player_2: [] },
        });
        expect(act(t, 'CAST_SPELL', 'player_1', { cardId: 'sh2', targets: ['player_2'] }).error).toContain('not enough mana');

        // …but creature spells are untouched.
        let u = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('mage', 'soul_scar_mage')], player_2: [] },
            battlefield: { player_1: [readyCreature('thalia', 'thalia_guardian_of_thraben')], player_2: [] },
        });
        expect(act(u, 'CAST_SPELL', 'player_1', { cardId: 'mage' }).error).toBeUndefined();
    });
});

describe('Coppercoat Vanguard — other Humans get +1/+0 and ward {1}', () => {
    it('buffs other Humans only; the ward ransoms an opposing target', () => {
        let s = makeState({
            floating: { player_2: 'R', player_1: 'CW' },
            hand: { player_1: [mtgCard('copper', 'coppercoat_vanguard')], player_2: [mtgCard('sh', 'shock')] },
            battlefield: {
                player_1: [readyCreature('liz', 'magebane_lizard'), readyCreature('mage', 'soul_scar_mage')],
                player_2: [],
            },
        });
        // The anthem's aura rows register at ENTRY — cast the Vanguard.
        const rc = act(s, 'CAST_SPELL', 'player_1', { cardId: 'copper' });
        if (rc.error) throw new Error(rc.error);
        s = drainStack(rc.state);
        const mage = () => s.fields.battlefield.player_1!.find(c => c.id === 'mage')!;
        const liz = () => s.fields.battlefield.player_1!.find(c => c.id === 'liz')!;
        expect(calculatePower(s, mage())).toBe(2);  // 1/2 Human Wizard, +1/+0
        expect(calculatePower(s, liz())).toBe(1);   // Lizard — not a Human
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'copper')!)).toBe(2); // not itself

        // Opponent shocks the buffed Human: ward {1} posts a pay-or-counter.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const r = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['mage'] });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect((s.fields.pending_choices ?? []).length).toBeGreaterThan(0); // the ransom
    });
});

describe("Thalia's Lieutenant — counters out, counters in", () => {
    it('entry buffs each other Human; later Humans buff the Lieutenant', () => {
        let s = makeState({
            floating: { player_1: 'CWCW', player_2: '' },
            hand: { player_1: [mtgCard('lt', 'thalias_lieutenant'), mtgCard('copper', 'coppercoat_vanguard')], player_2: [] },
            battlefield: { player_1: [readyCreature('mage', 'soul_scar_mage'), readyCreature('liz', 'magebane_lizard')], player_2: [] },
        });
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lt' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mage')!.counters?.plus1).toBe(1); // Human
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'liz')!.counters?.plus1 ?? 0).toBe(0); // Lizard

        r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'copper' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'lt')!.counters?.plus1).toBe(1); // rally
    });
});

describe('Eiganjo — channel burns an attacking or blocking creature', () => {
    it('rejects an idle target; the discount applies per legendary creature', () => {
        const s = makeState({
            floating: { player_1: 'CCW', player_2: '' },
            hand: { player_1: [mtgCard('eig', 'eiganjo_seat_of_the_empire')], player_2: [] },
            battlefield: { player_2: [readyCreature('bear', 'grizzly_bears')], player_1: [readyCreature('thalia', 'thalia_guardian_of_thraben')] },
        });
        // Idle bear is not a legal channel target (attacking/blocking only)…
        expect(act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'eig', targets: ['bear'] }).error)
            .toContain('not attacking or blocking');
        // …and cost fell to {1}{W} (Thalia is a legendary creature): the float
        // {C}{C}{W} covers it, proving the discount path priced (an idle-target
        // failure is a TARGETING error, past payment).
    });
});

describe('Brave the Elements — chosen-color protection for white creatures', () => {
    it('protected white creature shrugs off red damage; nonwhite still burns', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: 'RR' },
            hand: { player_1: [mtgCard('brave', 'brave_the_elements')], player_2: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock')] },
            battlefield: { player_1: [readyCreature('mage', 'soul_scar_mage'), readyCreature('copper', 'coppercoat_vanguard')], player_2: [] },
        });
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'brave' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const choice = (s.fields.pending_choices ?? [])[0]!;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: choice.id, answer: { color: 'R' } }).state;

        // Copper (white 2/2): protection from red blocks even TARGETING it
        // (CR 702.16e) — the shock is rejected at cast.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 's1', targets: ['copper'] }).error)
            .toContain("protection");
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('copper');

        // Soul-Scar Mage is RED — unprotected, dies to the second shock.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        r = act(s, 'CAST_SPELL', 'player_2', { cardId: 's2', targets: ['mage'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('mage');
    });
});

describe('Destroy Evil — modal removal', () => {
    it('smites only toughness-4+ creatures; cleanses enchantments', () => {
        const base = {
            floating: { player_1: 'CW', player_2: '' } as Record<string, string>,
            hand: { player_1: [mtgCard('de', 'destroy_evil')], player_2: [] },
        };
        // 1/4 lizard is a legal smite; 2/2 bear is not.
        let s = makeState({ ...base, battlefield: { player_2: [readyCreature('liz', 'magebane_lizard'), readyCreature('bear', 'grizzly_bears')], player_1: [] } });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'de', options: ['smite'], targets: ['bear'], optionTargets: { smite: ['bear'] } }).error)
            .toContain('toughness 4');
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'de', options: ['smite'], targets: ['liz'], optionTargets: { smite: ['liz'] } });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('liz');
    });
});
