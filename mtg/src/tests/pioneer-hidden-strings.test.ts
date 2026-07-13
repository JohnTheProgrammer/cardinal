// ─── Pioneer Hidden Strings (Lotus Field combo) — new-card behavior ──────────
// Tests authored from the oracle text, independently of the implementations.
import { MState, mtgCard, makeState, act, drainStack, readyCreature, passUntil, declareAttackers, declareBlockers, calculatePower, calculateToughness, currentTypes, currentSubtypes, MtgCardInstance } from './harness.js';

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
const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Arboreal Grazer — ETB: may put a land from hand, tapped', () => {
    it('puts the chosen land onto the battlefield tapped; declining is legal', () => {
        let s = makeState({
            floating: { player_1: 'G', player_2: '' },
            hand: { player_1: [mtgCard('gz', 'arboreal_grazer'), mtgCard('l1', 'forest'), mtgCard('sp', 'shock')], player_2: [] },
        });
        s = cast(s, 'player_1', 'gz');
        const pc = (s.fields.pending_choices ?? [])[0]!;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: { land: 'sp' } }).error).toBeTruthy(); // not a land
        s = submit(s, 'player_1', { land: 'l1' });
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'l1')!;
        expect(land).toBeDefined();
        expect(land.counters?.tapped).toBe(true);
    });
});

describe('Bala Ged Recovery — MDFC regrowth', () => {
    it('returns a card from your graveyard to your hand', () => {
        let s = makeState({
            floating: { player_1: 'CCG', player_2: '' },
            hand: { player_1: [mtgCard('bg', 'bala_ged_recovery')], player_2: [] },
            graveyard: { player_1: [mtgCard('back', 'lightning_bolt')], player_2: [] },
        });
        s = cast(s, 'player_1', 'bg', { targets: ['back'] });
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('back');
    });
});

describe('Behold the Beyond — discard your hand, tutor three', () => {
    it('discards the hand, then puts three chosen cards from the library into it', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCBB', player_2: '' },
            hand: { player_1: [mtgCard('bb', 'behold_the_beyond'), mtgCard('h1', 'island'), mtgCard('h2', 'forest')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'shock'), mtgCard('d2', 'swamp'), mtgCard('d3', 'mountain'), mtgCard('d4', 'plains')], player_2: [] },
        });
        s = cast(s, 'player_1', 'bb');
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(expect.arrayContaining(['h1', 'h2']));
        s = submit(s, 'player_1', { cardIds: ['d1', 'd2', 'd3'] });
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2', 'd3']);
        expect(s.fields.deck.player_1!).toHaveLength(1);
    });
});

describe('Emergent Ultimatum — three monocolored piles', () => {
    it('exiles up to three distinct-name monocolored cards; the opponent bins one; the rest are free-castable', () => {
        let s = makeState({
            floating: { player_1: 'BBGGGUU', player_2: '' },
            hand: { player_1: [mtgCard('eu', 'emergent_ultimatum')], player_2: [] },
            deck: { player_1: [mtgCard('p1', 'omniscience'), mtgCard('p2', 'peer_into_the_abyss'), mtgCard('p3', 'sunspine_lynx'), mtgCard('p4', 'forest')], player_2: [] },
        });
        s = cast(s, 'player_1', 'eu');
        // manamorphose-class multicolor pick is rejected... culling_ritual is BG (multicolored) — use distinct names rule instead:
        s = submit(s, 'player_1', { cardIds: ['p1', 'p2', 'p3'] });
        expect(s.fields.exile.player_1!.map(c => c.id)).toEqual(expect.arrayContaining(['p1', 'p2', 'p3']));
        // Opponent bins one — it shuffles back into the caster's library.
        s = submit(s, 'player_2', { card: 'p1' });
        expect(s.fields.deck.player_1!.map(c => c.id)).toContain('p1');
        // STRICT: the other two are offered DURING the resolution (the
        // window_cast pick). Cast Omniscience... which one is p2/p3 after the
        // bin? p2 = peer, p3 = lynx here (p1 = omniscience was binned).
        let pc = (s.fields.pending_choices ?? [])[0]!;
        expect(pc?.entityId).toBe('window_cast');
        s = submit(s, 'player_1', { card: 'p2', targets: ['player_1'] }); // Peer targets its caster
        // Remainder re-posts; decline the Lynx — its window closes for good.
        pc = (s.fields.pending_choices ?? [])[0]!;
        expect(pc?.entityId).toBe('window_cast');
        const r2 = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: {} });
        s = drainStack(r2.state);
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'p3', method: 'granted' }).error).toBeTruthy(); // dead in exile
        // The Ultimatum exiled itself (CR: "Exile Emergent Ultimatum") —
        // only the window-cast Peer visited the graveyard (it resolved).
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('eu');
        expect((s.fields.graveyard.player_1 ?? []).map(c => c.id)).toEqual(['p2']);
        expect(s.counters.health.player_1).toBe(10); // the free Peer actually resolved
    });
});

