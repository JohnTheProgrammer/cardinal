// Per-card oracle test for Inti, Seneschal of the Sun.
//   rally  — "Whenever you attack, you may discard a card. When you do, put a
//            +1/+1 counter on target attacking creature. It gains trample."
//   surge  — "Whenever you discard one or more cards, exile the top card of
//            your library. You may play it until your next end step."  (fixed
//            output — one exile per discard EVENT, coalesced across a batch.)
import { MState, mtgCard, makeState, act, handIds, hasKeyword, declareAttackers, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const trigRow = (iid: string, src: string, tpl: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger' as const, order: 0 });

function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
    for (let i = 0; i < 60; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc && pc.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
            continue;
        }
        if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } break; }
        if (s.fields.stack.length > 0) { const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!); if (r.error) throw new Error(r.error); s = r.state; continue; }
        break;
    }
    return s;
}
const bf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;
const intiRows = () => [trigRow('rally_inti', 'inti', 'inti_seneschal', 'rally'), trigRow('surge_inti', 'inti', 'inti_seneschal', 'surge')];

describe('Inti, Seneschal of the Sun', () => {
    it('attack → discard pumps a target attacker (+1/+1 & trample) and the discard impulses the top card', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('h1', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [onField('inti', 'inti_seneschal')], player_2: [] } });
        s = { ...s, effects: intiRows() } as MState;
        s = declareAttackers(s, 'player_1', ['inti']).state;
        s = drive(s, (st, pc) => pc.entityId === 'inti_seneschal_pump'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: 'h1', target: 'inti' } }).state : null);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'h1')).toBe(true);
        expect(bf(s, 'inti').counters!.plus1).toBe(1);
        expect(hasKeyword(s, bf(s, 'inti'), 'trample')).toBe(true);
        const looted = s.fields.exile.player_1!.find(c => c.id === 'top');
        expect(looted).toBeDefined();
        expect(looted!.counters!.impulsePlayableBy).toBe('player_1');
    });

    it('declining the discard pumps nothing and never fires surge', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('h1', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [onField('inti', 'inti_seneschal')], player_2: [] } });
        s = { ...s, effects: intiRows() } as MState;
        s = declareAttackers(s, 'player_1', ['inti']).state;
        s = drive(s, (st, pc) => pc.entityId === 'inti_seneschal_pump'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: null } }).state : null);
        expect(handIds(s, 'player_1')).toContain('h1');
        expect(bf(s, 'inti').counters?.plus1).toBeUndefined();
        expect(s.fields.exile.player_1 ?? []).toHaveLength(0);
    });

    it('the pump target must itself be an attacking creature (a non-attacker is rejected, an attacker accepted)', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('h1', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [onField('inti', 'inti_seneschal'), onField('bench', 'monastery_swiftspear')], player_2: [] } });
        s = { ...s, effects: intiRows() } as MState;
        s = declareAttackers(s, 'player_1', ['inti']).state; // only inti attacks; bench stays home
        s = drive(s, () => null); // resolve rally off the stack until the pump choice is pending
        // Bad answer: target the non-attacking bench creature → validateAnswer rejects.
        expect(s.fields.pending_choices.some(c => c.entityId === 'inti_seneschal_pump')).toBe(true);
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: 'h1', target: 'bench' } });
        expect(bad.error).toBeTruthy();
        // Good answer: target the attacker.
        s = drive(s, (st, p) => p.entityId === 'inti_seneschal_pump'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: 'h1', target: 'inti' } }).state : null);
        expect(bf(s, 'inti').counters!.plus1).toBe(1);
    });

    it('BATCHED surge: Faithless Looting discards TWO cards in one batch → exactly ONE card is impulsed (coalesced)', () => {
        let s = makeState({ floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('fl', 'faithless_looting')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('impulsed', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [onField('inti', 'inti_seneschal')], player_2: [] } });
        s = { ...s, effects: [trigRow('surge_inti', 'inti', 'inti_seneschal', 'surge')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fl' }).state;
        // Resolve Faithless Looting (draws d1,d2), then answer its discard-two choice.
        s = drive(s, (st, pc) => pc.entityId === 'faithless_looting_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['d1', 'd2'] } }).state : null);
        expect(s.fields.graveyard.player_1!.filter(c => c.id === 'd1' || c.id === 'd2')).toHaveLength(2);
        // Surge coalesced the two-card discard into a SINGLE exile — one card impulsed, not two.
        const exiled = s.fields.exile.player_1!.filter(c => c.counters?.impulsePlayableBy === 'player_1');
        expect(exiled.map(c => c.id)).toEqual(['impulsed']);
    });

    it('rally is "whenever YOU attack" — it fires when a DIFFERENT creature attacks and can pump that attacker', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('h1', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [onField('inti', 'inti_seneschal'), onField('swift', 'monastery_swiftspear')], player_2: [] } });
        s = { ...s, effects: intiRows() } as MState;
        s = declareAttackers(s, 'player_1', ['swift']).state; // Inti stays home; swiftspear attacks
        s = drive(s, (st, pc) => pc.entityId === 'inti_seneschal_pump'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: 'h1', target: 'swift' } }).state : null);
        expect(bf(s, 'swift').counters!.plus1).toBe(1);
        expect(hasKeyword(s, bf(s, 'swift'), 'trample')).toBe(true);
        expect(bf(s, 'inti').counters?.plus1).toBeUndefined();
    });
});
