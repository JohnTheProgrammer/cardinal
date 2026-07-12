// Per-card oracle test for Tishana's Tidebinder. Oracle:
//   Flash. When this creature enters, counter up to one target activated or
//   triggered ability. If an ability of an artifact/creature/planeswalker is
//   countered this way, that permanent loses all abilities for as long as this
//   creature remains on the battlefield.
// NOTE: the multi-card counter+silence+lift path is also covered in
//   tests/wave-10e-fable-batch-troll-outcome-skydiver-tidebinder-witch.test.ts
//   (wave file — not edited here). This per-card file adds the "up to one"
//   decline arm and the empty-stack totality case.
import { MState, makeState, mtgCard, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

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
            break;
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

describe("Tishana's Tidebinder — counter an ability, silence its source", () => {
    it('counters an activated ability and silences its creature source until it leaves', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: 'UUUR', player_2: 'CC' },
            hand: { player_1: [mtgCard('bind', 'tishanas_tidebinder'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_2: [readyCreature('salv', 'sandstorm_salvager')], player_1: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'salv', abilityKey: 'rally', targets: [], payment: {} }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // pass with ability on the stack
        const flash = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bind' });
        expect(flash.error).toBeUndefined();
        s = flash.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Tidebinder resolves first → aim posts
        s = drive(s, (st, pc) => pc.entityId === 'tishanas_tidebinder_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: st.fields.stack.find(c => String(c.entityId).includes('rally'))!.id } }).state
            : null);
        expect(s.fields.stack.some(c => String(c.entityId).includes('rally'))).toBe(false); // countered
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'salv')!.counters!.abilitiesLost).toBe(true);

        // Kill the Tidebinder → the silence lifts (LEFT_BATTLEFIELD → unclamp).
        const binderId = s.fields.battlefield.player_1!.find(c => c.entityId === 'tishanas_tidebinder')!.id;
        s = { ...s, counters: { ...s.counters, priority: 'player_1' } } as MState;
        const bolt = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: [binderId] });
        expect(bolt.error).toBeUndefined();
        s = bolt.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, () => null);
        expect(s.fields.battlefield.player_1!.some(c => c.id === binderId)).toBe(false); // dead
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'salv')!.counters!.abilitiesLost).toBe(false); // lifted
    });

    // Pass priority / auto-order triggers until the aim choice is pending.
    const driveToAim = (s: MState): MState => {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'tishanas_tidebinder_aim') return s;
            if (pc && pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        throw new Error('aim choice never posed');
    };

    it('"up to one": with an ability present, declining (target: null) counters nothing', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: 'UUU', player_2: 'CC' },
            hand: { player_1: [mtgCard('bind', 'tishanas_tidebinder')], player_2: [] },
            battlefield: { player_2: [readyCreature('salv', 'sandstorm_salvager')], player_1: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'salv', abilityKey: 'rally', targets: [], payment: {} }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bind' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = driveToAim(s);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.stack.some(c => String(c.entityId).includes('rally'))).toBe(true); // NOT countered — still on the stack
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'salv')!.counters?.abilitiesLost).not.toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'tishanas_tidebinder')).toBe(true); // entered fine
    });

    it('empty stack: the ETB choice still poses and is satisfiable with target: null (totality)', () => {
        let s = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('bind', 'tishanas_tidebinder')], player_2: [] },
        });
        const flash = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bind' });
        expect(flash.error).toBeUndefined();
        s = flash.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = driveToAim(s); // Tidebinder resolves → clamp trigger → aim posts even with nothing to counter
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.pending_choices).toHaveLength(0); // no deadlock
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'tishanas_tidebinder')).toBe(true);
    });
});
