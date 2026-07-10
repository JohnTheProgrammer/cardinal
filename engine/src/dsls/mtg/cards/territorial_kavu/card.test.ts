// Per-card oracle test for Territorial Kavu — domain */* CDA + a modal attack
// trigger (loot, or exile up to one card from a graveyard). Shared driver +
// toolkit come from the MTG test harness.
import { MState, mtgCard, makeState, act, declareAttackers, calculatePower, calculateToughness, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const trigRow = (iid: string, src: string, tpl: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger', order: 0 });
// A hand-built permanent never ran registerPrintedAbilities, so its self-static
// `staticAbilities` modifier row must be seeded by hand (targetId = itself).
const domainRow = (src: string) =>
    ({ instanceId: `kavu_domain_${src}`, sourceInstanceId: src, sourceTemplateId: 'territorial_kavu',
       kind: 'modifier', key: 'kavu_domain', order: 0, targetId: src });

// Resolve the stack, delegating every non-order choice to `onChoice`. Bounded.
function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
    for (let i = 0; i < 40; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc) {
            if (pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const res = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (res.error) throw new Error(res.error);
                s = res.state; continue;
            }
            const next = onChoice(s, pc);
            if (next) { s = next; continue; }
            break;
        }
        if (s.fields.stack.length > 0) {
            const res = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (res.error) throw new Error(res.error);
            s = res.state; continue;
        }
        break;
    }
    return s;
}

describe('Territorial Kavu — domain P/T + modal attack trigger', () => {
    it('domain layer-7a: P/T equal the number of BASIC LAND TYPES you control (dupes count once)', () => {
        const kavu = onField('kavu', 'territorial_kavu');
        let s = makeState({
            battlefield: {
                player_1: [kavu, onField('l1', 'island', { tapped: false }), onField('l2', 'mountain', { tapped: false })],
                player_2: [],
            },
        });
        s = { ...s, effects: [domainRow('kavu')] } as MState;
        const k = () => s.fields.battlefield.player_1!.find(c => c.id === 'kavu')!;
        expect(calculatePower(s, k())).toBe(2);   // Island + Mountain = 2 types
        expect(calculateToughness(s, k())).toBe(2);

        // A second Island adds NO type — domain counts distinct basic types.
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: [...s.fields.battlefield.player_1!, onField('l3', 'island', { tapped: false })] } } } as MState;
        expect(calculatePower(s, k())).toBe(2);

        // A Forest is a third distinct type → 3/3.
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: [...s.fields.battlefield.player_1!, onField('l4', 'forest', { tapped: false })] } } } as MState;
        expect(calculatePower(s, k())).toBe(3);
        expect(calculateToughness(s, k())).toBe(3);
    });

    it('with no basic land types the Kavu is 0/0 (empty-universe totality)', () => {
        let s = makeState({ battlefield: { player_1: [onField('kavu', 'territorial_kavu')], player_2: [] } });
        s = { ...s, effects: [domainRow('kavu')] } as MState;
        const k = s.fields.battlefield.player_1!.find(c => c.id === 'kavu')!;
        expect(calculatePower(s, k)).toBe(0);
        expect(calculateToughness(s, k)).toBe(0);
    });

    // BATCHED: two Kavus attack in one declaration → two marauder triggers gather
    // in one firing pass (the `index` uniq must keep their choices distinct).
    it('BATCHED — two attacking Kavus each loot (discard then draw), distinct firings', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('h1', 'island'), mtgCard('h2', 'mountain')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: {
                player_1: [onField('k1', 'territorial_kavu'), onField('k2', 'territorial_kavu'),
                           onField('l1', 'island', { tapped: false }), onField('l2', 'mountain', { tapped: false })],
                player_2: [],
            },
        });
        // Lands keep the Kavus at 2/2 (domain 2) so they survive to attack.
        s = { ...s, effects: [
            domainRow('k1'), domainRow('k2'),
            trigRow('mar_k1', 'k1', 'territorial_kavu', 'marauder'),
            trigRow('mar_k2', 'k2', 'territorial_kavu', 'marauder'),
        ] } as MState;
        const dec = declareAttackers(s, 'player_1', ['k1', 'k2']);
        expect(dec.error).toBeUndefined();
        s = dec.state;

        s = drive(s, (st, pc) => {
            if (pc.entityId !== 'territorial_kavu_marauder') return null;
            const first = st.fields.hand.player_1![0];   // discard whatever is on top of hand
            if (!first) return null;
            const res = act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'loot', discard: first.id } });
            if (res.error) throw new Error(res.error);
            return res.state;
        });

        // Both loots fired: two cards discarded to the graveyard, two drawn.
        expect(s.fields.graveyard.player_1!).toHaveLength(2);
        expect(s.fields.deck.player_1!).toHaveLength(1); // 3 − 2 drawn
        expect(s.fields.hand.player_1!).toHaveLength(2); // started 2, −2 discard +2 draw
    });

    it('loot mode with an EMPTY hand is a legal no-op (discard: null)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('k1', 'territorial_kavu'),
                                      onField('l1', 'island', { tapped: false }), onField('l2', 'mountain', { tapped: false })], player_2: [] },
        });
        s = { ...s, effects: [domainRow('k1'), trigRow('mar_k1', 'k1', 'territorial_kavu', 'marauder')] } as MState;
        s = declareAttackers(s, 'player_1', ['k1']).state;
        s = drive(s, (st, pc) => pc.entityId === 'territorial_kavu_marauder'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'loot', discard: null } }).state : null);
        expect(s.fields.deck.player_1!).toHaveLength(1); // no draw without a discard
        expect(s.fields.hand.player_1!).toHaveLength(0);
    });

    it('exile mode pulls up to one card from ANY graveyard; declining (card: null) exiles nothing', () => {
        const build = () => {
            let s = makeState({
                phaseId: 'combat_attackers',
                graveyard: { player_1: [], player_2: [mtgCard('g1', 'lightning_bolt'), mtgCard('g2', 'island')] },
                battlefield: { player_1: [onField('k1', 'territorial_kavu'),
                                          onField('l1', 'island', { tapped: false }), onField('l2', 'mountain', { tapped: false })], player_2: [] },
            });
            s = { ...s, effects: [domainRow('k1'), trigRow('mar_k1', 'k1', 'territorial_kavu', 'marauder')] } as MState;
            s = declareAttackers(s, 'player_1', ['k1']).state;
            return s;
        };
        // Exile the opponent's Lightning Bolt.
        let s = drive(build(), (st, pc) => pc.entityId === 'territorial_kavu_marauder'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'exile', card: 'g1' } }).state : null);
        expect(s.fields.exile.player_2!.map(c => c.id)).toEqual(['g1']);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toEqual(['g2']);

        // "Up to one" — declining exiles nothing.
        s = drive(build(), (st, pc) => pc.entityId === 'territorial_kavu_marauder'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'exile', card: null } }).state : null);
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_2!).toHaveLength(2);
    });
});
