// Per-card oracle test for Sanguine Evangelist. Two triggers:
//   battle_cry  — DECLARE_ATTACKERS: each OTHER attacking creature gets +1/+0.
//   bats        — enters OR dies (looksBack): create a 1/1 flying Bat token.
// Hand-built boards skip registerPrintedAbilities, so printed trigger rows are
// seeded by hand OR the creature is entered via a real cast.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, declareAttackers, calculatePower, MtgCardInstance } from '../../tests/harness.js';

describe('Sanguine Evangelist', () => {
    const batsRow = (id: string) => ({ instanceId: `bats_${id}`, sourceInstanceId: id, sourceTemplateId: 'sanguine_evangelist',
                                       kind: 'trigger' as const, key: 'bats', order: 0 });
    const cryRow = (id: string) => ({ instanceId: `bc_${id}`, sourceInstanceId: id, sourceTemplateId: 'sanguine_evangelist',
                                      kind: 'trigger' as const, key: 'battle_cry', order: 0 });
    const bats = (s: MState, pid = 'player_1') => (s.fields.battlefield[pid] || []).filter(c => c.entityId === 'bat_token');

    it('entering the battlefield creates a 1/1 Bat token', () => {
        let s = makeState({
            floating: { player_1: 'CCW', player_2: '' },
            hand: { player_1: [mtgCard('ev', 'sanguine_evangelist')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ev' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Evangelist resolves → bats trigger on stack
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ev')).toBe(true);
        expect(bats(s)).toHaveLength(1);
    });

    it('dying creates a 1/1 Bat token (looksBack death trigger)', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('sk', 'shock')], player_2: [] },
            battlefield: { player_1: [readyCreature('ev', 'sanguine_evangelist')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), batsRow('ev')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sk', targets: ['ev'] }); // 2 dmg kills the 2/1
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Shock resolves → Evangelist dies → bats on stack
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ev')).toBe(false); // dead
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ev')).toBe(true);
        expect(bats(s)).toHaveLength(1);
    });

    it('battle cry: each OTHER attacker gets +1/+0; the Evangelist itself does not', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [
                readyCreature('ev', 'sanguine_evangelist'),
                readyCreature('a', 'grizzly_bears'),
                readyCreature('b', 'grizzly_bears'),
            ], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), cryRow('ev')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['ev', 'a', 'b']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'a')!)).toBe(3); // 2 +1
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'b')!)).toBe(3); // 2 +1
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'ev')!)).toBe(2); // itself untouched
    });

    it('battle cry with no other attackers grants nothing (empty-universe)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('ev', 'sanguine_evangelist')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), cryRow('ev')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['ev']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'ev')!)).toBe(2);
        expect((s.effects ?? []).some(e => e.instanceId?.startsWith('battlecry_'))).toBe(false);
    });

    // BATCHED counter/modifier writer: two Evangelists attacking fire two battle
    // cry triggers off ONE DECLARE_ATTACKERS. Each mint reserves its own seq
    // block (battlecry_${a}_${seq+i}), so the two firings never collide. The
    // shared 'other' attacker is buffed by BOTH (+2); each Evangelist by the other (+1).
    it('BATCHED: two Evangelists → no modifier-id collision; shared attacker gets +2', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [
                readyCreature('e1', 'sanguine_evangelist'),
                readyCreature('e2', 'sanguine_evangelist'),
                readyCreature('o', 'grizzly_bears'),
            ], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), cryRow('e1'), cryRow('e2')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['e1', 'e2', 'o']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'o')!)).toBe(4);  // 2 +1 +1
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'e1')!)).toBe(3); // 2 +1 (from e2)
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'e2')!)).toBe(3); // 2 +1 (from e1)
    });

    // BATCHED token minter: Wrath destroys both Evangelists in ONE CREATURE_DIED
    // batch → two death triggers mint two Bats. Each mint folds its firing index
    // (uniq:index), so the two token ids never collide.
    it('BATCHED: two Evangelists dying to one Wrath make two distinct Bats', () => {
        let s = makeState({
            floating: { player_1: 'CCWW', player_2: '' },
            hand: { player_1: [mtgCard('wr', 'wrath_of_god')], player_2: [] },
            battlefield: { player_1: [readyCreature('e1', 'sanguine_evangelist'), readyCreature('e2', 'sanguine_evangelist')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), batsRow('e1'), batsRow('e2')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wr' });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Wrath resolves → both die → two bats triggers
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'sanguine_evangelist')).toBe(false); // both gone
        const b = bats(s);
        expect(b).toHaveLength(2);
        expect(new Set(b.map(c => c.id)).size).toBe(2); // distinct ids — no batch collision
    });
});
