// Per-card oracle test for Titania, Protector of Argoth. Oracle:
//   When Titania enters, return target land card from your graveyard to the battlefield.
//   Whenever a land you control is put into a graveyard from the battlefield,
//   create a 5/3 green Elemental creature token.
// The ETB + single-land-death path is also covered in
//   tests/cube-wave-10a-odd-subsystems.test.ts (wave file — not edited here).
// This file adds the BATCHED multi-land-death case (uniq collision) and the
// empty-graveyard / opponent-land guards.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const land = (id: string, entityId = 'island') =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;
const fallenRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'titania_protector_of_argoth', kind: 'trigger' as const, key: 'fallen', order: 0 });
const tokens = (s: MState, pid = 'player_1') =>
    (s.fields.battlefield[pid] || []).filter(c => c.entityId === 'elemental_argoth_token');

describe('Titania, Protector of Argoth', () => {
    it('ETB returns a target land from your graveyard to the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'CCCGG', player_2: '' },
            graveyard: { player_1: [mtgCard('gyland', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('tit', 'titania_protector_of_argoth')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tit' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // enters → reclaim poses pick_land
        s = drainStack(s, (st, pc) => pc.entityId === 'titania_protector_of_argoth_pick_land'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'gyland' } }).state : null);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gyland')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'gyland')).toBe(false);
    });

    it('ETB with no land in your graveyard poses no choice (no deadlock)', () => {
        let s = makeState({
            floating: { player_1: 'CCCGG', player_2: '' },
            graveyard: { player_1: [mtgCard('gyspell', 'lightning_bolt')], player_2: [] }, // not a land
            hand: { player_1: [mtgCard('tit', 'titania_protector_of_argoth')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tit' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'titania_protector_of_argoth_pick_land')).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'titania_protector_of_argoth')).toBe(true);
    });

    // BATCHED: Balance forces p1 to sacrifice two of their lands in ONE batch.
    // Titania's `fallen` fires once per land death; the token mint's uniq (fire
    // index) must keep the two 5/3 Elementals distinct.
    it('two of your lands hitting the graveyard at once mint two DISTINCT Elementals', () => {
        let s = makeState({
            floating: { player_1: 'WC', player_2: '' },
            hand: { player_1: [mtgCard('bal', 'balance')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('tit', 'titania_protector_of_argoth'), land('l1'), land('l2'), land('l3')],
                player_2: [readyCreature('bear', 'grizzly_bears'), land('q1', 'mountain')],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), fallenRow('fall', 'tit')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bal' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Balance resolves → keep choice(s)
        // p1 must keep exactly 1 land (min); the other two are sacrificed together.
        s = drainStack(s, (st, pc) => pc.entityId === 'balance_keep' && pc.counters!.kind === 'land'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { keep: ['l1'] } }).state : null);
        const t = tokens(s);
        expect(t).toHaveLength(2); // one per land death — uniq kept them apart
        expect(new Set(t.map(c => c.id)).size).toBe(2);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'tit')).toBe(true); // Titania survived
    });

    it("an OPPONENT's land dying does not mint a token (\"a land YOU control\")", () => {
        let s = makeState({
            battlefield: {
                player_1: [readyCreature('tit', 'titania_protector_of_argoth')],
                player_2: [({ ...mtgCard('fetch', 'flooded_strand'), counters: { tapped: false } }) as MtgCardInstance],
            },
            deck: { player_1: [], player_2: [mtgCard('q1', 'island')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), fallenRow('fall', 'tit')] } as MState;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass priority to p2
        const crack = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'fetch', abilityKey: 'fetch' });
        expect(crack.error).toBeUndefined();
        s = drainStack(crack.state, (st, pc) => pc.entityId === 'fetch_land_search'
            ? act(st, 'SUBMIT_CHOICE', 'player_2', { answer: { cardId: null } }).state : null);
        expect(tokens(s)).toHaveLength(0); // p2's land died — not yours
    });
});
