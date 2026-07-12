// Per-card oracle test, co-located with the card def.
// Oracle: "Whenever you cast a noncreature spell, create a 1/1 colorless
// Soldier artifact creature token." The Saheeli/Servo cast trigger — STACKED
// (not reflexive) so two Iconoclasts on one cast mint SEPARATELY (§4.1a).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const withDissent = (s: MState, rows: { iid: string; src: string; order: number }[]): MState =>
    ({ ...s, effects: [...(s.effects ?? []), ...rows.map(r => (
        { instanceId: r.iid, sourceInstanceId: r.src, sourceTemplateId: 'third_path_iconoclast', kind: 'trigger', key: 'dissent', order: r.order }
    ))] }) as MState;

describe('Third Path Iconoclast — noncreature-cast token trigger', () => {
    it('two Iconoclasts each mint a Soldier on ONE noncreature cast (batched, no id collision)', () => {
        let s = withDissent(makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('rock', 'sol_ring')], player_2: [] },
            battlefield: { player_1: [readyCreature('i1', 'third_path_iconoclast'), readyCreature('i2', 'third_path_iconoclast')], player_2: [] },
        }), [{ iid: 'e1', src: 'i1', order: 0 }, { iid: 'e2', src: 'i2', order: 1 }]);
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rock' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const soldiers = s.fields.battlefield.player_1!.filter(c => c.entityId === 'soldier_artifact_token');
        expect(soldiers).toHaveLength(2); // both minted, distinct ids
        expect(new Set(soldiers.map(c => c.id)).size).toBe(2);
        const tok = soldiers[0] as MtgCardInstance;
        expect(tok.types).toEqual(expect.arrayContaining(['artifact', 'creature']));
    });

    it('casting a CREATURE spell does not trigger', () => {
        let s = withDissent(makeState({
            floating: { player_1: 'UB', player_2: '' },
            hand: { player_1: [mtgCard('frog', 'psychic_frog')], player_2: [] },
            battlefield: { player_1: [readyCreature('i1', 'third_path_iconoclast')], player_2: [] },
        }), [{ iid: 'e1', src: 'i1', order: 0 }]);
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'frog' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'soldier_artifact_token')).toBe(false);
    });

    it('only YOUR casts trigger — an opponent noncreature spell mints nothing', () => {
        let s = withDissent(makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'C' },
            hand: { player_1: [], player_2: [mtgCard('rock', 'sol_ring')] },
            battlefield: { player_1: [readyCreature('i1', 'third_path_iconoclast')], player_2: [] },
        }), [{ iid: 'e1', src: 'i1', order: 0 }]);
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'rock' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'soldier_artifact_token')).toBe(false);
    });

    it('one Iconoclast fires once per noncreature spell across two casts', () => {
        let s = withDissent(makeState({
            floating: { player_1: 'CC', player_2: '' },
            hand: { player_1: [mtgCard('r1', 'sol_ring'), mtgCard('r2', 'sol_ring')], player_2: [] },
            battlefield: { player_1: [readyCreature('i1', 'third_path_iconoclast')], player_2: [] },
        }), [{ iid: 'e1', src: 'i1', order: 0 }]);
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'r1' }).state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'soldier_artifact_token')).toHaveLength(1);
        const cast2 = act(s, 'CAST_SPELL', 'player_1', { cardId: 'r2' });
        expect(cast2.error).toBeUndefined();
        s = drainStack(cast2.state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'soldier_artifact_token')).toHaveLength(2);
    });
});
