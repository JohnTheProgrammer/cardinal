// Per-card oracle test for Lutri, the Spellchaser.
//   echo — "When Lutri enters, if you cast it, copy target instant or sorcery
//           spell you control. You may choose new targets for the copy."
//           (Flash lets Lutri be cast in response to your own spell.)
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

// A hand-built stack spell controlled by `pid`, mid-resolution-wait.
const stackSpell = (id: string, entityId: string, pid: string, extra: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters: { controller: pid, ...extra } }) as MtgCardInstance;

const copies = (s: MState) => s.fields.stack.filter(c => (c.id as string).startsWith('copy_'));

describe('Lutri, the Spellchaser — ETB copy', () => {
    it('cast with an instant/sorcery you control on the stack → copies it', () => {
        // player_1 has a Shock on the stack aimed at player_2, then flashes Lutri
        // in on top. Lutri resolves first, enters, and copies the Shock.
        let s = makeState({
            floating: { player_1: 'URUR', player_2: '' },
            hand: { player_1: [mtgCard('lutri', 'lutri_the_spellchaser')], player_2: [] },
            stack: [stackSpell('shock', 'shock', 'player_1', { targets: 'player_2' })],
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lutri' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Lutri resolves → enters → echo trigger
        // The echo trigger resolves off the stack and posts the copy choice.
        for (let i = 0; i < 4 && !s.fields.pending_choices.some(c => c.entityId === 'lutri_the_spellchaser_echo_pick'); i++) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            expect(r.error).toBeUndefined();
            s = r.state;
        }
        const pick = s.fields.pending_choices.find(c => c.entityId === 'lutri_the_spellchaser_echo_pick');
        expect(pick).toBeDefined();
        const chosen = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spell: 'shock' } });
        expect(chosen.error).toBeUndefined();
        s = chosen.state;
        expect(copies(s)).toHaveLength(1); // one copy minted on the stack
        // The retarget choice is posted for the copy; keep the same target.
        const retarget = s.fields.pending_choices.find(c => c.entityId === 'copy_retarget');
        expect(retarget).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'lutri')).toBe(true); // Lutri stuck around
    });

    it('totality: no instant/sorcery on the stack → the ETB copies nothing (no choice, no deadlock)', () => {
        let s = makeState({
            floating: { player_1: 'URUR', player_2: '' },
            hand: { player_1: [mtgCard('lutri', 'lutri_the_spellchaser')], player_2: [] },
            stack: [],
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lutri' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Lutri resolves and enters
        for (let i = 0; i < 4 && s.fields.stack.length > 0; i++) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            expect(r.error).toBeUndefined();
            s = r.state;
        }
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'lutri')).toBe(true);
        expect(s.fields.pending_choices.some(c => c.entityId === 'lutri_the_spellchaser_echo_pick')).toBe(false);
        expect(copies(s)).toHaveLength(0);
    });

    it("cannot copy a spell you don't control (opponent's spell on the stack)", () => {
        let s = makeState({
            floating: { player_1: 'URUR', player_2: '' },
            hand: { player_1: [mtgCard('lutri', 'lutri_the_spellchaser')], player_2: [] },
            stack: [stackSpell('theirs', 'shock', 'player_2', { targets: 'player_1' })],
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lutri' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Lutri enters
        for (let i = 0; i < 4 && s.fields.stack.some(c => c.id === 'lutri'); i++) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            expect(r.error).toBeUndefined();
            s = r.state;
        }
        // No spell the controller owns is copyable → no echo choice posted.
        expect(s.fields.pending_choices.some(c => c.entityId === 'lutri_the_spellchaser_echo_pick')).toBe(false);
        expect(copies(s)).toHaveLength(0);
    });

    it('validateAnswer rejects picking a spell you do not control', () => {
        // Both a controlled and an uncontrolled instant are on the stack; the
        // choice must reject the uncontrolled one.
        let s = makeState({
            floating: { player_1: 'URUR', player_2: '' },
            hand: { player_1: [mtgCard('lutri', 'lutri_the_spellchaser')], player_2: [] },
            stack: [
                stackSpell('mine', 'shock', 'player_1', { targets: 'player_2' }),
                stackSpell('theirs', 'shock', 'player_2', { targets: 'player_1' }),
            ],
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lutri' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        for (let i = 0; i < 4 && !s.fields.pending_choices.some(c => c.entityId === 'lutri_the_spellchaser_echo_pick'); i++) {
            s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state;
        }
        expect(s.fields.pending_choices.some(c => c.entityId === 'lutri_the_spellchaser_echo_pick')).toBe(true);
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spell: 'theirs' } });
        expect(bad.error).toBeDefined(); // not a spell you control
        const good = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spell: 'mine' } });
        expect(good.error).toBeUndefined();
    });
});
