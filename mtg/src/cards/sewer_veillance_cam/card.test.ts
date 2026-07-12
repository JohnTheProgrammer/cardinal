// Per-card oracle test for Sewer-veillance Cam (co-located with card.ts).
// Oracle: Flash; when it enters OR leaves, you may tap or untap target
// creature; {3}{U}, Sacrifice: draw two. Driver + toolkit from the harness.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, handIds, isCreatureNow, MtgCardInstance } from '../../tests/harness.js';

const artifact = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;
const surveilRow = (iid: string, src: string, order: number) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'sewer_veillance_cam', kind: 'trigger', key: 'surveil', order });

const flashInCam = (s: MState, camId: string) => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: camId });
    expect(cast.error).toBeUndefined();
    const t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // Cam resolves → ETB surveil
};

describe('Sewer-veillance Cam — enter/leave tap-twist + sac-to-draw', () => {
    it('ETB: may tap target creature (and the untap mode reverses a tapped one)', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('cam', 'sewer_veillance_cam')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_2: [readyCreature('foe', 'psychic_frog')], player_1: [] },
        });
        s = flashInCam(s, 'cam');
        s = drainStack(s, (st, pc) => pc.entityId === 'sewer_veillance_cam_twist'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'foe', tap: true } }).state : null);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'foe')!.counters!.tapped).toBe(true);

        // Untap mode: a Cam entering while a tapped creature exists can free it.
        let u = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('cam', 'sewer_veillance_cam')], player_2: [] },
            battlefield: { player_1: [{ ...readyCreature('mine', 'psychic_frog'), counters: { tapped: true, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        u = flashInCam(u, 'cam');
        u = drainStack(u, (st, pc) => pc.entityId === 'sewer_veillance_cam_twist'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'mine', tap: false } }).state : null);
        expect(u.fields.battlefield.player_1!.find(c => c.id === 'mine')!.counters!.tapped).toBe(false);
    });

    it('the "may" decline arm leaves every creature untouched', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('cam', 'sewer_veillance_cam')], player_2: [] },
            battlefield: { player_2: [readyCreature('foe', 'psychic_frog')], player_1: [] },
        });
        s = flashInCam(s, 'cam');
        s = drainStack(s, (st, pc) => pc.entityId === 'sewer_veillance_cam_twist'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state : null);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'foe')!.counters!.tapped).toBe(false);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('totality: entering with NO creature anywhere posts no twist choice', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('cam', 'sewer_veillance_cam')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        s = flashInCam(s, 'cam');
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'cam')).toBe(true);
    });

    it('sacrifice ability draws two and the LEAVE trigger re-fires (declined here)', () => {
        let s = makeState({
            floating: { player_1: 'UUUU', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: {
                player_1: [artifact('cam', 'sewer_veillance_cam'), readyCreature('mine', 'psychic_frog')],
                player_2: [],
            },
        });
        s = { ...s, effects: [surveilRow('sv', 'cam', 0)] } as MState;
        const sac = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cam', abilityKey: 'review', targets: [], payment: {} });
        expect(sac.error).toBeUndefined();
        s = drainStack(sac.state, (st, pc) => pc.entityId === 'sewer_veillance_cam_twist'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state : null);
        expect(handIds(s, 'player_1').sort()).toEqual(['d1', 'd2']);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'cam')).toBe(false); // sacrificed
    });

    it('BATCHED leave: two Cams destroyed together each fire their own twist (index-uniq, no collision)', () => {
        // Force of Vigor destroys both Cams in one resolution → two simultaneous
        // LEFT_BATTLEFIELD events. Each surveil firing must post a distinct twist.
        let s = makeState({
            floating: { player_1: 'CCGG', player_2: '' },
            hand: { player_1: [mtgCard('fov', 'force_of_vigor')], player_2: [] },
            battlefield: {
                player_1: [artifact('c1', 'sewer_veillance_cam'), artifact('c2', 'sewer_veillance_cam'),
                    readyCreature('f1', 'psychic_frog'), readyCreature('f2', 'psychic_frog')],
                player_2: [],
            },
        });
        s = { ...s, effects: [surveilRow('sv1', 'c1', 0), surveilRow('sv2', 'c2', 1)] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fov', targets: ['c1', 'c2'] });
        expect(cast.error).toBeUndefined();
        let s2 = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s2 = act(s2, 'EXCHANGE_PRIORITY', 'player_2').state; // Force resolves → both Cams gone
        expect(s2.fields.battlefield.player_1!.some(c => c.entityId === 'sewer_veillance_cam')).toBe(false);
        // Each twist taps a distinct creature; both firings must land.
        let taps = 0;
        s2 = drainStack(s2, (st, pc) => {
            if (pc.entityId !== 'sewer_veillance_cam_twist') return null;
            const chooser = pc.counters!.chooser as string;
            const victim = (st.fields.battlefield[chooser] || []).find(c => isCreatureNow(st, c) && c.counters?.tapped !== true);
            if (!victim) return act(st, 'SUBMIT_CHOICE', chooser, { answer: { target: null } }).state;
            taps++;
            return act(st, 'SUBMIT_CHOICE', chooser, { answer: { target: victim.id, tap: true } }).state;
        });
        expect(taps).toBe(2); // both surveil firings posted their own answerable twist
        expect(s2.fields.battlefield.player_1!.filter(c => c.counters?.tapped === true)).toHaveLength(2);
    });
});
