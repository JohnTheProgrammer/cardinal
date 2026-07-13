// ─── Pioneer Izzet Prowess — new-card behavior ───────────────────────────────
// Tests authored from the oracle text, independently of the implementations.
import { mtgCard, makeState, act, drainStack, declareBlockers, readyCreature, MtgCardInstance, calculateToughness, currentSubtypes, hasKeyword } from './harness.js';

const cast = (s: ReturnType<typeof makeState>, pid: string, cardId: string, extra: Record<string, unknown> = {}) => {
    const r = act(s, 'CAST_SPELL', pid, { cardId, ...extra });
    if (r.error) throw new Error(`cast ${cardId}: ${r.error}`);
    return drainStack(r.state);
};

describe("It'll Quench Ya! — soft counter", () => {
    it('counters unless the controller pays {2}', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: 'CU' },
            hand: { player_1: [mtgCard('sh', 'shock')], player_2: [mtgCard('q', 'itll_quench_ya')] },
        });
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['player_2'] });
        if (r.error) throw new Error(r.error);
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        r = act(s, 'CAST_SPELL', 'player_2', { cardId: 'q', targets: ['sh'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        // The ransom choice sits with shock's controller; declining counters it.
        const ransom = (s.fields.pending_choices ?? [])[0]!;
        expect(ransom).toBeDefined();
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: ransom.id, answer: { pay: false } });
        if (sub.error) throw new Error(sub.error);
        s = sub.state;
        s = drainStack(s);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('sh'); // countered
        expect(s.counters.health.player_2).toBe(20);
    });
});

describe('Boomerang Basics — the tuition rebate', () => {
    it('bouncing YOUR permanent draws; theirs does not', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('b1', 'boomerang_basics'), mtgCard('b2', 'boomerang_basics')], player_2: [] },
            battlefield: { player_1: [readyCreature('mine', 'grizzly_bears')], player_2: [readyCreature('theirs', 'grizzly_bears')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = cast(s, 'player_1', 'b1', { targets: ['mine'] });
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('mine');
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d1'); // drew
        s = cast(s, 'player_1', 'b2', { targets: ['theirs'] });
        expect(s.fields.hand.player_2!.map(c => c.id)).toContain('theirs');
        expect(s.fields.hand.player_1!.map(c => c.id)).not.toContain('d2'); // no draw
    });
});

describe('Firebending Lesson — kicked or not', () => {
    it('2 unkicked, 5 kicked', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRC', player_2: '' },
            hand: { player_1: [mtgCard('f1', 'firebending_lesson'), mtgCard('f2', 'firebending_lesson')], player_2: [] },
            battlefield: { player_2: [readyCreature('liz', 'magebane_lizard'), readyCreature('lynx', 'sunspine_lynx')], player_1: [] },
        });
        s = cast(s, 'player_1', 'f1', { targets: ['liz'] }); // unkicked: 2 — the 1/4 lives
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toContain('liz');
        s = cast(s, 'player_1', 'f2', { targets: ['lynx'], x: 1 }); // kicked: 5 — the 5/4 dies
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('lynx');
    });
});

describe('Experimental Synthesizer — sparks on the way in AND out', () => {
    it('impulses on entry, again on leaving via its own sacrifice', () => {
        let s = makeState({
            floating: { player_1: 'RRRC', player_2: '' },
            hand: { player_1: [mtgCard('syn', 'experimental_synthesizer')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')], player_2: [] },
        });
        s = cast(s, 'player_1', 'syn');
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('d1');
        expect(s.fields.exile.player_1!.find(c => c.id === 'd1')!.counters?.impulsePlayableBy).toBe('player_1');
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'syn', abilityKey: 'synthesize' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'samurai_token')).toBe(true);
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('d2'); // the leave trigger
    });
});

