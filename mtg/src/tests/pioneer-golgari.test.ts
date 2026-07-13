// ─── Pioneer Golgari Midrange — new-card behavior ────────────────────────────
// Tests authored from the oracle text, independently of the implementations.
import { MState, mtgCard, makeState, act, drainStack, readyCreature, passUntil, calculatePower, calculateToughness, MtgCardInstance, currentTypes } from './harness.js';

const cast = (s: MState, pid: string, cardId: string, extra: Record<string, unknown> = {}) => {
    const r = act(s, 'CAST_SPELL', pid, { cardId, ...extra });
    if (r.error) throw new Error(`cast ${cardId}: ${r.error}`);
    return drainStack(r.state);
};
const submit = (s: MState, pid: string, answer: unknown) => {
    const pc = (s.fields.pending_choices ?? [])[0]!;
    expect(pc).toBeDefined();
    const r = act(s, 'SUBMIT_CHOICE', pid, { choiceId: pc.id, answer });
    if (r.error) throw new Error(`submit: ${r.error}`);
    return drainStack(r.state);
};

describe('Abrupt Decay — uncounterable MV≤3 removal', () => {
    it('destroys a nonland permanent with mana value 3 or less, rejects MV 4+', () => {
        let s = makeState({
            floating: { player_1: 'BG', player_2: '' },
            hand: { player_1: [mtgCard('ad', 'abrupt_decay')], player_2: [] },
            battlefield: { player_2: [readyCreature('bears', 'grizzly_bears'), readyCreature('lynx', 'sunspine_lynx')], player_1: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ad', targets: ['lynx'] }).error).toBeTruthy(); // MV 5
        s = cast(s, 'player_1', 'ad', { targets: ['bears'] });
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bears');
    });

    it("can't be countered", () => {
        let s = makeState({
            floating: { player_1: 'BG', player_2: 'UU' },
            hand: { player_1: [mtgCard('ad', 'abrupt_decay')], player_2: [mtgCard('cs', 'counterspell')] },
            battlefield: { player_2: [readyCreature('bears', 'grizzly_bears')], player_1: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ad', targets: ['bears'] });
        if (r.error) throw new Error(r.error);
        s = act(r.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'cs', targets: ['ad'] }).error).toMatch(/can't be countered/);
    });
});

describe('Ray of Enfeeblement — -4/-1, or -4/-4 against white', () => {
    it('a nonwhite 2/2 survives at -2/1; a white 1/1 dies to -4/-4', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            hand: { player_1: [mtgCard('r1', 'ray_of_enfeeblement'), mtgCard('r2', 'ray_of_enfeeblement')], player_2: [] },
            battlefield: { player_2: [readyCreature('bears', 'grizzly_bears'), readyCreature('trav', 'doomed_traveler')], player_1: [] },
        });
        s = cast(s, 'player_1', 'r1', { targets: ['bears'] });
        const bears = s.fields.battlefield.player_2!.find(c => c.id === 'bears')!;
        expect(bears).toBeDefined(); // toughness 1 — survives
        expect(calculateToughness(s, bears)).toBe(1);
        expect(calculatePower(s, bears)).toBe(-2); // CR 107.1b: power goes negative
        s = cast(s, 'player_1', 'r2', { targets: ['trav'] });
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('trav'); // white: -4/-4
    });
});

describe('Withering Curse — mass -2/-2, wrath if you gained life', () => {
    it('without lifegain: -2/-2 until end of turn (the 2/2 dies, the 5/4 shrinks)', () => {
        let s = makeState({
            floating: { player_1: '1BB'.replace('1', 'C'), player_2: '' },
            hand: { player_1: [mtgCard('wc', 'withering_curse')], player_2: [] },
            battlefield: { player_2: [readyCreature('bears', 'grizzly_bears'), readyCreature('lynx', 'sunspine_lynx')], player_1: [] },
        });
        s = cast(s, 'player_1', 'wc');
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bears');
        const lynx = s.fields.battlefield.player_2!.find(c => c.id === 'lynx')!;
        expect(lynx).toBeDefined();
        expect(calculatePower(s, lynx)).toBe(3);
        expect(calculateToughness(s, lynx)).toBe(2);
    });

    it('with lifegain this turn: destroys ALL creatures instead', () => {
        let s = makeState({
            floating: { player_1: 'CBB', player_2: '' },
            hand: { player_1: [mtgCard('wc', 'withering_curse')], player_2: [] },
            battlefield: { player_2: [readyCreature('lynx', 'sunspine_lynx')], player_1: [readyCreature('mine', 'grizzly_bears')] },
        });
        s.counters.life_gained_this_turn.player_1 = 3;
        s = cast(s, 'player_1', 'wc');
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('lynx'); // 5/4 destroyed outright
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('mine'); // its own side too
    });
});

describe('Go Blank — discard two, then that graveyard is exiled', () => {
    it('the victim picks two discards; the discards AND the prior graveyard end up exiled', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: {
                player_1: [mtgCard('gb', 'go_blank')],
                player_2: [mtgCard('h1', 'island'), mtgCard('h2', 'mountain'), mtgCard('h3', 'forest')],
            },
            graveyard: { player_2: [mtgCard('g1', 'grizzly_bears')], player_1: [] },
        });
        s = cast(s, 'player_1', 'gb', { targets: ['player_2'] });
        s = submit(s, 'player_2', { discard: ['h1', 'h2'] });
        const exiled = s.fields.exile.player_2!.map(c => c.id);
        expect(exiled).toEqual(expect.arrayContaining(['g1', 'h1', 'h2']));
        expect(s.fields.graveyard.player_2!).toHaveLength(0);
        expect(s.fields.hand.player_2!.map(c => c.id)).toEqual(['h3']);
    });
});

