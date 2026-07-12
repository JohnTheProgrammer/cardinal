// Per-card oracle test for Displacer Kitten — "Whenever you cast a noncreature
// spell, exile up to one target nonland permanent you control, then return it."
// The avoidance trigger only registers on real entry, so tests add the trigger
// row by hand (the established wave-10d pattern).
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

describe('Displacer Kitten', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const avRow = (iid: string, src: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'displacer_kitten', kind: 'trigger', key: 'avoidance', order: 0 });
    const drive = (s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState => {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc) {
                if (pc.entityId === 'order_triggers') {
                    s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: (JSON.parse(pc.counters!.groups as string) as unknown[]).map((_, gi) => gi) } }).state; continue;
                }
                const n = onChoice(s, pc); if (n) { s = n; continue; } break;
            }
            if (s.fields.stack.length > 0) { const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!); if (r.error) throw new Error(r.error); s = r.state; continue; }
            break;
        }
        return s;
    };

    it('noncreature cast → flicker a chosen nonland permanent (a fresh, untapped, undamaged object)', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('rock', 'sol_ring')], player_2: [] },
            battlefield: { player_1: [
                readyCreature('kit', 'displacer_kitten'),
                onField('frog', 'psychic_frog', { tapped: true, summoningSickness: false, damage: 1 }),
            ], player_2: [] },
        });
        s = { ...s, effects: [avRow('av', 'kit')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rock' }).state;
        s = drive(s, (st, pc) => pc.entityId === 'displacer_kitten_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'frog' } }).state : null);
        const frog = s.fields.battlefield.player_1!.find(c => c.id === 'frog')!;
        expect(frog).toBeDefined();
        expect(frog.counters!.summoningSickness).toBe(true); // re-entered
        expect(frog.counters!.tapped).toBe(false);
        expect(frog.counters!.damage).toBe(0);
    });

    it('DECLINE ("up to one"): answering { target: null } flickers nothing', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('rock', 'sol_ring')], player_2: [] },
            battlefield: { player_1: [
                readyCreature('kit', 'displacer_kitten'),
                onField('frog', 'psychic_frog', { tapped: true, summoningSickness: false, damage: 1 }),
            ], player_2: [] },
        });
        s = { ...s, effects: [avRow('av', 'kit')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rock' }).state;
        s = drive(s, (st, pc) => pc.entityId === 'displacer_kitten_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state : null);
        const frog = s.fields.battlefield.player_1!.find(c => c.id === 'frog')!;
        expect(frog.counters!.tapped).toBe(true);   // untouched
        expect(frog.counters!.damage).toBe(1);       // not reset
    });

    it('casting a CREATURE spell does NOT trigger avoidance', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [readyCreature('kit', 'displacer_kitten')], player_2: [] },
        });
        s = { ...s, effects: [avRow('av', 'kit')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' }).state;
        expect(s.fields.pending_choices.some(c => c.entityId === 'displacer_kitten_aim')).toBe(false);
    });

    it('a land is not a legal flicker target', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('rock', 'sol_ring')], player_2: [] },
            battlefield: { player_1: [readyCreature('kit', 'displacer_kitten'), onField('isl', 'island', {})], player_2: [] },
        });
        s = { ...s, effects: [avRow('av', 'kit')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rock' }).state;
        const pc = s.fields.pending_choices.find(c => c.entityId === 'displacer_kitten_aim')!;
        expect(pc).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'isl' } }).error).toMatch(/land/i);
    });

    it('BATCHED: two Kittens flicker off ONE noncreature cast — both shift abilities resolve without id collision', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('rock', 'sol_ring')], player_2: [] },
            battlefield: { player_1: [
                readyCreature('k1', 'displacer_kitten'),
                readyCreature('k2', 'displacer_kitten'),
                onField('fa', 'psychic_frog', { tapped: true, summoningSickness: false, damage: 1 }),
                onField('fb', 'grizzly_bears', { tapped: true, summoningSickness: false, damage: 0 }),
            ], player_2: [] },
        });
        s = { ...s, effects: [avRow('av1', 'k1'), avRow('av2', 'k2')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rock' }).state;
        // Two aim choices post from the one SPELL_CAST; answer each at a distinct target.
        const targets = ['fa', 'fb'];
        s = drive(s, (st, pc) => pc.entityId === 'displacer_kitten_aim'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: targets.shift() } }).state : null);
        const fa = s.fields.battlefield.player_1!.find(c => c.id === 'fa')!;
        const fb = s.fields.battlefield.player_1!.find(c => c.id === 'fb')!;
        expect(fa.counters!.tapped).toBe(false); // both flickered fresh
        expect(fb.counters!.tapped).toBe(false);
        expect(fa.counters!.summoningSickness).toBe(true);
        expect(fb.counters!.summoningSickness).toBe(true);
    });
});
