// Per-card oracle test for Currency Converter. Shared driver + toolkit come
// from the MTG test harness (see src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, act, makeState, handIds, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const trigRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'currency_converter', key: 'salvage', kind: 'trigger', order: 0 });

// Auto-order simultaneous triggers, delegate other choices, pass priority.
function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
    for (let i = 0; i < 40; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc && pc.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
            if (r.error) throw new Error(r.error);
            s = r.state; continue;
        }
        if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } }
        if (s.fields.stack.length > 0) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state; continue;
        }
        break;
    }
    return s;
}

describe('Currency Converter', () => {
    it('{2}, {T}: draws a card, then discards a card (the exchange loot)', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            hand: { player_1: [mtgCard('keep', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('cc', 'currency_converter')], player_2: [] },
        });
        // No salvage row here → focus purely on the draw-then-discard ability.
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'exchange', payment: {} });
        expect(a.error).toBeUndefined();
        s = drive(a.state, (st, pc) =>
            pc.entityId === 'currency_converter_toss'
                ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['keep'] } }).state : null);
        expect(handIds(s, 'player_1')).toContain('d1');   // drew
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'keep')).toBe(true); // discarded
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cc')!.counters!.tapped).toBe(true); // {T} paid
    });

    it('salvage: after a discard you MAY exile that card from your graveyard (accept arm)', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            hand: { player_1: [mtgCard('h1', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('cc', 'currency_converter')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('salvage_cc', 'cc')] } as MState;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'exchange', payment: {} }).state;
        s = drive(s, (st, pc) => {
            if (pc.entityId === 'currency_converter_toss') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['h1'] } }).state;
            if (pc.entityId === 'currency_converter_bank') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { take: true } }).state;
            return null;
        });
        const exiled = s.fields.exile.player_1!.find(c => c.id === 'h1');
        expect(exiled).toBeDefined();
        expect(exiled!.counters!.jailedBy).toBe('cc');
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'h1')).toBe(false);
    });

    it('salvage decline arm: declining leaves the discarded card in the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            hand: { player_1: [mtgCard('h1', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('cc', 'currency_converter')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('salvage_cc', 'cc')] } as MState;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'exchange', payment: {} }).state;
        s = drive(s, (st, pc) => {
            if (pc.entityId === 'currency_converter_toss') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['h1'] } }).state;
            if (pc.entityId === 'currency_converter_bank') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { take: false } }).state;
            return null;
        });
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'h1')).toBe(true); // stayed
        expect((s.fields.exile.player_1 || []).some(c => c.id === 'h1')).toBe(false); // not exiled
    });

    it('{T}: cashing a LAND exiled-with card returns it to the graveyard and makes a Treasure', () => {
        let s = makeState({ battlefield: { player_1: [onField('cc', 'currency_converter')], player_2: [] } });
        s = { ...s, fields: { ...s.fields, exile: { player_1: [
            { ...mtgCard('isl', 'island'), counters: { jailedBy: 'cc' } } as MtgCardInstance,
        ], player_2: [] } } } as MState;
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'cash_out', targets: ['isl'], payment: {} });
        expect(a.error).toBeUndefined();
        s = drive(a.state, () => null);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'isl')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'treasure_token')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'rogue_token')).toBe(false);
    });

    it('{T}: cashing rejects a card not exiled with THIS Currency Converter', () => {
        let s = makeState({ battlefield: { player_1: [onField('cc', 'currency_converter')], player_2: [] } });
        s = { ...s, fields: { ...s.fields, exile: { player_1: [
            { ...mtgCard('loose', 'lightning_bolt'), counters: {} } as MtgCardInstance, // no jailedBy stamp
        ], player_2: [] } } } as MState;
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'cash_out', targets: ['loose'], payment: {} }).error)
            .toMatch(/not a card exiled with your Currency Converter/i);
    });

    it('BATCHED: two Currency Converters both salvage-trigger off ONE discard; the card is banked once (guarded)', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            hand: { player_1: [mtgCard('h1', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('cc1', 'currency_converter'), onField('cc2', 'currency_converter')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('salvage_cc1', 'cc1'), trigRow('salvage_cc2', 'cc2')] } as MState;
        // Activate the loot on cc1; its discard fires BOTH converters' salvage.
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc1', abilityKey: 'exchange', payment: {} }).state;
        let bankChoices = 0;
        s = drive(s, (st, pc) => {
            if (pc.entityId === 'currency_converter_toss') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['h1'] } }).state;
            if (pc.entityId === 'currency_converter_bank') {
                bankChoices++;
                return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { take: true } }).state; // accept both
            }
            return null;
        });
        expect(bankChoices).toBe(2); // both salvage triggers posted distinct bank choices (no id collision)
        // But the card can only be exiled once — the second bank finds it gone and no-ops.
        expect(s.fields.exile.player_1!.filter(c => c.id === 'h1')).toHaveLength(1);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'h1')).toBe(false);
    });
});
