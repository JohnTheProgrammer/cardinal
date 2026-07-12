// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10h Prepare (Emeritus cycle + Skycoach Conductor)', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const trigRow = (iid: string, src: string, tpl: string, key: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger', order: 0 });
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 60; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    }
    const bf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id);
    // no leftover copy: the token spell resolved off the stack and vanished
    const noCopyLeft = (s: MState) => {
        expect(s.fields.stack).toHaveLength(0);
        for (const pid of s.players) {
            for (const z of ['graveyard', 'exile', 'hand'] as const) {
                expect((s.fields[z][pid] ?? []).some(c => c.entityId.endsWith('_spell'))).toBe(false);
            }
        }
    };

    it('Skycoach Conductor enters prepared (flash), and casting All Aboard blinks a creature + unprepares', () => {
        let s = makeState({
            floating: { player_1: 'UUUU', player_2: '' }, // {2}{U} Skycoach + {U} copy
            hand: { player_1: [mtgCard('sky', 'skycoach_conductor')], player_2: [] },
            battlefield: { player_1: [onField('ally', 'llanowar_elves')], player_2: [] },
        });
        // Flash-cast Skycoach; it enters prepared via the entersPrepared stamp.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sky' }).state;
        s = drive(s, () => null);
        expect(bf(s, 'sky')!.counters!.prepared).toBe(true);
        // Cast a copy of All Aboard targeting the (non-Pilot) ally → blink it.
        s = act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'sky', targets: ['ally'] }).state;
        s = drive(s, () => null);
        expect(bf(s, 'sky')!.counters!.prepared).toBe(false);   // unprepared
        expect(bf(s, 'ally')).toBeDefined();                    // re-entered
        expect(bf(s, 'ally')!.counters!.summoningSickness).toBe(true); // new object
        noCopyLeft(s);
    });

    it('a prepared permanent surfaces a CAST_PREPARED_SPELL offer (enumerated for clients)', () => {
        const s = makeState({
            floating: { player_1: 'U', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('ide', 'emeritus_of_ideation', { tapped: false, summoningSickness: false, damage: 0, prepared: true })], player_2: [] },
        });
        const offers = availableActions(mtgDsl, s, 'player_1')
            .filter(a => a.type === 'CAST_PREPARED_SPELL' && (a.payload as { sourceId?: string })?.sourceId === 'ide');
        expect(offers.length).toBeGreaterThan(0);                    // at least the target-player shapes
        // An UNprepared permanent offers nothing.
        const s2 = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: [{ ...bf(s, 'ide')!, counters: { ...bf(s, 'ide')!.counters, prepared: false } }] } } } as MState;
        expect(availableActions(mtgDsl, s2, 'player_1').some(a => a.type === 'CAST_PREPARED_SPELL')).toBe(false);
    });

    it('Emeritus of Ideation: a prepared copy of Ancestral Recall draws three, then unprepares', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [onField('ide', 'emeritus_of_ideation', { tapped: false, summoningSickness: false, damage: 0, prepared: true })], player_2: [] },
        });
        s = act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'ide', targets: ['player_1'] }).state;
        s = drive(s, () => null);
        expect(handIds(s, 'player_1')).toEqual(expect.arrayContaining(['d1', 'd2', 'd3']));
        expect(bf(s, 'ide')!.counters!.prepared).toBe(false);
        noCopyLeft(s);
    });

    it('Emeritus of Abundance: a prepared copy of Regrowth (sorcery speed) returns a graveyard card', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },   // pays {1}{G}
            graveyard: { player_1: [mtgCard('gone', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [onField('abu', 'emeritus_of_abundance', { tapped: false, summoningSickness: false, damage: 0, prepared: true })], player_2: [] },
        });
        s = act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'abu', targets: ['gone'] }).state;
        s = drive(s, () => null);
        expect(handIds(s, 'player_1')).toContain('gone');
        expect(bf(s, 'abu')!.counters!.prepared).toBe(false);
        noCopyLeft(s);
    });

    it('Emeritus of Truce: ETB gives a target player an Inkling and prepares vs a wider board; Swords copy exiles + gains life', () => {
        let s = makeState({
            floating: { player_1: 'WWWW', player_2: '' }, // {1}{W}{W} Truce + {W} copy
            hand: { player_1: [mtgCard('tru', 'emeritus_of_truce')], player_2: [] },
            battlefield: { player_1: [], player_2: [onField('a', 'llanowar_elves'), onField('b', 'llanowar_elves'), onField('c', 'llanowar_elves')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tru' }).state;
        s = drive(s, (st, pc) => pc.entityId === 'emeritus_of_truce_inkling'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'player_1' } }).state : null);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'inkling_token')).toBe(true);
        expect(bf(s, 'tru')!.counters!.prepared).toBe(true); // opp 3 creatures > my 1
        // Cast a copy of Swords to Plowshares on an opposing griselbrand.
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_2: [...s.fields.battlefield.player_2!, onField('gris', 'griselbrand')] } } } as MState;
        const before = s.counters.health.player_2!;
        s = act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'tru', targets: ['gris'] }).state;
        s = drive(s, () => null);
        expect(s.fields.exile.player_2!.some(c => c.id === 'gris')).toBe(true);
        expect(s.counters.health.player_2).toBe(before + 7); // gained life = power
        expect(bf(s, 'tru')!.counters!.prepared).toBe(false);
        noCopyLeft(s);
    });
});
