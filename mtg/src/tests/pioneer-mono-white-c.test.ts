// ─── Pioneer Mono-White Humans — batch B: the flip pair ──────────────────────
// Tests authored from the oracle text, independently of the implementations.
import { mtgCard, makeState, act, drainStack, passUntil, declareAttackers, readyCreature, MtgCardInstance, hasKeyword, calculatePower } from './harness.js';

const seedRow = (s: ReturnType<typeof makeState>, instanceId: string, sourceInstanceId: string, sourceTemplateId: string, kind: 'trigger' | 'modifier', key: string) =>
    ({ ...s, effects: [...(s.effects ?? []), { instanceId, sourceInstanceId, sourceTemplateId, kind, key, order: 0 }] });

describe('Wedding Announcement — invitations, party favors, the big day', () => {
    it('end steps accrue counters (token without attacks), transforming at three', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('wed', 'wedding_announcement'), counters: { invitation: 2 } } as MtgCardInstance], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = seedRow(s, 'wed_row', 'wed', 'wedding_announcement', 'trigger', 'festivities');
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        const wed = s.fields.battlefield.player_1!.find(c => c.id === 'wed')!;
        expect(wed.entityId).toBe('wedding_festivity'); // third invitation → transformed
        // No attacks happened: the second mode minted a Human.
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'human_token')).toBe(true);
    });

    it('Festivity pumps your creatures', () => {
        let s = makeState({
            battlefield: {
                player_1: [mtgCard('fest', 'wedding_festivity'), readyCreature('bear', 'grizzly_bears')],
                player_2: [readyCreature('theirs', 'grizzly_bears')],
            },
        });
        s = seedRow(s, 'fest_row', 'fest', 'wedding_festivity', 'modifier', 'revelry');
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'bear')!)).toBe(3);
        expect(calculatePower(s, s.fields.battlefield.player_2!.find(c => c.id === 'theirs')!)).toBe(2);
    });
});

describe('Kytheon — proves himself in battle', () => {
    it('flips to Gideon after attacking alongside two others', () => {
        let s = makeState({
            battlefield: {
                player_1: [readyCreature('kyth', 'kytheon_hero_of_akros'), readyCreature('a1', 'grizzly_bears'), readyCreature('a2', 'magebane_lizard')],
                player_2: [],
            },
        });
        s = seedRow(s, 'kyth_row', 'kyth', 'kytheon_hero_of_akros', 'trigger', 'proven');
        s = passUntil(s, 'combat_attackers', 'player_1');
        const r = declareAttackers(s, 'player_1', ['kyth', 'a1', 'a2']);
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = passUntil(s, 'main2', 'player_1'); // through combat_end — the flip window
        s = drainStack(s);
        const kyth = s.fields.battlefield.player_1!.find(c => c.id === 'kyth')!;
        expect(kyth.entityId).toBe('gideon_battle_forged');
        expect(kyth.counters?.loyalty).toBe(3);
    });

    it('stays a mortal attacking with only one companion', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('kyth', 'kytheon_hero_of_akros'), readyCreature('a1', 'grizzly_bears')], player_2: [] },
        });
        s = seedRow(s, 'kyth_row', 'kyth', 'kytheon_hero_of_akros', 'trigger', 'proven');
        s = passUntil(s, 'combat_attackers', 'player_1');
        const r = declareAttackers(s, 'player_1', ['kyth', 'a1']);
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = passUntil(s, 'main2', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'kyth')!.entityId).toBe('kytheon_hero_of_akros');
    });
});

describe('Gideon, Battle-Forged — the loyalty suite', () => {
    it('+1 shields and untaps; 0 animates into a 4/4 whose damage is prevented', () => {
        let s = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('gid', 'gideon_battle_forged'), counters: { loyalty: 3 } } as MtgCardInstance, { ...readyCreature('bear', 'grizzly_bears'), counters: { tapped: true, summoningSickness: false, damage: 0 } } as MtgCardInstance],
                player_2: [{ ...mtgCard('mtn', 'mountain'), counters: { tapped: false } } as MtgCardInstance],
            },
            floating: { player_1: '', player_2: 'R' },
            hand: { player_2: [mtgCard('s1', 'shock')], player_1: [] },
            deck: {
                player_1: Array.from({ length: 6 }, (_, i) => mtgCard(`d1_${i}`, 'island')),
                player_2: Array.from({ length: 6 }, (_, i) => mtgCard(`d2_${i}`, 'island')),
            },
        });
        let r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gid', abilityKey: 'shield', targets: ['bear'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const bear = () => s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(bear().counters?.tapped).toBe(false);           // untapped
        expect(hasKeyword(s, bear(), 'indestructible')).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'gid')!.counters?.loyalty).toBe(4); // +1

        // 0: animate — 4/4 creature, still a planeswalker; damage prevented.
        r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gid', abilityKey: 'avatar' });
        expect(r.error).toContain('already activated a loyalty ability'); // one per turn
        s = passUntil(s, 'main2', 'player_1'); // leave main1 so the NEXT one is reachable
        s = passUntil(s, 'main1', 'player_1');
        s = drainStack(s);
        r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gid', abilityKey: 'avatar' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const gid = () => s.fields.battlefield.player_1!.find(c => c.id === 'gid')!;
        expect(calculatePower(s, gid())).toBe(4);
        // Opponent shocks him: all damage to him is prevented — loyalty holds.
        const before = gid().counters?.loyalty;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        r = act(s, 'CAST_SPELL', 'player_2', { cardId: 's1', targets: ['gid'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(gid().counters?.loyalty).toBe(before);
    });
});

describe('Gideon +2 — "attacks GIDEON during its controller\'s next turn if able"', () => {
    const gideonPw = (loyalty: number) =>
        ({ ...mtgCard('gid', 'gideon_battle_forged'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;

    it('the taunted creature must be declared AND must attack Gideon, not the player', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [gideonPw(4)],
                player_2: [readyCreature('bear', 'grizzly_bears')],
            },
        });
        s = {
            ...s, effects: [...(s.effects ?? []), {
                instanceId: 'taunt_row', sourceInstanceId: 'bear',
                sourceTemplateId: 'gideon_battle_forged', kind: 'modifier' as const,
                key: 'taunted', order: 0, targetId: 'bear',
                counters: { expiresAfterTurn: s.turnState.turnNumber, forcedAttackTarget: 'gid' },
            }],
        };
        // Omitting the taunted creature: rejected (mustAttack).
        expect(declareAttackers(s, 'player_2', []).error).toBeTruthy();
        // Attacking the PLAYER instead of Gideon: rejected (the objective).
        expect(declareAttackers(s, 'player_2', ['bear']).error).toBeTruthy();
        // Attacking Gideon: accepted.
        const r = declareAttackers(s, 'player_2', ['bear'], { bear: 'gid' });
        expect(r.error).toBeUndefined();
    });

    it('the requirement is ignored when Gideon has left the battlefield (CR 508.1d)', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2', phaseId: 'combat_attackers',
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        s = {
            ...s, effects: [...(s.effects ?? []), {
                instanceId: 'taunt_row', sourceInstanceId: 'bear',
                sourceTemplateId: 'gideon_battle_forged', kind: 'modifier' as const,
                key: 'taunted', order: 0, targetId: 'bear',
                counters: { expiresAfterTurn: s.turnState.turnNumber, forcedAttackTarget: 'gid' },
            }],
        };
        // Gideon is gone: attacking the player is fine, and (mustAttack still
        // granted) omitting the creature stays illegal while it is able.
        expect(declareAttackers(s, 'player_2', ['bear']).error).toBeUndefined();
    });
});