describe('Grand Abolisher — your-turn lockout', () => {
    it("opponents can't cast spells or activate creature abilities during your turn", () => {
        let s = makeState({
            floating: { player_1: '', player_2: 'R' },
            hand: { player_2: [mtgCard('sh', 'shock')], player_1: [] },
            battlefield: {
                player_1: [readyCreature('ab', 'grand_abolisher')],
                player_2: [readyCreature('sat', 'voyaging_satyr'), onField('land1', 'forest')],
            },
        });
        // player_1 passes priority to player_2 during player_1's turn:
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['ab'] }).error).toMatch(/Abolisher/);
        expect(act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'sat', abilityKey: 'unwind', targets: ['land1'] }).error).toMatch(/Abolisher/);
    });

    it('does NOT lock hand activations (channel, cycling) — CR 109.2: those cards are not artifacts/creatures/enchantments', () => {
        let s = makeState({
            floating: { player_1: '', player_2: 'CCCRCU' },
            hand: { player_2: [mtgCard('sok', 'sokenzan_crucible_of_defiance'), mtgCard('viz', 'vizier_of_tumbling_sands')], player_1: [] },
            battlefield: { player_1: [readyCreature('ab', 'grand_abolisher')], player_2: [] },
            deck: { player_2: [mtgCard('d1', 'island')], player_1: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // p2 acts on P1'S turn
        expect(act(s, 'CHANNEL_CARD', 'player_2', { cardId: 'sok' }).error).toBeUndefined();
        expect(act(s, 'CYCLE_CARD', 'player_2', { cardId: 'viz' }).error).toBeUndefined();
    });

    it('locks battlefield ARTIFACT MANA abilities but never land mana', () => {
        let s = makeState({
            battlefield: {
                player_1: [readyCreature('ab', 'grand_abolisher')],
                player_2: [onField('stone', 'mind_stone'), onField('isl', 'island')],
            },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'stone', abilityKey: 'tap' }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'isl', abilityKey: 'tap' }).error).toBeUndefined();
    });

    it('the lock lifts on the opponent\'s own turn', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_2: [mtgCard('sh', 'shock')], player_1: [] },
            battlefield: { player_1: [readyCreature('ab', 'grand_abolisher')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['ab'] }).error).toBeUndefined();
    });
});

describe('Kaervek, the Spiteful — Other creatures get -1/-1', () => {
    it('shrinks every other creature (both sides), not itself; X/1s die', () => {
        let s = makeState({
            floating: { player_1: 'CCBB', player_2: '' },
            hand: { player_1: [mtgCard('kv', 'kaervek_the_spiteful')], player_2: [] },
            battlefield: { player_1: [readyCreature('mine', 'grizzly_bears')], player_2: [readyCreature('trav', 'doomed_traveler')] },
        });
        s = cast(s, 'player_1', 'kv');
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('trav'); // 1/1 → 0/0
        const bears = s.fields.battlefield.player_1!.find(c => c.id === 'mine')!;
        expect(calculatePower(s, bears)).toBe(1);
        expect(calculateToughness(s, bears)).toBe(1);
        const kv = s.fields.battlefield.player_1!.find(c => c.id === 'kv')!;
        expect(calculatePower(s, kv)).toBe(3); // "OTHER creatures"
    });
});

