// Per-card oracle test for Fable of the Mirror-Breaker // Reflection of Kiki-Jiki.
// Chapter I  — Create a 2/2 red Goblin Shaman token ("Whenever this token attacks, create a Treasure token").
// Chapter II — You may discard up to two cards. If you do, draw that many cards.
// Chapter III— Exile this Saga, then return it transformed (Reflection of Kiki-Jiki).
// Back face  — {1},{T}: token copy of another target nonlegendary creature you control, hasty, sac'd next end step.
import { MState, mtgCard, makeState, act, drainStack, passUntil, declareAttackers, declareBlockers } from '../../tests/harness.js';

const nextOwnMain1 = (s: MState): MState => {
    s = passUntil(s, 'upkeep', 'player_2');
    s = passUntil(s, 'main1', 'player_1');
    return drainStack(s);
};

describe('Fable of the Mirror-Breaker — three chapters and the flip side', () => {
    const castFable = (floating = 'CCRCCR') => {
        let s = makeState({
            floating: { player_1: floating, player_2: '' },
            deck: { player_1: Array.from({ length: 10 }, (_, i) => mtgCard(`pd${i}`, 'island')),
                    player_2: Array.from({ length: 10 }, (_, i) => mtgCard(`qd${i}`, 'island')) },
            hand: { player_1: [mtgCard('fable', 'fable_of_the_mirror_breaker')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fable' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        return drainStack(s); // chapter I resolves off the stack
    };

    it('chapter I creates a 2/2 red Goblin Shaman token', () => {
        const s = castFable();
        const gob = s.fields.battlefield.player_1!.find(c => c.entityId === 'goblin_shaman_token');
        expect(gob).toBeDefined();
        const behavior = mtgCard('probe', 'goblin_shaman_token');
        expect(behavior.name).toBe('Goblin Shaman');
        // Its lore should be 1 after entering.
        const saga = s.fields.battlefield.player_1!.find(c => c.id === 'fable')!;
        expect(saga.counters!.lore).toBe(1);
    });

    it("the goblin token makes a Treasure when it attacks", () => {
        let s = castFable();
        const gob = s.fields.battlefield.player_1!.find(c => c.entityId === 'goblin_shaman_token')!;
        // Move to combat and attack with the (summoning-sick-immune? no) token — give it haste by clearing sickness.
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: s.fields.battlefield.player_1!.map(c => c.id === gob.id ? { ...c, counters: { ...(c.counters ?? {}), summoningSickness: false, tapped: false } } : c) } } };
        s = passUntil(s, 'combat_attackers', 'player_1');
        const dec = declareAttackers(s, 'player_1', [gob.id]);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state); // the attack trigger resolves → Treasure
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'treasure_token')).toBe(true);
    });

    it('chapter II — decline arm ("you may"): discard nothing, draw nothing', () => {
        let s = castFable();
        const handBefore = s.fields.hand.player_1!.length;
        s = nextOwnMain1(s); // lore 2 → rummage choice
        const rummage = s.fields.pending_choices.find(c => c.entityId === 'fable_of_the_mirror_breaker_rummage');
        expect(rummage).toBeDefined();
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: null } });
        expect(sub.error).toBeUndefined();
        s = sub.state;
        // Declined: no discards, no draws beyond the normal draw step already taken.
        expect(s.fields.graveyard.player_1!.some(c => c.entityId === 'island')).toBe(false);
    });

    it('chapter II — accept arm: discard two, draw exactly two ("that many")', () => {
        // Seed extra hand cards to discard.
        let s = makeState({
            floating: { player_1: 'CCR', player_2: '' },
            deck: { player_1: Array.from({ length: 12 }, (_, i) => mtgCard(`pd${i}`, 'island')),
                    player_2: Array.from({ length: 12 }, (_, i) => mtgCard(`qd${i}`, 'island')) },
            hand: { player_1: [mtgCard('fable', 'fable_of_the_mirror_breaker'), mtgCard('x1', 'shock'), mtgCard('x2', 'shock')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fable' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        s = nextOwnMain1(s);
        const handBeforeAnswer = s.fields.hand.player_1!.length;
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['x1', 'x2'] } });
        expect(sub.error).toBeUndefined();
        s = sub.state;
        // Discarded 2, drew 2 → net hand size unchanged from just-before-answer.
        expect(s.fields.hand.player_1!.length).toBe(handBeforeAnswer);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['x1', 'x2']);
    });

    it('chapter III exiles and returns the Saga transformed into Reflection of Kiki-Jiki', () => {
        let s = castFable();
        s = nextOwnMain1(s); // lore 2
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: null } }).state;
        s = nextOwnMain1(s); // lore 3 → transform
        const kiki = s.fields.battlefield.player_1!.find(c => c.id === 'fable')!;
        expect(kiki.entityId).toBe('reflection_of_kiki_jiki');
    });

    it('BATCHED: two Sagas hitting chapter II on the SAME main1 both post distinct rummage choices', () => {
        let s = makeState({
            floating: { player_1: 'CCRCCR', player_2: '' },
            deck: { player_1: Array.from({ length: 14 }, (_, i) => mtgCard(`pd${i}`, 'island')),
                    player_2: Array.from({ length: 14 }, (_, i) => mtgCard(`qd${i}`, 'island')) },
            hand: { player_1: [mtgCard('f1', 'fable_of_the_mirror_breaker'), mtgCard('f2', 'fable_of_the_mirror_breaker')], player_2: [] },
        });
        // Cast both this turn (each enters → chapter I).
        for (const id of ['f1', 'f2']) {
            s = act(s, 'CAST_SPELL', 'player_1', { cardId: id }).state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
            s = drainStack(s);
        }
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'goblin_shaman_token')).toHaveLength(2);
        // Advance to p1's next main1: BOTH sagas fire chapter II on the same
        // MAIN1_BEGAN batch. Both triggers go on the stack (CR 603.3) and each
        // resolves separately, so exactly one rummage is pending at a time —
        // but the two firings must mint DISTINCT choice ids (uniq = chapter index).
        s = nextOwnMain1(s);
        const seenIds = new Set<string>();
        for (let i = 0; i < 6; i++) {
            const rummage = s.fields.pending_choices.find(c => c.entityId === 'fable_of_the_mirror_breaker_rummage');
            if (!rummage) break;
            seenIds.add(rummage.id);
            const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: null } });
            expect(r.error).toBeUndefined();
            s = drainStack(r.state); // let the next saga's chapter-II trigger resolve and post
        }
        expect(seenIds.size).toBe(2); // two distinct firings, no id collision under the batch
    });

    it('flip side — Reflection copies a nonlegendary creature you control (hasty), doomed at end step', () => {
        // Build a board with a flipped Reflection and a target creature.
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [
                { ...mtgCard('kiki', 'reflection_of_kiki_jiki'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                { ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
            ], player_2: [] },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kiki', abilityKey: 'mirror', targets: ['bear'] });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        const copies = s.fields.battlefield.player_1!.filter(c => c.entityId === 'grizzly_bears');
        expect(copies).toHaveLength(2); // original + hasty copy
        // Cannot copy itself.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kiki', abilityKey: 'mirror', targets: ['kiki'] }).error).toBeDefined();
        // At the next end step, the copy is sacrificed.
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'grizzly_bears')).toHaveLength(1);
    });
});
