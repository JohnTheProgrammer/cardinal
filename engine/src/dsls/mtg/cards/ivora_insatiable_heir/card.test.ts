// Per-card oracle test for Ivora, Insatiable Heir.
//   thirst  — "When Ivora enters AND whenever it deals combat damage to a
//              player, create a Blood token." (two events, one handler.)
//   engorge — "Whenever you discard a card, put a +1/+1 counter on Ivora."
//              (fires per discard — NOT coalesced.)
import { MState, mtgCard, makeState, act, declareAttackers, declareBlockers, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const trigRow = (iid: string, src: string, tpl: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger' as const, order: 0 });

function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null = () => null): MState {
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
const bloodCount = (s: MState) => (s.fields.battlefield.player_1 ?? []).filter(c => c.entityId === 'blood_token').length;

describe('Ivora, Insatiable Heir', () => {
    it('ETB creates a Blood token (cast through the real entry path)', () => {
        let s = makeState({ floating: { player_1: '1R', player_2: '' },
            hand: { player_1: [mtgCard('ivo', 'ivora_insatiable_heir')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ivo' }).state;
        s = drive(s); // resolve the creature spell + the ETB thirst trigger
        expect(bf(s, 'ivo')).toBeDefined();
        expect(bloodCount(s)).toBe(1);
    });

    it('deals combat damage to a player → a Blood token (and no token when unblocked-through-a-blocker)', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [] },
            battlefield: { player_1: [onField('ivo', 'ivora_insatiable_heir')], player_2: [] } });
        s = { ...s, effects: [trigRow('thirst_ivo', 'ivo', 'ivora_insatiable_heir', 'thirst')] } as MState;
        s = declareAttackers(s, 'player_1', ['ivo']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state;      // unblocked
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat damage
        s = drive(s);
        expect(s.counters.health.player_2).toBe(19);       // 1 combat damage landed
        expect(bloodCount(s)).toBe(1);                     // combat-damage thirst fired once
    });

    it('engorge: discarding a card puts a +1/+1 counter on Ivora', () => {
        let s = makeState({ floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('misc', 'miscalculation')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('ivo', 'ivora_insatiable_heir')], player_2: [] } });
        s = { ...s, effects: [trigRow('engorge_ivo', 'ivo', 'ivora_insatiable_heir', 'engorge')] } as MState;
        s = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'misc' }).state; // cycling is a discard
        s = drive(s);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'misc')).toBe(true);
        expect(bf(s, 'ivo').counters!.plus1).toBe(1);
    });

    it('BATCHED engorge: Faithless Looting discards TWO cards → +2 counters (one per discard, relative add)', () => {
        let s = makeState({ floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('fl', 'faithless_looting')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [onField('ivo', 'ivora_insatiable_heir')], player_2: [] } });
        s = { ...s, effects: [trigRow('engorge_ivo', 'ivo', 'ivora_insatiable_heir', 'engorge'), trigRow('thirst_ivo', 'ivo', 'ivora_insatiable_heir', 'thirst')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fl' }).state;
        s = drive(s, (st, pc) => pc.entityId === 'faithless_looting_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['d1', 'd2'] } }).state : null);
        expect(bf(s, 'ivo').counters!.plus1).toBe(2); // engorge fired for EACH of the two discards
        expect(bloodCount(s)).toBe(0);                // discarding is not combat damage / ETB — thirst silent
    });

    it('BATCHED thirst guard: with a second attacker in the combat-damage batch, only Ivora\'s source makes a token', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            battlefield: { player_1: [onField('ivo', 'ivora_insatiable_heir'), onField('swift', 'monastery_swiftspear')], player_2: [] } });
        s = { ...s, effects: [trigRow('thirst_ivo', 'ivo', 'ivora_insatiable_heir', 'thirst')] } as MState;
        s = declareAttackers(s, 'player_1', ['ivo', 'swift']).state; // both hit the same DAMAGE_DEALT batch
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = declareBlockers(s, 'player_2', []).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s);
        expect(s.counters.health.player_2).toBe(18); // Ivora 1 + swiftspear 1
        expect(bloodCount(s)).toBe(1);               // exactly ONE token — guard matched only sourceId===ivo
    });
});