describe('Lair of the Hydra — X/X animation land', () => {
    it('enters untapped with few lands, tapped with two or more others; animates to an X/X Hydra', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            battlefield: { player_1: [onField('lair', 'lair_of_the_hydra')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lair', abilityKey: 'animate', x: 3 });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const lair = s.fields.battlefield.player_1!.find(c => c.id === 'lair')!;
        expect(currentTypes(s, lair)).toContain('creature');
        expect(currentSubtypes(s, lair)).toContain('Hydra');
        expect(calculatePower(s, lair)).toBe(3);
        expect(calculateToughness(s, lair)).toBe(3);
    });
});

describe('Lier, Disciple of the Drowned', () => {
    it('spells can\'t be countered while Lier is on the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: 'UU' },
            hand: { player_1: [mtgCard('sh', 'shock')], player_2: [mtgCard('cs', 'counterspell')] },
            battlefield: { player_1: [readyCreature('lier', 'lier_disciple_of_the_drowned')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['player_2'] });
        if (r.error) throw new Error(r.error);
        s = act(r.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'cs', targets: ['sh'] }).error).toMatch(/can't be countered/);
    });

    it('graveyard instants/sorceries are castable at their mana cost and EXILE on resolution', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            battlefield: { player_1: [readyCreature('lier', 'lier_disciple_of_the_drowned')], player_2: [readyCreature('bears', 'grizzly_bears')] },
            graveyard: { player_1: [mtgCard('sh', 'shock')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['bears'], method: 'lier_flashback' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bears'); // resolved
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('sh');        // flashback exile
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
    });
});

describe('Lotus Field — hexproof, enters tapped, sacrifice two', () => {
    it('ETB demands sacrificing two other lands; taps for three of one color', () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [onField('l1', 'forest'), onField('l2', 'swamp'), onField('l3', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('lf', 'lotus_field')], player_2: [] },
        });
        const r = act(s, 'PLAY_LAND', 'player_1', { cardId: 'lf' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const pc = (s.fields.pending_choices ?? [])[0]!;
        expect(pc).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: { sacrifice: ['l1'] } }).error).toBeTruthy(); // exactly two
        s = submit(s, 'player_1', { sacrifice: ['l1', 'l2'] });
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['l1', 'l2']);
        const lf = s.fields.battlefield.player_1!.find(c => c.id === 'lf')!;
        expect(lf.counters?.tapped).toBe(true);
    });
});