describe('Takenuma, Abandoned Mire — channel: mill three, reclaim', () => {
    it('mills three and returns a creature or planeswalker card to hand — return is mandatory when able', () => {
        let s = makeState({
            floating: { player_1: 'CCCB', player_2: '' },
            hand: { player_1: [mtgCard('tak', 'takenuma_abandoned_mire')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'grizzly_bears'), mtgCard('d2', 'island'), mtgCard('d3', 'mountain'), mtgCard('d4', 'forest')], player_2: [] },
        });
        const r = act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'tak' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        // Top three milled — the just-milled bears is a legal (and forced) pick.
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(expect.arrayContaining(['d1', 'd2', 'd3']));
        const pc = (s.fields.pending_choices ?? [])[0]!;
        expect(pc).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: {} }).error).toBeTruthy(); // decline illegal
        s = submit(s, 'player_1', { return: 'd1' });
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d1');
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('tak'); // discarded as the channel cost
    });

    it('costs {1} less per legendary creature you control', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' }, // {3}{B} reduced by 2
            hand: { player_1: [mtgCard('tak', 'takenuma_abandoned_mire')], player_2: [] },
            battlefield: { player_1: [readyCreature('rag', 'ragavan_nimble_pilferer'), readyCreature('mag', 'magda_brazen_outlaw')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const r = act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'tak' });
        expect(r.error).toBeUndefined();
    });
});

describe('End of the Hunt — the victim exiles their greatest-MV creature or planeswalker', () => {
    it('only the max-mana-value tier is a legal pick', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('eh', 'end_of_the_hunt')], player_2: [] },
            battlefield: { player_2: [readyCreature('bears', 'grizzly_bears'), readyCreature('lynx', 'sunspine_lynx')], player_1: [] },
        });
        s = cast(s, 'player_1', 'eh', { targets: ['player_2'] });
        const pc = (s.fields.pending_choices ?? [])[0]!;
        expect(pc).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { choiceId: pc.id, answer: { exile: 'bears' } }).error).toBeTruthy(); // MV 2 < MV 5
        s = submit(s, 'player_2', { exile: 'lynx' });
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('lynx');
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toContain('bears');
    });
});

describe('Culling Ritual — sweep MV≤2, add {B} or {G} per kill', () => {
    it('destroys each nonland permanent with MV 2 or less and banks that much B/G', () => {
        let s = makeState({
            floating: { player_1: 'CCBG', player_2: '' },
            hand: { player_1: [mtgCard('cr', 'culling_ritual')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('mine', 'grizzly_bears'), mtgCard('land1', 'forest')],
                player_2: [readyCreature('bears', 'grizzly_bears'), readyCreature('trav', 'doomed_traveler'), readyCreature('lynx', 'sunspine_lynx')],
            },
        });
        s = cast(s, 'player_1', 'cr');
        // Three MV≤2 nonland permanents died (mine, bears, trav); lands and the MV-5 lynx stand.
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('land1');
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toEqual(['lynx']);
        s = submit(s, 'player_1', { mana: 'BBG' });
        expect([...(s.counters.floating_mana.player_1 ?? '')].sort().join('')).toContain('BBG');
    });
});

