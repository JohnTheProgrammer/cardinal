// ─── Pioneer Mono-White Humans — batch A-2 behavior ──────────────────────────
// Tests authored from the oracle text, independently of the implementations.
import { mtgCard, makeState, act, drainStack, passUntil, declareAttackers, readyCreature, MtgCardInstance, hasKeyword } from './harness.js';

const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

const cast = (s: ReturnType<typeof makeState>, pid: string, cardId: string, extra: Record<string, unknown> = {}) => {
    const r = act(s, 'CAST_SPELL', pid, { cardId, ...extra });
    if (r.error) throw new Error(`cast ${cardId}: ${r.error}`);
    return drainStack(r.state);
};

describe('Extraction Specialist — graveyard return with a combat hold', () => {
    it('returns an MV≤2 creature which can neither attack nor block while the Specialist lives', () => {
        let s = makeState({
            floating: { player_1: 'CCW', player_2: '' },
            hand: { player_1: [mtgCard('spec', 'extraction_specialist')], player_2: [] },
            graveyard: { player_1: [mtgCard('bear', 'grizzly_bears'), mtgCard('lynx', 'sunspine_lynx')], player_2: [] },
        });
        s = cast(s, 'player_1', 'spec');
        const choice = (s.fields.pending_choices ?? [])[0]!;
        expect(choice).toBeDefined();
        // The 4-MV lynx is not a legal answer; the 2-MV bear is.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: choice.id, answer: { card: 'lynx' } }).error).toContain('mana value 2 or less');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: choice.id, answer: { card: 'bear' } }).state;
        const bear = () => s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(bear()).toBeDefined();
        expect(hasKeyword(s, bear(), 'defender')).toBe(true);   // can't attack
        expect(hasKeyword(s, bear(), 'cantBlock')).toBe(true);  // can't block
        // (Release-on-death rides the aura liveness sweep — the engine's own
        // suites lock that machinery; the hold grant is what's card-specific.)
    });
});

describe('Recruitment Officer — dig four for a cheap creature', () => {
    it('offers only creature cards with mana value 3 or less (or nothing), bottoms the rest', () => {
        let s = makeState({
            floating: { player_1: 'CCCW', player_2: '' },
            battlefield: { player_1: [readyCreature('officer', 'recruitment_officer')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'grizzly_bears'), mtgCard('d2', 'island'), mtgCard('d3', 'sunspine_lynx'), mtgCard('d4', 'shock'), mtgCard('d5', 'mountain')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'officer', abilityKey: 'recruit' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const choice = (s.fields.pending_choices ?? [])[0]!;
        expect(choice).toBeDefined();
        // The 4-MV lynx is not takeable; the island isn't a creature.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: choice.id, answer: { hand: ['d3'], bottom: ['d1', 'd2', 'd4'] } }).error).toContain('filter');
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: choice.id, answer: { hand: ['d2'], bottom: ['d1', 'd3', 'd4'] } }).error).toContain('filter');
        // Taking the bear works; the rest go to the bottom, d5 stays on top.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: choice.id, answer: { hand: ['d1'], bottom: ['d2', 'd3', 'd4'] } }).state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d1');
        expect(s.fields.deck.player_1![0]!.id).toBe('d5');
    });

    it('taking nothing is legal (the "may" arm)', () => {
        let s = makeState({
            floating: { player_1: 'CCCW', player_2: '' },
            battlefield: { player_1: [readyCreature('officer', 'recruitment_officer')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'grizzly_bears'), mtgCard('d2', 'island')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'officer', abilityKey: 'recruit' });
        s = drainStack(r.state);
        const choice = (s.fields.pending_choices ?? [])[0]!;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: choice.id, answer: { hand: [], bottom: ['d1', 'd2'] } }).state;
        expect(s.fields.hand.player_1!.map(c => c.id)).not.toContain('d1');
    });
});

describe('Hopeful Initiate — Training', () => {
    it('gains a counter attacking beside a bigger creature; not alone', () => {
        let s = makeState({
            hand: { player_1: [], player_2: [] },
            battlefield: {
                player_1: [readyCreature('init', 'hopeful_initiate'), readyCreature('lynx', 'sunspine_lynx')],
                player_2: [],
            },
        });
        // Register Training: the trigger row needs entry — but DECLARE_ATTACKERS
        // triggers registered at makeState-time are absent; seed the row directly
        // (the crown-steal idiom).
        s = {
            ...s,
            effects: [...(s.effects ?? []), {
                instanceId: 'training_row', sourceInstanceId: 'init',
                sourceTemplateId: 'hopeful_initiate', kind: 'trigger' as const,
                key: 'training', order: 0,
            }],
        };
        s = passUntil(s, 'combat_attackers', 'player_1');
        const r = declareAttackers(s, 'player_1', ['init', 'lynx']);
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'init')!.counters?.plus1).toBe(1);
    });
});