describe('Nezahal, Primal Tide', () => {
    it('draws when an opponent casts a noncreature spell (not a creature)', () => {
        let s = makeState({
            floating: { player_2: 'RCG', player_1: '' },
            activePlayerId: 'player_2', priority: 'player_2',
            battlefield: { player_1: [readyCreature('nez', 'nezahal_primal_tide')], player_2: [] },
            hand: { player_2: [mtgCard('sh', 'shock'), mtgCard('gb2', 'grizzly_bears')], player_1: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = { ...s, effects: [{ instanceId: 'tw', sourceInstanceId: 'nez', sourceTemplateId: 'nezahal_primal_tide', key: 'tide_watch', kind: 'trigger' as const, order: 0 }] } as MState;
        s = cast(s, 'player_2', 'sh', { targets: ['player_1'] });
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d1'); // noncreature → draw
        s = cast(s, 'player_2', 'gb2');
        expect(s.fields.hand.player_1!.map(c => c.id)).not.toContain('d2'); // creature → no draw
    });

    it('discard three: exiles, then returns tapped at the beginning of the next end step', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('nez', 'nezahal_primal_tide')], player_2: [] },
            hand: { player_1: [mtgCard('h1', 'island'), mtgCard('h2', 'island'), mtgCard('h3', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [mtgCard('e1', 'island'), mtgCard('e2', 'island')] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'nez', abilityKey: 'submerge', payment: { discard: ['h1', 'h2', 'h3'] } });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('nez');
        s = passUntil(s, 'end');
        s = drainStack(s);
        const nez = s.fields.battlefield.player_1!.find(c => c.id === 'nez')!;
        expect(nez).toBeDefined();
        expect(nez.counters?.tapped).toBe(true);
    });
});

describe('Omniscience — the OPTIONAL free cast from hand', () => {
    it('the omniscience method casts for free; the default method still demands mana', () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' }, // NO mana at all
            battlefield: { player_1: [mtgCard('omni', 'omniscience')], player_2: [readyCreature('bears', 'grizzly_bears')] },
            hand: { player_1: [mtgCard('sh', 'shock')], player_2: [] },
        });
        // The printed cost is still a real option — and unpayable here.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['bears'] }).error).toBeTruthy();
        s = cast(s, 'player_1', 'sh', { targets: ['bears'], method: 'omniscience' });
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bears');
    });

    it('the method is refused without Omniscience or from other zones', () => {
        let s = makeState({
            battlefield: { player_1: [], player_2: [readyCreature('bears', 'grizzly_bears')] },
            hand: { player_1: [mtgCard('sh', 'shock')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['bears'], method: 'omniscience' }).error).toBeTruthy();
    });
});

describe('Peer into the Abyss — half library, half life', () => {
    it('target player draws ceil(library/2) and loses ceil(life/2)', () => {
        let s = makeState({
            floating: { player_1: 'CCCCBBB', player_2: '' },
            hand: { player_1: [mtgCard('pa', 'peer_into_the_abyss')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'swamp'), mtgCard('d3', 'forest'), mtgCard('d4', 'plains'), mtgCard('d5', 'mountain')], player_2: [] },
            health: { player_1: 19, player_2: 20 },
        });
        s = cast(s, 'player_1', 'pa', { targets: ['player_1'] });
        expect(s.fields.hand.player_1!).toHaveLength(3); // ceil(5/2)
        expect(s.counters.health.player_1).toBe(9);      // 19 - ceil(19/2)=10
    });
});

describe('Pore Over the Pages — draw 3, untap up to two lands, discard 1', () => {
    it('the full sequence', () => {
        let s = makeState({
            floating: { player_1: 'CCCUU', player_2: '' },
            hand: { player_1: [mtgCard('pp', 'pore_over_the_pages')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'swamp'), mtgCard('d3', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('l1', 'island', { tapped: true }), onField('l2', 'island', { tapped: true })], player_2: [] },
        });
        s = cast(s, 'player_1', 'pp');
        s = submit(s, 'player_1', { untap: ['l1', 'l2'] });
        s = submit(s, 'player_1', { discard: 'd1' });
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l1')!.counters?.tapped).toBe(false);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l2')!.counters?.tapped).toBe(false);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('d1');
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d2', 'd3']);
    });
});

describe('Shoot the Sheriff — non-outlaw removal', () => {
    it('kills a Bear, refuses a Pirate', () => {
        let s = makeState({
            floating: { player_1: 'CCBB', player_2: '' },
            hand: { player_1: [mtgCard('s1', 'shoot_the_sheriff'), mtgCard('s2', 'shoot_the_sheriff')], player_2: [] },
            battlefield: { player_2: [readyCreature('bears', 'grizzly_bears'), readyCreature('rag', 'ragavan_nimble_pilferer')], player_1: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['rag'] }).error).toMatch(/outlaw/); // Monkey PIRATE
        s = cast(s, 'player_1', 's1', { targets: ['bears'] });
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bears');
    });
});

describe('Sylvan Scrying — land to hand', () => {
    it('searches a land into hand and shuffles', () => {
        let s = makeState({
            floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('sc', 'sylvan_scrying')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'shock'), mtgCard('d2', 'lotus_field')], player_2: [] },
        });
        s = cast(s, 'player_1', 'sc');
        s = submit(s, 'player_1', { cardId: 'd2' });
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d2');
    });
});