describe('Invoke Despair — sacrifice creature/enchantment/planeswalker, 2-life-and-a-draw fallbacks', () => {
    it('one arm sacrifices, the two empty categories each drain 2 and draw the caster a card', () => {
        let s = makeState({
            floating: { player_1: 'CBBBB', player_2: '' },
            hand: { player_1: [mtgCard('inv', 'invoke_despair')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'forest'), mtgCard('d3', 'mountain')], player_2: [] },
            battlefield: { player_2: [readyCreature('bears', 'grizzly_bears')], player_1: [] },
        });
        s = cast(s, 'player_1', 'inv', { targets: ['player_2'] });
        s = submit(s, 'player_2', { sacrifice: 'bears' });
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bears');
        expect(s.counters.health.player_2).toBe(16); // 2 + 2 for the missing enchantment and planeswalker
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(expect.arrayContaining(['d1', 'd2']));
    });
});

describe('Invoke Despair — arms are SEQUENTIAL ("then repeat this process")', () => {
    it('a permanent sacrificed to arm 1 is gone for arm 2 — an enchantment creature fed to the creature arm empties the enchantment arm', () => {
        let s = makeState({
            floating: { player_1: 'CBBBB', player_2: '' },
            hand: { player_1: [mtgCard('inv', 'invoke_despair')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'forest'), mtgCard('d3', 'mountain')], player_2: [] },
            // enduring_innocence is an enchantment CREATURE (the only permanent):
            battlefield: { player_2: [readyCreature('wf', 'enduring_innocence')], player_1: [] },
        });
        s = cast(s, 'player_1', 'inv', { targets: ['player_2'] });
        s = submit(s, 'player_2', { sacrifice: 'wf' }); // creature arm eats the enchantment creature
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('wf');
        // Enchantment arm AND planeswalker arm both find nothing NOW:
        expect(s.counters.health.player_2).toBe(16);
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(expect.arrayContaining(['d1', 'd2']));
        expect((s.fields.pending_choices ?? [])).toHaveLength(0); // no second pick
    });
});

describe('Restless Cottage — animation land with an attack trigger', () => {
    it('animates into a 4/4 Horror', () => {
        let s = makeState({
            floating: { player_1: 'CCBG', player_2: '' },
            battlefield: { player_1: [mtgCard('cot', 'restless_cottage')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cot', abilityKey: 'animate' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const cot = s.fields.battlefield.player_1!.find(c => c.id === 'cot')!;
        expect(currentTypes(s, cot)).toContain('creature');
        expect(calculatePower(s, cot)).toBe(4);
        expect(calculateToughness(s, cot)).toBe(4);
    });
});

describe('Unlicensed Hearse — graveyard scoop with provenance P/T', () => {
    it('tap: exile up to two from a SINGLE graveyard; P/T equal the running count; then crews as a 2/2', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            hand: { player_1: [mtgCard('uh', 'unlicensed_hearse')], player_2: [] },
            battlefield: { player_1: [readyCreature('bears', 'grizzly_bears')], player_2: [] },
            graveyard: {
                player_1: [mtgCard('m1', 'island')],
                player_2: [mtgCard('t1', 'grizzly_bears'), mtgCard('t2', 'mountain')],
            },
        });
        s = cast(s, 'player_1', 'uh'); // cast in, so the CDA static registers
        const uh0 = s.fields.battlefield.player_1!.find(c => c.id === 'uh')!;
        expect(calculatePower(s, uh0)).toBe(0);
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'uh', abilityKey: 'collect' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const pc = (s.fields.pending_choices ?? [])[0]!;
        // Cross-graveyard pairs are rejected — a SINGLE graveyard.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: { cards: ['m1', 't1'] } }).error).toBeTruthy();
        s = submit(s, 'player_1', { cards: ['t1', 't2'] });
        expect(s.fields.exile.player_2!.map(c => c.id)).toEqual(expect.arrayContaining(['t1', 't2']));
        let uh = s.fields.battlefield.player_1!.find(c => c.id === 'uh')!;
        expect(calculatePower(s, uh)).toBe(2);
        expect(calculateToughness(s, uh)).toBe(2);
        // Crew 2 — it's now a 2/2 Vehicle creature (tapped, but crewing
        // doesn't need the vehicle untapped).
        const cr = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'uh', abilityKey: 'crew', payment: { tapCreatures: ['bears'] } });
        if (cr.error) throw new Error(cr.error);
        s = drainStack(cr.state);
        uh = s.fields.battlefield.player_1!.find(c => c.id === 'uh')!;
        expect(uh).toBeDefined();
        expect(currentTypes(s, uh)).toContain('creature');
    });

    it('crewing a FRESH hearse makes a 0/0 that dies to state-based actions', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            hand: { player_1: [mtgCard('uh', 'unlicensed_hearse')], player_2: [] },
            battlefield: { player_1: [readyCreature('bears', 'grizzly_bears')], player_2: [] },
        });
        s = cast(s, 'player_1', 'uh');
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'uh', abilityKey: 'crew', payment: { tapCreatures: ['bears'] } });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('uh'); // 0/0 creature — SBA death
    });
});

