// ─── Pioneer Mono-Red Prowess — batch A card behavior ────────────────────────
// Tests authored FROM THE ORACLE TEXT (oracle.json), independently of the
// implementations, per the ingest test policy: the oracle is the spec, the
// engine arbitrates between this reading and the card's hooks.
import { mtgCard, makeState, act, drainStack, readyCreature, MtgCardInstance, calculatePower, calculateToughness } from './harness.js';

const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

const castAndResolve = (s: ReturnType<typeof makeState>, pid: string, cardId: string, targets?: string[]) => {
    const r = act(s, 'CAST_SPELL', pid, { cardId, ...(targets ? { targets } : {}) });
    if (r.error) throw new Error(`cast ${cardId}: ${r.error}`);
    return drainStack(r.state);
};

describe('Scorching Shot — 5 damage to target creature', () => {
    it('kills a 5-toughness creature, cannot target a player', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('shot', 'scorching_shot')], player_2: [] },
            battlefield: { player_2: [readyCreature('big', 'grizzly_bears')], player_1: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'shot', targets: ['player_2'] }).error)
            .toContain('not');
        s = castAndResolve(s, 'player_1', 'shot', ['big']);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('big');
    });
});

describe('Flowstone Infusion — target creature gets +2/-2 until end of turn', () => {
    it('pumps power, and the toughness drop is lethal to a 2-toughness creature', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('flow', 'flowstone_infusion')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = castAndResolve(s, 'player_1', 'flow', ['bear']);
        // 2/2 + (+2/-2) = 4/0 → the 704.5f SBA bins it.
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('bear');
    });

    it('a 1/4 survives as a 3/2', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('flow', 'flowstone_infusion')], player_2: [] },
            battlefield: { player_1: [readyCreature('liz', 'magebane_lizard')], player_2: [] },
        });
        s = castAndResolve(s, 'player_1', 'flow', ['liz']);
        const liz = s.fields.battlefield.player_1!.find(c => c.id === 'liz')!;
        expect(calculatePower(s, liz)).toBe(3);
        expect(calculateToughness(s, liz)).toBe(2);
    });
});

describe('Pyroclasm — 2 damage to each creature', () => {
    it('sweeps 2-toughness creatures on BOTH sides, spares tougher ones', () => {
        let s = makeState({
            floating: { player_1: '1R', player_2: '' },
            hand: { player_1: [mtgCard('clasm', 'pyroclasm')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('mine', 'grizzly_bears')],
                player_2: [readyCreature('theirs', 'grizzly_bears'), readyCreature('tough', 'magebane_lizard')],
            },
        });
        s = castAndResolve(s, 'player_1', 'clasm');
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('mine');
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('theirs');
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toContain('tough'); // 1/4 shrugs it off
        expect(s.counters.health.player_1).toBe(20); // players untouched
    });
});

describe("Reckless Rage — 4 to a creature you don't control AND 2 to yours", () => {
    it('deals role-based damage regardless of target order', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('rage', 'reckless_rage')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('mine', 'magebane_lizard')],
                player_2: [readyCreature('theirs', 'grizzly_bears')],
            },
        });
        s = castAndResolve(s, 'player_1', 'rage', ['theirs', 'mine']);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('theirs'); // took 4
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('mine'); // took 2, 1/4 survives
    });

    it('rejects two creatures from the same side', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('rage', 'reckless_rage')], player_2: [] },
            battlefield: { player_2: [readyCreature('a', 'grizzly_bears'), readyCreature('b', 'grizzly_bears')], player_1: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'rage', targets: ['a', 'b'] }).error)
            .toContain('you control');
    });
});

describe('Redcap Melee — 4 damage; a nonred victim costs you a land', () => {
    it('red victim: no land sacrifice', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('melee', 'redcap_melee')], player_2: [] },
            battlefield: {
                player_1: [artifact('mtn', 'mountain', {})],
                player_2: [readyCreature('imp', 'magebane_lizard')], // red creature
            },
        });
        s = castAndResolve(s, 'player_1', 'melee', ['imp']);
        expect(s.fields.pending_choices ?? []).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('mtn');
    });

    it('nonred victim: the caster picks a land to sacrifice', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('melee', 'redcap_melee')], player_2: [] },
            battlefield: {
                player_1: [artifact('mtn', 'mountain', {})],
                player_2: [readyCreature('bear', 'grizzly_bears')], // green
            },
        });
        s = castAndResolve(s, 'player_1', 'melee', ['bear']);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bear');
        const choice = (s.fields.pending_choices ?? [])[0];
        expect(choice).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: choice!.id, answer: { sacrifice: ['mtn'] } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('mtn');
    });
});

describe("Magebane Lizard — noncreature casts burn their caster, count includes the spell", () => {
    it('escalates: first noncreature spell 1 damage, second 2', () => {
        let s = makeState({
            floating: { player_2: 'RR', player_1: 'CR' },
            hand: { player_2: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock')], player_1: [mtgCard('liz', 'magebane_lizard')] },
        });
        // The Lizard must ENTER for its printed trigger to register
        // (makeState places entities without the entry chokepoint).
        s = castAndResolve(s, 'player_1', 'liz');
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('liz');
        // Instants keep this timing-legal on player_1's turn; pass them priority.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        let r = act(s, 'CAST_SPELL', 'player_2', { cardId: 's1', targets: ['liz'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.counters.health.player_2).toBe(19); // 1 noncreature cast this turn
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // drain hands priority back
        r = act(s, 'CAST_SPELL', 'player_2', { cardId: 's2', targets: ['player_1'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.counters.health.player_2).toBe(17); // second: 2 more
    });
});