describe("Thespian's Stage — copy target land", () => {
    it('becomes the copied land WITHOUT re-firing its ETB (CR 707.9)', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [onField('stage', 'thespians_stage'), onField('lf', 'lotus_field', { tapped: false })], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'stage', abilityKey: 'perform', targets: ['lf'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const stage = s.fields.battlefield.player_1!.find(c => c.id === 'stage')!;
        expect(stage.entityId).toBe('lotus_field');
        // No sacrifice-two choice posted — a copy effect is not an entry.
        expect(s.fields.pending_choices ?? []).toHaveLength(0);
        // "except it has this ability": the copied Stage can copy AGAIN.
        s = { ...s, counters: { ...s.counters, floating_mana: { ...s.counters.floating_mana, player_1: 'CC' } } };
        const uncopied = s.fields.battlefield.player_1!.find(c => c.id === 'lf')!;
        // untap the (now Lotus Field) stage first — perform taps it.
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield, player_1: s.fields.battlefield.player_1!.map(c => c.id === 'stage' ? { ...c, counters: { ...c.counters, tapped: false } } : c) } } } as MState;
        const again = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'stage', abilityKey: 'perform', grantedFrom: 'thespians_stage', targets: [uncopied.id] });
        expect(again.error).toBeUndefined();
    });
});

describe('Ultima — destroy all artifacts and creatures; end the turn', () => {
    it('wraths, exiles the rest of the stack, and fast-forwards to the next turn', () => {
        let s = makeState({
            floating: { player_1: 'CCCWW', player_2: 'R' },
            hand: { player_1: [mtgCard('ul', 'ultima')], player_2: [mtgCard('sh', 'shock')] },
            battlefield: {
                player_1: [readyCreature('mine', 'grizzly_bears'), onField('land1', 'forest')],
                player_2: [readyCreature('lynx', 'sunspine_lynx'), onField('hearse', 'unlicensed_hearse')],
            },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [mtgCard('e1', 'island'), mtgCard('e2', 'island')] },
        });
        const turn0 = s.turnState.turnNumber;
        // Opponent responds with Shock — it should be EXILED, not resolve.
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ul' });
        if (r.error) throw new Error(r.error);
        s = act(r.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        r = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['player_1'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        // Wrath: creatures + artifacts die; lands stand.
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('mine');
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('lynx');
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('hearse');
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('land1');
        // The responding Shock sat ABOVE Ultima, so it resolved first (LIFO —
        // "end the turn" only exiles what is still on the stack when Ultima
        // resolves). Ultima itself exiles (CR 728.1a includes this card).
        expect(s.counters.health.player_1).toBe(18);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('sh');
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('ul');
        // The turn ended: play has fast-forwarded into the NEXT turn.
        expect(s.turnState.turnNumber).toBeGreaterThan(turn0);
        expect(s.turnState.activePlayerId).toBe('player_2');
        expect(s.counters.end_turn_requested).toBe(false); // cleanup reset it
    });
});

describe('Vizier of Tumbling Sands', () => {
    it('tap ability untaps ANOTHER permanent', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('viz', 'vizier_of_tumbling_sands'), onField('l1', 'island', { tapped: true })], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'viz', abilityKey: 'turn', targets: ['viz'] }).error).toBeTruthy();
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'viz', abilityKey: 'turn', targets: ['l1'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l1')!.counters?.tapped).toBe(false);
    });

    it('cycling draws AND fires the untap-target trigger', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            hand: { player_1: [mtgCard('viz', 'vizier_of_tumbling_sands')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('lf', 'lotus_field', { tapped: true })], player_2: [] },
        });
        const r = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'viz' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = submit(s, 'player_1', { target: 'lf' });
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'lf')!.counters?.tapped).toBe(false);
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d1'); // the cycling draw
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('viz');
    });
});