describe('Graveyard Trespasser — ward-discard and the graveyard plunder', () => {
    it('ETB: exile up to one card from a graveyard; a creature card drains 1', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('gt', 'graveyard_trespasser')], player_2: [] },
            graveyard: { player_2: [mtgCard('g1', 'grizzly_bears'), mtgCard('g2', 'island')], player_1: [] },
        });
        s = cast(s, 'player_1', 'gt');
        s = submit(s, 'player_1', { card: 'g1' });
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('g1');
        expect(s.counters.health.player_1).toBe(21); // gained 1 (creature card)
        expect(s.counters.health.player_2).toBe(19); // lost 1
    });

    it('exiling a NONcreature card moves no life', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('gt', 'graveyard_trespasser')], player_2: [] },
            graveyard: { player_2: [mtgCard('g2', 'island')], player_1: [] },
        });
        s = cast(s, 'player_1', 'gt');
        s = submit(s, 'player_1', { card: 'g2' });
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('g2');
        expect(s.counters.health.player_1).toBe(20);
        expect(s.counters.health.player_2).toBe(20);
    });

    it('ward: targeting it demands a discard; declining counters the spell', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('ray', 'ray_of_enfeeblement'), mtgCard('keep', 'island')], player_2: [] },
            battlefield: { player_2: [readyCreature('gt', 'graveyard_trespasser')], player_1: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ray', targets: ['gt'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const pc = (s.fields.pending_choices ?? [])[0]!;
        expect(pc).toBeDefined();
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: {} }); // decline
        if (sub.error) throw new Error(sub.error);
        s = drainStack(sub.state);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('ray'); // countered
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toContain('gt'); // untouched
    });

    it('ward: paying the discard lets the spell resolve', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('ray', 'ray_of_enfeeblement'), mtgCard('toll', 'island')], player_2: [] },
            battlefield: { player_2: [readyCreature('gt', 'graveyard_trespasser')], player_1: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ray', targets: ['gt'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = submit(s, 'player_1', { discard: ['toll'] });
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('toll'); // the ward toll
        const gt = s.fields.battlefield.player_2!.find(c => c.id === 'gt')!;
        expect(gt).toBeDefined(); // 3/3 nonwhite: -4/-1 → toughness 2, survives
        expect(calculateToughness(s, gt)).toBe(2);
    });
});

