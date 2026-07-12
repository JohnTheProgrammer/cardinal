// Per-card oracle test for Reflection of Kiki-Jiki (back face of Fable of the
// Mirror-Breaker). {1},{T}: create a token copy of ANOTHER target nonlegendary
// creature you control, with haste, sacrificed at the next end step. The Fable
// co-located test covers the single-copy happy path + self-copy rejection; this
// file adds the target-legality arms and the BATCHED doom (two copies, two
// distinct doom triggers, both sacrificed on one END_STEP_BEGAN).
import { MState, mtgCard, makeState, act, drainStack, passUntil, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const ready = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;

describe('Reflection of Kiki-Jiki — copy token ability + end-step doom', () => {
    it('copies a nonlegendary creature you control into a hasty token, sacrificed at the next end step', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [ready('kiki', 'reflection_of_kiki_jiki'), ready('bear', 'grizzly_bears')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kiki', abilityKey: 'mirror', targets: ['bear'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const copies = s.fields.battlefield.player_1!.filter(c => c.entityId === 'grizzly_bears');
        expect(copies).toHaveLength(2); // original + copy
        const token = copies.find(c => c.isToken)!;
        expect(token).toBeDefined();
        expect(hasKeyword(s, token, 'haste')).toBe(true); // "except it has haste"
        // Kiki tapped for the {T} cost.
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'kiki')!.counters!.tapped).toBe(true);

        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s); // doom fires at END_STEP_BEGAN
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'grizzly_bears')).toHaveLength(1); // token sacrificed
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(true); // the original stays
    });

    it('rejects copying itself, a noncreature, and a legendary creature; requires exactly one target', () => {
        const s = makeState({
            floating: { player_1: 'CCCC', player_2: '' },
            battlefield: { player_1: [
                ready('kiki', 'reflection_of_kiki_jiki'),
                ready('bomb', 'aether_spellbomb'),   // artifact, not a creature
                ready('legend', 'six'),              // Legendary creature
            ], player_2: [] },
        });
        // Self.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kiki', abilityKey: 'mirror', targets: ['kiki'] }).error).toBeDefined();
        // Noncreature.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kiki', abilityKey: 'mirror', targets: ['bomb'] }).error).toBeDefined();
        // Legendary creature.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kiki', abilityKey: 'mirror', targets: ['legend'] }).error).toBeDefined();
        // No target / wrong arity.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kiki', abilityKey: 'mirror', targets: [] }).error).toBeDefined();
    });

    it("cannot target an opponent's creature (only creatures you control)", () => {
        const s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [ready('kiki', 'reflection_of_kiki_jiki')], player_2: [ready('theirs', 'grizzly_bears')] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kiki', abilityKey: 'mirror', targets: ['theirs'] }).error).toBeDefined();
    });

    // Empty universe: a lone Kiki with no other creature has no legal target.
    it('empty universe — a lone Reflection cannot make a copy', () => {
        const s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [ready('kiki', 'reflection_of_kiki_jiki')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kiki', abilityKey: 'mirror', targets: ['kiki'] }).error).toBeDefined();
    });

    // BATCHED doom: two Reflections each mint a hasty copy this turn; both doom
    // triggers fire on the SAME END_STEP_BEGAN. copyId embeds entity_seq, so the
    // two `doom_${copyId}_${seq+2}` rows never collide — both copies sacrificed.
    it('BATCHED: two copies made this turn are BOTH sacrificed at the one end step (no doom id collision)', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [
                ready('kiki1', 'reflection_of_kiki_jiki'),
                ready('kiki2', 'reflection_of_kiki_jiki'),
                ready('bear', 'grizzly_bears'),
            ], player_2: [] },
        });
        const a1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kiki1', abilityKey: 'mirror', targets: ['bear'] });
        expect(a1.error).toBeUndefined();
        s = drainStack(a1.state);
        const a2 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kiki2', abilityKey: 'mirror', targets: ['bear'] });
        expect(a2.error).toBeUndefined();
        s = drainStack(a2.state);
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'grizzly_bears' && c.isToken);
        expect(tokens).toHaveLength(2);
        expect(new Set(tokens.map(c => c.id)).size).toBe(2); // distinct token ids

        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        // Both hasty copies gone; only the original Bear remains.
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'grizzly_bears')).toHaveLength(1);
        expect(s.fields.battlefield.player_1!.find(c => c.entityId === 'grizzly_bears')!.isToken).not.toBe(true);
    });
});