describe('Accumulate Wisdom — threshold digging', () => {
    it('take 1 normally; take all three with three Lessons in the bin', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            hand: { player_1: [mtgCard('aw', 'accumulate_wisdom')], player_2: [] },
            graveyard: { player_1: [mtgCard('l1', 'octopus_form'), mtgCard('l2', 'boomerang_basics'), mtgCard('l3', 'itll_quench_ya')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'mountain')], player_2: [] },
        });
        s = cast(s, 'player_1', 'aw');
        const choice = (s.fields.pending_choices ?? [])[0]!;
        // Three Lessons in the graveyard: ALL three go to hand.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: choice.id, answer: { hand: ['d1', 'd2', 'd3'], bottom: [] } }).state;
        for (const d of ['d1', 'd2', 'd3']) expect(s.fields.hand.player_1!.map(c => c.id)).toContain(d);
    });
});

describe('Academic Dispute — must block, optional reach, Learn', () => {
    it('mustBlock is mandatory; the reach is a MAY; then the learn loot', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('ad', 'academic_dispute'), mtgCard('spare', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'mountain')], player_2: [] },
        });
        s = cast(s, 'player_1', 'ad', { targets: ['bear'] });
        const bear = () => s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(hasKeyword(s, bear(), 'mustBlock')).toBe(true);
        expect(hasKeyword(s, bear(), 'reach')).toBe(false); // not yet — it's a may
        // The reach confirm:
        const stretch = (s.fields.pending_choices ?? [])[0]!;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: stretch.id, answer: { reach: true } }).state;
        expect(hasKeyword(s, bear(), 'reach')).toBe(true);
        // Then the learn loot:
        const learn = (s.fields.pending_choices ?? [])[0]!;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: learn.id, answer: { discard: 'spare' } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('spare');
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d1'); // drew
    });

    it('a must-blocker cannot sit out while a blockable attacker exists', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_1', phaseId: 'combat_blockers',
            battlefield: {
                player_1: [readyCreature('bear', 'grizzly_bears')],
                player_2: [{ ...readyCreature('att', 'grizzly_bears'), counters: { tapped: true, summoningSickness: false, damage: 0, attacking: true } } as MtgCardInstance],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), {
            instanceId: 'mb_row', sourceInstanceId: 'ad', sourceTemplateId: 'academic_dispute',
            kind: 'modifier' as const, key: 'longarm', order: 0, targetId: 'bear',
        }] };
        expect(declareBlockers(s, 'player_1', []).error).toBeTruthy();
        expect(declareBlockers(s, 'player_1', [{ blockerId: 'bear', attackerId: 'att' }]).error).toBeUndefined();
    });
});

describe('Riverglide Pathway — the modal land', () => {
    it('plays face up for {U} or face down for {R}', () => {
        let s = makeState({ hand: { player_1: [mtgCard('path', 'riverglide_pathway')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'path' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'path')!.entityId).toBe('riverglide_pathway');

        let t = makeState({ hand: { player_1: [mtgCard('path2', 'riverglide_pathway')], player_2: [] } });
        const r = act(t, 'PLAY_LAND', 'player_1', { cardId: 'path2', face: 'back' });
        if (r.error) throw new Error(r.error);
        t = r.state;
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'path2')!.entityId).toBe('lavaglide_pathway');
    });
});

describe('Ghost Vacuum — hoover and release', () => {
    it('exiles from graveyards, then releases captives as 1/1 flying Spirits', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCC', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('vac', 'ghost_vacuum'), counters: { tapped: false } } as MtgCardInstance], player_2: [] },
            graveyard: { player_2: [mtgCard('corpse', 'sunspine_lynx')], player_1: [] },
        });
        let r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'vac', abilityKey: 'suck', targets: ['corpse'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('corpse');
        // Untap it (cheat the turn) and release.
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield, player_1: s.fields.battlefield.player_1!.map(c => c.id === 'vac' ? { ...c, counters: { ...c.counters, tapped: false } } : c) } } } as typeof s;
        r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'vac', abilityKey: 'release' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const spirit = s.fields.battlefield.player_1!.find(c => c.id === 'corpse')!;
        expect(spirit).toBeDefined(); // under YOUR control
        expect(currentSubtypes(s, spirit)).toContain('Spirit');
        expect(calculateToughness(s, spirit)).toBe(1);
        expect(hasKeyword(s, spirit, 'flying')).toBe(true);
    });
});