describe('Unholy Annex // Ritual Chamber — the Room', () => {
    it('cast as the CHAMBER door: the Demon arrives, but the Annex tithe stays locked', () => {
        let s = makeState({
            floating: { player_1: 'CCCBB', player_2: '' },
            hand: { player_1: [mtgCard('ua', 'unholy_annex_ritual_chamber')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'swamp')], player_2: [mtgCard('e1', 'island'), mtgCard('e2', 'island')] },
        });
        s = cast(s, 'player_1', 'ua', { method: 'chamber' });
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'demon_token')).toBe(true);
        s = passUntil(s, 'end');
        s = drainStack(s);
        // Annex door locked: no draw, no tithe — even with a Demon out.
        expect(s.fields.hand.player_1!).toHaveLength(0);
        expect(s.counters.health.player_1).toBe(20);
        expect(s.counters.health.player_2).toBe(20);
    });

    it('the other door unlocks later for its printed cost', () => {
        let s = makeState({
            floating: { player_1: 'CCCBB', player_2: '' },
            hand: { player_1: [mtgCard('ua', 'unholy_annex_ritual_chamber')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'swamp')], player_2: [mtgCard('e1', 'island'), mtgCard('e2', 'island')] },
        });
        s = cast(s, 'player_1', 'ua', { method: 'chamber' });
        s = { ...s, counters: { ...s.counters, floating_mana: { ...s.counters.floating_mana, player_1: 'CCB' } } };
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ua', abilityKey: 'unlock_annex' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = passUntil(s, 'end');
        s = drainStack(s);
        // Both doors open + the Demon: draw AND drain.
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d1');
        expect(s.counters.health.player_2).toBe(18);
        expect(s.counters.health.player_1).toBe(22);
    });

    it('end step without a Demon: draw a card and lose 2 life', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('ua', 'unholy_annex_ritual_chamber')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'swamp')], player_2: [mtgCard('e1', 'island'), mtgCard('e2', 'island')] },
        });
        s = cast(s, 'player_1', 'ua');
        s = passUntil(s, 'end');
        s = drainStack(s);
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d1');
        expect(s.counters.health.player_1).toBe(18);
    });

    it('unlock Ritual Chamber: mints the 6/6 flying Demon; the next end step drains 2 instead', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('ua', 'unholy_annex_ritual_chamber')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'swamp')], player_2: [mtgCard('e1', 'island'), mtgCard('e2', 'island')] },
        });
        s = cast(s, 'player_1', 'ua'); // cast in, so the end-step trigger registers
        s = { ...s, counters: { ...s.counters, floating_mana: { ...s.counters.floating_mana, player_1: 'CCCBB' } } }; // post-dispatch state is frozen
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ua', abilityKey: 'unlock_chamber' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const demon = s.fields.battlefield.player_1!.find(c => c.entityId === 'demon_token');
        expect(demon).toBeDefined();
        expect(currentTypes(s, demon!)).toContain('creature');
        // Second unlock is refused — the door is already open.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ua', abilityKey: 'unlock_chamber' }).error).toBeTruthy();
        s = passUntil(s, 'end');
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(18); // each opponent loses 2
        expect(s.counters.health.player_1).toBe(22); // you gain 2
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d1'); // and still draw
    });
});

describe('Professor Dellian Fel — the loyalty suite and the drain emblem', () => {
    const fel = (loyalty: number) =>
        ({ ...mtgCard('fel', 'professor_dellian_fel'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;

    it('+2: gain 3 life, loyalty rises', () => {
        let s = makeState({ battlefield: { player_1: [fel(5)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fel', abilityKey: 'sustain' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.counters.health.player_1).toBe(23);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'fel')!.counters!.loyalty).toBe(7);
    });

    it('0: draw a card and lose 1 life', () => {
        let s = makeState({
            battlefield: { player_1: [fel(5)], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fel', abilityKey: 'tuition' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d1');
        expect(s.counters.health.player_1).toBe(19);
    });

    it('−3: destroys a target creature', () => {
        let s = makeState({ battlefield: { player_1: [fel(5)], player_2: [readyCreature('bears', 'grizzly_bears')] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fel', abilityKey: 'expel', targets: ['bears'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bears');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'fel')!.counters!.loyalty).toBe(2);
    });

    it('−6 emblem: whenever you gain life, the opponent loses that much', () => {
        let s = makeState({
            battlefield: { player_1: [fel(7), mtgCard('orb', 'zuran_orb'), mtgCard('land1', 'forest')], player_2: [] },
        });
        let r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fel', abilityKey: 'legacy' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect((s.fields.command.player_1 ?? []).some(c => c.entityId === 'dellian_fel_emblem')).toBe(true);
        // Now gain 2 via Zuran Orb — the emblem drains the opponent for 2.
        r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'orb', abilityKey: 'gain', payment: { sacrifice: ['land1'] } });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.counters.health.player_1).toBe(22);
        expect(s.counters.health.player_2).toBe(18);
    });
});