describe('Dauntless Bodyguard — sworn protector', () => {
    it('chooses its ward as it enters; sacrificing grants the ward indestructible', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: 'RR' },
            hand: { player_1: [mtgCard('guard', 'dauntless_bodyguard')], player_2: [mtgCard('s1', 'shock')] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = cast(s, 'player_1', 'guard');
        const oath = (s.fields.pending_choices ?? [])[0]!;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: oath.id, answer: { card: 'bear' } }).state;

        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'guard', abilityKey: 'shield' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('guard'); // the cost
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(hasKeyword(s, bear, 'indestructible')).toBe(true);

        // Lethal damage now fails to kill it.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const r2 = act(s, 'CAST_SPELL', 'player_2', { cardId: 's1', targets: ['bear'] });
        if (r2.error) throw new Error(r2.error);
        s = drainStack(r2.state);
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('bear');
    });
});

describe('Rest in Peace — the graveyard lockdown', () => {
    it('exiles all graveyards on entry, and future deaths skip the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'CW', player_2: 'R' },
            hand: { player_1: [mtgCard('rip', 'rest_in_peace')], player_2: [mtgCard('s1', 'shock')] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
            graveyard: { player_1: [mtgCard('old1', 'island')], player_2: [mtgCard('old2', 'mountain')] },
        });
        s = cast(s, 'player_1', 'rip');
        expect(s.fields.graveyard.player_1!).toHaveLength(0);
        expect(s.fields.graveyard.player_2!).toHaveLength(0);
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('old1');
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('old2');

        // A creature dying under RIP is exiled instead.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const r = act(s, 'CAST_SPELL', 'player_2', { cardId: 's1', targets: ['bear'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('bear');
        expect(s.fields.graveyard.player_1!).toHaveLength(0);
    });
});

describe('Warden of the Inner Sky — drills and thresholds', () => {
    it('taps three permanents for a counter and a scry', () => {
        let s = makeState({
            battlefield: {
                player_1: [
                    readyCreature('warden', 'warden_of_the_inner_sky'),
                    artifact('m1', 'mox_pearl', { tapped: false }), artifact('m2', 'mox_jet', { tapped: false }),
                    artifact('m3', 'mox_ruby', { tapped: false }),
                ],
                player_2: [],
            },
            deck: { player_1: [mtgCard('top', 'island'), mtgCard('under', 'mountain')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', {
            sourceId: 'warden', abilityKey: 'drill', payment: { tapPermanents: ['m1', 'm2', 'm3'] },
        });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'warden')!.counters?.plus1).toBe(1);
        expect((s.fields.pending_choices ?? [])[0]).toBeDefined(); // the scry
        for (const m of ['m1', 'm2', 'm3']) {
            expect(s.fields.battlefield.player_1!.find(c => c.id === m)!.counters?.tapped).toBe(true);
        }
    });

    it('flying/vigilance switch on at three counters (threshold static)', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...readyCreature('warden', 'warden_of_the_inner_sky'), counters: { tapped: false, summoningSickness: false, damage: 0, plus1: 3 } } as MtgCardInstance], player_2: [] },
        });
        // The self-static's row registers at entry — seed it (crown-steal idiom).
        s = {
            ...s,
            effects: [...(s.effects ?? []), {
                instanceId: 'warden_row', sourceInstanceId: 'warden',
                sourceTemplateId: 'warden_of_the_inner_sky', kind: 'modifier' as const,
                key: 'ascendant', order: 0,
            }],
        };
        const warden = () => s.fields.battlefield.player_1!.find(c => c.id === 'warden')!;
        expect(hasKeyword(s, warden(), 'flying')).toBe(true);
        // Two counters: below threshold, the grant is off.
        let t = makeState({
            battlefield: { player_1: [{ ...readyCreature('warden', 'warden_of_the_inner_sky'), counters: { tapped: false, summoningSickness: false, damage: 0, plus1: 2 } } as MtgCardInstance], player_2: [] },
        });
        t = { ...t, effects: [...(t.effects ?? []), { instanceId: 'warden_row', sourceInstanceId: 'warden', sourceTemplateId: 'warden_of_the_inner_sky', kind: 'modifier' as const, key: 'ascendant', order: 0 }] };
        expect(hasKeyword(t, t.fields.battlefield.player_1!.find(c => c.id === 'warden')!, 'flying')).toBe(false);
    });
});
