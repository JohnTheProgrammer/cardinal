// Per-card oracle test for Urza's Saga (Enchantment Land — Urza's Saga).
//   I   — gains "{T}: Add {C}."
//   II  — gains "{2}, {T}: Create a 0/0 Construct with +1/+1 per artifact you control."
//   III — Search your library for an artifact with mana value {0} or {1}, put it
//         onto the battlefield, then shuffle. Sacrifice after III.
import { MState, mtgCard, makeState, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

const nextOwnMain1 = (s: MState): MState => {
    s = passUntil(s, 'upkeep', 'player_2');
    s = passUntil(s, 'main1', 'player_1');
    return drainStack(s);
};
const saga = (id: string, lore: number) =>
    ({ ...mtgCard(id, 'urzas_saga'), counters: { lore, tapped: false } }) as MtgCardInstance;
const progressRow = (iid: string, src: string, order = 0) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'urzas_saga', key: 'saga_progress', kind: 'trigger' as const, order });
// Filler library so nobody decks out while crossing two turns; the fetch
// targets sit BELOW the top so the crossing draw step never grabs them.
const fill = (n: number, entityId = 'island', prefix = 'f') => Array.from({ length: n }, (_, i) => mtgCard(`${prefix}${i}`, entityId));

describe("Urza's Saga — chapters I / II / III", () => {
    it('chapter I: with a lore counter it taps for {C}', () => {
        let s = makeState({ battlefield: { player_1: [saga('u', 1)], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'u', abilityKey: 'c' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe('C');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'u')!.counters!.tapped).toBe(true);
    });

    it('the {C} ability is unavailable before chapter I (no lore counter)', () => {
        const s = makeState({ battlefield: { player_1: [saga('u', 0)], player_2: [] } });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'u', abilityKey: 'c' }).error).toBeTruthy();
    });

    it('chapter II: {2},{T} assembles a Construct — gated on chapter II', () => {
        // Before chapter II (lore 1) the ability is off.
        let s = makeState({ floating: { player_1: 'CC', player_2: '' }, battlefield: { player_1: [saga('u', 1)], player_2: [] } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'u', abilityKey: 'assemble' }).error).toBeTruthy();

        // At chapter II it makes a Construct token.
        s = makeState({ floating: { player_1: 'CC', player_2: '' }, battlefield: { player_1: [saga('u', 2)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'u', abilityKey: 'assemble' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'construct_token')).toBe(true);
    });

    it('chapter III: searches out a {0}/{1} artifact onto the battlefield, then sacrifices the Saga', () => {
        let s = makeState({
            battlefield: { player_1: [saga('u', 2)], player_2: [] },
            deck: { player_1: [...fill(8), mtgCard('relic', 'expedition_map'), mtgCard('big', 'grizzly_bears')], player_2: fill(8, 'mountain', 'q') },
        });
        s = { ...s, effects: [...(s.effects ?? []), progressRow('p', 'u')] } as MState;
        s = nextOwnMain1(s); // lore 2 → 3 → chapter III fires, posts the relic search
        const relic = s.fields.pending_choices.find(c => c.entityId === 'urzas_saga_relic');
        expect(relic).toBeDefined();
        // The Saga is sacrificed as part of chapter III (before the search resolves).
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'u')).toBe(true);

        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'relic' } });
        expect(sub.error).toBeUndefined();
        s = drainStack(sub.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'relic')).toBe(true); // fetched onto battlefield
        expect(s.fields.deck.player_1!.some(c => c.id === 'relic')).toBe(false);
    });

    it('chapter III: decline arm ("fail to find") still shuffles and the Saga is gone', () => {
        let s = makeState({
            battlefield: { player_1: [saga('u', 2)], player_2: [] },
            deck: { player_1: [...fill(8), mtgCard('nope', 'grizzly_bears')], player_2: fill(8, 'mountain', 'q') }, // no legal artifact
        });
        s = { ...s, effects: [...(s.effects ?? []), progressRow('p', 'u')] } as MState;
        s = nextOwnMain1(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'urzas_saga_relic')).toBe(true);
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } });
        expect(sub.error).toBeUndefined();
        s = drainStack(sub.state);
        expect(s.fields.deck.player_1!.some(c => c.id === 'nope')).toBe(true);          // nothing fetched
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'u')).toBe(false);      // Saga sacrificed
    });

    it('BATCHED: two Sagas hit chapter III on the SAME main1 — both search, both sacrifice, distinct choices', () => {
        let s = makeState({
            battlefield: { player_1: [saga('u1', 2), saga('u2', 2)], player_2: [] },
            deck: { player_1: [...fill(8), mtgCard('r1', 'expedition_map'), mtgCard('r2', 'expedition_map')], player_2: fill(8, 'mountain', 'q') },
        });
        s = { ...s, effects: [...(s.effects ?? []), progressRow('p1', 'u1', 0), progressRow('p2', 'u2', 1)] } as MState;
        s = nextOwnMain1(s); // both fire chapter III off ONE MAIN1_BEGAN
        // Each chapter-III trigger resolves separately (the first posts a relic
        // choice that blocks the second until answered); resolve both, collecting
        // their distinct choice ids (uniq = firing index).
        const seen = new Set<string>();
        for (let i = 0; i < 6; i++) {
            const relic = s.fields.pending_choices.find(c => c.entityId === 'urzas_saga_relic');
            if (!relic) break;
            seen.add(relic.id);
            const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } });
            expect(r.error).toBeUndefined();
            s = drainStack(r.state);
        }
        expect(seen.size).toBe(2); // two firings, no id collision under the batch
        // Both Sagas sacrificed under the batch.
        expect(s.fields.graveyard.player_1!.filter(c => c.entityId === 'urzas_saga')).toHaveLength(2);
    });
});
