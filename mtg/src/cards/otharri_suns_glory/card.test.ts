// Per-card oracle test for Otharri, Suns' Glory. Shared driver + toolkit come
// from the MTG test harness barrel. NOTE: this card also has central coverage in
// tests/wave-10m-counters-self-growth-batch.test.ts — assertions here agree with it.
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, drainStack, calculatePower, calculateToughness, hasKeyword, currentSubtypes, instanceColors } from '../../tests/harness.js';

const sunriseRow = (src: string, order = 0) =>
    ({ instanceId: `sunrise_${src}_${order}`, sourceInstanceId: src, sourceTemplateId: 'otharri_suns_glory', kind: 'trigger', key: 'sunrise', order });

describe("Otharri, Suns' Glory — attack experience/Rebel swarm + graveyard recursion", () => {
    it('has flying, lifelink, and haste', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('oth', 'otharri_suns_glory')], player_2: [] } });
        const oth = s.fields.battlefield.player_1!.find(c => c.id === 'oth')!;
        expect(hasKeyword(s, oth, 'flying')).toBe(true);
        expect(hasKeyword(s, oth, 'lifelink')).toBe(true);
        expect(hasKeyword(s, oth, 'haste')).toBe(true);
    });

    it('attack trigger: gain an experience counter, then make one tapped-and-attacking 2/2 red Rebel per counter', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('oth', 'otharri_suns_glory')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), sunriseRow('oth')] } as MState;
        s = declareAttackers(s, 'player_1', ['oth']).state;
        s = drainStack(s);
        expect(s.counters.experience.player_1).toBe(1); // 0 → 1
        const rebels = s.fields.battlefield.player_1!.filter(c => c.entityId === 'rebel_token');
        expect(rebels).toHaveLength(1); // one per experience counter (post-increment)
        expect(rebels[0]!.counters!.tapped).toBe(true);
        expect(rebels[0]!.counters!.attacking).toBe(true);
        expect(calculatePower(s, rebels[0]!)).toBe(2);
        expect(calculateToughness(s, rebels[0]!)).toBe(2);
        expect(instanceColors(rebels[0]!)).toContain('R');
        expect(currentSubtypes(s, rebels[0]!)).toContain('Rebel');
    });

    it('counts experience AFTER the increment, and one firing mints N DISTINCT tokens (mint-uniq offset)', () => {
        // With 2 experience already, attacking makes three Rebels — the single
        // firing mints three tokens; each must get a distinct id (uniq offset).
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('oth', 'otharri_suns_glory')], player_2: [] },
        });
        s = { ...s, counters: { ...s.counters, experience: { player_1: 2, player_2: 0 } },
              effects: [...(s.effects ?? []), sunriseRow('oth')] } as MState;
        s = declareAttackers(s, 'player_1', ['oth']).state;
        s = drainStack(s);
        expect(s.counters.experience.player_1).toBe(3); // 2 → 3
        const rebels = s.fields.battlefield.player_1!.filter(c => c.entityId === 'rebel_token');
        expect(rebels).toHaveLength(3);
        expect(new Set(rebels.map(r => r.id)).size).toBe(3); // no id collision across the batch mint
        rebels.forEach(r => { expect(r.counters!.tapped).toBe(true); expect(r.counters!.attacking).toBe(true); });
    });

    it('the sunrise trigger fires only when Otharri itself attacks', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'combat_attackers', priority: 'player_2',
            battlefield: { player_1: [readyCreature('oth', 'otharri_suns_glory')], player_2: [readyCreature('att', 'hired_claw')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), sunriseRow('oth')] } as MState;
        s = drainStack(declareAttackers(s, 'player_2', ['att']).state);
        expect(s.counters.experience.player_1).toBe(0);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'rebel_token')).toBe(false);
    });

    it('rekindle: {2}{R}{W} + tap an untapped Rebel returns Otharri from graveyard TAPPED', () => {
        let s = makeState({
            floating: { player_1: 'RWRW' }, // {2}{R}{W}
            graveyard: { player_1: [mtgCard('oth', 'otharri_suns_glory')], player_2: [] },
            battlefield: { player_1: [readyCreature('reb', 'rebel_token')], player_2: [] },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oth', abilityKey: 'rekindle', targets: [], payment: { tapPermanents: ['reb'] } });
        expect(act1.error).toBeUndefined();
        s = drainStack(act1.state);
        const oth = s.fields.battlefield.player_1!.find(c => c.id === 'oth');
        expect(oth).toBeDefined();
        expect(oth!.counters!.tapped).toBe(true); // returns tapped
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'reb')!.counters!.tapped).toBe(true); // Rebel tapped for cost
    });

    it('rekindle is rejected with no untapped Rebel to tap', () => {
        // A tapped Rebel cannot pay the tap cost.
        const tappedReb = { ...readyCreature('reb', 'rebel_token'), counters: { tapped: true, summoningSickness: false, damage: 0 } };
        const s1 = makeState({
            floating: { player_1: 'RWRW' },
            graveyard: { player_1: [mtgCard('oth', 'otharri_suns_glory')], player_2: [] },
            battlefield: { player_1: [tappedReb], player_2: [] },
        });
        expect(act(s1, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oth', abilityKey: 'rekindle', targets: [], payment: { tapPermanents: ['reb'] } }).error).toBeTruthy();
        // A non-Rebel cannot pay the tap cost either.
        const s2 = makeState({
            floating: { player_1: 'RWRW' },
            graveyard: { player_1: [mtgCard('oth', 'otharri_suns_glory')], player_2: [] },
            battlefield: { player_1: [readyCreature('elf', 'llanowar_elves')], player_2: [] },
        });
        expect(act(s2, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oth', abilityKey: 'rekindle', targets: [], payment: { tapPermanents: ['elf'] } }).error).toBeTruthy();
    });
});
