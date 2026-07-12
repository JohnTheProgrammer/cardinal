// Per-card oracle test for Generous Plunderer. Oracle:
//   Menace
//   At the beginning of your upkeep, you may create a Treasure token. When you
//     do, target opponent creates a tapped Treasure token.
//   Whenever this creature attacks, it deals damage to defending player equal
//     to the number of artifacts they control.
import { MState, mtgCard, makeState, act, passUntil, declareAttackers, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const trigRow = (iid: string, src: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'generous_plunderer', key, kind: 'trigger' as const, order: 0 });

function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
    for (let i = 0; i < 40; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc) {
            if (pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            const next = onChoice(s, pc);
            if (next) { s = next; continue; }
        }
        if (s.fields.stack.length > 0) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state; continue;
        }
        break;
    }
    return s;
}

describe('Generous Plunderer — upkeep Treasure gift', () => {
    it('stash (make: true) mints your Treasure and an opponent tapped Treasure, distinct ids', () => {
        let s = makeState({ phaseId: 'untap', battlefield: { player_1: [onField('gp', 'generous_plunderer')], player_2: [] } });
        s = { ...s, effects: [trigRow('loot', 'gp', 'upkeep_loot')] } as MState;
        s = passUntil(s, 'upkeep');
        s = drive(s, (st, pc) => pc.entityId === 'generous_plunderer_stash'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { make: true } }).state : null);
        const mine = s.fields.battlefield.player_1!.filter(c => c.entityId === 'treasure_token');
        const theirs = s.fields.battlefield.player_2!.filter(c => c.entityId === 'treasure_token');
        expect(mine).toHaveLength(1);
        expect(theirs).toHaveLength(1);
        expect(theirs[0]!.counters!.tapped).toBe(true);   // opponent's enters TAPPED
        expect(mine[0]!.counters?.tapped).not.toBe(true);  // yours is untapped
        expect(mine[0]!.id).not.toBe(theirs[0]!.id);       // distinct ids (no PLACE_ENTITY collision)
    });

    it('declining (make: false) is a real "may" — no tokens for anyone', () => {
        let s = makeState({ phaseId: 'untap', battlefield: { player_1: [onField('gp', 'generous_plunderer')], player_2: [] } });
        s = { ...s, effects: [trigRow('loot', 'gp', 'upkeep_loot')] } as MState;
        s = passUntil(s, 'upkeep');
        s = drive(s, (st, pc) => pc.entityId === 'generous_plunderer_stash'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { make: false } }).state : null);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'treasure_token')).toHaveLength(0);
        expect(s.fields.battlefield.player_2!.filter(c => c.entityId === 'treasure_token')).toHaveLength(0);
    });

    // BATCHED: two Plunderers fire off ONE UPKEEP_BEGAN → two stash choices, each
    // minting two tokens. Four Treasures must get four distinct ids (seq-mint
    // collision guard, spec §4.1a).
    it('two Plunderers on one upkeep mint four distinct Treasures', () => {
        let s = makeState({ phaseId: 'untap', battlefield: { player_1: [onField('gp1', 'generous_plunderer'), onField('gp2', 'generous_plunderer')], player_2: [] } });
        s = { ...s, effects: [trigRow('loot1', 'gp1', 'upkeep_loot'), trigRow('loot2', 'gp2', 'upkeep_loot')] } as MState;
        s = passUntil(s, 'upkeep');
        s = drive(s, (st, pc) => pc.entityId === 'generous_plunderer_stash'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { make: true } }).state : null);
        const mine = s.fields.battlefield.player_1!.filter(c => c.entityId === 'treasure_token');
        const theirs = s.fields.battlefield.player_2!.filter(c => c.entityId === 'treasure_token');
        expect(mine).toHaveLength(2);
        expect(theirs).toHaveLength(2);
        const ids = [...mine, ...theirs].map(c => c.id);
        expect(new Set(ids).size).toBe(4);
        expect(theirs.every(c => c.counters!.tapped === true)).toBe(true);
    });

    it('attack: deals damage equal to the defending player\'s artifact count', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [onField('gp', 'generous_plunderer')], player_2: [onField('a1', 'sol_ring'), onField('a2', 'mind_stone')] },
        });
        s = { ...s, effects: [trigRow('raid', 'gp', 'raid')] } as MState;
        s = declareAttackers(s, 'player_1', ['gp']).state;
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(18); // 2 artifacts → 2 damage (pre-combat)
    });

    it('attack with no defender artifacts deals no artifact-count damage', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [onField('gp', 'generous_plunderer')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('raid', 'gp', 'raid')] } as MState;
        s = declareAttackers(s, 'player_1', ['gp']).state;
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(20); // 0 artifacts → 0 damage
    });
});