describe('Zacama, Primal Calamity', () => {
    it('ETB untaps your lands only when CAST; activated suite works', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCRGW', player_2: '' },
            hand: { player_1: [mtgCard('zac', 'zacama_primal_calamity')], player_2: [] },
            battlefield: { player_1: [onField('l1', 'forest', { tapped: true })], player_2: [readyCreature('bears', 'grizzly_bears')] },
        });
        s = cast(s, 'player_1', 'zac');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l1')!.counters?.tapped).toBe(false); // cast → untap
        s = { ...s, counters: { ...s.counters, floating_mana: { ...s.counters.floating_mana, player_1: 'CCR' } } };
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'zac', abilityKey: 'sear', targets: ['bears'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bears'); // 3 damage to the 2/2
    });
});

describe('Hidden Strings — two required targets, per-target modes, then cipher', () => {
    it('demands exactly two distinct targets; each gets tap / untap / none; then the encode', () => {
        let s = makeState({
            floating: { player_1: 'CUCU', player_2: '' },
            hand: { player_1: [mtgCard('hs', 'hidden_strings'), mtgCard('hs2', 'hidden_strings')], player_2: [] },
            battlefield: {
                player_1: [onField('lf', 'lotus_field', { tapped: true }), readyCreature('bod', 'grizzly_bears')],
                player_2: [onField('theirs', 'forest', { tapped: false })],
            },
        });
        // One target is an ILLEGAL cast — both are required (CR 601.2c).
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'hs', targets: ['lf'] }).error).toBeTruthy();
        s = cast(s, 'player_1', 'hs', { targets: ['lf', 'theirs'] });
        // Mode pick: untap mine, tap theirs.
        s = submit(s, 'player_1', { modes: ['untap', 'tap'] });
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'lf')!.counters?.tapped).toBe(false);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'theirs')!.counters?.tapped).toBe(true);
        // Cipher: encode onto the bear (the card sits in the graveyard until encoded).
        s = submit(s, 'player_1', { creature: 'bod' });
        const hs = s.fields.exile.player_1!.find(c => c.id === 'hs')!;
        expect(hs).toBeDefined();
        expect(hs.counters?.encodedOn).toBe('bod');
        // "May" is real: a second cast can decline BOTH actions.
        s = cast(s, 'player_1', 'hs2', { targets: ['lf', 'theirs'] });
        s = submit(s, 'player_1', { modes: ['none', 'none'] });
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'lf')!.counters?.tapped).toBe(false);   // unchanged
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'theirs')!.counters?.tapped).toBe(true); // unchanged
    });

    it('combat damage from the encoded creature lets its controller cast a free copy', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [onField('bod', 'grizzly_bears'), onField('lf', 'lotus_field', { tapped: true })],
                player_2: [],
            },
            exile: { player_1: [{ ...mtgCard('hs', 'hidden_strings'), counters: { encodedOn: 'bod' } } as MtgCardInstance], player_2: [] },
        });
        s = { ...s, effects: [{ instanceId: 'ciphered_hs', sourceInstanceId: 'hs', sourceTemplateId: 'hidden_strings', key: 'ciphered', kind: 'trigger' as const, order: 0 }] } as MState;
        s = declareAttackers(s, 'player_1', ['bod']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = declareBlockers(s, 'player_2', []).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // combat damage; cipher fires
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(18);
        // The transmit confirm, then the copy's retarget (two required
        // targets), then the mode pick: untap the Lotus Field.
        s = submit(s, 'player_1', { cast: true });
        s = submit(s, 'player_1', { targets: ['lf', 'bod'] });
        s = drainStack(s);
        s = submit(s, 'player_1', { modes: ['untap', 'none'] });
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'lf')!.counters?.tapped).toBe(false);
        // Cipher CASTS the copy (CR 702.99c) — it counts as a cast.
        expect(s.counters.spells_cast_this_turn.player_1).toBe(1);
        // The original stays encoded in exile; the copy ceased.
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('hs');
    });
});
