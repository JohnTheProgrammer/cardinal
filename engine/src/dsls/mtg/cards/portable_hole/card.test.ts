// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

describe('Portable Hole — ETB: exile target nonland permanent an opponent controls with MV ≤ 2, jailed until this leaves', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = {}) => ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('binds a cheap opposing permanent on entry, and releases it when the Hole itself is destroyed', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: 'C' },
            hand: { player_1: [mtgCard('hole', 'portable_hole')], player_2: [] },
            battlefield: { player_1: [], player_2: [onField('rock', 'mind_stone')] }, // Mind Stone, MV 2
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hole' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Hole resolves, ETB posts the bind pick
        expect(s.fields.pending_choices[0]!.entityId).toBe('portable_hole_bind_pick');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'rock' } }).state;
        s = drainStack(s);
        expect(s.fields.exile.player_2!.some(c => c.id === 'rock')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(false);
        expect(s.fields.exile.player_2!.find(c => c.id === 'rock')!.counters?.jailedBy).toBe('hole');
        // Full end-to-end release-on-destroy is covered by the third test below.
    });

    it("won't bind a permanent above MV 2, and never binds the caster's OWN permanents", () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            hand: { player_1: [mtgCard('hole', 'portable_hole')], player_2: [] },
            battlefield: {
                player_1: [onField('mine', 'mind_stone')], // controller's own MV-2 artifact — must NOT bind
                player_2: [readyCreature('big', 'tempest_djinn')], // MV 3 — too expensive to bind
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hole' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Hole resolves; ETB finds no legal target
        expect(s.fields.pending_choices).toHaveLength(0); // no bind_pick posted — nothing legal
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mine')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'big')).toBe(true);
    });

    it('a jailer destroyed via combat/removal frees its prisoner (end-to-end through a real destroy)', () => {
        let s = makeState({
            floating: { player_1: '', player_2: 'C' },
            battlefield: {
                player_1: [onField('hole', 'portable_hole')],
                player_2: [readyCreature('cathar', 'cathar_commando')],
            },
        });
        // Hand-built jail: prisoner already inside, rows registered (mirrors
        // the established central-suite pattern for this exact scenario).
        s = { ...s, fields: { ...s.fields, exile: { ...s.fields.exile,
            player_2: [({ ...mtgCard('cheap', 'spectral_sailor'), owner: 'player_2', counters: { jailedBy: 'hole' } })] } },
            effects: [
                { instanceId: 'rel', sourceInstanceId: 'hole', sourceTemplateId: 'portable_hole', kind: 'trigger', key: 'release', order: 0 },
            ] } as typeof s;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority to p2
        const dm = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'cathar', abilityKey: 'demolish', targets: ['hole'] });
        expect(dm.error).toBeUndefined();
        s = dm.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // Hole destroyed → release (looksBack)
        s = drainStack(s);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'cheap')).toBe(true); // freed
    });
});
